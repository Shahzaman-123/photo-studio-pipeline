#!/usr/bin/env python3
"""Deploy Photo Studio Pipeline to Cloudflare Workers (Hono + D1).

Usage: deploy.py <account-id> [--db-name photo-studio-pipeline] [--skip-seed]

Steps:
  1. Create (or reuse) the D1 database.
  2. Run dist/schema.sql + dist/migrations.sql + dist/seed.sql
     statement-by-statement via the D1 query endpoint (the endpoint takes
     one statement per call).
  3. Upload dist/worker.js as the Worker "photo-studio-pipeline" with the
     D1 binding (multipart upload, module worker).
  4. Enable the workers.dev subdomain and print the live URL.

The Cloudflare API token is never read here: it lives in the registered
connection custom.cloudflare and is applied as a surrogate by
dynamic_credentials.py (Sentinel swaps in the real token on approved
requests to api.cloudflare.com).
"""

import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request

BASE = "https://api.cloudflare.com/client/v4"
CREDENTIAL = "custom.cloudflare"
ALLOWED_HOSTS = ["api.cloudflare.com"]
WORKER_NAME = "photo-studio-pipeline"
HERE = os.path.dirname(os.path.abspath(__file__))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def api(method, path, body=None, headers=None, raw=False):
    data = None
    hdrs = dict(headers or {})
    if body is not None:
        if raw:
            data = body if isinstance(body, bytes) else body.encode("utf-8")
        else:
            data = json.dumps(body).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(BASE + path, data=data, method=method)
    for k, v in hdrs.items():
        req.add_header(k, v)
    add_surrogate_to_request(req, CREDENTIAL, allowed_hosts=ALLOWED_HOSTS)
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=120) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode("utf-8"))
        except Exception:
            raise RuntimeError(f"{method} {path} -> HTTP {exc.code}: {exc.reason}")
        raise RuntimeError(f"{method} {path} -> {json.dumps(payload)}")
    if not payload.get("success", True):
        raise RuntimeError(f"{method} {path} -> {json.dumps(payload)}")
    return payload.get("result")


def split_sql(text):
    """Split a generated .sql file into single statements (no semicolons
    inside string literals in our generated files)."""
    return [s.strip() for s in text.split(";\n") if s.strip()]


def main(argv):
    if len(argv) < 2 or argv[1].startswith("--"):
        print(__doc__, file=sys.stderr)
        return 2
    account_id = argv[1]
    db_name = "photo-studio-pipeline"
    skip_seed = "--skip-seed" in argv
    if "--db-name" in argv:
        db_name = argv[argv.index("--db-name") + 1]

    # 1. D1 database: create, or reuse an existing one with the same name.
    print(f"[1/4] D1 database '{db_name}' ...")
    try:
        db = api("POST", f"/accounts/{account_id}/d1/database", {"name": db_name})
        print(f"      created: {db['uuid']}")
    except RuntimeError as exc:
        if "already exists" in str(exc) or "duplicate" in str(exc).lower():
            dbs = api("GET", f"/accounts/{account_id}/d1/database?per_page=100")
            db = next((d for d in dbs if d["name"] == db_name), None)
            if not db:
                raise
            print(f"      reusing existing: {db['uuid']}")
        else:
            raise
    db_id = db["uuid"]

    # 2. Schema + migrations + seed, one statement per D1 query call.
    print("[2/4] Running schema + migrations + seed ...")
    statements = []
    for fname in ("dist/schema.sql", "dist/migrations.sql", "dist/seed.sql"):
        if fname.endswith("seed.sql") and skip_seed:
            continue
        with open(os.path.join(HERE, fname)) as fh:
            statements.extend(split_sql(fh.read()))
    for i, stmt in enumerate(statements, 1):
        try:
            api("POST", f"/accounts/{account_id}/d1/database/{db_id}/query", {"sql": stmt})
        except RuntimeError as exc:
            # Migration ALTERs (v3: cnic/event_time/gcal_event_id) fail with
            # "duplicate column name" on re-runs — the column is already there.
            if "duplicate column" in str(exc).lower():
                print(f"      (skipped, already applied: {stmt[:60]}...)")
                continue
            raise
        if i % 25 == 0 or i == len(statements):
            print(f"      {i}/{len(statements)} statements done")
    print(f"      {len(statements)} statements executed")

    # 3. Upload the Worker script with the D1 binding (multipart, module worker).
    print(f"[3/4] Uploading Worker '{WORKER_NAME}' ...")
    with open(os.path.join(HERE, "dist", "worker.js"), "rb") as fh:
        script = fh.read()
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-11-24",
        "bindings": [
            {"type": "d1", "name": "DB", "database_id": db_id, "database_name": db_name}
        ],
    }
    boundary = uuid.uuid4().hex
    parts = []
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"\r\n"
        f"Content-Type: application/json\r\n\r\n{json.dumps(metadata)}\r\n".encode("utf-8")
    )
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\n"
        f"Content-Type: application/javascript+module\r\n\r\n".encode("utf-8")
        + script
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    multipart = b"".join(parts)
    result = api(
        "PUT",
        f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}",
        multipart,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        raw=True,
    )
    print(f"      uploaded: id={result.get('id')} size={result.get('script_size')} bytes")

    # 4. Enable workers.dev and print the URL. NOTE: the PATCH subdomain
    # endpoint rejects API-token auth (405 code 10405) — workers.dev must be
    # toggled in the dashboard the first time; afterwards this is a no-op.
    print("[4/4] Enabling workers.dev subdomain ...")
    try:
        api("PATCH", f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}/subdomain", {"enabled": True})
    except RuntimeError as exc:
        if "10405" in str(exc) or "405" in str(exc):
            print("      (PATCH not allowed for API tokens — assuming workers.dev already enabled in dashboard)")
        else:
            raise
    try:
        status = api("GET", f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}/subdomain")
        if not status.get("enabled"):
            print("      WARNING: workers.dev is DISABLED for this script — enable it in the dashboard (Workers & Pages -> photo-studio-pipeline -> Settings -> Domains)")
    except RuntimeError:
        pass
    sub = api("GET", f"/accounts/{account_id}/workers/subdomain")
    subdomain = sub.get("subdomain")
    url = f"https://{WORKER_NAME}.{subdomain}.workers.dev"
    print()
    print(f"LIVE URL: {url}")
    print(f"D1 database: {db_name} ({db_id})")
    print("Demo logins: owner / studio123, manager / manager123, editor / edit123, photographer / shoot123")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
