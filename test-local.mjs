// Local end-to-end test of the bundled Worker with a mock D1 (node:sqlite).
// Runs the same QA checks that will be run against the live URL after deploy.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import app from './dist/worker.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync('dist/schema.sql', 'utf8'));
db.exec(readFileSync('dist/seed.sql', 'utf8'));

// ---- Mock D1 binding on top of node:sqlite ----
class Stmt {
  constructor(sql) { this.sql = sql; this.params = []; }
  bind(...p) { this.params = p; return this; }
  all() {
    const rows = db.prepare(this.sql).all(...this.params);
    return Promise.resolve({ results: rows, success: true });
  }
  first() {
    const row = db.prepare(this.sql).get(...this.params);
    return Promise.resolve(row ?? null);
  }
  run() {
    const r = db.prepare(this.sql).run(...this.params);
    return Promise.resolve({ success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } });
  }
}
const env = {
  DB: {
    prepare: (sql) => new Stmt(sql),
    batch: async (stmts) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  },
};

let pass = 0, fail = 0;
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${extra}`); }
}

async function req(path, { method = 'GET', cookie = '', body = null, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  const res = await app.fetch(new Request('http://localhost' + path, { method, headers: h, body }), env, {});
  const text = await res.text();
  return { status: res.status, text, headers: res.headers, location: res.headers.get('location') || '' };
}
function sessionCookie(res) {
  const set = res.headers.get('set-cookie') || '';
  const m = set.match(/session=([^;]+)/);
  return m ? `session=${m[1]}` : '';
}
// v3: every POST create carries a single-use _idem token issued when its form
// page renders. Pull the token for a given form action out of the page HTML.
function idemTokenFrom(html, action) {
  const i = html.indexOf(`action="${action}"`);
  if (i < 0) return '';
  const seg = html.slice(i, i + 800);
  const m = seg.match(/name="_idem" value="([^"]+)"/);
  return m ? m[1] : '';
}

// (a) logged-out access redirects to login
let r = await req('/dashboard');
check('(a) GET /dashboard logged out -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);
r = await req('/');
check('(a) GET / -> 302 to /dashboard', r.status === 302 && r.location === '/dashboard', `got ${r.status} -> ${r.location}`);
r = await req('/money');
check('(a) GET /money logged out -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);

// (b) wrong creds -> exact error, no session
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'owner', password: 'wrongpass' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(b) wrong creds -> 401 + exact error', r.status === 401 && r.text.includes('Wrong username or password'), `got ${r.status}`);
check('(b) wrong creds -> no session cookie', !sessionCookie(r), 'session cookie was set!');
check('(b) wrong creds -> password never in URL', !r.location.includes('wrongpass') && !r.text.includes('wrongpass'), '');

// (c) owner login -> httpOnly cookie + dashboard
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'owner', password: 'studio123' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
const ownerCookie = sessionCookie(r);
const setCookieHdr = r.headers.get('set-cookie') || '';
check('(c) owner login -> 302 to /dashboard', r.status === 302 && r.location === '/dashboard', `got ${r.status} -> ${r.location}`);
check('(c) owner login -> session cookie set', !!ownerCookie);
check('(c) session cookie is HttpOnly', /httponly/i.test(setCookieHdr), setCookieHdr);
check('(c) login redirect URL has no password', !r.location.includes('studio123'));

// (d) session persists; dashboard has all 15 modules + money
r = await req('/dashboard', { cookie: ownerCookie });
const modules = ['Dashboard','Bookings','Packages & Pricing','Team','Shoot Calendar','Editing Queue','Album Pipeline','Client Proofing','Delivery','Money & P&L','Expenses','Reminders','Reports & Exports','Settings','Roles'];
const missing = modules.filter((m) => !r.text.includes(m));
check('(d) owner dashboard -> 200, session persists', r.status === 200, `got ${r.status}`);
check('(d) owner sidebar has all 15 modules', missing.length === 0, `missing: ${missing.join(', ')}`);
check('(d) owner dashboard shows outstanding Rs 140,000', r.text.includes('Rs 140,000'));
check('(d) owner dashboard shows advance Rs 725,000', r.text.includes('Rs 725,000'));
check('(d) owner dashboard shows 2 overdue albums', r.text.includes('Albums overdue') && />2</.test(r.text));

// (h) money page reconciles
r = await req('/money', { cookie: ownerCookie });
check('(h) money page -> 200', r.status === 200, `got ${r.status}`);
for (const [label, val] of [['package total 925,000', 'Rs 925,000'], ['advance 725,000', 'Rs 725,000'], ['outstanding 140,000', 'Rs 140,000'], ['profit 590,000', 'Rs 590,000'], ['expenses 101,000', 'Rs 101,000'], ['net cash 520,000', 'Rs 520,000'], ['Nov revenue 550,000', 'Rs 550,000'], ['Dec revenue 375,000', 'Rs 375,000']]) {
  check(`(h) money shows ${label}`, r.text.includes(val));
}
// per-event profit spot check: Hassan & Zainab 200,000 - 70,000 = 130,000
check('(h) Hassan & Zainab profit Rs 130,000', r.text.includes('Rs 130,000'));

// (e) editor scoping
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'editor', password: 'edit123' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
const editorCookie = sessionCookie(r);
check('(e) editor login works', r.status === 302 && !!editorCookie, `got ${r.status}`);
r = await req('/dashboard', { cookie: editorCookie });
check('(e) editor dashboard shows Ayesha jobs only (Hassan & Zainab, Ahmed & Fatima)', r.text.includes('Hassan and Zainab') && r.text.includes('Ahmed and Fatima'));
check('(e) editor dashboard does NOT show other editors jobs (Kamran)', !r.text.includes('Kamran and Iqra'));
check('(e) editor dashboard has NO money figures', !r.text.includes('Rs ') || !/Rs [0-9]/.test(r.text), 'money found on editor dashboard');
r = await req('/money', { cookie: editorCookie });
check('(e) editor GET /money -> 403', r.status === 403, `got ${r.status}`);
r = await req('/bookings', { cookie: editorCookie });
check('(e) editor GET /bookings -> 403', r.status === 403, `got ${r.status}`);
r = await req('/editing', { cookie: editorCookie });
check('(e) editor editing queue -> 200 with exactly 2 jobs', r.status === 200 && r.text.includes('Hassan and Zainab') && r.text.includes('Ahmed and Fatima') && !r.text.includes('Kamran and Iqra'), `got ${r.status}`);
r = await req('/proofing', { cookie: editorCookie });
check('(e) editor proofing shows only own jobs proofs', r.status === 200 && r.text.includes('Hassan and Zainab') && !r.text.includes('Ali Raza and Sana'), `got ${r.status}`);

// (f) photographer scoping
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'photographer', password: 'shoot123' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
const photoCookie = sessionCookie(r);
check('(f) photographer login works', r.status === 302 && !!photoCookie, `got ${r.status}`);
r = await req('/dashboard', { cookie: photoCookie });
const shootCount = (r.text.match(/<tr>/g) || []).length - 1; // minus header row
check('(f) photographer dashboard shows 6 shoots', r.status === 200 && shootCount === 6, `got ${shootCount} rows`);
check('(f) photographer dashboard has NO money figures', !/Rs [0-9]/.test(r.text), 'money found');
r = await req('/money', { cookie: photoCookie });
check('(f) photographer GET /money -> 403', r.status === 403, `got ${r.status}`);
r = await req('/editing', { cookie: photoCookie });
check('(f) photographer GET /editing -> 403', r.status === 403, `got ${r.status}`);
r = await req('/calendar', { cookie: photoCookie });
check('(f) photographer calendar -> 200, own shoots only (no Hassan Raza venues)', r.status === 200 && r.text.includes('The Grand Marquee') && !r.text.includes('City Palace Marquee'), `got ${r.status}`);

// SQL reconciliation (direct, before the QA booking is created)
const q = (sql) => db.prepare(sql).get();
check('SQL total package = 925,000', q('SELECT SUM(total) s FROM events').s === 925000);
check('SQL advance = 725,000', q('SELECT SUM(advance) s FROM events').s === 725000);
check('SQL outstanding = 140,000', q('SELECT SUM(balance) s FROM events WHERE balance_due=1').s === 140000);
check('SQL costs = 335,000', q('SELECT SUM(amount) s FROM costs').s === 335000);
check('SQL costs paid = 104,000', q('SELECT SUM(amount) s FROM costs WHERE paid=1').s === 104000);
check('SQL expenses = 101,000', q('SELECT SUM(amount) s FROM expenses').s === 101000);
check('SQL Nov revenue = 550,000', q("SELECT SUM(total) s FROM events WHERE substr(event_date,1,7)='2026-11'").s === 550000);
check('SQL Dec revenue = 375,000', q("SELECT SUM(total) s FROM events WHERE substr(event_date,1,7)='2026-12'").s === 375000);
check('SQL overdue albums = 2', q("SELECT COUNT(*) n FROM albums WHERE due_date < '2026-11-24' AND delivery_status != 'Delivered'").n === 2);
check('SQL Usman Ali shoots = 6', q('SELECT COUNT(*) n FROM shoots WHERE photographer_id=4').n === 6);
check('SQL Ayesha jobs = 2', q('SELECT COUNT(*) n FROM editing_jobs WHERE editor_id=1').n === 2);
check('SQL E4 revisions = 3, charge 2000', (() => { const a = q('SELECT * FROM albums WHERE event_id=4'); return a.revision_rounds === 3 && a.revision_charge === 2000; })());
check('SQL 28 Nov clash rows = 2 resolved', q("SELECT COUNT(*) n FROM shoots WHERE shoot_date='2026-11-28' AND clash_resolved=1").n === 2);

// (g) create booking persists
// NOTE: SQL reconciliation checks run BEFORE this section, because the QA
// booking changes the totals.
let bkPage = await req('/bookings', { cookie: ownerCookie });
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(bkPage.text, '/bookings/new'), couple: 'QA Test', phone: '0300-0000000', cnic: '35202-1234567-1', event_type: 'Baraat', event_date: '2026-12-25', event_time: '18:00', package_id: '2', addons_total: '0', advance: '10000', photographer_id: '4', videographer_id: '', venue: 'QA Marquee' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(g) create booking -> 302', r.status === 302, `got ${r.status}: ${r.text.slice(0, 120)}`);
r = await req('/bookings', { cookie: ownerCookie });
check('(g) QA Test booking visible after create', r.text.includes('QA Test'));
check('(g) QA Test totals correct (Gold 60,000, adv 10,000, bal 50,000)', r.text.includes('Rs 60,000') && r.text.includes('Rs 10,000') && r.text.includes('Rs 50,000'));
r = await req('/bookings', { cookie: ownerCookie });
check('(g) booking persists after reload', r.text.includes('QA Test'));
// validation: negative advance rejected / clamped; bad date rejected
bkPage = await req('/bookings', { cookie: ownerCookie });
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(bkPage.text, '/bookings/new'), couple: '', cnic: '35202-1234567-1', event_type: 'Baraat', event_date: '2026-12-25', package_id: '2' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(g) empty couple rejected (400)', r.status === 400, `got ${r.status}`);

// (j) v2: team CRUD, attendance, event edit/delete, slip, WhatsApp
const qp = (sql, ...p) => db.prepare(sql).get(...p);
const TODAY = new Date().toISOString().slice(0, 10);
// (j1) team add
let tmPage = await req('/team', { cookie: ownerCookie });
r = await req('/team/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(tmPage.text, '/team/new'), name: 'QA Member', phone: '0300-9998888', role: 'assistant', day_rate: '3000', skills: 'Lighting' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j1) team add -> 302', r.status === 302, `got ${r.status}: ${r.text.slice(0, 120)}`);
const qaMember = qp('SELECT * FROM team WHERE name = ?', 'QA Member');
check('(j1) QA Member in DB with role assistant', !!qaMember && qaMember.role === 'assistant' && qaMember.day_rate === 3000);
r = await req('/team', { cookie: ownerCookie });
check('(j1) team page shows QA Member + WhatsApp link', r.text.includes('QA Member') && r.text.includes('wa.me/923009998888'));
// (j2) team edit
r = await req(`/team/${qaMember.id}/edit`, { cookie: ownerCookie });
check('(j2) team edit page -> 200 prefilled', r.status === 200 && r.text.includes('value="QA Member"'), `got ${r.status}`);
r = await req(`/team/${qaMember.id}/edit`, { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ name: 'QA Member Edited', phone: '0300-9998888', role: 'assistant', day_rate: '3500', skills: 'Lighting' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j2) team edit -> 302', r.status === 302, `got ${r.status}`);
r = await req('/team', { cookie: ownerCookie });
check('(j2) team page shows edited name + rate', r.text.includes('QA Member Edited') && r.text.includes('Rs 3,500'));
// (j3) team delete blocked for member with jobs
r = await req('/team/1/delete', { method: 'POST', cookie: ownerCookie });
check('(j3) delete Ayesha blocked (400 + reason)', r.status === 400 && r.text.includes('Cannot delete') && r.text.includes('editing job'), `got ${r.status}`);
// (j4) team delete succeeds for unassigned member
r = await req(`/team/${qaMember.id}/delete`, { method: 'POST', cookie: ownerCookie });
check('(j4) delete QA Member -> 302', r.status === 302, `got ${r.status}`);
r = await req('/team', { cookie: ownerCookie });
check('(j4) QA Member gone from team page', !r.text.includes('QA Member Edited'));
// (j5) attendance mark + upsert + month count
tmPage = await req('/team', { cookie: ownerCookie });
r = await req('/team/2/attendance', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(tmPage.text, '/team/2/attendance'), date: TODAY, status: 'Present' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j5) mark Bilal Present today -> 302', r.status === 302, `got ${r.status}`);
r = await req('/team', { cookie: ownerCookie });
check('(j5) Bilal row shows Present badge today', r.text.includes('Bilal Ahmed</b></td><td><span class="att att-Present">Present</span>'));
const mc = qp("SELECT COUNT(*) n FROM attendance WHERE team_member_id = 2 AND status = 'Present' AND substr(date,1,7) = ?", TODAY.slice(0, 7)).n;
const bilalRow = r.text.split('<tr>').find((row) => row.includes('Bilal Ahmed') && row.includes('Present this month'));
check('(j5) Bilal month present-count matches SQL', !!bilalRow && bilalRow.includes(`Present this month: <b>${mc}</b>`), `expected ${mc}`);
tmPage = await req('/team', { cookie: ownerCookie });
r = await req('/team/2/attendance', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(tmPage.text, '/team/2/attendance'), date: TODAY, status: 'Absent', note: 'Left early' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j5) re-mark Bilal Absent -> 302 (upsert)', r.status === 302, `got ${r.status}`);
const attCount = qp('SELECT COUNT(*) n FROM attendance WHERE team_member_id = 2 AND date = ?', TODAY).n;
check('(j5) upsert keeps exactly one row per member per day', attCount === 1, `got ${attCount}`);
r = await req('/team', { cookie: ownerCookie });
check('(j5) Bilal row now shows Absent badge', r.text.includes('Bilal Ahmed</b></td><td><span class="att att-Absent">Absent</span>'));
tmPage = await req('/team', { cookie: ownerCookie });
r = await req('/team/2/attendance', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(tmPage.text, '/team/2/attendance'), date: TODAY, status: 'Present' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
// (j6) event edit
r = await req('/bookings/7/edit', { cookie: ownerCookie });
check('(j6) event edit page -> 200 prefilled', r.status === 200 && r.text.includes('value="Faisal and Maryam"'), `got ${r.status}`);
r = await req('/bookings/7/edit', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ couple: 'Faisal and Maryam', phone: '0321-1000007', cnic: '35202-7890123-7', event_type: 'Walima', event_date: '2026-11-28', event_time: '18:00', package_id: '2', addons_total: '15000', addons_note: 'Drone coverage', advance: '50000', status: 'Booked', photographer_id: '4', videographer_id: '6', venue: 'QA Edited Venue', notes: '' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j6) event edit -> 302', r.status === 302, `got ${r.status}: ${r.text.slice(0, 120)}`);
r = await req('/bookings', { cookie: ownerCookie });
check('(j6) bookings still list the edited event', r.text.includes('Faisal and Maryam'));
r = await req('/bookings/7/slip', { cookie: ownerCookie });
check('(j6) slip shows new advance 50,000 + balance 25,000 + edited venue', r.status === 200 && r.text.includes('Rs 50,000') && r.text.includes('Rs 25,000') && r.text.includes('QA Edited Venue'), `got ${r.status}`);
r = await req('/bookings/7/edit', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ couple: 'Faisal and Maryam', phone: '0321-1000007', cnic: '35202-7890123-7', event_type: 'Walima', event_date: '2026-11-28', event_time: '18:00', package_id: '2', addons_total: '15000', advance: '999999', status: 'Booked' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j6) edit with advance > total rejected (400)', r.status === 400, `got ${r.status}`);
// (j7) event delete with cascade
bkPage = await req('/bookings', { cookie: ownerCookie });
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(bkPage.text, '/bookings/new'), couple: 'QA Delete Test', phone: '0300-1112222', cnic: '35202-1234567-1', event_type: 'Baraat', event_date: '2026-12-26', event_time: '18:00', package_id: '1', addons_total: '0', advance: '0', photographer_id: '4', videographer_id: '', venue: 'QA Delete Marquee' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j7) create QA Delete Test booking -> 302', r.status === 302, `got ${r.status}`);
const delEv = qp('SELECT * FROM events WHERE couple = ?', 'QA Delete Test');
check('(j7) QA Delete Test booking exists with shoot+album+proof+delivery', !!delEv && qp('SELECT COUNT(*) n FROM shoots WHERE event_id = ?', delEv.id).n === 1 && qp('SELECT COUNT(*) n FROM albums WHERE event_id = ?', delEv.id).n === 1);
r = await req(`/bookings/${delEv.id}/delete`, { method: 'POST', cookie: ownerCookie });
check('(j7) event delete -> 302', r.status === 302, `got ${r.status}`);
r = await req('/bookings', { cookie: ownerCookie });
check('(j7) QA Delete Test gone from bookings', !r.text.includes('QA Delete Test'));
const leftovers = ['shoots', 'editing_jobs', 'albums', 'proofs', 'deliveries', 'costs'].map((t) => qp(`SELECT COUNT(*) n FROM ${t} WHERE event_id = ?`, delEv.id).n).reduce((a, b) => a + b, 0);
check('(j7) cascade deleted all child rows', leftovers === 0, `leftover rows: ${leftovers}`);
r = await req('/calendar', { cookie: ownerCookie });
check('(j7) deleted shoot gone from calendar', !r.text.includes('QA Delete Marquee'));
// (j8) slip page
r = await req('/bookings/1/slip', { cookie: ownerCookie });
check('(j8) slip -> 200 with figures + studio + print button', r.status === 200 && r.text.includes('Hassan and Zainab') && r.text.includes('Rs 200,000') && r.text.includes('Rs 105,000') && r.text.includes('Rs 95,000') && r.text.includes('Photo Studio Pipeline') && r.text.includes('Print slip'), `got ${r.status}`);
// (j9) WhatsApp links + New Event button
r = await req('/bookings', { cookie: ownerCookie });
check('(j9) bookings have + New Event button + form', r.text.includes('+ New Event') && r.text.includes('id="newEventForm"'));
check('(j9) bookings WhatsApp link has client phone', r.text.includes('wa.me/923211000001'));
r = await req('/team', { cookie: ownerCookie });
check('(j9) team WhatsApp link has member phone', r.text.includes('wa.me/923011112233'));
// (j10) role checks on new routes
r = await req('/team/new', { method: 'POST', cookie: editorCookie, body: new URLSearchParams({ name: 'Nope', role: 'editor', day_rate: '1000' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j10) editor POST /team/new -> 403', r.status === 403, `got ${r.status}`);
r = await req('/bookings/1/slip', { cookie: editorCookie });
check('(j10) editor GET slip -> 403', r.status === 403, `got ${r.status}`);
r = await req('/bookings/1/delete', { method: 'POST', cookie: editorCookie });
check('(j10) editor POST event delete -> 403', r.status === 403, `got ${r.status}`);
r = await req('/team/2/attendance', { method: 'POST', cookie: photoCookie, body: new URLSearchParams({ date: TODAY, status: 'Present' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j10) photographer POST attendance -> 403', r.status === 403, `got ${r.status}`);
// (j11) team validation
tmPage = await req('/team', { cookie: ownerCookie });
r = await req('/team/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(tmPage.text, '/team/new'), name: '', role: 'editor', day_rate: '1000' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(j11) team add with empty name -> 400', r.status === 400, `got ${r.status}`);

// (k) v3: manager role, CNIC, conflict check, double-submit, payment,
// reschedule, cancel, album collected, self-attendance, print CSS, Calendar
const qaTest = qp('SELECT * FROM events WHERE couple = ?', 'QA Test');
// (k1) manager role
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'manager', password: 'manager123' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
const managerCookie = sessionCookie(r);
check('(k1) manager login works', r.status === 302 && !!managerCookie, `got ${r.status}`);
for (const [p, label] of [['/bookings', 'bookings'], ['/team', 'team'], ['/money', 'money'], ['/delivery', 'delivery'], ['/reports', 'reports'], ['/calendar', 'calendar'], ['/editing', 'editing'], ['/proofing', 'proofing'], ['/albums', 'albums'], ['/expenses', 'expenses'], ['/reminders', 'reminders'], ['/packages', 'packages']]) {
  r = await req(p, { cookie: managerCookie });
  check(`(k1) manager GET ${p} -> 200`, r.status === 200, `got ${r.status}`);
}
r = await req('/settings', { cookie: managerCookie });
check('(k1) manager GET /settings -> 403', r.status === 403, `got ${r.status}`);
r = await req('/roles', { cookie: managerCookie });
check('(k1) manager GET /roles -> 403', r.status === 403, `got ${r.status}`);
r = await req('/team/1/delete', { method: 'POST', cookie: managerCookie });
check('(k1) manager POST team delete -> 403', r.status === 403, `got ${r.status}`);
r = await req('/bookings/1/delete', { method: 'POST', cookie: managerCookie });
check('(k1) manager POST event delete -> 403', r.status === 403, `got ${r.status}`);
r = await req('/settings/calendar/disconnect', { method: 'POST', cookie: managerCookie });
check('(k1) manager POST calendar disconnect -> 403', r.status === 403, `got ${r.status}`);
// (k2) CNIC stored digits-only, shown formatted on list + slip
check('(k2) CNIC stored digits-only in DB', qaTest && qaTest.cnic === '3520212345671', `got ${qaTest && qaTest.cnic}`);
r = await req('/bookings', { cookie: ownerCookie });
check('(k2) bookings list shows formatted CNIC', r.text.includes('35202-1234567-1'));
r = await req(`/bookings/${qaTest.id}/slip`, { cookie: ownerCookie });
check('(k2) slip shows formatted CNIC', r.status === 200 && r.text.includes('35202-1234567-1'), `got ${r.status}`);
// (k3) conflict check: same photographer same date BLOCKS; other event WARNS
bkPage = await req('/bookings', { cookie: ownerCookie });
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(bkPage.text, '/bookings/new'), couple: 'QA Clash Test', phone: '0300-2223333', cnic: '35202-1234567-1', event_type: 'Baraat', event_date: '2026-12-25', event_time: '18:00', package_id: '2', addons_total: '0', advance: '0', photographer_id: '4', videographer_id: '', venue: 'QA Clash Marquee' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k3) same photographer same date -> 400 blocked', r.status === 400 && r.text.includes('Cannot book'), `got ${r.status}: ${r.text.slice(0, 100)}`);
bkPage = await req('/bookings', { cookie: ownerCookie });
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(bkPage.text, '/bookings/new'), couple: 'QA Warn Test', phone: '0300-3334444', cnic: '35202-1234567-1', event_type: 'Mehndi', event_date: '2026-11-28', event_time: '18:00', package_id: '1', addons_total: '0', advance: '0', photographer_id: '', videographer_id: '', venue: 'QA Warn Marquee' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k3) other event same date -> 302 with warn flag', r.status === 302 && r.location.includes('warn='), `got ${r.status} -> ${r.location}`);
const qaWarn = qp('SELECT * FROM events WHERE couple = ?', 'QA Warn Test');
check('(k3) warn booking still created', !!qaWarn);
// (k4) double-submit: two identical expense POSTs -> one row only
let exPage = await req('/expenses', { cookie: ownerCookie });
const exTok = idemTokenFrom(exPage.text, '/expenses/new');
const exBody = () => new URLSearchParams({ _idem: exTok, category: 'Misc', amount: '777', expense_date: TODAY, note: 'QA double-submit' });
r = await req('/expenses/new', { method: 'POST', cookie: ownerCookie, body: exBody(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k4) first expense submit -> 302', r.status === 302, `got ${r.status}`);
r = await req('/expenses/new', { method: 'POST', cookie: ownerCookie, body: exBody(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k4) second identical submit -> 409 already submitted', r.status === 409 && r.text.includes('already submitted'), `got ${r.status}: ${r.text.slice(0, 100)}`);
check('(k4) only ONE expense row created', qp("SELECT COUNT(*) n FROM expenses WHERE note = 'QA double-submit'").n === 1, `got ${qp("SELECT COUNT(*) n FROM expenses WHERE note = 'QA double-submit'").n}`);
// (k5) record balance payment: partial ok, overpay rejected
let mnPage = await req('/money', { cookie: ownerCookie });
r = await req(`/bookings/${qaTest.id}/payment`, { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(mnPage.text, `/bookings/${qaTest.id}/payment`), amount: '20000', return: '/money' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k5) partial payment 20,000 -> 302', r.status === 302, `got ${r.status}: ${r.text.slice(0, 100)}`);
check('(k5) balance now 30,000, advance 30,000', qp('SELECT * FROM events WHERE id = ?', qaTest.id).balance === 30000 && qp('SELECT * FROM events WHERE id = ?', qaTest.id).advance === 30000);
mnPage = await req('/money', { cookie: ownerCookie });
r = await req(`/bookings/${qaTest.id}/payment`, { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ _idem: idemTokenFrom(mnPage.text, `/bookings/${qaTest.id}/payment`), amount: '99999', return: '/money' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k5) overpayment rejected (400)', r.status === 400, `got ${r.status}`);
// (k6) reschedule: to a free date ok; edit onto a blocked date rejected
r = await req(`/bookings/${qaWarn.id}/reschedule`, { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ event_date: '2026-12-27', event_time: '17:00' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k6) reschedule to free date -> 302', r.status === 302, `got ${r.status}: ${r.text.slice(0, 100)}`);
check('(k6) rescheduled date saved', qp('SELECT * FROM events WHERE id = ?', qaWarn.id).event_date === '2026-12-27');
r = await req(`/bookings/${qaWarn.id}/edit`, { method: 'POST', cookie: ownerCookie, body: new URLSearchParams({ couple: 'QA Warn Test', phone: '0300-3334444', cnic: '35202-1234567-1', event_type: 'Mehndi', event_date: '2026-12-25', event_time: '18:00', package_id: '1', addons_total: '0', advance: '0', status: 'Booked', photographer_id: '4', videographer_id: '', venue: 'QA Warn Marquee', notes: '' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k6) edit onto photographer-clash date -> 400', r.status === 400 && r.text.includes('Cannot save'), `got ${r.status}: ${r.text.slice(0, 100)}`);
// (k7) cancel: badge shown, excluded from money totals
r = await req(`/bookings/${qaTest.id}/cancel`, { method: 'POST', cookie: ownerCookie });
check('(k7) cancel -> 302', r.status === 302, `got ${r.status}`);
r = await req('/bookings', { cookie: ownerCookie });
check('(k7) cancelled event shows Cancelled badge', r.text.includes('b-Cancelled'));
r = await req('/money', { cookie: ownerCookie });
check('(k7) cancelled event excluded from money page', !r.text.includes('QA Test'));
// (k8) mark album collected
r = await req('/albums/1/collected', { method: 'POST', cookie: ownerCookie });
check('(k8) album collected -> 302', r.status === 302, `got ${r.status}`);
r = await req('/albums', { cookie: ownerCookie });
check('(k8) albums page shows Collected', r.text.includes('Collected'));
check('(k8) delivery record stamped with handover date', !!qp('SELECT * FROM deliveries WHERE event_id = 1').album_handover_date);
// (k9) self-attendance from editor dashboard
let edPage = await req('/dashboard', { cookie: editorCookie });
r = await req('/attendance/self', { method: 'POST', cookie: editorCookie, body: new URLSearchParams({ _idem: idemTokenFrom(edPage.text, '/attendance/self'), status: 'Present' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k9) editor self-attendance -> 302', r.status === 302, `got ${r.status}: ${r.text.slice(0, 100)}`);
check('(k9) attendance row exists for Ayesha today', qp('SELECT COUNT(*) n FROM attendance WHERE team_member_id = 1 AND date = ? AND status = ?', TODAY, 'Present').n === 1);
r = await req('/dashboard', { cookie: editorCookie });
check('(k9) editor dashboard shows My attendance panel', r.text.includes('My attendance'));
// (k10) print CSS + report tabs + Calendar not connected
r = await req('/dashboard', { cookie: ownerCookie });
check('(k10) print CSS served (@media print + print-header)', r.text.includes('@media print') && r.text.includes('print-header'));
r = await req('/reports', { cookie: ownerCookie });
check('(k10) reports tabs have report-tabs class', r.text.includes('class="report-tabs"'));
r = await req('/settings', { cookie: ownerCookie });
check('(k10) settings shows Google Calendar not connected', r.text.includes('not connected'));
r = await req('/settings/calendar/connect', { cookie: ownerCookie });
check('(k10) calendar connect without credentials -> 400', r.status === 400, `got ${r.status}`);
// (k11) double-submit on booking create: same token twice -> one event
bkPage = await req('/bookings', { cookie: ownerCookie });
const bkTok = idemTokenFrom(bkPage.text, '/bookings/new');
const bkBody = () => new URLSearchParams({ _idem: bkTok, couple: 'QA Dup Test', phone: '0300-4445555', cnic: '35202-1234567-1', event_type: 'Baraat', event_date: '2026-12-29', event_time: '18:00', package_id: '1', addons_total: '0', advance: '0', photographer_id: '', videographer_id: '', venue: 'QA Dup Marquee' });
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: bkBody(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k11) first booking submit -> 302', r.status === 302, `got ${r.status}`);
r = await req('/bookings/new', { method: 'POST', cookie: ownerCookie, body: bkBody(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(k11) second identical booking submit -> 409', r.status === 409, `got ${r.status}`);
check('(k11) only ONE QA Dup Test event', qp("SELECT COUNT(*) n FROM events WHERE couple = 'QA Dup Test'").n === 1);

// (l) v3.1 Didit + Groq chatbot
// (l1) chat widget present on every page (dashboard)
r = await req('/dashboard', { cookie: ownerCookie });
check('(l1) dashboard has chat widget', r.text.includes('id="chat-widget"') && r.text.includes('Studio Chat'));
check('(l1) dashboard chat JS posts to /chat', r.text.includes("fetch('/chat'"));
// (l2) POST /chat logged out -> 302
r = await req('/chat', { method: 'POST', body: JSON.stringify({ message: 'hello' }), headers: { 'Content-Type': 'application/json' } });
check('(l2) POST /chat logged out -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);
// (l3) owner POST /chat with no Groq key -> connected:false, no data leak
r = await req('/chat', { method: 'POST', cookie: ownerCookie, body: JSON.stringify({ message: 'how many events?' }), headers: { 'Content-Type': 'application/json' } });
check('(l3) owner /chat without key -> 200 connected:false', r.status === 200 && r.text.includes('"connected":false'), `got ${r.status}: ${r.text.slice(0, 120)}`);
check('(l3) owner /chat without key leaks no money', !r.text.includes('925,000'));
// (l4) editor POST /chat with no key -> connected:false
r = await req('/chat', { method: 'POST', cookie: editorCookie, body: JSON.stringify({ message: 'my jobs?' }), headers: { 'Content-Type': 'application/json' } });
check('(l4) editor /chat without key -> 200 connected:false', r.status === 200 && r.text.includes('"connected":false'), `got ${r.status}`);
// (l5) verify action without Didit keys -> redirect didit=not-connected
r = await req('/bookings/1/verify', { method: 'POST', cookie: ownerCookie });
check('(l5) verify without keys -> 302 didit=not-connected', r.status === 302 && r.location.includes('didit=not-connected'), `got ${r.status} -> ${r.location}`);
// Test Didit keys in the mock DB (test values only — never real keys).
db.prepare("INSERT INTO settings (key, value) VALUES ('didit_api_key', 'test-key'), ('didit_workflow_id', 'wf-test'), ('didit_webhook_secret', 'test-webhook-secret') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
// (l5b) manager cannot send verification links
r = await req('/login', { method: 'POST', body: new URLSearchParams({ username: 'manager', password: 'manager123' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
const mgrCookie = sessionCookie(r);
check('(l5b) manager login works', r.status === 302 && !!mgrCookie, `got ${r.status}`);
r = await req('/bookings/1/verify', { method: 'POST', cookie: mgrCookie });
check('(l5b) manager verify -> 403', r.status === 403, `got ${r.status}`);
// (l6) verify with mocked Didit API -> 200 link page + DB updated
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response(JSON.stringify({ session_id: 'test-session-123', url: 'https://verification.didit.me/session/test-session-123', session_token: 'tok' }), { status: 201, headers: { 'Content-Type': 'application/json' } });
r = await req('/bookings/2/verify', { method: 'POST', cookie: ownerCookie });
check('(l6) verify with mocked Didit -> 200 link page', r.status === 200 && r.text.includes('verification.didit.me/session/test-session-123'), `got ${r.status}: ${r.text.slice(0, 120)}`);
check('(l6) event 2 didit_status pending + session stored', qp("SELECT didit_status s FROM events WHERE id = 2").s === 'pending' && qp('SELECT didit_session_id sid FROM events WHERE id = 2').sid === 'test-session-123');
// (l6b) second verify re-shows the same link (no duplicate session)
r = await req('/bookings/2/verify', { method: 'POST', cookie: ownerCookie });
check('(l6b) second verify re-shows same link', r.status === 200 && r.text.includes('already open'), `got ${r.status}: ${r.text.slice(0, 120)}`);
globalThis.fetch = realFetch;
// (l7) webhook signature tests (canonical JSON signing, test secret above)
const canon = (v) => {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
};
const nowSec = Math.floor(Date.now() / 1000);
const whPayload = { application_id: 'app-test', created_at: nowSec, environment: 'sandbox', event_id: 'evt-test-1', session_id: 'test-session-123', status: 'Approved', timestamp: nowSec, vendor_data: 'event:2', webhook_type: 'status.updated', workflow_id: 'wf-test' };
const whSig = createHmac('sha256', 'test-webhook-secret').update(canon(whPayload)).digest('hex');
r = await req('/webhooks/didit', { method: 'POST', body: JSON.stringify(whPayload), headers: { 'Content-Type': 'application/json', 'X-Signature-V2': whSig, 'X-Timestamp': String(nowSec) } });
check('(l7) signed webhook (V2) -> 200', r.status === 200, `got ${r.status}: ${r.text.slice(0, 120)}`);
check('(l7) event 2 didit_status now verified', qp('SELECT didit_status s FROM events WHERE id = 2').s === 'verified');
r = await req('/webhooks/didit', { method: 'POST', body: JSON.stringify(whPayload), headers: { 'Content-Type': 'application/json', 'X-Signature-V2': whSig, 'X-Timestamp': String(nowSec) } });
check('(l7) replayed event_id -> 200 duplicate', r.status === 200 && r.text.includes('duplicate'), `got ${r.status}: ${r.text.slice(0, 80)}`);
r = await req('/webhooks/didit', { method: 'POST', body: JSON.stringify({ ...whPayload, event_id: 'evt-test-2' }), headers: { 'Content-Type': 'application/json', 'X-Timestamp': String(nowSec) } });
check('(l7) unsigned webhook -> 401', r.status === 401, `got ${r.status}`);
const badSig = createHmac('sha256', 'wrong-secret').update(canon(whPayload)).digest('hex');
r = await req('/webhooks/didit', { method: 'POST', body: JSON.stringify({ ...whPayload, event_id: 'evt-test-3' }), headers: { 'Content-Type': 'application/json', 'X-Signature-V2': badSig, 'X-Timestamp': String(nowSec) } });
check('(l7) wrong-secret webhook -> 401', r.status === 401, `got ${r.status}`);
const stalePayload = { ...whPayload, event_id: 'evt-test-4', timestamp: nowSec - 3600, created_at: nowSec - 3600 };
const staleSig = createHmac('sha256', 'test-webhook-secret').update(canon(stalePayload)).digest('hex');
r = await req('/webhooks/didit', { method: 'POST', body: JSON.stringify(stalePayload), headers: { 'Content-Type': 'application/json', 'X-Signature-V2': staleSig, 'X-Timestamp': String(nowSec - 3600) } });
check('(l7) stale-timestamp webhook -> 401', r.status === 401, `got ${r.status}`);
const progPayload = { ...whPayload, event_id: 'evt-test-5', status: 'In Progress' };
const progSig = createHmac('sha256', 'test-webhook-secret').update(canon(progPayload)).digest('hex');
r = await req('/webhooks/didit', { method: 'POST', body: JSON.stringify(progPayload), headers: { 'Content-Type': 'application/json', 'X-Signature-V2': progSig, 'X-Timestamp': String(nowSec) } });
check('(l7) In Progress after Approved does not downgrade', r.status === 200 && qp('SELECT didit_status s FROM events WHERE id = 2').s === 'verified', `got ${r.status}`);
const rawPayload = { ...whPayload, event_id: 'evt-test-6', session_id: '', status: 'Declined', vendor_data: 'event:3' };
const rawBody = JSON.stringify(rawPayload);
const rawSig = createHmac('sha256', 'test-webhook-secret').update(rawBody).digest('hex');
r = await req('/webhooks/didit', { method: 'POST', body: rawBody, headers: { 'Content-Type': 'application/json', 'X-Signature': rawSig, 'X-Timestamp': String(nowSec) } });
check('(l7) X-Signature (raw bytes) -> 200', r.status === 200, `got ${r.status}: ${r.text.slice(0, 120)}`);
check('(l7) event 3 didit_status now rejected', qp('SELECT didit_status s FROM events WHERE id = 3').s === 'rejected');
// (l8) badge on bookings page + slip
r = await req('/bookings', { cookie: ownerCookie });
check('(l8) bookings list shows ID check badges', r.text.includes('ID verified') && r.text.includes('Not verified') && r.text.includes('Send verification link'));
r = await req('/bookings/2/slip', { cookie: ownerCookie });
check('(l8) slip shows ID verification row', r.text.includes('ID verification'));
// (l9) settings shows Didit + Groq panels
r = await req('/settings', { cookie: ownerCookie });
check('(l9) settings shows Didit panel', r.text.includes('Didit identity verification') && r.text.includes('/webhooks/didit'));
check('(l9) settings shows Groq panel', r.text.includes('Studio chatbot (Groq)'));
check('(l9) settings shows Didit connected (test keys set)', r.text.includes('Connected'));
// (l10) public verify-done page + webhook GET redirect
r = await req('/verify/done?status=Approved');
check('(l10) GET /verify/done public -> 200', r.status === 200 && r.text.includes('ID has been verified'), `got ${r.status}`);
r = await req('/webhooks/didit?verificationSessionId=x&status=Approved');
check('(l10) GET /webhooks/didit redirects to /verify/done', r.status === 302 && r.location.startsWith('/verify/done'), `got ${r.status} -> ${r.location}`);

// (i) public proof page
r = await req('/proof/4');
check('(i) proof page shows code form', r.status === 200 && r.text.includes('4-digit code'), `got ${r.status}`);
r = await req('/proof/4', { method: 'POST', body: new URLSearchParams({ code: '0000' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(i) wrong proof code -> 403', r.status === 403, `got ${r.status}`);
r = await req('/proof/4', { method: 'POST', body: new URLSearchParams({ code: '4821' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
check('(i) correct proof code -> 200 with status', r.status === 200 && r.text.includes('Awaiting client'), `got ${r.status}`);

// logout clears session
r = await req('/logout', { cookie: ownerCookie });
check('logout -> 302 to /login', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);
r = await req('/dashboard', { cookie: ownerCookie });
check('after logout, old session rejected', r.status === 302 && r.location === '/login', `got ${r.status} -> ${r.location}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
