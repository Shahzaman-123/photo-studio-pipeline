#!/usr/bin/env bash
# Live QA for Photo Studio Pipeline on Cloudflare Workers.
# Usage: qa.sh <base-url>   e.g. qa.sh https://photo-studio-pipeline.shahzamaniqbal-studio.workers.dev
# Mirrors test-local.mjs checks (a)-(i) against the deployed Worker.
set -u
BASE="${1:-}"
if [ -z "$BASE" ]; then echo "usage: qa.sh <base-url>" >&2; exit 2; fi
BASE="${BASE%/}"
TMP="$(mktemp -d)"
PASS=0; FAIL=0
check() { # check <name> <ok: 0/1> [detail]
  if [ "$2" = "0" ]; then PASS=$((PASS+1)); echo "PASS  $1";
  else FAIL=$((FAIL+1)); echo "FAIL  $1 ${3:-}"; fi
}
has() { grep -q -F "$2" "$1"; }
# v3: every POST create carries a single-use _idem token issued when its form
# page renders. Pull the token for a given form action out of the page HTML.
# NOTE: use m{...} delimiters — the action paths contain slashes, which
# would terminate a /.../ pattern early (\Q does not protect the delimiter).
idem() { # idem <file> <action> -> token on stdout
  perl -0777 -ne "print \$1 if m{action=\"\Q$2\E\".{0,400}?name=\"_idem\" value=\"([^\"]+)\"}s" "$1"
}
# Extract a numeric id from a row: idnear <file> <needle> <url-prefix>
# e.g. idnear bk.html "QA Test" "/bookings/" "/payment" -> event id
idnear() { # idnear <file> <needle> <prefix> <suffix>
  perl -0777 -ne "print \$1 if m{\Q$2\E.{0,3000}?\Q$3\E(\d+)\Q$4\E}s" "$1"
}

# (a) logged-out access redirects to login
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/dashboard")
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/dashboard")
[ "$CODE" = "302" ] && [[ "$LOC" == */login ]] && OK=0 || OK=1
check "(a) GET /dashboard logged out -> 302 to /login" $OK "got $CODE -> $LOC"

# (b) wrong creds -> 401 + exact error, no session
curl -s -D "$TMP/wrong.h" -o "$TMP/wrong.html" -w '%{http_code}' -X POST --data-urlencode "username=owner" --data-urlencode "password=wrongpass" "$BASE/login" > "$TMP/wrong.code"
WCODE=$(cat "$TMP/wrong.code")
has "$TMP/wrong.html" "Wrong username or password" && [ "$WCODE" = "401" ] && OK=0 || OK=1
check "(b) wrong creds -> 401 + exact error" $OK "got $WCODE"
grep -qi "set-cookie: session=" "$TMP/wrong.h" && OK=1 || OK=0
check "(b) wrong creds -> no session cookie" $OK
grep -qi "wrongpass" "$TMP/wrong.h" && OK=1 || OK=0
check "(b) password never in response headers" $OK

# (c) owner login -> httpOnly cookie + dashboard
curl -s -c "$TMP/owner.jar" -D "$TMP/owner.h" -o /dev/null -w '%{http_code} %{redirect_url}' -X POST --data-urlencode "username=owner" --data-urlencode "password=studio123" "$BASE/login" > "$TMP/owner.out"
read OCODE OLOC < "$TMP/owner.out"
[ "$OCODE" = "302" ] && [[ "$OLOC" == */dashboard ]] && OK=0 || OK=1
check "(c) owner login -> 302 to /dashboard" $OK "got $OCODE -> $OLOC"
grep -qi "set-cookie: session=.*httponly" "$TMP/owner.h" && OK=0 || OK=1
check "(c) session cookie is HttpOnly" $OK
[[ "$OLOC" == *studio123* ]] && OK=1 || OK=0
check "(c) redirect URL has no password" $OK

# (d) session persists; dashboard has 15 modules + money
curl -s -b "$TMP/owner.jar" -o "$TMP/dash.html" -w '%{http_code}' "$BASE/dashboard" > "$TMP/dash.code"
DCODE=$(cat "$TMP/dash.code")
[ "$DCODE" = "200" ] && OK=0 || OK=1
check "(d) owner dashboard -> 200, session persists" $OK "got $DCODE"
MISS=""
for m in Dashboard Bookings "Packages & Pricing" Team "Shoot Calendar" "Editing Queue" "Album Pipeline" "Client Proofing" Delivery "Money & P&L" Expenses Reminders "Reports & Exports" Settings Roles; do
  has "$TMP/dash.html" "$m" || MISS="$MISS [$m]";
done
[ -z "$MISS" ] && OK=0 || OK=1
check "(d) owner sidebar has all 15 modules" $OK "missing:$MISS"
has "$TMP/dash.html" "Rs 140,000" && OK=0 || OK=1
check "(d) dashboard shows outstanding Rs 140,000" $OK
has "$TMP/dash.html" "Rs 725,000" && OK=0 || OK=1
check "(d) dashboard shows advance Rs 725,000" $OK

# (h) money page reconciles
curl -s -b "$TMP/owner.jar" -o "$TMP/money.html" -w '%{http_code}' "$BASE/money" > "$TMP/money.code"
MCODE=$(cat "$TMP/money.code")
[ "$MCODE" = "200" ] && OK=0 || OK=1
check "(h) money page -> 200" $OK "got $MCODE"
for v in "Rs 925,000" "Rs 725,000" "Rs 140,000" "Rs 590,000" "Rs 101,000" "Rs 520,000" "Rs 550,000" "Rs 375,000" "Rs 130,000"; do
  has "$TMP/money.html" "$v" && OK=0 || OK=1
  check "(h) money shows $v" $OK
done

# (e) editor scoping
curl -s -c "$TMP/editor.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "username=editor" --data-urlencode "password=edit123" "$BASE/login" > "$TMP/ed.code"
[ "$(cat "$TMP/ed.code")" = "302" ] && OK=0 || OK=1
check "(e) editor login works" $OK
curl -s -b "$TMP/editor.jar" -o "$TMP/ed-dash.html" "$BASE/dashboard"
has "$TMP/ed-dash.html" "Hassan and Zainab" && has "$TMP/ed-dash.html" "Ahmed and Fatima" && OK=0 || OK=1
check "(e) editor dashboard shows Ayesha jobs only" $OK
has "$TMP/ed-dash.html" "Kamran and Iqra" && OK=1 || OK=0
check "(e) editor dashboard hides other editors jobs" $OK
grep -q -E "Rs [0-9]" "$TMP/ed-dash.html" && OK=1 || OK=0
check "(e) editor dashboard has NO money figures" $OK
[ "$(curl -s -b "$TMP/editor.jar" -o /dev/null -w '%{http_code}' "$BASE/money")" = "403" ] && OK=0 || OK=1
check "(e) editor GET /money -> 403" $OK
[ "$(curl -s -b "$TMP/editor.jar" -o /dev/null -w '%{http_code}' "$BASE/bookings")" = "403" ] && OK=0 || OK=1
check "(e) editor GET /bookings -> 403" $OK
curl -s -b "$TMP/editor.jar" -o "$TMP/ed-edit.html" "$BASE/editing"
has "$TMP/ed-edit.html" "Hassan and Zainab" && ! has "$TMP/ed-edit.html" "Kamran and Iqra" && OK=0 || OK=1
check "(e) editor editing queue has exactly own 2 jobs" $OK

# (f) photographer scoping
curl -s -c "$TMP/photo.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "username=photographer" --data-urlencode "password=shoot123" "$BASE/login" > "$TMP/ph.code"
[ "$(cat "$TMP/ph.code")" = "302" ] && OK=0 || OK=1
check "(f) photographer login works" $OK
curl -s -b "$TMP/photo.jar" -o "$TMP/ph-dash.html" "$BASE/dashboard"
N=$(grep -o "<tr>" "$TMP/ph-dash.html" | wc -l); N=$((N-1))
[ "$N" = "6" ] && OK=0 || OK=1
check "(f) photographer dashboard shows 6 shoots" $OK "got $N rows"
grep -q -E "Rs [0-9]" "$TMP/ph-dash.html" && OK=1 || OK=0
check "(f) photographer dashboard has NO money figures" $OK
[ "$(curl -s -b "$TMP/photo.jar" -o /dev/null -w '%{http_code}' "$BASE/money")" = "403" ] && OK=0 || OK=1
check "(f) photographer GET /money -> 403" $OK
[ "$(curl -s -b "$TMP/photo.jar" -o /dev/null -w '%{http_code}' "$BASE/editing")" = "403" ] && OK=0 || OK=1
check "(f) photographer GET /editing -> 403" $OK
curl -s -b "$TMP/photo.jar" -o "$TMP/ph-cal.html" "$BASE/calendar"
has "$TMP/ph-cal.html" "The Grand Marquee" && ! has "$TMP/ph-cal.html" "City Palace Marquee" && OK=0 || OK=1
check "(f) photographer calendar shows own shoots only" $OK

# (g) create booking persists
curl -s -b "$TMP/owner.jar" -o "$TMP/bk0.html" "$BASE/bookings"
BTOK=$(idem "$TMP/bk0.html" "/bookings/new")
BCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$BTOK" --data-urlencode "couple=QA Test" --data-urlencode "phone=0300-0000000" --data-urlencode "cnic=35202-1234567-1" --data-urlencode "event_type=Baraat" --data-urlencode "event_date=2026-12-25" --data-urlencode "event_time=18:00" --data-urlencode "package_id=2" --data-urlencode "addons_total=0" --data-urlencode "advance=10000" --data-urlencode "photographer_id=4" --data-urlencode "venue=QA Marquee" "$BASE/bookings/new")
[ "$BCODE" = "302" ] && OK=0 || OK=1
check "(g) create booking -> 302" $OK "got $BCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk1.html" "$BASE/bookings"
has "$TMP/bk1.html" "QA Test" && OK=0 || OK=1
check "(g) QA Test booking visible after create" $OK
has "$TMP/bk1.html" "Rs 60,000" && has "$TMP/bk1.html" "Rs 50,000" && OK=0 || OK=1
check "(g) QA Test totals correct (60,000 / 50,000 balance)" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/bk2.html" "$BASE/bookings"
has "$TMP/bk2.html" "QA Test" && OK=0 || OK=1
check "(g) booking persists after reload" $OK

# (i) public proof page
PCODE=$(curl -s -o "$TMP/proof.html" -w '%{http_code}' "$BASE/proof/4")
[ "$PCODE" = "200" ] && has "$TMP/proof.html" "4-digit code" && OK=0 || OK=1
check "(i) proof page shows code form" $OK "got $PCODE"
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST --data-urlencode "code=0000" "$BASE/proof/4")" = "403" ] && OK=0 || OK=1
check "(i) wrong proof code -> 403" $OK
curl -s -o "$TMP/proof-ok.html" -w '%{http_code}' -X POST --data-urlencode "code=4821" "$BASE/proof/4" > "$TMP/proof-ok.code"
[ "$(cat "$TMP/proof-ok.code")" = "200" ] && has "$TMP/proof-ok.html" "Awaiting client" && OK=0 || OK=1
check "(i) correct proof code -> 200 with status" $OK

# (j) v2: team CRUD, attendance, event edit/delete, slip, WhatsApp
curl -s -b "$TMP/owner.jar" -o "$TMP/team0.html" "$BASE/team"
TTOK=$(idem "$TMP/team0.html" "/team/new")
TCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$TTOK" --data-urlencode "name=QA Member" --data-urlencode "phone=0300-9998888" --data-urlencode "role=assistant" --data-urlencode "day_rate=3000" --data-urlencode "skills=Lighting" "$BASE/team/new")
[ "$TCODE" = "302" ] && OK=0 || OK=1
check "(j1) team add -> 302" $OK "got $TCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/team1.html" "$BASE/team"
has "$TMP/team1.html" "QA Member" && has "$TMP/team1.html" "wa.me/923009998888" && OK=0 || OK=1
check "(j1) team page shows QA Member + WhatsApp link" $OK
MID=$(grep -o '/team/[0-9]*/edit' "$TMP/team1.html" | grep -o '[0-9]*' | sort -n | tail -1)
[ -n "$MID" ] && OK=0 || OK=1
check "(j1) new member id found" $OK "mid=$MID"
ECODE=$(curl -s -b "$TMP/owner.jar" -o "$TMP/te.html" -w '%{http_code}' "$BASE/team/$MID/edit")
[ "$ECODE" = "200" ] && has "$TMP/te.html" 'value="QA Member"' && OK=0 || OK=1
check "(j2) team edit page -> 200 prefilled" $OK "got $ECODE"
ECODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "name=QA Member Edited" --data-urlencode "phone=0300-9998888" --data-urlencode "role=assistant" --data-urlencode "day_rate=3500" --data-urlencode "skills=Lighting" "$BASE/team/$MID/edit")
[ "$ECODE" = "302" ] && OK=0 || OK=1
check "(j2) team edit -> 302" $OK "got $ECODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/team2.html" "$BASE/team"
has "$TMP/team2.html" "QA Member Edited" && has "$TMP/team2.html" "Rs 3,500" && OK=0 || OK=1
check "(j2) team page shows edited name + rate" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/delblock.html" -w '%{http_code}' -X POST "$BASE/team/1/delete" > "$TMP/delblock.code"
[ "$(cat "$TMP/delblock.code")" = "400" ] && has "$TMP/delblock.html" "Cannot delete" && has "$TMP/delblock.html" "editing job" && OK=0 || OK=1
check "(j3) delete Ayesha blocked (400 + reason)" $OK "got $(cat "$TMP/delblock.code")"
DCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/team/$MID/delete")
[ "$DCODE" = "302" ] && OK=0 || OK=1
check "(j4) delete QA Member -> 302" $OK "got $DCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/team3.html" "$BASE/team"
has "$TMP/team3.html" "QA Member Edited" && OK=1 || OK=0
check "(j4) QA Member gone from team page" $OK

# (j5) attendance (worker dates are UTC; match it)
TODAY=$(date -u +%F)
curl -s -b "$TMP/owner.jar" -o "$TMP/teamA.html" "$BASE/team"
ATOK=$(idem "$TMP/teamA.html" "/team/2/attendance")
ACODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$ATOK" --data-urlencode "date=$TODAY" --data-urlencode "status=Present" "$BASE/team/2/attendance")
[ "$ACODE" = "302" ] && OK=0 || OK=1
check "(j5) mark Bilal Present today -> 302" $OK "got $ACODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/team4.html" "$BASE/team"
grep -q 'Bilal Ahmed</b></td><td><span class="att att-Present">Present</span>' "$TMP/team4.html" && OK=0 || OK=1
check "(j5) Bilal row shows Present badge today" $OK
has "$TMP/team4.html" "Present this month:" && OK=0 || OK=1
check "(j5) present-this-month shown" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/teamA.html" "$BASE/team"
ATOK=$(idem "$TMP/teamA.html" "/team/2/attendance")
ACODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$ATOK" --data-urlencode "date=$TODAY" --data-urlencode "status=Absent" --data-urlencode "note=Left early" "$BASE/team/2/attendance")
[ "$ACODE" = "302" ] && OK=0 || OK=1
check "(j5) re-mark Bilal Absent -> 302 (upsert)" $OK "got $ACODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/team5.html" "$BASE/team"
grep -q 'Bilal Ahmed</b></td><td><span class="att att-Absent">Absent</span>' "$TMP/team5.html" && OK=0 || OK=1
check "(j5) Bilal row now shows Absent badge" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/teamA.html" "$BASE/team"
ATOK=$(idem "$TMP/teamA.html" "/team/2/attendance")
curl -s -b "$TMP/owner.jar" -o /dev/null -X POST --data-urlencode "_idem=$ATOK" --data-urlencode "date=$TODAY" --data-urlencode "status=Present" "$BASE/team/2/attendance"

# (j6) event edit
ECODE=$(curl -s -b "$TMP/owner.jar" -o "$TMP/ee.html" -w '%{http_code}' "$BASE/bookings/7/edit")
[ "$ECODE" = "200" ] && has "$TMP/ee.html" 'value="Faisal and Maryam"' && OK=0 || OK=1
check "(j6) event edit page -> 200 prefilled" $OK "got $ECODE"
ECODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "couple=Faisal and Maryam" --data-urlencode "phone=0321-1000007" --data-urlencode "cnic=35202-7890123-7" --data-urlencode "event_type=Walima" --data-urlencode "event_date=2026-11-28" --data-urlencode "event_time=18:00" --data-urlencode "package_id=2" --data-urlencode "addons_total=15000" --data-urlencode "addons_note=Drone coverage" --data-urlencode "advance=50000" --data-urlencode "status=Booked" --data-urlencode "photographer_id=4" --data-urlencode "videographer_id=6" --data-urlencode "venue=QA Edited Venue" --data-urlencode "notes=" "$BASE/bookings/7/edit")
[ "$ECODE" = "302" ] && OK=0 || OK=1
check "(j6) event edit -> 302" $OK "got $ECODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/slip7.html" -w '%{http_code}' "$BASE/bookings/7/slip" > "$TMP/slip7.code"
[ "$(cat "$TMP/slip7.code")" = "200" ] && has "$TMP/slip7.html" "Rs 50,000" && has "$TMP/slip7.html" "Rs 25,000" && has "$TMP/slip7.html" "QA Edited Venue" && OK=0 || OK=1
check "(j6) slip shows new advance/balance/venue" $OK "got $(cat "$TMP/slip7.code")"

# (j7) event delete with cascade
curl -s -b "$TMP/owner.jar" -o "$TMP/bk0.html" "$BASE/bookings"
BTOK=$(idem "$TMP/bk0.html" "/bookings/new")
BCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$BTOK" --data-urlencode "couple=QA Delete Test" --data-urlencode "phone=0300-1112222" --data-urlencode "cnic=35202-1234567-1" --data-urlencode "event_type=Baraat" --data-urlencode "event_date=2026-12-26" --data-urlencode "event_time=18:00" --data-urlencode "package_id=1" --data-urlencode "addons_total=0" --data-urlencode "advance=0" --data-urlencode "photographer_id=4" --data-urlencode "venue=QA Delete Marquee" "$BASE/bookings/new")
[ "$BCODE" = "302" ] && OK=0 || OK=1
check "(j7) create QA Delete Test booking -> 302" $OK "got $BCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk3.html" "$BASE/bookings"
EID=$(grep -o '/bookings/[0-9]*/delete' "$TMP/bk3.html" | grep -o '[0-9]*' | sort -n | tail -1)
[ -n "$EID" ] && OK=0 || OK=1
check "(j7) new event id found" $OK "eid=$EID"
DCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/bookings/$EID/delete")
[ "$DCODE" = "302" ] && OK=0 || OK=1
check "(j7) event delete -> 302" $OK "got $DCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk4.html" "$BASE/bookings"
has "$TMP/bk4.html" "QA Delete Test" && OK=1 || OK=0
check "(j7) QA Delete Test gone from bookings" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/cal2.html" "$BASE/calendar"
has "$TMP/cal2.html" "QA Delete Marquee" && OK=1 || OK=0
check "(j7) deleted shoot gone from calendar" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/al2.html" "$BASE/albums"
has "$TMP/al2.html" "QA Delete Test" && OK=1 || OK=0
check "(j7) deleted album gone from albums" $OK

# (j8) slip page
curl -s -b "$TMP/owner.jar" -o "$TMP/slip1.html" -w '%{http_code}' "$BASE/bookings/1/slip" > "$TMP/slip1.code"
[ "$(cat "$TMP/slip1.code")" = "200" ] && has "$TMP/slip1.html" "Hassan and Zainab" && has "$TMP/slip1.html" "Rs 200,000" && has "$TMP/slip1.html" "Rs 105,000" && has "$TMP/slip1.html" "Rs 95,000" && has "$TMP/slip1.html" "Print slip" && OK=0 || OK=1
check "(j8) slip -> 200 with figures + print button" $OK "got $(cat "$TMP/slip1.code")"

# (j9) WhatsApp links + New Event button
curl -s -b "$TMP/owner.jar" -o "$TMP/bk5.html" "$BASE/bookings"
has "$TMP/bk5.html" "+ New Event" && has "$TMP/bk5.html" 'id="newEventForm"' && OK=0 || OK=1
check "(j9) bookings have + New Event button + form" $OK
has "$TMP/bk5.html" "wa.me/923211000001" && OK=0 || OK=1
check "(j9) bookings WhatsApp link has client phone" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/team6.html" "$BASE/team"
has "$TMP/team6.html" "wa.me/923011112233" && OK=0 || OK=1
check "(j9) team WhatsApp link has member phone" $OK

# (j10) role checks on new routes
[ "$(curl -s -b "$TMP/editor.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "name=Nope" --data-urlencode "role=editor" --data-urlencode "day_rate=1000" "$BASE/team/new")" = "403" ] && OK=0 || OK=1
check "(j10) editor POST /team/new -> 403" $OK
[ "$(curl -s -b "$TMP/editor.jar" -o /dev/null -w '%{http_code}' "$BASE/bookings/1/slip")" = "403" ] && OK=0 || OK=1
check "(j10) editor GET slip -> 403" $OK
[ "$(curl -s -b "$TMP/editor.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/bookings/1/delete")" = "403" ] && OK=0 || OK=1
check "(j10) editor POST event delete -> 403" $OK
[ "$(curl -s -b "$TMP/photo.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "date=$TODAY" --data-urlencode "status=Present" "$BASE/team/2/attendance")" = "403" ] && OK=0 || OK=1
check "(j10) photographer POST attendance -> 403" $OK

# (j11) validation
curl -s -b "$TMP/owner.jar" -o "$TMP/teamB.html" "$BASE/team"
TTOK=$(idem "$TMP/teamB.html" "/team/new")
[ "$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$TTOK" --data-urlencode "name=" --data-urlencode "role=editor" --data-urlencode "day_rate=1000" "$BASE/team/new")" = "400" ] && OK=0 || OK=1
check "(j11) team add with empty name -> 400" $OK

# (k) v3: manager role, CNIC, conflict check, double-submit, payment,
# reschedule, cancel, album collected, self-attendance, print CSS, Calendar
# (k1) manager role
curl -s -c "$TMP/manager.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "username=manager" --data-urlencode "password=manager123" "$BASE/login" > "$TMP/mg.code"
[ "$(cat "$TMP/mg.code")" = "302" ] && OK=0 || OK=1
check "(k1) manager login works" $OK
for p in bookings team money delivery reports calendar editing proofing albums expenses reminders packages; do
  [ "$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' "$BASE/$p")" = "200" ] && OK=0 || OK=1
  check "(k1) manager GET /$p -> 200" $OK
done
[ "$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' "$BASE/settings")" = "403" ] && OK=0 || OK=1
check "(k1) manager GET /settings -> 403" $OK
[ "$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' "$BASE/roles")" = "403" ] && OK=0 || OK=1
check "(k1) manager GET /roles -> 403" $OK
[ "$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/team/1/delete")" = "403" ] && OK=0 || OK=1
check "(k1) manager POST team delete -> 403" $OK
[ "$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/bookings/1/delete")" = "403" ] && OK=0 || OK=1
check "(k1) manager POST event delete -> 403" $OK
# (k2) CNIC shown formatted on the bookings list + on the slip
curl -s -b "$TMP/owner.jar" -o "$TMP/bk6.html" "$BASE/bookings"
has "$TMP/bk6.html" "35202-1234567-1" && OK=0 || OK=1
check "(k2) bookings list shows formatted CNIC" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/slip-cnic.html" "$BASE/bookings/1/slip"
has "$TMP/slip-cnic.html" "35202-1234567-1" && OK=0 || OK=1
check "(k2) slip shows formatted CNIC" $OK
QAID=$(idnear "$TMP/bk6.html" "QA Test" "/bookings/" "/edit")
[ -n "$QAID" ] && OK=0 || OK=1
check "(k2) QA Test event id found" $OK "id=$QAID"
# (k3) conflict check: same photographer same date BLOCKS; other event WARNS
curl -s -b "$TMP/owner.jar" -o "$TMP/bk0.html" "$BASE/bookings"
BTOK=$(idem "$TMP/bk0.html" "/bookings/new")
CLOC=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code} %{redirect_url}' -X POST --data-urlencode "_idem=$BTOK" --data-urlencode "couple=QA Clash Test" --data-urlencode "phone=0300-2223333" --data-urlencode "cnic=35202-1234567-1" --data-urlencode "event_type=Baraat" --data-urlencode "event_date=2026-12-25" --data-urlencode "event_time=18:00" --data-urlencode "package_id=2" --data-urlencode "addons_total=0" --data-urlencode "advance=0" --data-urlencode "photographer_id=4" --data-urlencode "venue=QA Clash Marquee" "$BASE/bookings/new")
[ "${CLOC%% *}" = "400" ] && OK=0 || OK=1
check "(k3) same photographer same date -> 400 blocked" $OK "got $CLOC"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk0.html" "$BASE/bookings"
BTOK=$(idem "$TMP/bk0.html" "/bookings/new")
WLOC=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code} %{redirect_url}' -X POST --data-urlencode "_idem=$BTOK" --data-urlencode "couple=QA Warn Test" --data-urlencode "phone=0300-3334444" --data-urlencode "cnic=35202-1234567-1" --data-urlencode "event_type=Mehndi" --data-urlencode "event_date=2026-11-28" --data-urlencode "event_time=18:00" --data-urlencode "package_id=1" --data-urlencode "addons_total=0" --data-urlencode "advance=0" --data-urlencode "venue=QA Warn Marquee" "$BASE/bookings/new")
[ "${WLOC%% *}" = "302" ] && [[ "$WLOC" == *warn=* ]] && OK=0 || OK=1
check "(k3) other event same date -> 302 with warn flag" $OK "got $WLOC"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk7.html" "$BASE/bookings"
WARNID=$(idnear "$TMP/bk7.html" "QA Warn Test" "/bookings/" "/reschedule")
[ -n "$WARNID" ] && OK=0 || OK=1
check "(k3) QA Warn Test event id found" $OK "id=$WARNID"
# (k4) double-submit: two identical expense POSTs -> one row created
curl -s -b "$TMP/owner.jar" -o "$TMP/ex0.html" "$BASE/expenses"
ETOK=$(idem "$TMP/ex0.html" "/expenses/new")
X1=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$ETOK" --data-urlencode "category=Misc" --data-urlencode "amount=777" --data-urlencode "expense_date=$TODAY" --data-urlencode "note=QA double-submit" "$BASE/expenses/new")
X2=$(curl -s -b "$TMP/owner.jar" -o "$TMP/ex2.html" -w '%{http_code}' -X POST --data-urlencode "_idem=$ETOK" --data-urlencode "category=Misc" --data-urlencode "amount=777" --data-urlencode "expense_date=$TODAY" --data-urlencode "note=QA double-submit" "$BASE/expenses/new")
[ "$X1" = "302" ] && OK=0 || OK=1
check "(k4) first expense submit -> 302" $OK "got $X1"
[ "$X2" = "409" ] && has "$TMP/ex2.html" "already submitted" && OK=0 || OK=1
check "(k4) second identical submit -> 409 already submitted" $OK "got $X2"
curl -s -b "$TMP/owner.jar" -o "$TMP/ex3.html" "$BASE/expenses"
[ "$(grep -o "QA double-submit" "$TMP/ex3.html" | wc -l)" = "1" ] && OK=0 || OK=1
check "(k4) only ONE QA double-submit expense row" $OK
# (k5) record balance payment: partial ok, overpay rejected
curl -s -b "$TMP/owner.jar" -o "$TMP/mn0.html" "$BASE/money"
PTOK=$(idem "$TMP/mn0.html" "/bookings/$QAID/payment")
PCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$PTOK" --data-urlencode "amount=20000" --data-urlencode "return=/money" "$BASE/bookings/$QAID/payment")
[ "$PCODE" = "302" ] && OK=0 || OK=1
check "(k5) partial payment 20,000 -> 302" $OK "got $PCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/mn0.html" "$BASE/money"
PTOK=$(idem "$TMP/mn0.html" "/bookings/$QAID/payment")
[ "$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$PTOK" --data-urlencode "amount=99999" --data-urlencode "return=/money" "$BASE/bookings/$QAID/payment")" = "400" ] && OK=0 || OK=1
check "(k5) overpayment rejected (400)" $OK
# (k6) reschedule to a free date
RCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "event_date=2026-12-27" --data-urlencode "event_time=17:00" "$BASE/bookings/$WARNID/reschedule")
[ "$RCODE" = "302" ] && OK=0 || OK=1
check "(k6) reschedule to free date -> 302" $OK "got $RCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk8.html" "$BASE/bookings"
has "$TMP/bk8.html" "2026-12-27" && OK=0 || OK=1
check "(k6) rescheduled date visible on bookings" $OK
# (k7) cancel: badge shown, excluded from money totals
CCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/bookings/$QAID/cancel")
[ "$CCODE" = "302" ] && OK=0 || OK=1
check "(k7) cancel -> 302" $OK "got $CCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk9.html" "$BASE/bookings"
has "$TMP/bk9.html" 'b-Cancelled">Cancelled' && OK=0 || OK=1
check "(k7) cancelled event shows Cancelled badge" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/mn1.html" "$BASE/money"
has "$TMP/mn1.html" "QA Test" && OK=1 || OK=0
check "(k7) cancelled event excluded from money page" $OK
# (k8) mark album collected
LCODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/albums/1/collected")
[ "$LCODE" = "302" ] && OK=0 || OK=1
check "(k8) album collected -> 302" $OK "got $LCODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/al3.html" "$BASE/albums"
has "$TMP/al3.html" "Collected" && OK=0 || OK=1
check "(k8) albums page shows Collected" $OK
# (k9) self-attendance from editor dashboard
curl -s -b "$TMP/editor.jar" -o "$TMP/ed-dash2.html" "$BASE/dashboard"
STOK=$(idem "$TMP/ed-dash2.html" "/attendance/self")
SCODE=$(curl -s -b "$TMP/editor.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$STOK" --data-urlencode "status=Present" "$BASE/attendance/self")
[ "$SCODE" = "302" ] && OK=0 || OK=1
check "(k9) editor self-attendance -> 302" $OK "got $SCODE"
curl -s -b "$TMP/editor.jar" -o "$TMP/ed-dash3.html" "$BASE/dashboard"
has "$TMP/ed-dash3.html" "My attendance" && OK=0 || OK=1
check "(k9) editor dashboard shows My attendance panel" $OK
# (k10) print CSS + report tabs + Calendar not connected
curl -s -b "$TMP/owner.jar" -o "$TMP/dash2.html" "$BASE/dashboard"
has "$TMP/dash2.html" "@media print" && has "$TMP/dash2.html" "print-header" && OK=0 || OK=1
check "(k10) print CSS served (@media print + print-header)" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/rep2.html" "$BASE/reports"
has "$TMP/rep2.html" 'class="report-tabs"' && OK=0 || OK=1
check "(k10) reports tabs have report-tabs class" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/set2.html" "$BASE/settings"
has "$TMP/set2.html" "not connected" && OK=0 || OK=1
check "(k10) settings shows Google Calendar not connected" $OK
[ "$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' "$BASE/settings/calendar/connect")" = "400" ] && OK=0 || OK=1
check "(k10) calendar connect without credentials -> 400" $OK

# (l) v3.1 Didit + Groq chatbot
# (l1) chat widget on dashboard
curl -s -b "$TMP/owner.jar" -o "$TMP/dash3.html" "$BASE/dashboard"
has "$TMP/dash3.html" 'id="chat-widget"' && has "$TMP/dash3.html" "Studio Chat" && OK=0 || OK=1
check "(l1) dashboard has chat widget" $OK
# (l2) POST /chat logged out -> 302
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"message":"hello"}' "$BASE/chat")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(l2) POST /chat logged out -> 302" $OK "got $CODE"
# (l3) owner POST /chat with no Groq key -> 200 connected:false, no money leak
curl -s -b "$TMP/owner.jar" -o "$TMP/chat1.json" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"message":"how many events?"}' "$BASE/chat" > "$TMP/chat1.code"
[ "$(cat "$TMP/chat1.code")" = "200" ] && has "$TMP/chat1.json" '"connected":false' && OK=0 || OK=1
check "(l3) owner /chat without key -> 200 connected:false" $OK "got $(cat "$TMP/chat1.code")"
has "$TMP/chat1.json" "925,000" && OK=1 || OK=0
check "(l3) owner /chat without key leaks no money" $OK
# (l4) editor POST /chat with no key -> 200 connected:false
curl -s -b "$TMP/editor.jar" -o "$TMP/chat2.json" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"message":"my jobs?"}' "$BASE/chat" > "$TMP/chat2.code"
[ "$(cat "$TMP/chat2.code")" = "200" ] && has "$TMP/chat2.json" '"connected":false' && OK=0 || OK=1
check "(l4) editor /chat without key -> 200 connected:false" $OK "got $(cat "$TMP/chat2.code")"
# (l5) verify without Didit keys -> 302 didit=not-connected
# (If keys are stored later, this becomes the live balance-error page instead.)
LOC=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{redirect_url}' -X POST "$BASE/bookings/1/verify")
[[ "$LOC" == *didit=not-connected ]] && OK=0 || OK=1
check "(l5) verify without keys -> 302 didit=not-connected" $OK "got $LOC"
# (l6) webhook: unsigned -> 401; signed (V2) -> 200 + status update; replay -> duplicate
# Signing secret: DIDIT_WEBHOOK_SECRET env if set, else the D1 QA test secret
# ('qa-test-webhook-secret'). A real Didit session needs the sandbox/live key.
WH_SECRET="${DIDIT_WEBHOOK_SECRET:-qa-test-webhook-secret}"
EVT="evt-qa-$(date +%s)"
PAYLOAD=$(WH_EVT="$EVT" python3 -c "import json,os,time; now=int(time.time()); print(json.dumps({'application_id':'app-qa','created_at':now,'environment':'sandbox','event_id':os.environ['WH_EVT'],'session_id':'test-qa-session','status':'Approved','timestamp':now,'vendor_data':'event:2','webhook_type':'status.updated','workflow_id':'wf-qa'}, separators=(',',':'), sort_keys=True))")
SIG=$(WH_SECRET="$WH_SECRET" WH_PAYLOAD="$PAYLOAD" python3 -c "import hmac,hashlib,os; print(hmac.new(os.environ['WH_SECRET'].encode(), os.environ['WH_PAYLOAD'].encode(), hashlib.sha256).hexdigest())")
TS=$(echo "$PAYLOAD" | python3 -c "import json,sys; print(json.load(sys.stdin)['timestamp'])")
CODE=$(curl -s -o "$TMP/wh1.json" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "X-Signature-V2: $SIG" -H "X-Timestamp: $TS" -d "$PAYLOAD" "$BASE/webhooks/didit")
[ "$CODE" = "200" ] && OK=0 || OK=1
check "(l6) signed webhook (V2) -> 200" $OK "got $CODE: $(cat "$TMP/wh1.json" 2>/dev/null | head -c 100)"
curl -s -b "$TMP/owner.jar" -o "$TMP/bk4.html" "$BASE/bookings"
has "$TMP/bk4.html" "ID verified" && OK=0 || OK=1
check "(l6) webhook flipped event 2 to ID verified" $OK
CODE=$(curl -s -o "$TMP/wh2.json" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "X-Signature-V2: $SIG" -H "X-Timestamp: $TS" -d "$PAYLOAD" "$BASE/webhooks/didit")
[ "$CODE" = "200" ] && has "$TMP/wh2.json" "duplicate" && OK=0 || OK=1
check "(l6) replayed event_id -> 200 duplicate" $OK "got $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "X-Timestamp: $TS" -d "$PAYLOAD" "$BASE/webhooks/didit")
[ "$CODE" = "401" ] && OK=0 || OK=1
check "(l6) unsigned webhook -> 401" $OK "got $CODE"
# (l7) GET /verify/done public -> 200
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/verify/done?status=Approved")
[ "$CODE" = "200" ] && OK=0 || OK=1
check "(l7) GET /verify/done public -> 200" $OK "got $CODE"
# (l8) bookings shows ID check column + slip row
has "$TMP/bk4.html" "ID check" && has "$TMP/bk4.html" "Not verified" && OK=0 || OK=1
check "(l8) bookings list shows ID check column" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/slip2.html" "$BASE/bookings/2/slip"
has "$TMP/slip2.html" "ID verification" && OK=0 || OK=1
check "(l8) slip shows ID verification row" $OK
# (l9) settings shows Didit + Groq panels + webhook URL
curl -s -b "$TMP/owner.jar" -o "$TMP/set3.html" "$BASE/settings"
has "$TMP/set3.html" "Didit identity verification" && has "$TMP/set3.html" "Studio chatbot (Groq)" && has "$TMP/set3.html" "/webhooks/didit" && OK=0 || OK=1
check "(l9) settings shows Didit + Groq panels" $OK

echo
echo "$PASS passed, $FAIL failed"
rm -rf "$TMP"
[ "$FAIL" = "0" ]
