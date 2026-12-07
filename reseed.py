#!/usr/bin/env python3
"""Re-run dist/seed.sql against the live D1 database (resets demo data).

Use after QA runs: qa.sh creates a "QA Test" booking that shifts the demo
money figures; re-seeding wipes it and restores the clean demo dataset.

Usage: reseed.py <account-id> <database-id>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from deploy import api, split_sql

HERE = os.path.dirname(os.path.abspath(__file__))


def main(argv):
    if len(argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    account_id, db_id = argv[1], argv[2]
    with open(os.path.join(HERE, "dist", "seed.sql")) as fh:
        statements = split_sql(fh.read())
    for i, stmt in enumerate(statements, 1):
        api("POST", f"/accounts/{account_id}/d1/database/{db_id}/query", {"sql": stmt})
        if i % 50 == 0 or i == len(statements):
            print(f"      {i}/{len(statements)} statements done")
    print(f"{len(statements)} seed statements executed — demo data reset")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
