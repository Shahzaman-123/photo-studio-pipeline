// Photo Studio Pipeline — Cloudflare Workers (Hono + D1), real server-side app.
// Auth: POST login, httpOnly session cookie, server-side session + role checks
// on EVERY route. Demo logins: owner/studio123, manager/manager123,
// editor/edit123, photographer/shoot123. Passwords are SHA-256 hashed in D1;
// a password is NEVER placed in a URL or query string.

import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { SCHEMA, SEED } from './seed.js';

const app = new Hono();
const SESSION_COOKIE = 'session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ---------- helpers ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function money(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-PK');
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}
// Normalise a Pakistani phone number for wa.me: 0301-1112233 -> 923011112233.
// Returns null when there is no usable number (button is hidden then).
function waNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('92') && digits.length >= 12) return digits;
  if (digits.startsWith('0')) return '92' + digits.slice(1);
  return digits;
}
function waLink(phone, text) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}
function waBtn(phone, text, label) {
  const link = waLink(phone, text);
  return link ? `<a class="btn-small wa" href="${link}" target="_blank" rel="noopener">${esc(label)}</a>` : '';
}
async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MODULES = [
  { slug: 'dashboard', label: 'Dashboard', path: '/dashboard', roles: ['owner', 'manager', 'editor', 'photographer'] },
  { slug: 'bookings', label: 'Bookings', path: '/bookings', roles: ['owner', 'manager'] },
  { slug: 'packages', label: 'Packages & Pricing', path: '/packages', roles: ['owner', 'manager'] },
  { slug: 'team', label: 'Team', path: '/team', roles: ['owner', 'manager'] },
  { slug: 'calendar', label: 'Shoot Calendar', path: '/calendar', roles: ['owner', 'manager', 'photographer'] },
  { slug: 'editing', label: 'Editing Queue', path: '/editing', roles: ['owner', 'manager', 'editor'] },
  { slug: 'albums', label: 'Album Pipeline', path: '/albums', roles: ['owner', 'manager'] },
  { slug: 'proofing', label: 'Client Proofing', path: '/proofing', roles: ['owner', 'manager', 'editor'] },
  { slug: 'delivery', label: 'Delivery', path: '/delivery', roles: ['owner', 'manager'] },
  { slug: 'money', label: 'Money & P&L', path: '/money', roles: ['owner', 'manager'] },
  { slug: 'expenses', label: 'Expenses', path: '/expenses', roles: ['owner', 'manager'] },
  { slug: 'reminders', label: 'Reminders', path: '/reminders', roles: ['owner', 'manager'] },
  { slug: 'reports', label: 'Reports & Exports', path: '/reports', roles: ['owner', 'manager'] },
  { slug: 'settings', label: 'Settings', path: '/settings', roles: ['owner'] },
  { slug: 'roles', label: 'Roles', path: '/roles', roles: ['owner'] },
];

function layout(user, active, title, body) {
  const links = MODULES.filter((m) => m.roles.includes(user.role))
    .map((m) => `<a href="${m.path}" class="${m.slug === active ? 'active' : ''}">${m.label}</a>`)
    .join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - Photo Studio Pipeline</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,system-ui,-apple-system,Arial,sans-serif;background:#14161a;color:#e8e6e3}
a{color:#f5a623}.wrap{display:flex;min-height:100vh}
.sidebar{width:230px;background:#1d2024;border-right:1px solid #333;padding:18px 12px;flex-shrink:0}
.sidebar h1{font-size:17px;color:#f5a623;margin:4px 8px 4px}.sidebar .sub{font-size:11px;color:#9a958c;margin:0 8px 16px}
.sidebar a{display:block;padding:9px 10px;border-radius:6px;color:#d8d4cd;text-decoration:none;font-size:14px;margin:1px 0}
.sidebar a:hover{background:#2a2e33}.sidebar a.active{background:#f5a623;color:#1d2024;font-weight:600}
.sidebar .who{margin-top:18px;padding:10px 8px;border-top:1px solid #333;font-size:12px;color:#9a958c}
.sidebar .who b{color:#e8e6e3}
.main{flex:1;padding:22px 26px;min-width:0}
h2{margin:0 0 14px;font-size:21px;color:#fff}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px}
.card{background:#23262b;border:1px solid #333;border-radius:10px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.card .k{font-size:12px;color:#9a958c;text-transform:uppercase;letter-spacing:.5px}
.card .v{font-size:22px;font-weight:700;color:#fff;margin-top:4px}
.card .v.amber{color:#f5a623}.card .v.red{color:#e5484d}
table{width:100%;border-collapse:collapse;background:#1d2024;border-radius:8px;overflow:hidden;font-size:14px}
th{text-align:left;padding:10px 12px;background:#26292e;color:#f5a623;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
td{padding:9px 12px;border-top:1px solid #2e3238;vertical-align:top}
tr:hover td{background:#22252a}
.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600}
.b-Booked{background:#2b4a6f;color:#bcd6f7}.b-Shot{background:#4a3a1e;color:#f5d48a}
.b-Editing{background:#4a2e6f;color:#d9c2f7}.b-Proofing{background:#1e4a4a;color:#a8e6e6}
.b-Delivered{background:#1e4a2e;color:#a8e6b8}.b-Settled{background:#2e4a1e;color:#c2e6a8}
.b-Enquiry{background:#3a3a3a;color:#ccc}
.b-Cancelled{background:#3a3a3a;color:#ccc;text-decoration:line-through}
.red{color:#e5484d;font-weight:600}.green{color:#46a758;font-weight:600}
input,select,textarea{background:#14161a;border:1px solid #444;color:#e8e6e3;border-radius:6px;padding:8px 10px;font-size:14px}
button{background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
button:hover{background:#ffb63d}
.search{margin-bottom:12px;width:280px;max-width:100%}
.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:14px}
.form-grid label{display:block;font-size:12px;color:#9a958c;margin-bottom:4px}
.form-grid input,.form-grid select{width:100%}
.panel{background:#1d2024;border:1px solid #333;border-radius:10px;padding:18px;margin-bottom:18px;box-shadow:0 2px 8px rgba(0,0,0,.2)}
.empty{padding:22px;text-align:center;color:#9a958c;font-size:14px}
.status-select{border:1px solid #f5a623;background:#2a2417;font-weight:600;cursor:pointer}
.print-header{display:none}
.panel h3{margin:0 0 10px;font-size:15px;color:#f5a623}
.bar{height:10px;background:#333;border-radius:5px;overflow:hidden}
.bar > div{height:100%;background:#f5a623}
footer{margin-top:28px;padding-top:12px;border-top:1px solid #333;color:#8a8580;font-size:12px}
.alert{background:#3a2a12;border:1px solid #f5a623;border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:14px}
.btn-small{display:inline-block;background:#2a2e33;color:#e8e6e3;border:1px solid #444;border-radius:6px;padding:4px 10px;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;margin:1px 2px;white-space:nowrap}
.btn-small:hover{background:#33373d;color:#fff}
.btn-small.wa{background:#1e4a2e;border-color:#2e6b43;color:#a8e6b8}
.btn-small.wa:hover{background:#27603a;color:#d8f5de}
.btn-small.danger{background:#4a1e1e;border-color:#7a2e2e;color:#ffb3b3}
.btn-small.danger:hover{background:#5c2626;color:#ffd7d7}
.btn-small.amber{background:#f5a623;border-color:#f5a623;color:#1d2024}
.btn-small.amber:hover{background:#ffb63d}
.inline-form{display:inline}
.att{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600}
.att-Present{background:#1e4a2e;color:#a8e6b8}.att-Absent{background:#4a1e1e;color:#ffb3b3}.att-Leave{background:#4a3a1e;color:#f5d48a}
.topbar{display:none}.overlay{display:none}
#chat-widget{position:fixed;right:16px;bottom:16px;z-index:200}
#chat-widget .chat-btn{background:#f5a623;color:#1d2024;border:0;border-radius:24px;padding:11px 18px;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.45)}
#chat-widget .chat-panel{display:none;position:fixed;right:16px;bottom:76px;width:340px;max-width:calc(100vw - 32px);height:420px;max-height:70vh;background:#1d2024;border:1px solid #444;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.6);flex-direction:column;overflow:hidden}
#chat-widget.open .chat-panel{display:flex}
#chat-widget .chat-head{background:#26292e;padding:12px 14px;font-weight:700;color:#f5a623;font-size:14px;display:flex;justify-content:space-between;align-items:center}
#chat-widget .chat-head button{background:none;border:0;color:#9a958c;font-size:18px;cursor:pointer;padding:0 4px}
#chat-widget .chat-log{flex:1;overflow-y:auto;padding:12px;font-size:14px;line-height:1.5}
#chat-widget .chat-log .msg{margin-bottom:10px;padding:8px 10px;border-radius:8px;white-space:pre-wrap}
#chat-widget .chat-log .msg.me{background:#2a2e33;margin-left:32px}
#chat-widget .chat-log .msg.bot{background:#26292e;border:1px solid #333}
#chat-widget .chat-log .msg.sys{color:#9a958c;font-size:13px}
#chat-widget .chat-form{display:flex;gap:8px;padding:10px;border-top:1px solid #333}
#chat-widget .chat-form input{flex:1}
#chat-widget .chat-form button{padding:8px 14px}
@media print{
  body{background:#fff;color:#111}
  .topbar,.sidebar,.overlay,footer,.search,button,a,.report-tabs,.no-print,.menu-btn,#chat-widget{display:none!important}
  .wrap{display:block}.main{padding:0}
  .panel,.card{border:1px solid #ccc;box-shadow:none;color:#111}
  .card .v{color:#111}
  .print-header{display:block;font-size:14px;margin-bottom:12px;color:#111}
  table{font-size:12px}
}
@media(max-width:760px){.topbar{display:flex;align-items:center;gap:10px;background:#1d2024;border-bottom:1px solid #333;padding:10px 14px;position:sticky;top:0;z-index:50}.topbar .menu-btn{background:none;border:0;color:#f5a623;font-size:24px;cursor:pointer;padding:2px 8px;line-height:1}.topbar .brand{font-size:16px;font-weight:700;color:#f5a623}.sidebar{position:fixed;top:0;left:0;height:100vh;height:100dvh;z-index:100;transform:translateX(-105%);transition:transform .25s ease;overflow-y:auto;width:260px;box-shadow:4px 0 24px rgba(0,0,0,.55)}.sidebar.open{transform:translateX(0)}.overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:90}.main{padding:16px}table{display:block;overflow-x:auto;white-space:nowrap}.cards{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}
</style></head><body>
<div class="print-header"><b>Photo Studio Pipeline</b> · Studio report · <span class="print-date"></span></div>
<div class="topbar"><button class="menu-btn" aria-label="Menu" onclick="document.querySelector('.sidebar').classList.toggle('open');document.querySelector('.overlay').classList.toggle('show')">☰</button><span class="brand">Photo Studio Pipeline</span></div>
<div class="overlay" onclick="document.querySelector('.sidebar').classList.remove('open');this.classList.remove('show')"></div>
<div class="wrap">
<nav class="sidebar"><h1>Photo Studio Pipeline</h1><p class="sub">Studio OS</p>${links}
<div class="who">Signed in as<br><b>${esc(user.display_name)}</b> (${esc(user.role)})<br>
<a href="/logout" style="margin-top:8px;color:#f5a623">Log out</a></div></nav>
<main class="main"><h2>${esc(title)}</h2>${body}
<footer>Yaadein waqt par, har dafa.</footer></main></div>
<div id="chat-widget">
  <div class="chat-panel"><div class="chat-head"><span>Studio Chat</span><button type="button" onclick="document.getElementById('chat-widget').classList.remove('open')">×</button></div>
  <div class="chat-log" id="chat-log"><div class="msg sys">Ask about bookings, packages, team or money — I answer from the studio's live data.</div></div>
  <div class="chat-form"><input id="chat-input" placeholder="Ask something…" maxlength="1000"><button type="button" id="chat-send">Send</button></div></div>
  <button type="button" class="chat-btn" onclick="document.getElementById('chat-widget').classList.toggle('open')">Studio Chat</button>
</div>
<script>
// Double-submit protection (client side): disable the submit button on every
// form as soon as it is submitted and show "Saving...". The server also
// enforces a single-use token per form (idempotency_keys), so even a fast
// double-click can never create a duplicate row.
document.querySelectorAll('form').forEach(function(f){
  f.addEventListener('submit',function(){
    f.querySelectorAll('button[type="submit"],input[type="submit"]').forEach(function(b){
      b.disabled=true; if(b.tagName==='BUTTON') b.textContent='Saving...';
    });
  });
});
document.querySelectorAll('.print-date').forEach(function(el){el.textContent=new Date().toLocaleDateString('en-GB');});
document.querySelectorAll('.sidebar a').forEach(function(a){a.addEventListener('click',function(){document.querySelector('.sidebar').classList.remove('open');var o=document.querySelector('.overlay');if(o)o.classList.remove('show');});});
document.querySelectorAll('input[data-search]').forEach(function(inp){
  inp.addEventListener('input',function(){
    var q=inp.value.toLowerCase();
    document.querySelectorAll(inp.getAttribute('data-search')+' tbody tr').forEach(function(r){
      r.style.display=r.textContent.toLowerCase().includes(q)?'':'none';
    });
  });
});
// Studio chatbot (Groq): answers from the studio's live D1 data, scoped to
// the signed-in user's role. With no Groq key the server says so.
(function(){
  var input=document.getElementById('chat-input'), log=document.getElementById('chat-log');
  if(!input||!log) return;
  function addMsg(cls,text){var d=document.createElement('div');d.className='msg '+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight;}
  async function send(){
    var q=input.value.trim(); if(!q) return; input.value='';
    addMsg('me',q); var thinking=document.createElement('div');thinking.className='msg sys';thinking.textContent='Thinking…';log.appendChild(thinking);log.scrollTop=log.scrollHeight;
    try{
      var res=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q})});
      var data=await res.json();
      log.removeChild(thinking);
      addMsg('bot', data.reply || 'Sorry, no reply.');
      if(data.connected===false){ addMsg('sys','Chatbot not connected yet — ask the owner to add the Groq API key in Settings.'); }
    }catch(e){ log.removeChild(thinking); addMsg('bot','Sorry, the chatbot is having trouble right now.'); }
  }
  document.getElementById('chat-send').addEventListener('click',send);
  input.addEventListener('keydown',function(e){if(e.key==='Enter')send();});
})();
</script></body></html>`;
}

function loginPage(error) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in - Photo Studio Pipeline</title>
<style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#1d2024;border:1px solid #333;border-radius:10px;padding:32px 30px;width:360px;max-width:92vw}
h1{color:#f5a623;font-size:20px;margin:0 0 4px}p{color:#9a958c;font-size:13px;margin:0 0 20px}
label{display:block;font-size:12px;color:#9a958c;margin:12px 0 4px}
input{width:100%;background:#14161a;border:1px solid #444;color:#e8e6e3;border-radius:6px;padding:10px;font-size:15px;box-sizing:border-box}
button{width:100%;margin-top:20px;background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:11px;font-size:15px;font-weight:700;cursor:pointer}
.err{background:#4a1e1e;border:1px solid #e5484d;color:#ffb3b3;border-radius:6px;padding:10px;font-size:14px;margin-bottom:6px}
.demo{margin-top:18px;font-size:12px;color:#8a8580;border-top:1px solid #333;padding-top:12px;line-height:1.7}
footer{margin-top:18px;color:#8a8580;font-size:12px;text-align:center}
</style></head><body><div class="box"><h1>Photo Studio Pipeline</h1>
<p>Sign in to the studio system.</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
<form method="POST" action="/login">
<label for="username">Username</label><input id="username" name="username" required autocomplete="username">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<button type="submit">Sign in</button></form>
<div class="demo">Demo accounts<br>owner / studio123 (full access)<br>manager / manager123 (no Settings/Roles)<br>editor / edit123 (assigned jobs only)<br>photographer / shoot123 (own shoots only)</div>
<footer>Yaadein waqt par, har dafa.</footer></div></body></html>`;
}

// ---------- auth ----------
async function currentUser(c) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    'SELECT u.id, u.username, u.role, u.display_name, u.team_member_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?'
  ).bind(token, Date.now()).first();
  return row || null;
}

// One auth gate for the whole authenticated area: everything except the
// login page, logout and the public proof link requires a valid session.
app.use(async (c, next) => {
  const path = c.req.path;
  if (path === '/' || path === '/login' || path === '/logout' || path.startsWith('/proof/') || path === '/webhooks/didit' || path === '/verify/done') {
    await next();
    return;
  }
  const user = await currentUser(c);
  if (!user) return c.redirect('/login', 302);
  c.set('user', user);
  await next();
});

function requireRole(...roles) {
  return async (c, next) => {
    const user = c.get('user');
    if (!user || !roles.includes(user.role)) {
      return c.html(layout(user || { display_name: 'Guest', role: 'none' }, '', 'Not allowed',
        '<div class="alert">You do not have access to this section.</div>'), 403);
    }
    await next();
  };
}

async function dbAll(c, sql, ...params) {
  const r = await c.env.DB.prepare(sql).bind(...params).all();
  return r.results || [];
}
async function dbFirst(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).first();
}
async function dbRun(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).run();
}
async function getSetting(c, key, fallback) {
  const row = await dbFirst(c, 'SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}
// Batch version: one query for many keys (cuts per-page query count).
async function getSettings(c, keys) {
  const rows = await dbAll(c, `SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(',')})`, ...keys);
  const out = {};
  for (const k of keys) out[k] = '';
  for (const r of rows) out[r.key] = r.value;
  return out;
}

// ---------- v3 helpers: CNIC, idempotency, conflicts, Google Calendar ----------
function normCnic(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 13 ? digits : null;
}
function fmtCnic(digits) {
  const d = String(digits || '');
  return d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : d;
}
// Single-use submission token: issued when a form is rendered, consumed on
// POST. Returns { ok } — ok:false means missing (stale form) or reused
// (double submit); the caller answers with a friendly message, never a
// duplicate row.
async function idemToken(c, action) {
  await dbRun(c, 'DELETE FROM idempotency_keys WHERE created_at < ?', Date.now() - 864e5);
  const key = randomToken();
  await dbRun(c, 'INSERT INTO idempotency_keys (key, action, created_at, used_at) VALUES (?, ?, ?, 0)', key, action, Date.now());
  return key;
}
async function consumeIdem(c, key, action) {
  if (!key) return { ok: false, reason: 'missing' };
  const r = await dbRun(c, 'UPDATE idempotency_keys SET used_at = ? WHERE key = ? AND action = ? AND used_at = 0', Date.now(), key, action);
  return (r.meta && r.meta.changes > 0) ? { ok: true } : { ok: false, reason: 'reused' };
}
function idemError(reason) {
  return reason === 'missing'
    ? 'This form is out of date — please reload the page and try again.'
    : 'This was already submitted — no duplicate was created. Go back to see the result.';
}
// Conflict check for a booking date: BLOCK when the selected photographer or
// videographer is already booked that date; WARN when any other event exists
// that date. Cancelled events never block. excludeEventId skips the event
// being edited/rescheduled.
async function findConflicts(c, date, photographerId, videographerId, excludeEventId) {
  const ex = excludeEventId || 0;
  const blocks = [];
  const evs = await dbAll(c, `SELECT id, couple, event_type, photographer_id, videographer_id FROM events
    WHERE event_date = ? AND status != 'Cancelled' AND id != ?`, date, ex);
  for (const e of evs) {
    if (photographerId && e.photographer_id === photographerId) blocks.push(`${e.couple} (${e.event_type}) already has this photographer on ${date}`);
    if (videographerId && e.videographer_id === videographerId) blocks.push(`${e.couple} (${e.event_type}) already has this videographer on ${date}`);
  }
  const shoots = await dbAll(c, `SELECT s.photographer_id, s.videographer_id, e.couple FROM shoots s
    JOIN events e ON e.id = s.event_id WHERE s.shoot_date = ? AND e.status != 'Cancelled' AND e.id != ?`, date, ex);
  for (const s of shoots) {
    if (photographerId && s.photographer_id === photographerId) blocks.push(`${s.couple} already has this photographer shooting on ${date}`);
    if (videographerId && s.videographer_id === videographerId) blocks.push(`${s.couple} already has this videographer shooting on ${date}`);
  }
  const warnings = [];
  if (evs.length > 0 && blocks.length === 0) {
    warnings.push(`${evs.length} other event(s) already booked on ${date}: ${evs.map((e) => e.couple).join(', ')}`);
  }
  return { blocks: [...new Set(blocks)], warnings };
}
// ---- Google Calendar (v3, best-effort: never fails a booking action) ----
const GCAL_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GCAL_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GCAL_API = 'https://www.googleapis.com/calendar/v3';
const GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar';
function gcalRedirectUri(c) {
  return new URL('/settings/calendar/callback', c.req.url).toString();
}
async function gcalAccessToken(c) {
  const row = await dbFirst(c, 'SELECT * FROM calendar_tokens WHERE id = 1');
  if (!row || !row.access_token) return null;
  if (row.expires_at && row.expires_at > Date.now() + 60000) return row.access_token;
  if (!row.refresh_token) return null;
  try {
    const s = await getSettings(c, ['gcal_client_id', 'gcal_client_secret']);
    const res = await fetch(GCAL_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: s.gcal_client_id, client_secret: s.gcal_client_secret, refresh_token: row.refresh_token, grant_type: 'refresh_token' }) });
    if (!res.ok) return null;
    const data = await res.json();
    await dbRun(c, 'UPDATE calendar_tokens SET access_token = ?, expires_at = ? WHERE id = 1', data.access_token, Date.now() + (data.expires_in || 3600) * 1000);
    return data.access_token;
  } catch { return null; }
}
function gcalEventBody(ev, studio) {
  const day = ev.event_date;
  const time = (ev.event_time || '18:00').slice(0, 5);
  const start = new Date(`${day}T${time}:00+05:00`);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  return {
    summary: `${ev.couple} — ${ev.event_type} (${studio})`,
    description: `Package ${ev.total ? 'Rs ' + Number(ev.total).toLocaleString('en-PK') : ''} · advance Rs ${Number(ev.advance || 0).toLocaleString('en-PK')} · balance Rs ${Number(ev.balance || 0).toLocaleString('en-PK')}${ev.phone ? ` · client ${ev.phone}` : ''}`,
    location: ev.venue || '',
    start: { dateTime: start.toISOString(), timeZone: 'Asia/Karachi' },
    end: { dateTime: end.toISOString(), timeZone: 'Asia/Karachi' },
  };
}
async function gcalCreate(c, ev) {
  try {
    const token = await gcalAccessToken(c);
    if (!token) return;
    const studio = await getSetting(c, 'studio_name', 'Photo Studio Pipeline');
    const res = await fetch(`${GCAL_API}/calendars/primary/events`, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(gcalEventBody(ev, studio)) });
    if (!res.ok) return;
    const data = await res.json();
    if (data.id) await dbRun(c, 'UPDATE events SET gcal_event_id = ? WHERE id = ?', data.id, ev.id);
  } catch { /* calendar is best-effort; the booking itself already succeeded */ }
}
async function gcalUpdate(c, ev) {
  try {
    if (!ev.gcal_event_id) return gcalCreate(c, ev);
    const token = await gcalAccessToken(c);
    if (!token) return;
    const studio = await getSetting(c, 'studio_name', 'Photo Studio Pipeline');
    await fetch(`${GCAL_API}/calendars/primary/events/${encodeURIComponent(ev.gcal_event_id)}`, { method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(gcalEventBody(ev, studio)) });
  } catch { /* best-effort */ }
}
async function gcalDelete(c, ev) {
  try {
    if (!ev.gcal_event_id) return;
    const token = await gcalAccessToken(c);
    if (!token) return;
    await fetch(`${GCAL_API}/calendars/primary/events/${encodeURIComponent(ev.gcal_event_id)}`, { method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` } });
    await dbRun(c, 'UPDATE events SET gcal_event_id = NULL WHERE id = ?', ev.id);
  } catch { /* best-effort */ }
}

// ---------- v3.1 helpers: Didit identity verification ----------
// Docs: https://docs.didit.me — session API POST https://verification.didit.me/v3/session/
// (x-api-key header, 201 -> {session_id, url, session_token}); webhooks
// POST to /webhooks/didit, signed HMAC-SHA256 (see verifyDiditSignature).
const DIDIT_API = 'https://verification.didit.me';
const DIDIT_STATUSES = ['unverified', 'pending', 'verified', 'rejected'];
// Didit session status -> our booking didit_status.
function diditStatusFromDidit(s) {
  switch (String(s || '')) {
    case 'Approved': return 'verified';
    case 'Declined': return 'rejected';
    case 'In Review':
    case 'In Progress':
    case 'Not Started':
    case 'Resubmitted':
    case 'Awaiting User': return 'pending';
    case 'Abandoned':
    case 'Expired':
    case 'Kyc Expired': return 'unverified';
    default: return 'pending';
  }
}
function diditBadge(status) {
  const s = DIDIT_STATUSES.includes(status) ? status : 'unverified';
  const label = { unverified: 'Not verified', pending: 'Verification pending', verified: 'ID verified', rejected: 'Verification rejected' }[s];
  const cls = { unverified: 'b-Enquiry', pending: 'b-Proofing', verified: 'b-Settled', rejected: 'b-Cancelled' }[s];
  return `<span class="badge ${cls}">${label}</span>`;
}
// Credentials: Worker secrets win (set via the Cloudflare API, never in
// code); D1 settings are the fallback the Settings page writes to. Note:
// deploy/reseed wipes the D1 settings table (demo reset), so durable config
// belongs in Worker secrets — D1 values are for convenience only.
async function diditConfig(c) {
  const s = await getSettings(c, ['didit_api_key', 'didit_workflow_id', 'didit_webhook_secret', 'didit_webhook_secret_prev']);
  return {
    apiKey: (c.env.DIDIT_API_KEY || s.didit_api_key || '').trim(),
    workflowId: (c.env.DIDIT_WORKFLOW_ID || s.didit_workflow_id || '').trim(),
    webhookSecret: (c.env.DIDIT_WEBHOOK_SECRET || s.didit_webhook_secret || '').trim(),
    webhookSecretPrev: (c.env.DIDIT_WEBHOOK_SECRET_PREV || s.didit_webhook_secret_prev || '').trim(),
    apiKeyFromWorker: !!c.env.DIDIT_API_KEY,
    workflowIdFromWorker: !!c.env.DIDIT_WORKFLOW_ID,
    webhookSecretFromWorker: !!c.env.DIDIT_WEBHOOK_SECRET,
  };
}
// Create a Didit verification session for a booking. Returns
// {ok, url, session_id} or {ok:false, reason, detail}. The live account
// currently has $0 balance, so live session creation fails with a balance
// error until the user tops up — the error text is surfaced, not swallowed.
async function diditCreateSession(c, ev) {
  const cfg = await diditConfig(c);
  if (!cfg.apiKey || !cfg.workflowId) return { ok: false, reason: 'not-connected' };
  try {
    const origin = new URL(c.req.url).origin;
    const res = await fetch(`${DIDIT_API}/v3/session/`, { method: 'POST',
      headers: { 'x-api-key': cfg.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workflow_id: cfg.workflowId,
        vendor_data: `event:${ev.id}`,
        callback: `${origin}/verify/done`,
        metadata: { couple: ev.couple, event_type: ev.event_type, event_date: ev.event_date },
        ...(ev.phone ? { contact_details: { phone: ev.phone } } : {}),
      }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.session_id || !data.url) {
      return { ok: false, reason: 'api-error', detail: data.detail || data.message || `Didit returned HTTP ${res.status}` };
    }
    return { ok: true, url: data.url, session_id: data.session_id };
  } catch (e) {
    return { ok: false, reason: 'network-error', detail: String(e && e.message ? e.message : e) };
  }
}

// ---- Didit webhook signature verification (docs.didit.me/integration/webhooks) ----
// X-Signature-V2 = HMAC-SHA256(secret, canonical JSON): keys sorted by UTF-8
// code-point order, compact separators, Unicode preserved. X-Signature =
// HMAC over the exact transmitted bytes. X-Signature-Simple (deprecated) =
// HMAC over "{timestamp}:{session_id}:{status}:{webhook_type}".
// Numbers are kept as their wire literals so big values never lose digits.
function parseJsonKeepNumbers(text) {
  let i = 0;
  function ws() { while (i < text.length && /\s/.test(text[i])) i++; }
  function parseValue() {
    ws();
    const ch = text[i];
    if (ch === '{') {
      i++;
      const obj = {};
      ws();
      if (text[i] === '}') { i++; return obj; }
      while (true) {
        ws();
        const key = parseString();
        ws();
        if (text[i] !== ':') throw new Error('bad json');
        i++;
        obj[key] = parseValue();
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return obj; }
        throw new Error('bad json');
      }
    }
    if (ch === '[') {
      i++;
      const arr = [];
      ws();
      if (text[i] === ']') { i++; return arr; }
      while (true) {
        arr.push(parseValue());
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return arr; }
        throw new Error('bad json');
      }
    }
    if (ch === '"') return parseString();
    if (text.startsWith('true', i)) { i += 4; return true; }
    if (text.startsWith('false', i)) { i += 5; return false; }
    if (text.startsWith('null', i)) { i += 4; return null; }
    const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) throw new Error('bad json');
    i += m[0].length;
    return { __num: m[0] };
  }
  function parseString() {
    if (text[i] !== '"') throw new Error('bad json');
    i++;
    let out = '';
    while (i < text.length) {
      const ch = text[i++];
      if (ch === '"') return out;
      if (ch === '\\') {
        const e = text[i++];
        if (e === 'u') { out += String.fromCharCode(parseInt(text.slice(i, i + 4), 16)); i += 4; }
        else out += { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e] || e;
      } else out += ch;
    }
    throw new Error('bad json');
  }
  const v = parseValue();
  ws();
  if (i !== text.length) throw new Error('bad json');
  return v;
}
function canonJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonJson).join(',')}]`;
  if (v && typeof v === 'object') {
    if ('__num' in v) {
      // Whole-valued floats are serialised by Didit (Python) as integers.
      const n = v.__num;
      return /^-?\d+\.0+(?:[eE][+-]?\d+)?$/.test(n) ? String(parseInt(n, 10)) : n;
    }
    // Sort keys by UTF-8 code-point order (Python's default string order).
    const enc = new TextEncoder();
    const cmp = (a, b) => {
      const x = enc.encode(a), y = enc.encode(b);
      const n = Math.min(x.length, y.length);
      for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return x.length - y.length;
    };
    const keys = Object.keys(v).sort(cmp);
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonJson(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}
async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// Numbers parsed by parseJsonKeepNumbers come back as {__num: 'literal'}.
function jsonScalar(v) {
  if (v && typeof v === 'object' && '__num' in v) return v.__num;
  return v;
}
async function verifyDiditSignature(cfg, rawBody, parsed, headers) {
  const secrets = [cfg.webhookSecret, cfg.webhookSecretPrev].filter(Boolean);
  if (secrets.length === 0) return false;
  const get = (name) => headers.get(name) || '';
  const v2 = [get('x-signature-v2'), get('x-signature-v2-previous')].filter(Boolean);
  const v1 = [get('x-signature'), get('x-signature-previous')].filter(Boolean);
  const simple = [get('x-signature-simple'), get('x-signature-simple-previous')].filter(Boolean);
  const canonical = canonJson(parsed);
  const simpleStr = `${jsonScalar(parsed.timestamp) || ''}:${parsed.session_id || ''}:${parsed.status || ''}:${parsed.webhook_type || ''}`;
  for (const secret of secrets) {
    for (const sig of v2) {
      if (timingSafeEqual(await hmacHex(secret, canonical), sig.toLowerCase())) return true;
    }
    for (const sig of v1) {
      if (timingSafeEqual(await hmacHex(secret, rawBody), sig.toLowerCase())) return true;
    }
    for (const sig of simple) {
      if (timingSafeEqual(await hmacHex(secret, simpleStr), sig.toLowerCase())) return true;
    }
  }
  return false;
}

// ---------- v3.1 helpers: Groq chatbot ----------
// Docs: Groq OpenAI-compatible API — POST https://api.groq.com/openai/v1/chat/completions
// with Authorization: Bearer <key>, model openai/gpt-oss-120b (free tier:
// 30 RPM, 14,400 RPD). Key lives in D1 settings (groq_api_key) or the
// GROQ_API_KEY Worker secret; never logged or returned to the client.
const GROQ_API = 'https://api.groq.com/openai/v1/chat/completions';
async function groqConfig(c) {
  const s = await getSettings(c, ['groq_api_key', 'groq_model']);
  return {
    apiKey: (c.env.GROQ_API_KEY || s.groq_api_key || '').trim(),
    model: (s.groq_model || 'openai/gpt-oss-120b').trim(),
    apiKeyFromWorker: !!c.env.GROQ_API_KEY,
  };
}
// Role-scoped studio data for the chatbot: owner/manager see everything,
// editor/photographer only their own jobs/shoots + own attendance.
async function chatContext(c, user) {
  const today = todayISO();
  if (user.role === 'editor') {
    const jobs = await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date FROM editing_jobs j JOIN events e ON e.id = j.event_id WHERE j.editor_id = ? ORDER BY j.due_date`, user.team_member_id);
    const att = await dbFirst(c, 'SELECT * FROM attendance WHERE team_member_id = ? AND date = ?', user.team_member_id, today);
    const lines = jobs.map((j) => `- ${j.couple} (${j.event_type}, ${j.event_date}): ${j.photo_count} photos, stage ${j.stage}, due ${j.due_date}`).join('\n') || 'No editing jobs assigned.';
    return `You are ${user.display_name} (editor). Your editing jobs:\n${lines}\nYour attendance today: ${att ? att.status : 'not marked'}.`;
  }
  if (user.role === 'photographer') {
    const shoots = await dbAll(c, `SELECT s.*, e.couple, e.event_type FROM shoots s JOIN events e ON e.id = s.event_id WHERE s.photographer_id = ? ORDER BY s.shoot_date`, user.team_member_id);
    const att = await dbFirst(c, 'SELECT * FROM attendance WHERE team_member_id = ? AND date = ?', user.team_member_id, today);
    const lines = shoots.map((s) => `- ${s.shoot_date} ${s.time || ''}: ${s.couple} (${s.event_type}) at ${s.venue || 'venue TBD'}`).join('\n') || 'No shoots assigned.';
    return `You are ${user.display_name} (photographer). Your shoots:\n${lines}\nYour attendance today: ${att ? att.status : 'not marked'}.`;
  }
  const [totals, upcoming, overdue, team, pkgs, attToday] = await Promise.all([
    dbFirst(c, "SELECT COUNT(*) n, COALESCE(SUM(total),0) total, COALESCE(SUM(advance),0) adv, COALESCE(SUM(CASE WHEN balance_due=1 THEN balance ELSE 0 END),0) due FROM events WHERE status != 'Cancelled'"),
    dbAll(c, "SELECT couple, event_type, event_date, balance FROM events WHERE event_date >= ? AND status != 'Cancelled' ORDER BY event_date LIMIT 5", today),
    dbFirst(c, "SELECT COUNT(*) n FROM albums a JOIN events e ON e.id = a.event_id WHERE a.due_date < ? AND a.delivery_status != 'Delivered' AND e.status != 'Cancelled'", today),
    dbAll(c, 'SELECT name, role, phone FROM team ORDER BY role, name'),
    dbAll(c, 'SELECT name, price FROM packages ORDER BY price'),
    dbAll(c, 'SELECT t.name, a.status FROM attendance a JOIN team t ON t.id = a.team_member_id WHERE a.date = ? ORDER BY t.name', today),
  ]);
  return `Studio totals (active bookings only): ${totals.n} events, package total Rs ${totals.total}, advance received Rs ${totals.adv}, outstanding (due) Rs ${totals.due}, overdue albums ${overdue.n}.
Upcoming events:\n${upcoming.map((e) => `- ${e.couple} (${e.event_type}, ${e.event_date}), balance Rs ${e.balance}`).join('\n') || 'None.'}
Team:\n${team.map((t) => `- ${t.name} (${t.role})${t.phone ? `, ${t.phone}` : ''}`).join('\n')}
Packages:\n${pkgs.map((p) => `- ${p.name}: Rs ${p.price}`).join('\n')}
Attendance today: ${attToday.map((a) => `${a.name}: ${a.status}`).join(', ') || 'nobody marked yet'}.`;
}

// ---------- public routes ----------
app.get('/', (c) => c.redirect('/dashboard', 302));

app.get('/login', async (c) => {
  if (await currentUser(c)) return c.redirect('/dashboard', 302);
  return c.html(loginPage(''));
});

app.post('/login', async (c) => {
  const form = await c.req.parseBody();
  const username = String(form.username || '').trim();
  const password = String(form.password || '');
  const user = await dbFirst(c, 'SELECT * FROM users WHERE username = ?', username);
  const hash = await sha256hex(password);
  if (!user || user.password_hash !== hash) {
    // Exact error text required by the spec; never reveal which field failed.
    return c.html(loginPage('Wrong username or password'), 401);
  }
  const token = randomToken();
  await dbRun(c, 'INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    token, user.id, Date.now(), Date.now() + SESSION_TTL_MS);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true, path: '/', sameSite: 'Lax', maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return c.redirect('/dashboard', 302);
});

app.get('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await dbRun(c, 'DELETE FROM sessions WHERE id = ?', token);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.redirect('/login', 302);
});

// Public proof page: shareable link + 4-digit code (read-only, no money, no login).
app.get('/proof/:eventId', async (c) => {
  const ev = await dbFirst(c, 'SELECT id, couple, event_type, event_date FROM events WHERE id = ?', c.req.param('eventId'));
  if (!ev) return c.text('Proof not found', 404);
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Client proof - ${esc(ev.couple)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#1d2024;border:1px solid #333;border-radius:10px;padding:32px;width:360px;max-width:92vw}
h1{color:#f5a623;font-size:18px;margin:0 0 6px}p{color:#9a958c;font-size:13px}
input{width:100%;background:#14161a;border:1px solid #444;color:#e8e6e3;border-radius:6px;padding:10px;font-size:16px;box-sizing:border-box}
button{width:100%;margin-top:14px;background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:11px;font-size:15px;font-weight:700;cursor:pointer}
</style></head><body><div class="box"><h1>Proof gallery</h1>
<p>${esc(ev.couple)} — ${esc(ev.event_type)}, ${esc(ev.event_date)}<br>Enter the 4-digit code shared with you.</p>
<form method="POST" action="/proof/${ev.id}"><input name="code" inputmode="numeric" maxlength="4" required placeholder="4-digit code"><button type="submit">View proof</button></form>
</div></body></html>`);
});

app.post('/proof/:eventId', async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('eventId'));
  const proof = ev ? await dbFirst(c, 'SELECT * FROM proofs WHERE event_id = ?', ev.id) : null;
  const form = await c.req.parseBody();
  if (!ev || !proof || String(form.code || '') !== proof.share_code) {
    return c.text('Wrong code', 403);
  }
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proof - ${esc(ev.couple)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;padding:24px}
.box{max-width:640px;margin:0 auto;background:#1d2024;border:1px solid #333;border-radius:10px;padding:24px}
h1{color:#f5a623;font-size:19px;margin:0 0 8px}.row{padding:8px 0;border-top:1px solid #2e3238;font-size:14px}
.k{color:#9a958c;font-size:12px;text-transform:uppercase}
</style></head><body><div class="box"><h1>Proof gallery — ${esc(ev.couple)}</h1>
<p>${esc(ev.event_type)} · ${esc(ev.event_date)} · ${esc(ev.venue || '')}</p>
<div class="row"><div class="k">Proof status</div>${esc(proof.status)}</div>
<div class="row"><div class="k">Your selections</div>${esc(proof.selections || 'No selections yet')}</div>
<div class="row"><div class="k">Revision notes</div>${esc(proof.revision_notes || 'None')}</div>
<p style="color:#9a958c;font-size:13px">Reply to the studio with your favourite photo numbers and any revision notes.</p>
</div></body></html>`);
});

// ---------- v3.1: Didit webhook (public, signed) + verify-done page ----------
// Didit POSTs status.updated events here. Verified with X-Signature-V2
// (canonical JSON), falling back to X-Signature (raw bytes) then
// X-Signature-Simple. Unsigned / stale (>300s) / wrong-secret payloads are
// rejected with 401. Test deliveries (X-Didit-Test-Webhook: true) are
// accepted as real for signature purposes but never change booking state.
app.post('/webhooks/didit', async (c) => {
  const cfg = await diditConfig(c);
  const rawBody = await c.req.text();
  let parsed;
  try {
    parsed = parseJsonKeepNumbers(rawBody);
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }
  // Timestamp freshness: reject replays older than 5 minutes.
  const ts = parseInt(c.req.header('x-timestamp') || String(jsonScalar(parsed.timestamp) || ''), 10);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
    return c.json({ error: 'stale timestamp' }, 401);
  }
  if (!await verifyDiditSignature(cfg, rawBody, parsed, c.req.raw.headers)) {
    return c.json({ error: 'bad signature' }, 401);
  }
  // Idempotency: one event_id, one processing.
  const eventId = String(parsed.event_id || '');
  if (eventId) {
    const seen = await dbFirst(c, 'SELECT event_id FROM webhook_events WHERE event_id = ?', eventId);
    if (seen) return c.json({ ok: true, duplicate: true });
    await dbRun(c, 'INSERT INTO webhook_events (event_id, received_at) VALUES (?, ?)', eventId, Date.now());
  }
  const isTest = (c.req.header('x-didit-test-webhook') || '') === 'true';
  // Terminal states (verified/rejected) never downgrade to pending — enforced below.
  if (parsed.webhook_type === 'status.updated' && !isTest) {
    const sessionId = String(parsed.session_id || '');
    const vendorData = String(parsed.vendor_data || '');
    const match = /^event:(\d+)$/.exec(vendorData);
    let ev = null;
    if (sessionId) ev = await dbFirst(c, 'SELECT * FROM events WHERE didit_session_id = ?', sessionId);
    if (!ev && match) ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', match[1]);
    if (ev) {
      const newStatus = diditStatusFromDidit(parsed.status);
      // Terminal states (verified/rejected) never downgrade to pending.
      const terminal = ev.didit_status === 'verified' || ev.didit_status === 'rejected';
      if (!terminal || newStatus === 'verified' || newStatus === 'rejected') {
        await dbRun(c, 'UPDATE events SET didit_status = ? WHERE id = ?', newStatus, ev.id);
      }
    }
  }
  return c.json({ ok: true });
});
// GET on the webhook URL: Didit's workflow Callback URL points here when the
// owner sets it in the console — the client lands on a friendly done page.
app.get('/webhooks/didit', async (c) => {
  return c.redirect(`/verify/done?${new URL(c.req.url).searchParams.toString()}`, 302);
});
// Public thank-you page after a client finishes the Didit verification flow.
app.get('/verify/done', async (c) => {
  const status = c.req.query('status') || '';
  const msg = status === 'Approved' ? 'Thank you — your ID has been verified.'
    : status === 'Declined' ? 'Your ID could not be verified. The studio will contact you.'
    : status ? `Verification status: ${status}. The studio will contact you if anything else is needed.`
    : 'Thank you — your verification is complete. The studio will contact you if anything else is needed.';
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verification complete - Photo Studio Pipeline</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#1d2024;border:1px solid #333;border-radius:10px;padding:32px;width:380px;max-width:92vw;text-align:center}
h1{color:#f5a623;font-size:19px;margin:0 0 10px}p{color:#d8d4cd;font-size:14px;line-height:1.6}
</style></head><body><div class="box"><h1>Verification complete</h1><p>${esc(msg)}</p></div></body></html>`);
});

// ---------- v3.1: studio chatbot (Groq) ----------
// POST /chat — session-authenticated (the auth gate runs before routes).
// Body: {"message": "..."}. Replies from the live D1 data, scoped to the
// caller's role. With no Groq key set, returns connected:false and no data.
app.post('/chat', async (c) => {
  const user = c.get('user');
  if (!user) return c.redirect('/login', 302);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ connected: false, reply: 'Send a message to chat.' }, 400);
  }
  const message = String(body.message || '').slice(0, 1000).trim();
  if (!message) return c.json({ connected: false, reply: 'Send a message to chat.' }, 400);
  const cfg = await groqConfig(c);
  if (!cfg.apiKey) {
    return c.json({ connected: false, reply: 'Chatbot not connected yet — ask the owner to add the Groq API key in Settings.' });
  }
  const context = await chatContext(c, user);
  try {
    const res = await fetch(GROQ_API, { method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: `You are the Photo Studio Pipeline assistant, a helpful studio helper. Answer ONLY from the studio data below — never invent bookings, amounts or dates. If the answer is not in the data, say so plainly. Keep answers short and in plain English. Never reveal anything outside the data given (it is already scoped to this user's role).\n\nSTUDIO DATA:\n${context}` },
          { role: 'user', content: message },
        ],
        temperature: 0.3,
        max_tokens: 600,
      }) });
    const data = await res.json().catch(() => ({}));
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!res.ok || !reply) return c.json({ connected: true, reply: 'Sorry, the chatbot is having trouble right now. Please try again.' });
    return c.json({ connected: true, reply: String(reply).slice(0, 2000) });
  } catch {
    return c.json({ connected: true, reply: 'Sorry, the chatbot is having trouble right now. Please try again.' });
  }
});

// (auth gate is registered above, right after the helpers)


// ---------- 1. Dashboard (scoped per role) ----------
app.get('/dashboard', async (c) => {
  const user = c.get('user');
  const today = todayISO();
  // Self-attendance panel (editor/photographer): mark MY attendance for today,
  // right at the top of the dashboard — never buried.
  const selfAttPanel = async () => {
    if (!user.team_member_id) return '';
    const myAtt = await dbFirst(c, 'SELECT * FROM attendance WHERE team_member_id = ? AND date = ?', user.team_member_id, today);
    const btns = await Promise.all(ATT_STATUSES.map(async (s) => {
      const tok = await idemToken(c, 'attendance:self');
      return `<form class="inline-form" method="POST" action="/attendance/self"><input type="hidden" name="_idem" value="${tok}"><input type="hidden" name="status" value="${s}"><button class="btn-small${myAtt && myAtt.status === s ? ' amber' : ''}" type="submit">${s}</button></form>`;
    }));
    return `<div class="panel"><h3>My attendance — today (${today})</h3>
      ${myAtt ? `<p>Marked: <span class="att att-${esc(myAtt.status)}">${esc(myAtt.status)}</span></p>` : '<p style="color:#9a958c">Not marked yet — tap one:</p>'}
      <p>${btns.join(' ')}</p></div>`;
  };
  if (user.role === 'editor') {
    const jobs = await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date, p.status AS proof_status
      FROM editing_jobs j JOIN events e ON e.id = j.event_id
      LEFT JOIN proofs p ON p.event_id = e.id WHERE j.editor_id = ? ORDER BY j.due_date`, user.team_member_id);
    const rows = jobs.map((j) => {
      const overdue = j.due_date < today && j.stage !== 'Ready for review';
      return `<tr><td>${esc(j.couple)}</td><td>${esc(j.event_type)} · ${esc(j.event_date)}</td><td>${j.photo_count} photos</td><td>${esc(j.stage)}</td><td class="${overdue ? 'red' : ''}">${esc(j.due_date)}${overdue ? ' OVERDUE' : ''}</td><td>${esc(j.proof_status || 'Not sent')}</td></tr>`;
    }).join('');
    return c.html(layout(user, 'dashboard', 'Dashboard', `
      ${await selfAttPanel()}
      <div class="panel"><h3>My editing jobs (${jobs.length})</h3>
      <table><thead><tr><th>Event</th><th>Type · Date</th><th>Photos</th><th>Stage</th><th>Due</th><th>Proofing</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No jobs assigned.</td></tr>'}</tbody></table></div>
      <p style="color:#9a958c;font-size:13px">You see only your assigned editing jobs and their proofing status.</p>`));
  }
  if (user.role === 'photographer') {
    const shoots = await dbAll(c, `SELECT s.*, e.couple, e.event_type FROM shoots s JOIN events e ON e.id = s.event_id
      WHERE s.photographer_id = ? ORDER BY s.shoot_date`, user.team_member_id);
    const rows = shoots.map((s) => {
      const list = JSON.parse(s.checklist || '[]');
      const done = list.filter((i) => i.done).length;
      return `<tr><td>${esc(s.shoot_date)}</td><td>${esc(s.couple)} — ${esc(s.event_type)}</td><td>${esc(s.venue || '')}</td><td>${esc(s.time || '')}</td><td>Checklist ${done}/${list.length}</td></tr>`;
    }).join('');
    return c.html(layout(user, 'dashboard', 'Dashboard', `
      ${await selfAttPanel()}
      <div class="panel"><h3>My shoots (${shoots.length})</h3>
      <table><thead><tr><th>Date</th><th>Event</th><th>Venue</th><th>Time</th><th>Checklist</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No shoots assigned.</td></tr>'}</tbody></table></div>
      <p style="color:#9a958c;font-size:13px">You see only your own shoots, with date, venue and checklist.</p>`));
  }
  // Owner / manager dashboard: full numbers, all live from D1.
  // Queries run in parallel (v3 perf fix); cancelled events are excluded
  // from every total.
  const weekStart = today;
  const weekEnd = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const [eventsWeek, shootsToday, overdueAlbums, outstanding, advance, upcoming, workload, attToday] = await Promise.all([
    dbFirst(c, "SELECT COUNT(*) n FROM events WHERE event_date BETWEEN ? AND ? AND status != 'Cancelled'", weekStart, weekEnd),
    dbFirst(c, "SELECT COUNT(*) n FROM shoots s JOIN events e ON e.id = s.event_id WHERE s.shoot_date = ? AND e.status != 'Cancelled'", today),
    dbFirst(c, "SELECT COUNT(*) n FROM albums a JOIN events e ON e.id = a.event_id WHERE a.due_date < ? AND a.delivery_status != 'Delivered' AND e.status != 'Cancelled'", today),
    dbFirst(c, "SELECT COALESCE(SUM(balance),0) s FROM events WHERE balance_due = 1 AND status != 'Cancelled'"),
    dbFirst(c, "SELECT COALESCE(SUM(advance),0) s FROM events WHERE status != 'Cancelled'"),
    dbAll(c, `SELECT e.couple, e.event_type, e.event_date, a.due_date FROM events e JOIN albums a ON a.event_id = e.id
      WHERE a.delivery_status != 'Delivered' AND a.due_date >= ? AND e.status != 'Cancelled' ORDER BY a.due_date LIMIT 5`, today),
    dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos
      FROM team t LEFT JOIN editing_jobs j ON j.editor_id = t.id AND j.stage != 'Ready for review'
      WHERE t.role = 'editor' GROUP BY t.id ORDER BY photos DESC`),
    dbAll(c, `SELECT t.name, a.status FROM attendance a JOIN team t ON t.id = a.team_member_id WHERE a.date = ? ORDER BY t.name`, today),
  ]);
  const attStrip = attToday.length
    ? attToday.map((a) => `${esc(a.name)}: <span class="att att-${esc(a.status)}">${esc(a.status)}</span>`).join(' · ')
    : 'Nobody marked yet today.';
  const maxPhotos = Math.max(1, ...workload.map((w) => w.photos));
  const bars = workload.map((w) => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(w.name)}</span><span>${w.jobs} jobs · ${w.photos} photos</span></div><div class="bar"><div style="width:${Math.round((w.photos / maxPhotos) * 100)}%"></div></div></div>`).join('');
  const upRows = upcoming.map((u) => `<tr><td>${esc(u.couple)}</td><td>${esc(u.event_type)}</td><td>${esc(u.event_date)}</td><td>${esc(u.due_date)}</td></tr>`).join('');
  return c.html(layout(user, 'dashboard', 'Dashboard', `
    <div class="cards">
      <div class="card"><div class="k">Events this week</div><div class="v">${eventsWeek.n}</div></div>
      <div class="card"><div class="k">Shoots today</div><div class="v">${shootsToday.n}</div></div>
      <div class="card"><div class="k">Albums overdue</div><div class="v red">${overdueAlbums.n}</div></div>
      <div class="card"><div class="k">Money outstanding</div><div class="v amber">${money(outstanding.s)}</div></div>
      <div class="card"><div class="k">Advance received</div><div class="v">${money(advance.s)}</div></div>
    </div>
    <div class="panel"><h3>Attendance — today (${today})</h3><p style="font-size:14px">${attStrip}</p><p><a href="/team">Mark attendance on the Team page →</a></p></div>
    <div class="panel"><h3>Editor workload</h3>${bars || 'No editors.'}</div>
    <div class="panel"><h3>Upcoming deliveries</h3>
    <table><thead><tr><th>Event</th><th>Type</th><th>Event date</th><th>Album due</th></tr></thead><tbody>${upRows || '<tr><td colspan="4">Nothing upcoming.</td></tr>'}</tbody></table></div>`));
});

// ---------- 2. Bookings (owner only) ----------
const STATUSES = ['Enquiry', 'Booked', 'Shot', 'Editing', 'Proofing', 'Delivered', 'Settled', 'Cancelled'];

app.get('/bookings', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const warn = c.req.query('warn') || '';
  const didit = c.req.query('didit') || '';
  const [studio, events, pkgs, photographers, videographers, newIdem] = await Promise.all([
    getSetting(c, 'studio_name', 'Photo Studio Pipeline'),
    dbAll(c, `SELECT e.*, p.name AS pkg, t.name AS photographer FROM events e
      LEFT JOIN packages p ON p.id = e.package_id LEFT JOIN team t ON t.id = e.photographer_id ORDER BY e.event_date`),
    dbAll(c, 'SELECT * FROM packages ORDER BY price'),
    dbAll(c, "SELECT * FROM team WHERE role = 'photographer'"),
    dbAll(c, "SELECT * FROM team WHERE role = 'videographer'"),
    idemToken(c, 'booking:new'),
  ]);
  const rows = events.map((e) => {
    const waText = `Assalam-o-Alaikum ${e.couple}! This is ${studio}. Your ${e.event_type} is on ${e.event_date} — package ${money(e.total)}, advance paid ${money(e.advance)}, balance due ${money(e.balance)}. Thank you!`;
    const cancelled = e.status === 'Cancelled';
    return `<tr><td><b>${esc(e.couple)}</b><br><span style="color:#9a958c">${esc(e.phone || '')}</span></td>
    <td>${e.cnic ? fmtCnic(e.cnic) : '<span style="color:#9a958c">—</span>'}</td>
    <td>${esc(e.event_type)}<br>${esc(e.event_date)}${e.event_time ? ` · ${esc(e.event_time)}` : ''}</td><td>${esc(e.pkg || '')}<br><span style="color:#9a958c">${esc(e.addons_note || '')}</span></td>
    <td>${money(e.total)}<br><span style="color:#9a958c">adv ${money(e.advance)} · bal ${money(e.balance)}</span></td>
    <td>${esc(e.photographer || '—')}</td>
    <td><span class="badge b-${esc(e.status)}">${esc(e.status)}</span><br>
    <form method="POST" action="/bookings/${e.id}/status" style="margin-top:6px"><label style="font-size:11px;color:#9a958c">Status</label><select name="status" class="status-select" onchange="this.form.submit()">
    ${STATUSES.map((s) => `<option ${s === e.status ? 'selected' : ''}>${s}</option>`).join('')}</select></form></td>
    <td>${diditBadge(e.didit_status)}${!cancelled && user.role === 'owner' && (e.didit_status === 'unverified' || e.didit_status === 'rejected') ? ` <form class="inline-form" method="POST" action="/bookings/${e.id}/verify"><button class="btn-small amber" type="submit">Send verification link</button></form>` : ''}${e.didit_status === 'pending' ? '<br><span style="color:#9a958c;font-size:12px">Link sent — awaiting client</span>' : ''}</td>
    <td><a class="btn-small" href="/bookings/${e.id}/edit">Edit</a> <a class="btn-small" href="/bookings/${e.id}/slip">Slip</a> ${waBtn(e.phone, waText, 'WhatsApp')}${cancelled ? '' : ` <a class="btn-small" href="/bookings/${e.id}/reschedule">Reschedule</a> <form class="inline-form" method="POST" action="/bookings/${e.id}/cancel" onsubmit="return confirm('Cancel this event? It will be excluded from money and dashboard totals.')"><button class="btn-small danger" type="submit">Cancel</button></form>`} <form class="inline-form" method="POST" action="/bookings/${e.id}/delete" onsubmit="return confirm('Delete this event and all its shoots, editing jobs, albums, proofs, deliveries and costs?')"><button class="btn-small danger" type="submit">Delete</button></form></td></tr>`;
  }).join('');
  return c.html(layout(user, 'bookings', 'Bookings', `
    ${warn ? `<div class="alert">⚠ ${esc(warn)}</div>` : ''}
    ${didit === 'not-connected' ? `<div class="alert">Didit is not connected yet — add the API key and workflow ID in Settings first.</div>` : ''}
    <p><button type="button" id="newEventBtn" onclick="var f=document.getElementById('newEventForm');var open=f.style.display==='none';f.style.display=open?'block':'none';this.textContent=open?'Hide form':'+ New Event';">+ New Event</button></p>
    <div class="panel" id="newEventForm" style="display:none;margin-bottom:18px"><h3>New booking</h3>
    <form method="POST" action="/bookings/new"><input type="hidden" name="_idem" value="${newIdem}"><div class="form-grid">
      <div><label>Couple names *</label><input name="couple" required></div>
      <div><label>Phone</label><input name="phone"></div>
      <div><label>CNIC *</label><input name="cnic" required placeholder="35202-1234567-1" inputmode="numeric"></div>
      <div><label>Event type *</label><select name="event_type"><option>Mehndi</option><option>Baraat</option><option>Walima</option></select></div>
      <div><label>Event date *</label><input name="event_date" type="date" required></div>
      <div><label>Event time *</label><input name="event_time" type="time" value="18:00" required></div>
      <div><label>Package *</label><select name="package_id">${pkgs.map((p) => `<option value="${p.id}">${esc(p.name)} — ${money(p.price)}</option>`).join('')}</select></div>
      <div><label>Add-ons total (Rs)</label><input name="addons_total" type="number" min="0" value="0"></div>
      <div><label>Advance received (Rs)</label><input name="advance" type="number" min="0" value="0"></div>
      <div><label>Photographer</label><select name="photographer_id"><option value="">—</option>${photographers.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>
      <div><label>Videographer</label><select name="videographer_id"><option value="">—</option>${videographers.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>
      <div><label>Venue</label><input name="venue"></div>
    </div><button type="submit">Create booking</button></form></div>
    <input class="search" data-search="#bk" placeholder="Search bookings...">
    <table id="bk"><thead><tr><th>Client</th><th>CNIC</th><th>ID check</th><th>Event</th><th>Package</th><th>Money</th><th>Photographer</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>`));
});

app.post('/bookings/new', requireRole('owner', 'manager'), async (c) => {
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ''), 'booking:new');
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const couple = String(f.couple || '').trim();
  const eventType = String(f.event_type || '').trim();
  const eventDate = String(f.event_date || '').trim();
  const eventTime = String(f.event_time || '18:00').slice(0, 5) || '18:00';
  const packageId = Number(f.package_id);
  const addonsTotal = Math.max(0, Number(f.addons_total) || 0);
  const advance = Math.max(0, Number(f.advance) || 0);
  const cnic = normCnic(f.cnic);
  if (!couple || !eventType || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !packageId) {
    return c.text('Invalid booking: couple, event type, valid date and package are required.', 400);
  }
  if (!cnic) {
    return c.text('CNIC is required: enter the client’s 13-digit CNIC (with or without dashes).', 400);
  }
  const pkg = await dbFirst(c, 'SELECT * FROM packages WHERE id = ?', packageId);
  if (!pkg) return c.text('Unknown package.', 400);
  const total = pkg.price + addonsTotal;
  if (advance > total) return c.text('Advance cannot exceed the total.', 400);
  const balance = total - advance;
  const photographerId = f.photographer_id ? Number(f.photographer_id) : null;
  const videographerId = f.videographer_id ? Number(f.videographer_id) : null;
  const conf = await findConflicts(c, eventDate, photographerId, videographerId, 0);
  if (conf.blocks.length) return c.text('Cannot book: ' + conf.blocks.join('; '), 400);
  const res = await dbRun(c, `INSERT INTO events (couple, phone, cnic, event_type, event_date, event_time, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 0, 'Booked', ?, ?, ?)`,
    couple, String(f.phone || ''), cnic, eventType, eventDate, eventTime, packageId, pkg.price, addonsTotal, total, advance, balance, photographerId, videographerId, String(f.venue || ''));
  const eventId = res.meta.last_row_id;
  await dbRun(c, `INSERT INTO albums (event_id, spec, pages, design_status, revision_rounds, revision_charge, print_status, delivery_status, due_date)
    VALUES (?, '12x36', 30, 'Not started', 0, 0, 'Not started', 'Pending', ?)`, eventId, eventDate);
  await dbRun(c, 'INSERT INTO proofs (event_id, share_code, status) VALUES (?, ?, ?)', eventId, String(1000 + Math.floor(Math.random() * 9000)), 'Not sent');
  await dbRun(c, 'INSERT INTO deliveries (event_id, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (?, 0, 4, 6)', eventId);
  if (photographerId) {
    await dbRun(c, `INSERT INTO shoots (event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved)
      VALUES (?, ?, ?, ?, ?, ?, '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 0)`,
      eventId, eventDate, String(f.venue || ''), photographerId, videographerId, eventTime);
  }
  const ev = { id: eventId, couple, phone: String(f.phone || ''), event_type: eventType, event_date: eventDate, event_time: eventTime, total, advance, balance, venue: String(f.venue || '') };
  await gcalCreate(c, ev);
  const warn = conf.warnings.length ? `?warn=${encodeURIComponent('Booking created, but note: ' + conf.warnings.join('; '))}` : '';
  return c.redirect('/bookings' + warn, 302);
});

app.post('/bookings/:id/status', requireRole('owner', 'manager'), async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  const f = await c.req.parseBody();
  const status = String(f.status || '');
  if (!STATUSES.includes(status)) return c.text('Invalid status.', 400);
  await dbRun(c, 'UPDATE events SET status = ? WHERE id = ?', status, ev.id);
  if (status === 'Cancelled') await gcalDelete(c, ev);
  return c.redirect('/bookings', 302);
});

// Cancel an event: keeps the row visible with a Cancelled badge, but excludes
// it from money and dashboard totals (and from the calendar).
app.post('/bookings/:id/cancel', requireRole('owner', 'manager'), async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  if (ev.status === 'Cancelled') return c.redirect('/bookings', 302);
  await dbRun(c, "UPDATE events SET status = 'Cancelled' WHERE id = ?", ev.id);
  await gcalDelete(c, ev);
  return c.redirect('/bookings', 302);
});

// Reschedule: change the event date and time (shoots move with it).
app.get('/bookings/:id/reschedule', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  if (ev.status === 'Cancelled') return c.text('A cancelled event cannot be rescheduled. Change its status back first.', 400);
  return c.html(layout(user, 'bookings', `Reschedule — ${ev.couple}`, `
    <div class="panel"><h3>Reschedule ${esc(ev.couple)} (${esc(ev.event_type)})</h3>
    <p style="font-size:14px">Current: <b>${esc(ev.event_date)}</b>${ev.event_time ? ` at ${esc(ev.event_time)}` : ''}</p>
    <form method="POST" action="/bookings/${ev.id}/reschedule"><div class="form-grid">
      <div><label>New date *</label><input name="event_date" type="date" required value="${esc(ev.event_date)}"></div>
      <div><label>New time *</label><input name="event_time" type="time" required value="${esc(ev.event_time || '18:00')}"></div>
    </div><button type="submit">Reschedule</button> <a href="/bookings" style="margin-left:10px">Cancel</a></form></div>`));
});

app.post('/bookings/:id/reschedule', requireRole('owner', 'manager'), async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  if (ev.status === 'Cancelled') return c.text('A cancelled event cannot be rescheduled.', 400);
  const f = await c.req.parseBody();
  const eventDate = String(f.event_date || '').trim();
  const eventTime = String(f.event_time || '18:00').slice(0, 5) || '18:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return c.text('A valid new date is required.', 400);
  const conf = await findConflicts(c, eventDate, ev.photographer_id, ev.videographer_id, ev.id);
  if (conf.blocks.length) return c.text('Cannot reschedule: ' + conf.blocks.join('; '), 400);
  await dbRun(c, 'UPDATE events SET event_date = ?, event_time = ? WHERE id = ?', eventDate, eventTime, ev.id);
  await dbRun(c, 'UPDATE shoots SET shoot_date = ?, time = ? WHERE event_id = ? AND shoot_date = ?', eventDate, eventTime, ev.id, ev.event_date);
  await gcalUpdate(c, { ...ev, event_date: eventDate, event_time: eventTime });
  const warn = conf.warnings.length ? `?warn=${encodeURIComponent('Rescheduled, but note: ' + conf.warnings.join('; '))}` : '';
  return c.redirect('/bookings' + warn, 302);
});

// Record a balance payment: advance up, balance down; at 0 the balance is
// marked collected on the delivery record.
app.post('/bookings/:id/payment', requireRole('owner', 'manager'), async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ''), 'booking:payment');
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const amount = Math.floor(Number(f.amount) || 0);
  const ret = String(f.return || '/money');
  const safeRet = ret.startsWith('/delivery') ? '/delivery' : '/money';
  if (amount <= 0) return c.text('Enter a payment amount greater than 0.', 400);
  if (amount > ev.balance) return c.text(`Payment cannot exceed the balance due (${money(ev.balance)}).`, 400);
  const newAdvance = ev.advance + amount;
  const newBalance = ev.balance - amount;
  await dbRun(c, 'UPDATE events SET advance = ?, balance = ?, balance_due = ? WHERE id = ?', newAdvance, newBalance, newBalance > 0 ? ev.balance_due : 0, ev.id);
  if (newBalance === 0) await dbRun(c, 'UPDATE deliveries SET balance_collected = 1 WHERE event_id = ?', ev.id);
  return c.redirect(safeRet, 302);
});

// Edit event: prefilled form (owner only).
app.get('/bookings/:id/edit', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  const [pkgs, photographers, videographers] = await Promise.all([
    dbAll(c, 'SELECT * FROM packages ORDER BY price'),
    dbAll(c, "SELECT * FROM team WHERE role = 'photographer'"),
    dbAll(c, "SELECT * FROM team WHERE role = 'videographer'"),
  ]);
  const typeOpts = ['Mehndi', 'Baraat', 'Walima'].map((t) => `<option ${t === ev.event_type ? 'selected' : ''}>${t}</option>`).join('');
  return c.html(layout(user, 'bookings', `Edit event — ${ev.couple}`, `
    <div class="panel"><h3>Edit booking</h3>
    <form method="POST" action="/bookings/${ev.id}/edit"><div class="form-grid">
      <div><label>Couple names *</label><input name="couple" required value="${esc(ev.couple)}"></div>
      <div><label>Phone</label><input name="phone" value="${esc(ev.phone || '')}"></div>
      <div><label>CNIC *</label><input name="cnic" required placeholder="35202-1234567-1" inputmode="numeric" value="${ev.cnic ? fmtCnic(ev.cnic) : ''}"></div>
      <div><label>Event type *</label><select name="event_type">${typeOpts}</select></div>
      <div><label>Event date *</label><input name="event_date" type="date" required value="${esc(ev.event_date)}"></div>
      <div><label>Event time *</label><input name="event_time" type="time" required value="${esc(ev.event_time || '18:00')}"></div>
      <div><label>Package *</label><select name="package_id">${pkgs.map((p) => `<option value="${p.id}" ${p.id === ev.package_id ? 'selected' : ''}>${esc(p.name)} — ${money(p.price)}</option>`).join('')}</select></div>
      <div><label>Add-ons total (Rs)</label><input name="addons_total" type="number" min="0" value="${ev.addons_total}"></div>
      <div><label>Add-ons note</label><input name="addons_note" value="${esc(ev.addons_note || '')}"></div>
      <div><label>Advance received (Rs)</label><input name="advance" type="number" min="0" value="${ev.advance}"></div>
      <div><label>Status</label><select name="status">${STATUSES.map((s) => `<option ${s === ev.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div><label>Photographer</label><select name="photographer_id"><option value="">—</option>${photographers.map((t) => `<option value="${t.id}" ${t.id === ev.photographer_id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div><label>Videographer</label><select name="videographer_id"><option value="">—</option>${videographers.map((t) => `<option value="${t.id}" ${t.id === ev.videographer_id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div><label>Venue</label><input name="venue" value="${esc(ev.venue || '')}"></div>
      <div><label>Notes</label><input name="notes" value="${esc(ev.notes || '')}"></div>
    </div><button type="submit">Save changes</button> <a href="/bookings" style="margin-left:10px">Cancel</a></form></div>`));
});

app.post('/bookings/:id/edit', requireRole('owner', 'manager'), async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  const f = await c.req.parseBody();
  const couple = String(f.couple || '').trim();
  const eventType = String(f.event_type || '').trim();
  const eventDate = String(f.event_date || '').trim();
  const eventTime = String(f.event_time || '18:00').slice(0, 5) || '18:00';
  const packageId = Number(f.package_id);
  const addonsTotal = Math.max(0, Number(f.addons_total) || 0);
  const advance = Math.max(0, Number(f.advance) || 0);
  const status = String(f.status || '');
  const cnic = normCnic(f.cnic);
  if (!couple || !eventType || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !packageId || !STATUSES.includes(status)) {
    return c.text('Invalid booking: couple, event type, valid date, package and status are required.', 400);
  }
  if (!cnic) {
    return c.text('CNIC is required: enter the client’s 13-digit CNIC (with or without dashes).', 400);
  }
  const pkg = await dbFirst(c, 'SELECT * FROM packages WHERE id = ?', packageId);
  if (!pkg) return c.text('Unknown package.', 400);
  const total = pkg.price + addonsTotal;
  if (advance > total) return c.text('Advance cannot exceed the total.', 400);
  const balance = total - advance;
  const balanceDue = balance <= 0 ? 0 : ev.balance_due;
  const photographerId = f.photographer_id ? Number(f.photographer_id) : null;
  const videographerId = f.videographer_id ? Number(f.videographer_id) : null;
  const conf = await findConflicts(c, eventDate, photographerId, videographerId, ev.id);
  if (conf.blocks.length) return c.text('Cannot save: ' + conf.blocks.join('; '), 400);
  await dbRun(c, `UPDATE events SET couple = ?, phone = ?, cnic = ?, event_type = ?, event_date = ?, event_time = ?, package_id = ?, package_price = ?, addons_total = ?, addons_note = ?, total = ?, advance = ?, balance = ?, balance_due = ?, status = ?, photographer_id = ?, videographer_id = ?, venue = ?, notes = ? WHERE id = ?`,
    couple, String(f.phone || ''), cnic, eventType, eventDate, eventTime, packageId, pkg.price, addonsTotal, String(f.addons_note || ''), total, advance, balance, balanceDue, status, photographerId, videographerId, String(f.venue || ''), String(f.notes || ''), ev.id);
  // Keep shoots in step with the moved date/time.
  if (eventDate !== ev.event_date || eventTime !== (ev.event_time || '18:00')) {
    await dbRun(c, 'UPDATE shoots SET shoot_date = ?, time = ? WHERE event_id = ? AND shoot_date = ?', eventDate, eventTime, ev.id, ev.event_date);
  }
  const updated = { ...ev, couple, phone: String(f.phone || ''), event_type: eventType, event_date: eventDate, event_time: eventTime, total, advance, balance, venue: String(f.venue || ''), status };
  if (status === 'Cancelled') await gcalDelete(c, ev);
  else await gcalUpdate(c, updated);
  const warn = conf.warnings.length ? `?warn=${encodeURIComponent('Saved, but note: ' + conf.warnings.join('; '))}` : '';
  return c.redirect('/bookings' + warn, 302);
});

// Delete event + everything attached to it (owner only).
app.post('/bookings/:id/delete', requireRole('owner'), async (c) => {
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  const id = ev.id;
  await dbRun(c, 'DELETE FROM shoots WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM editing_jobs WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM albums WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM proofs WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM deliveries WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM costs WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM expenses WHERE event_id = ?', id);
  await dbRun(c, 'DELETE FROM events WHERE id = ?', id);
  return c.redirect('/bookings', 302);
});

// v3.1: owner-only "Send verification link" — creates a Didit session for
// the booking and shows the link to copy/send. If a pending session already
// exists, the same link is re-shown (no duplicate session). With no Didit
// keys configured, redirects with didit=not-connected.
app.post('/bookings/:id/verify', requireRole('owner'), async (c) => {
  const user = c.get('user');
  const ev = await dbFirst(c, 'SELECT * FROM events WHERE id = ?', c.req.param('id'));
  if (!ev) return c.text('Not found', 404);
  if (ev.status === 'Cancelled') return c.redirect('/bookings', 302);
  const cfg = await diditConfig(c);
  if (!cfg.apiKey || !cfg.workflowId) return c.redirect('/bookings?didit=not-connected', 302);
  if (ev.didit_status === 'pending' && ev.didit_session_url) {
    return c.html(layout(user, 'bookings', 'Verification link', `
      <div class="panel"><h3>Verification link — ${esc(ev.couple)}</h3>
      <p>A verification link is already open for this booking (status: pending). Share the same link again:</p>
      <p><input style="width:100%" readonly value="${esc(ev.didit_session_url)}" onclick="this.select()"></p>
      <p><a class="btn-small" href="/bookings">Back to bookings</a> ${ev.phone ? waBtn(ev.phone, `Assalam-o-Alaikum ${ev.couple}! Please verify your ID for your booking here: ${ev.didit_session_url}`, 'Send on WhatsApp') : ''}</p></div>`));
  }
  const res = await diditCreateSession(c, ev);
  if (!res.ok) {
    const why = res.reason === 'api-error' ? (res.detail || 'Didit API error')
      : res.reason === 'not-connected' ? 'Didit is not connected (add the API key and workflow ID in Settings).'
      : 'Network error — please try again.';
    return c.html(layout(user, 'bookings', 'Verification link', `
      <div class="panel"><h3>Verification link — ${esc(ev.couple)}</h3>
      <div class="alert">Didit could not create the verification session: ${esc(why)}</div>
      <p style="color:#9a958c;font-size:13px">Note: the Didit account balance is currently $0, so live checks are paused until the account is topped up. Sandbox testing is free.</p>
      <p><a class="btn-small" href="/bookings">Back to bookings</a></p></div>`));
  }
  await dbRun(c, "UPDATE events SET didit_status = 'pending', didit_session_id = ?, didit_session_url = ? WHERE id = ?", res.session_id, res.url, ev.id);
  return c.html(layout(user, 'bookings', 'Verification link', `
    <div class="panel"><h3>Verification link — ${esc(ev.couple)}</h3>
    <p>Share this link with the client (SMS / WhatsApp). They verify their NIC (both sides) + a face match in Didit; the booking's status updates automatically when they finish.</p>
    <p><input style="width:100%" readonly value="${esc(res.url)}" onclick="this.select()"></p>
    <p><a class="btn-small" href="/bookings">Back to bookings</a> ${ev.phone ? waBtn(ev.phone, `Assalam-o-Alaikum ${ev.couple}! Please verify your ID for your booking here: ${res.url}`, 'Send on WhatsApp') : ''}</p></div>`));
});

// Printable booking slip / receipt (owner + manager).
app.get('/bookings/:id/slip', requireRole('owner', 'manager'), async (c) => {
  const ev = await dbFirst(c, `SELECT e.*, p.name AS pkg FROM events e LEFT JOIN packages p ON p.id = e.package_id WHERE e.id = ?`, c.req.param('id'));
  if (!ev) return c.text('Event not found', 404);
  const studio = await getSetting(c, 'studio_name', 'Photo Studio Pipeline');
  const phone = await getSetting(c, 'studio_phone', '');
  const paymentMethods = await getSetting(c, 'payment_methods', 'Cash, Bank transfer, JazzCash');
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Booking slip - ${esc(ev.couple)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#f5f5f5;color:#111;padding:24px}
.slip{max-width:560px;margin:0 auto;background:#fff;border:1px solid #ddd;border-radius:8px;padding:28px}
h1{font-size:20px;margin:0 0 4px}.studio{font-size:13px;color:#555;margin-bottom:16px}
h2{font-size:15px;margin:18px 0 6px;border-top:1px solid #eee;padding-top:14px}
table{width:100%;border-collapse:collapse;margin:10px 0;font-size:14px}
td{padding:8px 0;border-top:1px solid #eee;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}
.total td{font-weight:700;border-top:2px solid #111}
.meta{font-size:14px;line-height:1.7}
button{background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:10px 18px;font-size:14px;font-weight:700;cursor:pointer}
a{color:#b97d0e}
@media print{body{background:#fff;padding:0}.slip{border:0;padding:0}.no-print{display:none}}
</style></head><body><div class="slip">
<h1>${esc(studio)}</h1><div class="studio">${esc(phone)} · Booking Receipt</div>
<div class="meta"><b>${esc(ev.couple)}</b><br>${esc(ev.event_type)} · ${esc(ev.event_date)}${ev.event_time ? ` at ${esc(ev.event_time)}` : ''}${ev.venue ? `<br>${esc(ev.venue)}` : ''}${ev.phone ? `<br>${esc(ev.phone)}` : ''}${ev.cnic ? `<br>CNIC: ${fmtCnic(ev.cnic)}` : ''}</div>
<h2>Charges</h2>
<table>
<tr><td>Package — ${esc(ev.pkg || '')}</td><td>${money(ev.package_price)}</td></tr>
<tr><td>Add-ons${ev.addons_note ? ` (${esc(ev.addons_note)})` : ''}</td><td>${money(ev.addons_total)}</td></tr>
<tr class="total"><td>Total</td><td>${money(ev.total)}</td></tr>
<tr><td>Advance paid</td><td>${money(ev.advance)}</td></tr>
<tr class="total"><td>Balance due</td><td>${money(ev.balance)}</td></tr>
</table>
<div class="meta">Status: <b>${esc(ev.status)}</b><br>ID verification: <b>${ev.didit_status === 'verified' ? 'Verified' : ev.didit_status === 'pending' ? 'Pending' : ev.didit_status === 'rejected' ? 'Rejected' : 'Not verified'}</b><br>Payment methods: ${esc(paymentMethods)}</div>
<p class="no-print" style="margin-top:20px"><button onclick="window.print()">Print slip</button> &nbsp;<a href="/bookings">Back to bookings</a></p>
<p style="font-size:13px;color:#555">Thank you for choosing ${esc(studio)}!</p>
</div></body></html>`);
});

// ---------- 3. Packages & pricing (owner only) ----------
app.get('/packages', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const pkgs = await dbAll(c, 'SELECT * FROM packages ORDER BY price');
  const addons = await dbAll(c, 'SELECT * FROM addons ORDER BY price');
  const pkgRows = pkgs.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${money(p.price)}</td><td>${p.days} day(s)</td><td>${esc(p.description || '')}</td></tr>`).join('');
  const adRows = addons.map((a) => `<tr><td>${esc(a.name)}</td><td>${money(a.price)}</td></tr>`).join('');
  return c.html(layout(user, 'packages', 'Packages & Pricing', `
    <div class="panel"><h3>Packages</h3><table><thead><tr><th>Name</th><th>Price</th><th>Days</th><th>Includes</th></tr></thead><tbody>${pkgRows}</tbody></table></div>
    <div class="panel"><h3>Add-ons</h3><table><thead><tr><th>Add-on</th><th>Rate</th></tr></thead><tbody>${adRows}</tbody></table></div>
    <p style="color:#9a958c;font-size:13px">Package price auto-fills the booking total; add-ons add on top. Edit packages from Settings.</p>`));
});

// ---------- 4. Team (owner only) ----------
const TEAM_ROLES = ['photographer', 'videographer', 'editor', 'assistant'];
const ATT_STATUSES = ['Present', 'Absent', 'Leave'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[(m || 1) - 1]}`;
}

app.get('/team', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const today = todayISO();
  const month = today.slice(0, 7);
  const weekAgo = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const [team, attAll, newIdem] = await Promise.all([
    dbAll(c, 'SELECT * FROM team ORDER BY role, name'),
    dbAll(c, 'SELECT team_member_id, date, status FROM attendance WHERE date >= ? OR substr(date, 1, 7) = ? ORDER BY date DESC', weekAgo, month),
    idemToken(c, 'team:new'),
  ]);
  // Workload per member — three grouped queries, not one per member (v3 perf).
  const [edJobs, phShoots, vdShoots] = await Promise.all([
    dbAll(c, "SELECT editor_id, COUNT(*) n, COALESCE(SUM(photo_count),0) p FROM editing_jobs WHERE stage != 'Ready for review' GROUP BY editor_id"),
    dbAll(c, 'SELECT photographer_id, COUNT(*) n FROM shoots WHERE photographer_id IS NOT NULL AND shoot_date >= ? GROUP BY photographer_id', today),
    dbAll(c, 'SELECT videographer_id, COUNT(*) n FROM shoots WHERE videographer_id IS NOT NULL AND shoot_date >= ? GROUP BY videographer_id', today),
  ]);
  const edMap = new Map(edJobs.map((j) => [j.editor_id, j]));
  const phMap = new Map(phShoots.map((s) => [s.photographer_id, s.n]));
  const vdMap = new Map(vdShoots.map((s) => [s.videographer_id, s.n]));
  const rows = team.map((t) => {
    let load = '';
    if (t.role === 'editor') {
      const j = edMap.get(t.id);
      load = j ? `${j.n} active jobs · ${j.p} photos` : 'No active jobs';
    } else if (t.role === 'photographer') {
      load = `${phMap.get(t.id) || 0} upcoming shoots`;
    } else if (t.role === 'videographer') {
      load = `${vdMap.get(t.id) || 0} upcoming shoots`;
    } else {
      load = '—';
    }
    const waText = `Assalam-o-Alaikum ${t.name}! This is Photo Studio Pipeline.`;
    const delBtn = user.role === 'owner'
      ? ` <form class="inline-form" method="POST" action="/team/${t.id}/delete" onsubmit="return confirm('Delete ${esc(t.name)} from the team?')"><button class="btn-small danger" type="submit">Delete</button></form>` : '';
    return `<tr><td><b>${esc(t.name)}</b></td><td>${esc(t.role)}</td><td>${esc(t.phone || '')}</td><td>${money(t.day_rate)}/day</td><td>${esc(t.skills || '')}</td><td>${load}</td><td><a class="btn-small" href="/team/${t.id}/edit">Edit</a> ${waBtn(t.phone, waText, 'WhatsApp')}${delBtn}</td></tr>`;
  });
  // Attendance: today's mark + present count this month + last-7-days history.
  // Grouped in JS from the single attAll query above — no per-member queries.
  const attByMember = new Map();
  for (const a of attAll) {
    if (!attByMember.has(a.team_member_id)) attByMember.set(a.team_member_id, []);
    attByMember.get(a.team_member_id).push(a);
  }
  const attRows = await Promise.all(team.map(async (t) => {
    const mine = attByMember.get(t.id) || [];
    const todayRow = mine.find((a) => a.date === today);
    const monthCount = mine.filter((a) => a.status === 'Present' && a.date.slice(0, 7) === month).length;
    const history = mine.filter((a) => a.date >= weekAgo);
    const hist = history.map((h) => `${shortDate(h.date)}: ${h.status}`).join(' · ') || 'No records';
    const todayBadge = todayRow ? `<span class="att att-${esc(todayRow.status)}">${esc(todayRow.status)}</span>` : '<span style="color:#9a958c">Not marked</span>';
    const buttons = (await Promise.all(ATT_STATUSES.map(async (s) => {
      const tok = await idemToken(c, 'attendance:owner');
      return `<form class="inline-form" method="POST" action="/team/${t.id}/attendance"><input type="hidden" name="_idem" value="${tok}"><input type="hidden" name="date" value="${today}"><input type="hidden" name="status" value="${s}"><button class="btn-small${todayRow && todayRow.status === s ? ' amber' : ''}" type="submit">${s}</button></form>`;
    }))).join(' ');
    return `<tr><td><b>${esc(t.name)}</b></td><td>${todayBadge}</td><td>${buttons}</td><td>Present this month: <b>${monthCount}</b></td><td style="font-size:13px">${esc(hist)}</td></tr>`;
  }));
  return c.html(layout(user, 'team', 'Team', `
    <div class="panel"><h3>Attendance — today (${today})</h3>
    <table><thead><tr><th>Member</th><th>Today</th><th>Mark</th><th>Present this month</th><th>Last 7 days</th></tr></thead><tbody>${attRows.join('')}</tbody></table></div>
    <input class="search" data-search="#tm" placeholder="Search team...">
    <table id="tm"><thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>Day rate</th><th>Skills</th><th>Current load</th><th>Actions</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <div class="panel"><h3>Add team member</h3>
    <form method="POST" action="/team/new"><input type="hidden" name="_idem" value="${newIdem}"><div class="form-grid">
      <div><label>Name *</label><input name="name" required></div>
      <div><label>Phone</label><input name="phone"></div>
      <div><label>Role *</label><select name="role">${TEAM_ROLES.map((r) => `<option value="${r}">${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select></div>
      <div><label>Day rate (Rs) *</label><input name="day_rate" type="number" min="0" required></div>
      <div><label>Skills</label><input name="skills"></div>
    </div><button type="submit">Add member</button></form></div>`));
});

app.post('/team/new', requireRole('owner', 'manager'), async (c) => {
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ''), 'team:new');
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const name = String(f.name || '').trim();
  const role = String(f.role || '').trim().toLowerCase();
  const dayRate = Number(f.day_rate);
  if (!name || !TEAM_ROLES.includes(role) || !Number.isFinite(dayRate) || dayRate < 0) {
    return c.text('Invalid member: name, a valid role and a day rate of 0 or more are required.', 400);
  }
  await dbRun(c, 'INSERT INTO team (name, phone, role, day_rate, skills) VALUES (?, ?, ?, ?, ?)',
    name, String(f.phone || ''), role, Math.floor(dayRate), String(f.skills || ''));
  return c.redirect('/team', 302);
});

app.get('/team/:id/edit', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const t = await dbFirst(c, 'SELECT * FROM team WHERE id = ?', c.req.param('id'));
  if (!t) return c.text('Member not found', 404);
  return c.html(layout(user, 'team', `Edit member — ${t.name}`, `
    <div class="panel"><h3>Edit team member</h3>
    <form method="POST" action="/team/${t.id}/edit"><div class="form-grid">
      <div><label>Name *</label><input name="name" required value="${esc(t.name)}"></div>
      <div><label>Phone</label><input name="phone" value="${esc(t.phone || '')}"></div>
      <div><label>Role *</label><select name="role">${TEAM_ROLES.map((r) => `<option value="${r}" ${r === t.role ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select></div>
      <div><label>Day rate (Rs) *</label><input name="day_rate" type="number" min="0" required value="${t.day_rate}"></div>
      <div><label>Skills</label><input name="skills" value="${esc(t.skills || '')}"></div>
    </div><button type="submit">Save changes</button> <a href="/team" style="margin-left:10px">Cancel</a></form></div>`));
});

app.post('/team/:id/edit', requireRole('owner', 'manager'), async (c) => {
  const t = await dbFirst(c, 'SELECT * FROM team WHERE id = ?', c.req.param('id'));
  if (!t) return c.text('Member not found', 404);
  const f = await c.req.parseBody();
  const name = String(f.name || '').trim();
  const role = String(f.role || '').trim().toLowerCase();
  const dayRate = Number(f.day_rate);
  if (!name || !TEAM_ROLES.includes(role) || !Number.isFinite(dayRate) || dayRate < 0) {
    return c.text('Invalid member: name, a valid role and a day rate of 0 or more are required.', 400);
  }
  await dbRun(c, 'UPDATE team SET name = ?, phone = ?, role = ?, day_rate = ?, skills = ? WHERE id = ?',
    name, String(f.phone || ''), role, Math.floor(dayRate), String(f.skills || ''), t.id);
  return c.redirect('/team', 302);
});

app.post('/team/:id/delete', requireRole('owner'), async (c) => {
  const user = c.get('user');
  const t = await dbFirst(c, 'SELECT * FROM team WHERE id = ?', c.req.param('id'));
  if (!t) return c.text('Member not found', 404);
  const jobs = await dbFirst(c, 'SELECT COUNT(*) n FROM editing_jobs WHERE editor_id = ?', t.id);
  const shoots = await dbFirst(c, 'SELECT COUNT(*) n FROM shoots WHERE photographer_id = ? OR videographer_id = ?', t.id, t.id);
  const login = await dbFirst(c, 'SELECT COUNT(*) n FROM users WHERE team_member_id = ?', t.id);
  const reasons = [];
  if (jobs.n > 0) reasons.push(`${jobs.n} assigned editing job(s)`);
  if (shoots.n > 0) reasons.push(`${shoots.n} assigned shoot(s)`);
  if (login.n > 0) reasons.push('a login account is linked to this member');
  if (reasons.length > 0) {
    return c.html(layout(user, 'team', 'Cannot delete member',
      `<div class="alert">Cannot delete <b>${esc(t.name)}</b>: ${esc(reasons.join(', '))}. Reassign or finish that work first, then delete.</div><p><a href="/team">Back to team</a></p>`), 400);
  }
  await dbRun(c, 'DELETE FROM attendance WHERE team_member_id = ?', t.id);
  await dbRun(c, 'DELETE FROM team WHERE id = ?', t.id);
  return c.redirect('/team', 302);
});

app.post('/team/:id/attendance', requireRole('owner', 'manager'), async (c) => {
  const t = await dbFirst(c, 'SELECT * FROM team WHERE id = ?', c.req.param('id'));
  if (!t) return c.text('Member not found', 404);
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ''), 'attendance:owner');
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const date = String(f.date || '') || todayISO();
  const status = String(f.status || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !ATT_STATUSES.includes(status)) {
    return c.text('Invalid attendance: a valid date and Present, Absent or Leave are required.', 400);
  }
  await dbRun(c, `INSERT INTO attendance (team_member_id, date, status, note) VALUES (?, ?, ?, ?)
    ON CONFLICT(team_member_id, date) DO UPDATE SET status = excluded.status, note = excluded.note`,
    t.id, date, status, String(f.note || ''));
  return c.redirect('/team', 302);
});

// Self-attendance: an editor or photographer marks their OWN attendance for
// today from their dashboard. Owner/manager marking is on the Team page.
app.post('/attendance/self', requireRole('editor', 'photographer'), async (c) => {
  const user = c.get('user');
  if (!user.team_member_id) return c.text('No team member is linked to this login.', 400);
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ''), 'attendance:self');
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const status = String(f.status || '');
  if (!ATT_STATUSES.includes(status)) return c.text('Invalid attendance status.', 400);
  await dbRun(c, `INSERT INTO attendance (team_member_id, date, status, note) VALUES (?, ?, ?, '')
    ON CONFLICT(team_member_id, date) DO UPDATE SET status = excluded.status`,
    user.team_member_id, todayISO(), status);
  return c.redirect('/dashboard', 302);
});

// ---------- 5. Shoot calendar (owner + photographer, scoped) ----------
app.get('/calendar', requireRole('owner', 'manager', 'photographer'), async (c) => {
  const user = c.get('user');
  const scoped = user.role === 'photographer';
  const shoots = scoped
    ? await dbAll(c, `SELECT s.*, e.couple, e.event_type FROM shoots s JOIN events e ON e.id = s.event_id WHERE s.photographer_id = ? AND e.status != 'Cancelled' ORDER BY s.shoot_date`, user.team_member_id)
    : await dbAll(c, `SELECT s.*, e.couple, e.event_type, t.name AS photographer FROM shoots s JOIN events e ON e.id = s.event_id LEFT JOIN team t ON t.id = s.photographer_id WHERE e.status != 'Cancelled' ORDER BY s.shoot_date`);
  // Clash check: same photographer, same date, different venues (owner view).
  const clashKeys = new Set();
  if (!scoped) {
    const seen = new Map();
    for (const s of shoots) {
      const key = `${s.photographer_id}|${s.shoot_date}`;
      if (seen.has(key) && seen.get(key) !== (s.venue || '')) clashKeys.add(s.id);
      else seen.set(key, s.venue || '');
    }
  }
  const rows = shoots.map((s) => {
    const list = JSON.parse(s.checklist || '[]');
    const checks = list.map((it, i) => `<label style="display:block;font-size:13px"><input type="checkbox" ${it.done ? 'checked' : ''} onchange="toggleCheck(${s.id},${i},this.checked)"> ${esc(it.item)}</label>`).join('');
    const clash = clashKeys.has(s.id)
      ? '<div class="red">CLASH: same photographer, two venues this day</div>'
      : (s.clash_resolved ? '<div class="green">Clash resolved</div>' : '');
    return `<tr><td>${esc(s.shoot_date)}<br>${esc(s.time || '')}</td><td><b>${esc(s.couple)}</b> — ${esc(s.event_type)}</td><td>${esc(s.venue || '')}</td><td>${scoped ? '' : esc(s.photographer || '—')}</td><td>${checks}${clash}${s.notes ? `<div style="font-size:12px;color:#9a958c">${esc(s.notes)}</div>` : ''}</td></tr>`;
  }).join('');
  return c.html(layout(user, 'calendar', 'Shoot Calendar', `
    ${scoped ? '<p style="color:#9a958c;font-size:13px">Your shoots only — date, venue and checklist.</p>' : ''}
    <input class="search" data-search="#cal" placeholder="Search shoots...">
    <table id="cal"><thead><tr><th>Date · Time</th><th>Event</th><th>Venue</th>${scoped ? '' : '<th>Photographer</th>'}<th>Equipment checklist</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No shoots.</td></tr>'}</tbody></table>
    <script>
    async function toggleCheck(shootId, idx, done){
      await fetch('/calendar/checklist/'+shootId, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({index: idx, done: done})});
    }
    </script>`));
});

app.post('/calendar/checklist/:id', requireRole('owner', 'manager', 'photographer'), async (c) => {
  const user = c.get('user');
  const shoot = await dbFirst(c, 'SELECT * FROM shoots WHERE id = ?', c.req.param('id'));
  if (!shoot) return c.text('Shoot not found', 404);
  if (user.role === 'photographer' && shoot.photographer_id !== user.team_member_id) {
    return c.text('Not your shoot', 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const list = JSON.parse(shoot.checklist || '[]');
  const idx = Number(body.index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return c.text('Bad item', 400);
  list[idx].done = !!body.done;
  await dbRun(c, 'UPDATE shoots SET checklist = ? WHERE id = ?', JSON.stringify(list), shoot.id);
  return c.json({ ok: true });
});

// ---------- 6. Editing queue (owner + editor, scoped) ----------
const STAGES = ['Unedited', 'Editing', 'Colour grade', 'Ready for review'];

app.get('/editing', requireRole('owner', 'manager', 'editor'), async (c) => {
  const user = c.get('user');
  const today = todayISO();
  const scoped = user.role === 'editor';
  const jobs = scoped
    ? await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date FROM editing_jobs j JOIN events e ON e.id = j.event_id WHERE j.editor_id = ? ORDER BY j.due_date`, user.team_member_id)
    : await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date, t.name AS editor FROM editing_jobs j JOIN events e ON e.id = j.event_id LEFT JOIN team t ON t.id = j.editor_id ORDER BY j.due_date`);
  const rows = jobs.map((j) => {
    const overdue = j.due_date < today && j.stage !== 'Ready for review';
    return `<tr><td><b>${esc(j.couple)}</b><br>${esc(j.event_type)} · ${esc(j.event_date)}</td>
    <td>${scoped ? '' : esc(j.editor || '—')}</td><td>${j.photo_count}</td>
    <td><form method="POST" action="/editing/${j.id}/stage"><select name="stage" onchange="this.form.submit()">
    ${STAGES.map((s) => `<option ${s === j.stage ? 'selected' : ''}>${s}</option>`).join('')}</select></form></td>
    <td class="${overdue ? 'red' : ''}">${esc(j.due_date)}${overdue ? ' OVERDUE' : ''}</td></tr>`;
  }).join('');
  const wl = scoped ? '' : await (async () => {
    const w = await dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos FROM team t
      LEFT JOIN editing_jobs j ON j.editor_id = t.id AND j.stage != 'Ready for review' WHERE t.role='editor' GROUP BY t.id`);
    return `<div class="panel"><h3>Editor workload</h3>${w.map((x) => `<div style="font-size:14px;margin:4px 0">${esc(x.name)} — ${x.jobs} jobs · ${x.photos} photos</div>`).join('')}</div>`;
  })();
  return c.html(layout(user, 'editing', 'Editing Queue', `
    ${scoped ? '<p style="color:#9a958c;font-size:13px">Your assigned jobs only. No money figures here.</p>' : wl}
    <input class="search" data-search="#ed" placeholder="Search jobs...">
    <table id="ed"><thead><tr><th>Event</th>${scoped ? '' : '<th>Editor</th>'}<th>Photos</th><th>Stage</th><th>Due</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No jobs.</td></tr>'}</tbody></table>`));
});

app.post('/editing/:id/stage', requireRole('owner', 'manager', 'editor'), async (c) => {
  const user = c.get('user');
  const job = await dbFirst(c, 'SELECT * FROM editing_jobs WHERE id = ?', c.req.param('id'));
  if (!job) return c.text('Job not found', 404);
  if (user.role === 'editor' && job.editor_id !== user.team_member_id) {
    return c.text('Not your job', 403);
  }
  const f = await c.req.parseBody();
  const stage = String(f.stage || '');
  if (!STAGES.includes(stage)) return c.text('Invalid stage.', 400);
  await dbRun(c, 'UPDATE editing_jobs SET stage = ?, updated_at = ? WHERE id = ?', stage, todayISO(), job.id);
  return c.redirect('/editing', 302);
});

// ---------- 7. Album pipeline (owner + manager) ----------
app.get('/albums', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const today = todayISO();
  const albums = await dbAll(c, `SELECT a.*, e.couple, e.event_type FROM albums a JOIN events e ON e.id = a.event_id ORDER BY a.due_date`);
  const freeRounds = Number(await getSetting(c, 'free_revision_rounds', '2'));
  const rows = albums.map((a) => {
    const overdue = a.due_date < today && a.delivery_status !== 'Delivered';
    const collectedBtn = a.delivery_status === 'Delivered'
      ? '<span class="green">Collected</span>'
      : `<form class="inline-form" method="POST" action="/albums/${a.id}/collected" onsubmit="return confirm('Mark this album as collected by the client?')"><button class="btn-small" type="submit">Mark album collected</button></form>`;
    return `<tr><td><b>${esc(a.couple)}</b><br>${esc(a.event_type)}</td><td>${esc(a.spec)} · ${a.pages} pages</td>
    <td>${esc(a.design_status)}<br><span style="color:#9a958c">proof ${esc(a.proof_sent_date || 'not sent')}</span></td>
    <td>${a.revision_rounds} rounds (${freeRounds} free)${a.revision_charge > 0 ? `<br><span class="red">Extra charge ${money(a.revision_charge)}</span>` : ''}</td>
    <td>${esc(a.print_status)}</td><td>${esc(a.delivery_status)}</td>
    <td class="${overdue ? 'red' : ''}">${esc(a.due_date)}${overdue ? ' OVERDUE' : ''}</td>
    <td>${collectedBtn}</td></tr>`;
  }).join('');
  return c.html(layout(user, 'albums', 'Album Pipeline', `
    <input class="search" data-search="#al" placeholder="Search albums...">
    <table id="al"><thead><tr><th>Event</th><th>Album spec</th><th>Design</th><th>Revisions</th><th>Print</th><th>Delivery</th><th>Due</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>
    <p style="color:#9a958c;font-size:13px">Revision policy: ${freeRounds} rounds free, then ${money(await getSetting(c, 'extra_revision_charge', '2000'))} per extra round.</p>`));
});

// Mark an album as collected by the client (owner + manager). Also stamps the
// delivery record so the Delivery page agrees.
app.post('/albums/:id/collected', requireRole('owner', 'manager'), async (c) => {
  const a = await dbFirst(c, 'SELECT * FROM albums WHERE id = ?', c.req.param('id'));
  if (!a) return c.text('Album not found', 404);
  await dbRun(c, "UPDATE albums SET delivery_status = 'Delivered' WHERE id = ?", a.id);
  await dbRun(c, 'UPDATE deliveries SET album_handover_date = COALESCE(album_handover_date, ?) WHERE event_id = ?', todayISO(), a.event_id);
  return c.redirect('/albums', 302);
});

// ---------- 8. Client proofing (owner + editor, scoped) ----------
app.get('/proofing', requireRole('owner', 'manager', 'editor'), async (c) => {
  const user = c.get('user');
  const scoped = user.role === 'editor';
  const proofs = scoped
    ? await dbAll(c, `SELECT p.*, e.couple, e.event_type FROM proofs p JOIN events e ON e.id = p.event_id
      WHERE e.id IN (SELECT event_id FROM editing_jobs WHERE editor_id = ?) ORDER BY e.event_date`, user.team_member_id)
    : await dbAll(c, `SELECT p.*, e.couple, e.event_type FROM proofs p JOIN events e ON e.id = p.event_id ORDER BY e.event_date`);
  const rows = proofs.map((p) => `<tr><td><b>${esc(p.couple)}</b><br>${esc(p.event_type)}</td>
    <td><span class="badge b-${p.status === 'Approved' ? 'Settled' : p.status === 'Awaiting client' ? 'Proofing' : 'Enquiry'}">${esc(p.status)}</span></td>
    <td><code>/proof/${p.event_id}</code><br>Code: <b>${esc(p.share_code)}</b></td>
    <td>${esc(p.selections || '—')}</td><td>${esc(p.revision_notes || '—')}</td></tr>`).join('');
  return c.html(layout(user, 'proofing', 'Client Proofing', `
    ${scoped ? '<p style="color:#9a958c;font-size:13px">Proofing status of your assigned jobs only.</p>' : ''}
    <input class="search" data-search="#pr" placeholder="Search proofs...">
    <table id="pr"><thead><tr><th>Event</th><th>Status</th><th>Share link + code</th><th>Client selections</th><th>Revision notes</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No proofs.</td></tr>'}</tbody></table>`));
});

// ---------- 9. Delivery (owner + manager) ----------
app.get('/delivery', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const today = todayISO();
  const rows = await dbAll(c, `SELECT d.*, e.id AS event_id, e.couple, e.event_type, e.event_date, e.status, e.balance, a.due_date AS album_due, a.id AS album_id, a.delivery_status AS album_status
    FROM deliveries d JOIN events e ON e.id = d.event_id LEFT JOIN albums a ON a.event_id = e.id ORDER BY e.event_date`);
  const body = (await Promise.all(rows.map(async (d) => {
    const previewDue = new Date(new Date(d.event_date).getTime() + d.preview_sla_weeks * 7 * 864e5).toISOString().slice(0, 10);
    const previewLate = !d.soft_copy_date && previewDue < today && d.status !== 'Booked';
    const albumLate = !d.album_handover_date && d.album_due && d.album_due < today;
    const payTok = await idemToken(c, 'booking:payment');
    const albumAction = d.album_handover_date
      ? `<span class="green">Collected</span>`
      : `<form class="inline-form" method="POST" action="/albums/${d.album_id}/collected" onsubmit="return confirm('Mark this album as collected by the client?')"><button class="btn-small" type="submit">Mark album collected</button></form>`;
    const payAction = d.balance_collected
      ? '<span class="green">Collected</span>'
      : (d.balance > 0
        ? `<form class="inline-form" method="POST" action="/bookings/${d.event_id}/payment"><input type="hidden" name="_idem" value="${payTok}"><input type="hidden" name="return" value="/delivery"><input name="amount" type="number" min="1" max="${d.balance}" placeholder="Rs" style="width:90px" required> <button class="btn-small" type="submit">Record balance payment</button></form><div style="font-size:12px;color:#9a958c">Balance due: ${money(d.balance)}</div>`
        : 'No balance');
    return `<tr><td><b>${esc(d.couple)}</b><br>${esc(d.event_type)} · ${esc(d.event_date)}</td>
    <td>${d.soft_copy_method ? `${esc(d.soft_copy_method)}<br>${esc(d.soft_copy_date || '')}` : `<span class="${previewLate ? 'red' : ''}">Pending${previewLate ? ' — preview SLA missed' : ''}</span><br><span style="color:#9a958c">preview target ${previewDue}</span>`}</td>
    <td>${d.album_handover_date ? `${esc(d.album_handover_date)}<br>to ${esc(d.receiver_name || '')}<br><span style="color:#9a958c">${esc(d.signature_note || '')}</span>` : `<span class="${albumLate ? 'red' : ''}">Pending${albumLate ? ' — album SLA missed' : ''}</span>`}</td>
    <td>${d.balance_collected ? '<span class="green">Collected</span>' : 'Not collected'}</td>
    <td>${albumAction}<br><br>${payAction}</td></tr>`;
  }))).join('');
  return c.html(layout(user, 'delivery', 'Delivery', `
    <input class="search" data-search="#dv" placeholder="Search deliveries...">
    <table id="dv"><thead><tr><th>Event</th><th>Soft copy</th><th>Album handover</th><th>Balance</th><th>Actions</th></tr></thead><tbody>${body}</tbody></table>
    <p style="color:#9a958c;font-size:13px">SLA targets: edited preview in ${await getSetting(c, 'preview_sla_weeks', '4')} weeks, album in ${await getSetting(c, 'album_sla_weeks', '6')} weeks.</p>`));
});

// ---------- 10. Money & P&L (owner + manager) ----------
app.get('/money', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const [events, costs, expTotal] = await Promise.all([
    dbAll(c, "SELECT * FROM events WHERE status != 'Cancelled' ORDER BY event_date"),
    dbAll(c, 'SELECT event_id, COALESCE(SUM(amount),0) total, COALESCE(SUM(CASE WHEN paid=1 THEN amount ELSE 0 END),0) paid FROM costs GROUP BY event_id'),
    dbFirst(c, 'SELECT COALESCE(SUM(amount),0) s FROM expenses'),
  ]);
  const costByEvent = new Map(costs.map((r) => [r.event_id, r]));
  let totalPackage = 0, totalAdvance = 0, totalOutstanding = 0, totalProfit = 0, costsPaid = 0;
  const revByMonth = {};
  const rows = (await Promise.all(events.map(async (e) => {
    const cost = costByEvent.get(e.id) || { total: 0, paid: 0 };
    const profit = e.total - cost.total;
    totalPackage += e.total; totalAdvance += e.advance; totalProfit += profit; costsPaid += cost.paid;
    if (e.balance_due) totalOutstanding += e.balance;
    const m = e.event_date.slice(0, 7);
    revByMonth[m] = (revByMonth[m] || 0) + e.total;
    const payForm = e.balance > 0
      ? `<form class="inline-form" method="POST" action="/bookings/${e.id}/payment"><input type="hidden" name="_idem" value="${await idemToken(c, 'booking:payment')}"><input type="hidden" name="return" value="/money"><input name="amount" type="number" min="1" max="${e.balance}" placeholder="Rs" style="width:90px" required> <button class="btn-small" type="submit">Record balance payment</button></form>`
      : '<span class="green">Settled</span>';
    return `<tr><td><b>${esc(e.couple)}</b><br>${esc(e.event_type)} · ${esc(e.event_date)}</td>
    <td>${money(e.total)}</td><td>${money(cost.total)}</td><td class="${profit >= 0 ? 'green' : 'red'}">${money(profit)}</td>
    <td>${money(e.advance)}</td><td>${e.balance > 0 ? money(e.balance) : '—'}${e.balance_due ? ' (due)' : e.balance > 0 ? ' (upcoming)' : ''}</td><td>${payForm}</td></tr>`;
  }))).join('');
  const netCash = totalAdvance - expTotal.s - costsPaid;
  const months = Object.keys(revByMonth).sort();
  const maxRev = Math.max(1, ...months.map((m) => revByMonth[m]));
  const chart = months.map((m) => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:13px"><span>${m}</span><span>${money(revByMonth[m])}</span></div><div class="bar"><div style="width:${Math.round((revByMonth[m] / maxRev) * 100)}%"></div></div></div>`).join('');
  return c.html(layout(user, 'money', 'Money & P&L', `
    <div class="cards">
      <div class="card"><div class="k">Total package value</div><div class="v">${money(totalPackage)}</div></div>
      <div class="card"><div class="k">Advance received</div><div class="v">${money(totalAdvance)}</div></div>
      <div class="card"><div class="k">Outstanding (due)</div><div class="v amber">${money(totalOutstanding)}</div></div>
      <div class="card"><div class="k">Total event profit</div><div class="v green">${money(totalProfit)}</div></div>
      <div class="card"><div class="k">General expenses</div><div class="v">${money(expTotal.s)}</div></div>
      <div class="card"><div class="k">Net cash</div><div class="v">${money(netCash)}</div></div>
    </div>
    <div class="panel"><h3>Monthly revenue (by event date)</h3>${chart}</div>
    <div class="panel"><h3>Per-event P&L</h3>
    <p style="color:#9a958c;font-size:13px;margin-top:0">Profit = package − team − printing − travel. Net cash = advance received − general expenses − costs paid so far.</p>
    <table><thead><tr><th>Event</th><th>Package</th><th>Costs</th><th>Profit</th><th>Advance</th><th>Balance</th><th>Payment</th></tr></thead><tbody>${rows}</tbody></table></div>`));
});

// ---------- 11. Expenses (owner + manager) ----------
app.get('/expenses', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const expenses = await dbAll(c, `SELECT x.*, e.couple FROM expenses x LEFT JOIN events e ON e.id = x.event_id ORDER BY x.expense_date DESC`);
  const total = expenses.reduce((s, x) => s + x.amount, 0);
  const rows = expenses.map((x) => `<tr><td>${esc(x.expense_date)}</td><td>${esc(x.category)}</td><td>${money(x.amount)}</td><td>${x.couple ? esc(x.couple) : 'General studio'}</td><td>${esc(x.note || '')}</td><td><form class="inline-form" method="POST" action="/expenses/${x.id}/delete" onsubmit="return confirm('Delete this expense?')"><button class="btn-small danger" type="submit">Delete</button></form></td></tr>`).join('');
  const events = await dbAll(c, "SELECT id, couple FROM events WHERE status != 'Cancelled' ORDER BY event_date");
  const newIdem = await idemToken(c, 'expense:new');
  return c.html(layout(user, 'expenses', 'Expenses', `
    <div class="cards"><div class="card"><div class="k">Total expenses</div><div class="v">${money(total)}</div></div></div>
    <input class="search" data-search="#ex" placeholder="Search expenses...">
    <table id="ex"><thead><tr><th>Date</th><th>Category</th><th>Amount</th><th>Event</th><th>Note</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="panel" style="margin-top:18px"><h3>Log expense</h3>
    <form method="POST" action="/expenses/new"><input type="hidden" name="_idem" value="${newIdem}"><div class="form-grid">
      <div><label>Category *</label><select name="category"><option>Equipment</option><option>Travel</option><option>Printing</option><option>Studio rent</option><option>Misc</option></select></div>
      <div><label>Amount (Rs) *</label><input name="amount" type="number" min="1" required></div>
      <div><label>Date *</label><input name="expense_date" type="date" value="${todayISO()}" required></div>
      <div><label>Event (optional)</label><select name="event_id"><option value="">General studio</option>${events.map((e) => `<option value="${e.id}">${esc(e.couple)}</option>`).join('')}</select></div>
      <div><label>Note</label><input name="note"></div>
    </div><button type="submit">Add expense</button></form></div>`));
});

app.post('/expenses/new', requireRole('owner', 'manager'), async (c) => {
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ''), 'expense:new');
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const amount = Number(f.amount);
  const date = String(f.expense_date || '');
  const category = String(f.category || '').trim();
  if (!category || !Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return c.text('Invalid expense: category, positive amount and valid date required.', 400);
  }
  await dbRun(c, 'INSERT INTO expenses (category, amount, event_id, expense_date, note) VALUES (?, ?, ?, ?, ?)',
    category, Math.floor(amount), f.event_id ? Number(f.event_id) : null, date, String(f.note || ''));
  return c.redirect('/expenses', 302);
});

// Delete an expense (owner + manager; full CRUD on every list).
app.post('/expenses/:id/delete', requireRole('owner', 'manager'), async (c) => {
  const x = await dbFirst(c, 'SELECT * FROM expenses WHERE id = ?', c.req.param('id'));
  if (!x) return c.text('Expense not found', 404);
  await dbRun(c, 'DELETE FROM expenses WHERE id = ?', x.id);
  return c.redirect('/expenses', 302);
});

// ---------- 12. Reminders (owner + manager) ----------
app.get('/reminders', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const studio = await getSetting(c, 'studio_name', 'Photo Studio Pipeline');
  const phone = await getSetting(c, 'studio_phone', '');
  const due = await dbAll(c, "SELECT * FROM events WHERE balance_due = 1 AND balance > 0 AND status != 'Cancelled' ORDER BY balance DESC");
  const proofReady = await dbAll(c, `SELECT e.* FROM events e JOIN proofs p ON p.event_id = e.id WHERE p.status = 'Sent' AND e.status != 'Cancelled'`);
  const deliveryReady = await dbAll(c, `SELECT e.* FROM events e JOIN albums a ON a.event_id = e.id WHERE a.print_status = 'Printed' AND a.delivery_status = 'Pending' AND e.status != 'Cancelled'`);
  const upcoming = await dbAll(c, "SELECT * FROM events WHERE status = ? AND event_date >= ? ORDER BY event_date LIMIT 5", 'Booked', todayISO());
  const wa = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
  const card = (title, text) => `<div class="panel"><h3>${title}</h3><p style="white-space:pre-wrap;font-size:14px">${esc(text)}</p>
    <p><a href="${wa(text)}" target="_blank" rel="noopener">Open in WhatsApp</a> · <button type="button" onclick="navigator.clipboard.writeText(${JSON.stringify(text).replace(/</g, '\\u003c')});this.textContent='Copied';">Copy text</button></p></div>`;
  const sections = [];
  for (const e of due) {
    sections.push(card(`Balance due — ${e.couple} (${money(e.balance)})`,
      `Assalam-o-Alaikum ${e.couple}! This is ${studio}. A gentle reminder that a balance of ${money(e.balance)} is due for your ${e.event_type} (${e.event_date}). You can pay by cash, bank transfer or JazzCash. Thank you! ${phone}`));
  }
  for (const e of proofReady) {
    sections.push(card(`Proof ready — ${e.couple}`,
      `Assalam-o-Alaikum ${e.couple}! Your proof gallery for the ${e.event_type} (${e.event_date}) is ready. Please review your photos and share your favourites and any revision notes with us. — ${studio} ${phone}`));
  }
  for (const e of deliveryReady) {
    sections.push(card(`Delivery ready — ${e.couple}`,
      `Assalam-o-Alaikum ${e.couple}! Great news — your album for the ${e.event_type} (${e.event_date}) is printed and ready for collection. Please visit the studio at your convenience. — ${studio} ${phone}`));
  }
  for (const e of upcoming) {
    sections.push(card(`Shoot-day reminder — ${e.couple} (${e.event_date})`,
      `Assalam-o-Alaikum ${e.couple}! Reminder: your ${e.event_type} shoot is on ${e.event_date} at ${e.venue || 'the venue'}. Our team will arrive on time. Please keep the venue contact handy. — ${studio} ${phone}`));
  }
  return c.html(layout(user, 'reminders', 'Reminders', `
    <p style="color:#9a958c;font-size:13px">WhatsApp-ready texts with real amounts and dates filled in. One tap to copy, or open directly in WhatsApp.</p>
    ${sections.join('') || '<div class="panel">No reminders pending.</div>'}`));
});

// ---------- 13. Reports & exports (owner + manager) ----------
function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

app.get('/reports', requireRole('owner', 'manager'), async (c) => {
  const user = c.get('user');
  const type = c.req.query('type') || 'pending';
  let title = '', head = '', rows = '';
  if (type === 'pending') {
    title = 'Pending deliveries';
    const data = await dbAll(c, `SELECT e.couple, e.event_type, e.event_date, e.status, a.due_date FROM events e
      JOIN albums a ON a.event_id = e.id WHERE a.delivery_status != 'Delivered' AND e.status != 'Cancelled' ORDER BY a.due_date`);
    head = '<tr><th>Event</th><th>Type</th><th>Event date</th><th>Status</th><th>Album due</th></tr>';
    rows = data.map((d) => `<tr><td>${esc(d.couple)}</td><td>${esc(d.event_type)}</td><td>${esc(d.event_date)}</td><td>${esc(d.status)}</td><td>${esc(d.due_date)}</td></tr>`).join('');
  } else if (type === 'workload') {
    title = 'Editor workload';
    const data = await dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos FROM team t
      LEFT JOIN editing_jobs j ON j.editor_id = t.id WHERE t.role='editor' GROUP BY t.id ORDER BY photos DESC`);
    head = '<tr><th>Editor</th><th>Jobs</th><th>Photos</th></tr>';
    rows = data.map((d) => `<tr><td>${esc(d.name)}</td><td>${d.jobs}</td><td>${d.photos}</td></tr>`).join('');
  } else if (type === 'pl') {
    title = 'Monthly P&L';
    const rev = await dbAll(c, "SELECT substr(event_date,1,7) m, COALESCE(SUM(total),0) revenue FROM events WHERE status != 'Cancelled' GROUP BY m ORDER BY m");
    const exp = await dbAll(c, "SELECT substr(expense_date,1,7) m, COALESCE(SUM(amount),0) expenses FROM expenses GROUP BY m");
    const expMap = new Map(exp.map((e) => [e.m, e.expenses]));
    head = '<tr><th>Month</th><th>Revenue</th><th>Expenses</th><th>Net</th></tr>';
    rows = rev.map((r) => `<tr><td>${r.m}</td><td>${money(r.revenue)}</td><td>${money(expMap.get(r.m) || 0)}</td><td>${money(r.revenue - (expMap.get(r.m) || 0))}</td></tr>`).join('');
  } else if (type === 'statement') {
    title = 'Per-client statements';
    const data = await dbAll(c, "SELECT couple, event_type, event_date, total, advance, balance, status FROM events WHERE status != 'Cancelled' ORDER BY event_date");
    head = '<tr><th>Client</th><th>Event</th><th>Date</th><th>Total</th><th>Advance</th><th>Balance</th><th>Status</th></tr>';
    rows = data.map((d) => `<tr><td>${esc(d.couple)}</td><td>${esc(d.event_type)}</td><td>${esc(d.event_date)}</td><td>${money(d.total)}</td><td>${money(d.advance)}</td><td>${money(d.balance)}</td><td>${esc(d.status)}</td></tr>`).join('');
  } else if (type === 'payments') {
    title = 'Team payment sheet';
    const data = await dbAll(c, `SELECT c.category, c.note, c.amount, c.paid, e.couple FROM costs c JOIN events e ON e.id = c.event_id WHERE e.status != 'Cancelled' ORDER BY c.paid, e.event_date`);
    head = '<tr><th>Event</th><th>Cost</th><th>Detail</th><th>Amount</th><th>Paid?</th></tr>';
    rows = data.map((d) => `<tr><td>${esc(d.couple)}</td><td>${esc(d.category)}</td><td>${esc(d.note || '')}</td><td>${money(d.amount)}</td><td>${d.paid ? 'Yes' : 'No'}</td></tr>`).join('');
  }
  const tabs = [['pending', 'Pending deliveries'], ['workload', 'Editor workload'], ['pl', 'Monthly P&L'], ['statement', 'Client statements'], ['payments', 'Team payments']]
    .map(([t, l]) => `<a href="/reports?type=${t}" style="margin-right:14px;${t === type ? 'font-weight:700;color:#f5a623' : ''}">${l}</a>`).join('');
  return c.html(layout(user, 'reports', 'Reports & Exports', `
    <p class="report-tabs">${tabs}</p>
    <div class="panel"><h3>${title}</h3><table><thead>${head}</thead><tbody>${rows || '<tr><td>No data.</td></tr>'}</tbody></table>
    <p class="no-print" style="margin-top:12px"><a href="/reports.csv?type=${type}">Download CSV</a> · <button type="button" onclick="window.print()">Print</button></p></div>`));
});

app.get('/reports.csv', requireRole('owner', 'manager'), async (c) => {
  const type = c.req.query('type') || 'pending';
  let header = [], lines = [];
  if (type === 'pending') {
    header = ['Event', 'Type', 'Event date', 'Status', 'Album due'];
    const data = await dbAll(c, `SELECT e.couple, e.event_type, e.event_date, e.status, a.due_date FROM events e JOIN albums a ON a.event_id = e.id WHERE a.delivery_status != 'Delivered' AND e.status != 'Cancelled' ORDER BY a.due_date`);
    lines = data.map((d) => [d.couple, d.event_type, d.event_date, d.status, d.due_date]);
  } else if (type === 'workload') {
    header = ['Editor', 'Jobs', 'Photos'];
    const data = await dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos FROM team t LEFT JOIN editing_jobs j ON j.editor_id = t.id WHERE t.role='editor' GROUP BY t.id`);
    lines = data.map((d) => [d.name, d.jobs, d.photos]);
  } else if (type === 'pl') {
    header = ['Month', 'Revenue', 'Expenses', 'Net'];
    const rev = await dbAll(c, "SELECT substr(event_date,1,7) m, COALESCE(SUM(total),0) revenue FROM events WHERE status != 'Cancelled' GROUP BY m ORDER BY m");
    const exp = await dbAll(c, "SELECT substr(expense_date,1,7) m, COALESCE(SUM(amount),0) expenses FROM expenses GROUP BY m");
    const expMap = new Map(exp.map((e) => [e.m, e.expenses]));
    lines = rev.map((r) => [r.m, r.revenue, expMap.get(r.m) || 0, r.revenue - (expMap.get(r.m) || 0)]);
  } else if (type === 'statement') {
    header = ['Client', 'Event', 'Date', 'Total', 'Advance', 'Balance', 'Status'];
    const data = await dbAll(c, "SELECT couple, event_type, event_date, total, advance, balance, status FROM events WHERE status != 'Cancelled' ORDER BY event_date");
    lines = data.map((d) => [d.couple, d.event_type, d.event_date, d.total, d.advance, d.balance, d.status]);
  } else if (type === 'payments') {
    header = ['Event', 'Cost', 'Detail', 'Amount', 'Paid'];
    const data = await dbAll(c, `SELECT c.category, c.note, c.amount, c.paid, e.couple FROM costs c JOIN events e ON e.id = c.event_id WHERE e.status != 'Cancelled' ORDER BY c.paid, e.event_date`);
    lines = data.map((d) => [d.couple, d.category, d.note, d.amount, d.paid ? 'Yes' : 'No']);
  }
  const csv = [header, ...lines].map((r) => r.map(csvEscape).join(',')).join('\n');
  return new Response(csv, { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="photo-studio-${type}.csv"` } });
});

// ---------- 14. Settings (owner only) ----------
app.get('/settings', requireRole('owner'), async (c) => {
  const user = c.get('user');
  const keys = ['studio_name', 'studio_phone', 'preview_sla_weeks', 'album_sla_weeks', 'free_revision_rounds', 'extra_revision_charge', 'payment_methods'];
  const vals = {};
  for (const k of keys) vals[k] = await getSetting(c, k, '');
  const fields = keys.map((k) => `<div><label>${k.replace(/_/g, ' ')}</label><input name="${k}" value="${esc(vals[k])}"></div>`).join('');
  const gcal = await getSettings(c, ['gcal_client_id', 'gcal_client_secret']);
  const gcalRow = await dbFirst(c, 'SELECT * FROM calendar_tokens WHERE id = 1');
  const gcalConnected = !!(gcalRow && gcalRow.access_token);
  const gcalPanel = gcalConnected
    ? `<div class="panel" style="margin-top:18px"><h3>Google Calendar — connected</h3>
      <p style="font-size:14px">Bookings are being synced to your Google Calendar. A new booking creates a calendar event; edits update it; cancellations delete it. If the calendar is ever unreachable, the booking still saves — sync is best-effort.</p>
      <form method="POST" action="/settings/calendar/disconnect" onsubmit="return confirm('Disconnect Google Calendar? Bookings will no longer sync.')"><button type="submit">Disconnect Google Calendar</button></form></div>`
    : `<div class="panel" style="margin-top:18px"><h3>Google Calendar — not connected</h3>
      <p style="font-size:14px">Connect Google Calendar so every booking also creates a calendar event (prevents double-booking). The local conflict check still works without it.</p>
      <form method="POST" action="/settings"><div class="form-grid">
        <div><label>Google Client ID</label><input name="gcal_client_id" value="${esc(gcal.gcal_client_id)}" placeholder="...apps.googleusercontent.com"></div>
        <div><label>Google Client Secret</label><input type="password" name="gcal_client_secret" value="" placeholder="${gcal.gcal_client_secret ? '•••••• (already set)' : 'GOCSPX-...'}"></div>
      </div><button type="submit">Save Google credentials</button></form>
      <p style="font-size:14px;margin-top:10px">Then <a href="/settings/calendar/connect">Connect Google Calendar</a>. Setup steps are in README.md — in short, create an OAuth client in Google Cloud Console and add this exact redirect URI:<br><code>${esc(gcalRedirectUri(c))}</code></p></div>`;
  // v3.1: Didit identity verification (NIC + face match) + Groq chatbot.
  const didit = await diditConfig(c);
  const diditVals = await getSettings(c, ['didit_workflow_id', 'didit_api_key', 'didit_webhook_secret', 'didit_webhook_secret_prev']);
  const diditStatus = didit.apiKey && didit.workflowId
    ? `<span class="green">Connected</span> — API key ${didit.apiKeyFromWorker ? 'from Worker secret' : 'from Settings'}, workflow <code>${esc(didit.workflowId)}</code>${didit.workflowIdFromWorker ? ' (from Worker secret)' : ' (from Settings — wiped on demo reset/deploy, prefer the DIDIT_WORKFLOW_ID Worker secret)'}`
    : `<span class="red">Not connected</span> — add the API key and workflow ID below. Without them the app works fine; the "Send verification link" button just shows "not connected".`;
  const diditPanel = `<div class="panel" style="margin-top:18px"><h3>Didit identity verification</h3>
    <p style="font-size:14px">${diditStatus}</p>
    <p style="font-size:14px;color:#9a958c">Webhook URL (give this to Didit as the webhook destination — and as the workflow Callback URL):<br><code>${esc(new URL(c.req.url).origin)}/webhooks/didit</code></p>
    <form method="POST" action="/settings"><div class="form-grid">
      <div><label>Didit workflow ID</label><input name="didit_workflow_id" value="${esc(diditVals.didit_workflow_id)}" placeholder="bd2fa774-..."></div>
      <div><label>Didit API key ${didit.apiKeyFromWorker ? '(Worker secret set — this field is ignored)' : ''}</label><input type="password" name="didit_api_key" value="" placeholder="${diditVals.didit_api_key ? '•••••• (already set)' : 'sk_live_...'}"></div>
      <div><label>Didit webhook secret ${didit.webhookSecretFromWorker ? '(Worker secret set — this field is ignored)' : ''}</label><input type="password" name="didit_webhook_secret" value="" placeholder="${diditVals.didit_webhook_secret ? '•••••• (already set)' : 'secret from the Didit destination'}"></div>
      <div><label>Previous webhook secret (rotation, optional)</label><input type="password" name="didit_webhook_secret_prev" value="" placeholder="${diditVals.didit_webhook_secret_prev ? '•••••• (already set)' : ''}"></div>
    </div><button type="submit">Save Didit settings</button></form>
    <p style="font-size:13px;color:#9a958c">Keys are never shown on this page once saved — leave a field blank to keep its current value. The API key is best stored as a Cloudflare Worker secret (DIDIT_API_KEY); the Settings field is the fallback. The workflow ID is best stored as the DIDIT_WORKFLOW_ID Worker secret — values typed here live in D1 and are wiped on demo reset / deploy. Note: the Didit account balance is currently $0, so live checks are paused until top-up; sandbox testing is free.</p></div>`;
  const groq = await groqConfig(c);
  const groqVals = await getSettings(c, ['groq_api_key', 'groq_model']);
  const groqStatus = groq.apiKey
    ? `<span class="green">Connected</span> — model <code>${esc(groq.model)}</code>${groq.apiKeyFromWorker ? ' (key from Worker secret)' : ''}`
    : `<span class="red">Not connected</span> — the chat widget will show "Chatbot not connected yet".`;
  const groqPanel = `<div class="panel" style="margin-top:18px"><h3>Studio chatbot (Groq)</h3>
    <p style="font-size:14px">${groqStatus}</p>
    <form method="POST" action="/settings"><div class="form-grid">
      <div><label>Groq API key ${groq.apiKeyFromWorker ? '(Worker secret set — this field is ignored)' : ''}</label><input type="password" name="groq_api_key" value="" placeholder="${groqVals.groq_api_key ? '•••••• (already set)' : 'gsk_...'}"></div>
      <div><label>Groq model</label><input name="groq_model" value="${esc(groq.model)}" placeholder="openai/gpt-oss-120b"></div>
    </div><button type="submit">Save Groq settings</button></form>
    <p style="font-size:13px;color:#9a958c">Get a free key at console.groq.com/keys. The key is never shown on this page once saved — leave it blank to keep its current value. The chatbot answers from the studio's live data, scoped to each user's role. Prefer the GROQ_API_KEY Worker secret — a key typed here lives in D1 and is wiped on demo reset / deploy.</p></div>`;
  return c.html(layout(user, 'settings', 'Settings', `
    <form method="POST" action="/settings"><div class="form-grid">${fields}</div><button type="submit">Save settings</button></form>
    ${gcalPanel}
    ${diditPanel}
    ${groqPanel}
    <div class="panel" style="margin-top:18px"><h3>Demo data</h3>
    <p style="font-size:14px">Reload the original 9-event demo dataset. This wipes all current data and re-seeds it.</p>
    <form method="POST" action="/settings/reset-demo" onsubmit="return confirm('Reset all data to the demo dataset?')"><button type="submit">Reset demo data</button></form></div>`));
});

app.post('/settings', requireRole('owner'), async (c) => {
  const f = await c.req.parseBody();
  const keys = ['studio_name', 'studio_phone', 'preview_sla_weeks', 'album_sla_weeks', 'free_revision_rounds', 'extra_revision_charge', 'payment_methods', 'gcal_client_id', 'didit_workflow_id', 'groq_model'];
  for (const k of keys) {
    if (f[k] !== undefined) await dbRun(c, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(f[k]));
  }
  // Secrets: only overwrite when a new value is typed (blank keeps the old one).
  const secretKeys = ['gcal_client_secret', 'didit_api_key', 'didit_webhook_secret', 'didit_webhook_secret_prev', 'groq_api_key'];
  for (const k of secretKeys) {
    const v = String(f[k] || '').trim();
    if (v) await dbRun(c, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
  }
  return c.redirect('/settings', 302);
});

// ---- Google Calendar OAuth (owner only) ----
// Step 1: send the owner to Google to authorise. The state token is kept in
// an httpOnly cookie and checked on the way back (CSRF protection).
app.get('/settings/calendar/connect', requireRole('owner'), async (c) => {
  const s = await getSettings(c, ['gcal_client_id', 'gcal_client_secret']);
  if (!s.gcal_client_id || !s.gcal_client_secret) {
    return c.html(layout(c.get('user'), 'settings', 'Google Calendar', `<div class="alert">Save your Google Client ID and Client Secret in Settings first (see README.md for the setup steps).</div><p><a href="/settings">Back to Settings</a></p>`), 400);
  }
  const state = randomToken();
  setCookie(c, 'gcal_state', state, { httpOnly: true, path: '/', maxAge: 600, sameSite: 'Lax' });
  const params = new URLSearchParams({
    client_id: s.gcal_client_id,
    redirect_uri: gcalRedirectUri(c),
    response_type: 'code',
    scope: GCAL_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return c.redirect(`${GCAL_AUTH_URL}?${params}`, 302);
});

// Step 2: Google sends the owner back with a code; exchange it for tokens
// and store them in D1 (refresh token included, so access stays alive).
app.get('/settings/calendar/callback', requireRole('owner'), async (c) => {
  const code = c.req.query('code') || '';
  const state = c.req.query('state') || '';
  const saved = getCookie(c, 'gcal_state');
  if (!code || !state || state !== saved) {
    return c.html(layout(c.get('user'), 'settings', 'Google Calendar', `<div class="alert">Google Calendar authorization failed or was cancelled. Please try again from Settings.</div><p><a href="/settings">Back to Settings</a></p>`), 400);
  }
  const s = await getSettings(c, ['gcal_client_id', 'gcal_client_secret']);
  const res = await fetch(GCAL_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: s.gcal_client_id, client_secret: s.gcal_client_secret, redirect_uri: gcalRedirectUri(c), grant_type: 'authorization_code' }) });
  if (!res.ok) {
    return c.html(layout(c.get('user'), 'settings', 'Google Calendar', `<div class="alert">Google refused the authorization (${res.status}). Check the Client ID/secret and that the redirect URI matches exactly, then try again.</div><p><a href="/settings">Back to Settings</a></p>`), 400);
  }
  const data = await res.json();
  await dbRun(c, `INSERT INTO calendar_tokens (id, provider, access_token, refresh_token, expires_at, calendar_id, created_at)
    VALUES (1, 'google', ?, ?, ?, 'primary', ?) ON CONFLICT(id) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at`,
    data.access_token, data.refresh_token || '', Date.now() + (data.expires_in || 3600) * 1000, Date.now());
  deleteCookie(c, 'gcal_state', { path: '/' });
  return c.redirect('/settings', 302);
});

app.post('/settings/calendar/disconnect', requireRole('owner'), async (c) => {
  await dbRun(c, 'DELETE FROM calendar_tokens WHERE id = 1');
  return c.redirect('/settings', 302);
});

app.post('/settings/reset-demo', requireRole('owner'), async (c) => {
  // Re-run the seed (same statements the deploy uses) inside one batch.
  const stmts = SEED.map((sql) => c.env.DB.prepare(sql));
  await c.env.DB.batch(stmts);
  return c.redirect('/dashboard', 302);
});

// ---------- 15. Roles (owner only) ----------
app.get('/roles', requireRole('owner'), async (c) => {
  const user = c.get('user');
  const users = await dbAll(c, 'SELECT username, role, display_name FROM users ORDER BY id');
  const rows = users.map((u) => `<tr><td><b>${esc(u.username)}</b></td><td>${esc(u.display_name)}</td><td>${esc(u.role)}</td></tr>`).join('');
  return c.html(layout(user, 'roles', 'Roles', `
    <table><thead><tr><th>Username</th><th>Name</th><th>Role</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="panel" style="margin-top:16px"><h3>Role rules (enforced server-side on every route)</h3>
    <ul style="font-size:14px;line-height:1.8">
    <li><b>Owner</b> — everything, including all money figures, Settings, Roles and demo reset.</li>
    <li><b>Manager</b> — bookings, events, team, attendance, money, delivery, reports, calendar, editing and proofing. NO Settings, NO Roles, NO demo reset, and NO team delete.</li>
    <li><b>Editor</b> — only their assigned editing jobs + the proofing status of those jobs, plus marking their OWN attendance from the dashboard. No money figures, no bookings, no P&amp;L.</li>
    <li><b>Photographer</b> — only their own shoots (date, venue, checklist), plus marking their OWN attendance from the dashboard. No editing, no money.</li>
    <li><b>Studio chatbot</b> — owner/manager see everything; editor/photographer only their own jobs/shoots and attendance.</li>
    </ul></div>`));
});

// ---------- fallback ----------
app.notFound((c) => {
  const user = c.get('user');
  if (!user) return c.redirect('/login', 302);
  return c.html(layout(user, '', 'Not found', '<div class="alert">That page does not exist.</div>'), 404);
});

export default app;
