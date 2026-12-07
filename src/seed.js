// Photo Studio Pipeline — D1 schema + demo seed data (single source of truth).
// Used by build.mjs to generate schema.sql / seed.sql for the D1 REST API,
// and by the Worker itself for the owner-only "Reset demo data" action.
//
// Demo figures (all reconcile exactly):
//   Package total 925,000 = Nov 550,000 + Dec 375,000 (by event date)
//   Advance received 725,000; balances due now (outstanding) 140,000
//     (Hassan & Zainab 95,000 + Ahmed & Fatima 20,000 + Ali Raza & Sana 25,000)
//   Upcoming balances (booked, not yet due) 60,000
//     => 725,000 + 140,000 + 60,000 = 925,000
//   Event costs 335,000 => total event profit 925,000 - 335,000 = 590,000
//   General expenses 101,000; costs paid so far 104,000
//     => net cash 725,000 - 101,000 - 104,000 = 520,000
//   9 events: 2 delivered+settled, 3 editing, 2 proofing, 2 booked upcoming.
//   2 overdue albums (E3, E6). 1 event with 3 revision rounds (E4, +Rs 2,000).
//   28 Nov clash: Usman Ali double-booked, E8 reassigned to Hassan Raza (resolved).
// Demo logins (SHA-256 hashes; plaintext in the spec, never in URLs):
//   owner / studio123 (full access), manager / manager123 (everything except
//   Settings/Roles/demo-reset/team delete), editor / edit123 (Ayesha Khan's
//   jobs only), photographer / shoot123 (Usman Ali's shoots only).

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, display_name TEXT NOT NULL, team_member_id INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS team (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, role TEXT NOT NULL, day_rate INTEGER NOT NULL, skills TEXT)`,
  `CREATE TABLE IF NOT EXISTS packages (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, days INTEGER NOT NULL, description TEXT)`,
  `CREATE TABLE IF NOT EXISTS addons (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, couple TEXT NOT NULL, phone TEXT, cnic TEXT, event_type TEXT NOT NULL, event_date TEXT NOT NULL, event_time TEXT, package_id INTEGER, package_price INTEGER NOT NULL, addons_total INTEGER NOT NULL DEFAULT 0, addons_note TEXT, total INTEGER NOT NULL, advance INTEGER NOT NULL DEFAULT 0, balance INTEGER NOT NULL DEFAULT 0, balance_due INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, photographer_id INTEGER, videographer_id INTEGER, venue TEXT, notes TEXT, gcal_event_id TEXT, didit_status TEXT NOT NULL DEFAULT 'unverified', didit_session_id TEXT, didit_session_url TEXT)`,
  `CREATE TABLE IF NOT EXISTS shoots (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, shoot_date TEXT NOT NULL, venue TEXT, photographer_id INTEGER, videographer_id INTEGER, time TEXT, checklist TEXT, clash_resolved INTEGER NOT NULL DEFAULT 0, notes TEXT)`,
  `CREATE TABLE IF NOT EXISTS editing_jobs (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, editor_id INTEGER NOT NULL, photo_count INTEGER NOT NULL, stage TEXT NOT NULL, due_date TEXT NOT NULL, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS albums (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, spec TEXT NOT NULL, pages INTEGER NOT NULL, design_status TEXT NOT NULL, proof_sent_date TEXT, revision_rounds INTEGER NOT NULL DEFAULT 0, revision_charge INTEGER NOT NULL DEFAULT 0, print_status TEXT NOT NULL, delivery_status TEXT NOT NULL, due_date TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS proofs (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, share_code TEXT NOT NULL, status TEXT NOT NULL, selections TEXT, revision_notes TEXT)`,
  `CREATE TABLE IF NOT EXISTS deliveries (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, soft_copy_method TEXT, soft_copy_date TEXT, album_handover_date TEXT, receiver_name TEXT, signature_note TEXT, balance_collected INTEGER NOT NULL DEFAULT 0, preview_sla_weeks INTEGER NOT NULL DEFAULT 4, album_sla_weeks INTEGER NOT NULL DEFAULT 6)`,
  `CREATE TABLE IF NOT EXISTS costs (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, category TEXT NOT NULL, amount INTEGER NOT NULL, event_id INTEGER, expense_date TEXT NOT NULL, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY, team_member_id INTEGER NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, note TEXT, UNIQUE(team_member_id, date))`,
  // Single-use submission tokens (double-submit protection, v3). used_at = 0
  // means issued but not yet consumed; rows older than 24h are pruned.
  `CREATE TABLE IF NOT EXISTS idempotency_keys (key TEXT PRIMARY KEY, action TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER NOT NULL DEFAULT 0)`,
  // Google Calendar OAuth tokens (v3). One row (id = 1) holds the connected
  // account's tokens; empty when not connected.
  `CREATE TABLE IF NOT EXISTS calendar_tokens (id INTEGER PRIMARY KEY, provider TEXT NOT NULL, access_token TEXT, refresh_token TEXT, expires_at INTEGER, calendar_id TEXT, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS webhook_events (event_id TEXT PRIMARY KEY, received_at INTEGER NOT NULL)`,
];

// Migrations for databases created before v3 (the live D1). A fresh database
// already has these columns in CREATE TABLE events above, so migrations are
// NOT part of SCHEMA — test-local.mjs would fail on "duplicate column name".
// deploy.py runs dist/migrations.sql against the live DB and tolerates
// "duplicate column name" on re-runs.
export const MIGRATIONS = [
  `ALTER TABLE events ADD COLUMN cnic TEXT`,
  `ALTER TABLE events ADD COLUMN event_time TEXT`,
  `ALTER TABLE events ADD COLUMN gcal_event_id TEXT`,
  // v3.1: Didit identity verification status per booking.
  `ALTER TABLE events ADD COLUMN didit_status TEXT NOT NULL DEFAULT 'unverified'`,
  `ALTER TABLE events ADD COLUMN didit_session_id TEXT`,
  `ALTER TABLE events ADD COLUMN didit_session_url TEXT`,
];

// Every statement is a complete INSERT/DELETE; no semicolons inside literals.
export const SEED = [
  // Users (demo logins; password hashes are SHA-256 of the demo passwords)
  `DELETE FROM sessions`,
  `DELETE FROM users`,
  `DELETE FROM team`,
  `DELETE FROM packages`,
  `DELETE FROM addons`,
  `DELETE FROM events`,
  `DELETE FROM shoots`,
  `DELETE FROM editing_jobs`,
  `DELETE FROM albums`,
  `DELETE FROM proofs`,
  `DELETE FROM deliveries`,
  `DELETE FROM costs`,
  `DELETE FROM expenses`,
  `DELETE FROM attendance`,
  `DELETE FROM idempotency_keys`,
  `DELETE FROM calendar_tokens`,
  `DELETE FROM settings`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (1, 'owner', '89d655d5df599d38938a9f60a3b358bc1d2f403f75aaab64b3931f37961361d1', 'owner', 'Studio Owner', NULL)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (2, 'editor', '84f3ee8f646c896e01ed7933bed50414ae8c8000e44880fa0e0d530e71f3b46e', 'editor', 'Ayesha Khan', 1)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (3, 'photographer', 'd02089f30e156062476360cf3b750017e9d7c3a25e886bf765e5a4be7feba27c', 'photographer', 'Usman Ali', 4)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (4, 'manager', '866485796cfa8d7c0cf7111640205b83076433547577511d81f8030ae99ecea5', 'manager', 'Studio Manager', NULL)`,
  // Team: 3 editors, 2 photographers, 1 videographer
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (1, 'Ayesha Khan', '0301-1112233', 'editor', 5000, 'Colour grading, album design')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (2, 'Bilal Ahmed', '0301-2223344', 'editor', 4500, 'Retouching, fast turnaround')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (3, 'Sana Malik', '0301-3334455', 'editor', 4500, 'Album design, proofing')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (4, 'Usman Ali', '0301-4445566', 'photographer', 12000, 'Baraat, Walima, drone')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (5, 'Hassan Raza', '0301-5556677', 'photographer', 10000, 'Mehndi, Walima, portraits')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (6, 'Omar Farooq', '0301-6667788', 'videographer', 9000, 'Cinematic teaser, highlight film')`,
  // Packages & add-ons
  `INSERT INTO packages (id, name, price, days, description) VALUES (1, 'Silver', 35000, 1, 'One day, one photographer, 300+ edited photos')`,
  `INSERT INTO packages (id, name, price, days, description) VALUES (2, 'Gold', 60000, 1, 'One day, photographer + videographer, 500+ edited photos, teaser')`,
  `INSERT INTO packages (id, name, price, days, description) VALUES (3, 'Signature', 185000, 3, 'Three days, full team, drone, cinematic film, premium album')`,
  `INSERT INTO addons (id, name, price) VALUES (1, 'Drone coverage', 15000)`,
  `INSERT INTO addons (id, name, price) VALUES (2, 'Pre-wedding shoot', 25000)`,
  `INSERT INTO addons (id, name, price) VALUES (3, 'Extra hours (2 hrs)', 10000)`,
  `INSERT INTO addons (id, name, price) VALUES (4, 'Extra album pages (16)', 8000)`,
  `INSERT INTO addons (id, name, price) VALUES (5, 'Parent album', 20000)`,
  // Events (9): id, couple, phone, type, date, package, pkg price, addons, addons note, total, advance, balance, balance_due, status, photographer, videographer, venue
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (1, 'Hassan and Zainab', '0321-1000001', 'Baraat', '2026-11-20', 3, 185000, 15000, 'Drone coverage', 200000, 105000, 95000, 1, 'Editing', 4, 6, 'Pearl Continental, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (2, 'Bilal and Ayesha', '0321-1000002', 'Mehndi', '2026-11-14', 2, 60000, 15000, 'Drone coverage', 75000, 75000, 0, 0, 'Settled', 4, 6, 'Bilal residence, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (3, 'Ahmed and Fatima', '0321-1000003', 'Baraat', '2026-11-15', 2, 60000, 10000, 'Extra hours (2 hrs)', 70000, 50000, 20000, 1, 'Editing', 4, NULL, 'Royal Palm Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (4, 'Ali Raza and Sana', '0321-1000004', 'Walima', '2026-11-22', 2, 60000, 10000, 'Extra album pages (16) Rs 8,000 + revision charge Rs 2,000', 70000, 45000, 25000, 1, 'Proofing', 5, 6, 'Chenab Club, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (5, 'Daniyal and Hira', '0321-1000005', 'Mehndi', '2026-12-03', 1, 35000, 0, '', 35000, 35000, 0, 0, 'Settled', 4, NULL, 'Hira residence, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (6, 'Kamran and Iqra', '0321-1000006', 'Baraat', '2026-12-06', 2, 60000, 15000, 'Drone coverage', 75000, 75000, 0, 0, 'Editing', 5, NULL, 'Noor Mahal Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (7, 'Faisal and Maryam', '0321-1000007', 'Walima', '2026-11-28', 2, 60000, 15000, 'Drone coverage', 75000, 45000, 30000, 0, 'Booked', 4, 6, 'The Grand Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (8, 'Hamza and Nida', '0321-1000008', 'Baraat', '2026-11-28', 2, 60000, 0, '', 60000, 30000, 30000, 0, 'Booked', 5, NULL, 'City Palace Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (9, 'Zain and Amna', '0321-1000009', 'Baraat', '2026-12-05', 3, 185000, 80000, 'Drone 15,000 + Pre-wedding 25,000 + Parent album 20,000 + Extra hours 10,000 + Extra pages 10,000', 265000, 265000, 0, 0, 'Proofing', 5, 6, 'Serena Hotel, Bahawalpur')`,
  // Demo CNICs (13 digits, fictional) + event times (v3: CNIC collected at booking)
  `UPDATE events SET cnic = '3520212345671', event_time = '18:00' WHERE id = 1`,
  `UPDATE events SET cnic = '3520223456782', event_time = '17:00' WHERE id = 2`,
  `UPDATE events SET cnic = '3520234567893', event_time = '18:00' WHERE id = 3`,
  `UPDATE events SET cnic = '3520245678904', event_time = '18:00' WHERE id = 4`,
  `UPDATE events SET cnic = '3520256789015', event_time = '17:00' WHERE id = 5`,
  `UPDATE events SET cnic = '3520267890126', event_time = '18:00' WHERE id = 6`,
  `UPDATE events SET cnic = '3520278901237', event_time = '18:00' WHERE id = 7`,
  `UPDATE events SET cnic = '3520289012348', event_time = '18:00' WHERE id = 8`,
  `UPDATE events SET cnic = '3520290123459', event_time = '18:00' WHERE id = 9`,
  // Shoots (Usman Ali = 6 shoot days; Hassan Raza = 6; 28 Nov clash resolved)
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (1, 1, '2026-11-20', 'Pearl Continental, Bahawalpur', 4, 6, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Drone + batteries","done":true},{"item":"Lights + stands","done":true},{"item":"Memory cards (spare)","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (2, 1, '2026-11-21', 'Pearl Continental, Bahawalpur', 4, 6, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Drone + batteries","done":true},{"item":"Lights + stands","done":true},{"item":"Memory cards (spare)","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (3, 2, '2026-11-14', 'Bilal residence, Bahawalpur', 4, 6, '17:00', '[{"item":"Camera body x2","done":true},{"item":"35mm lens","done":true},{"item":"Drone + batteries","done":true},{"item":"Lights + stands","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (4, 3, '2026-11-15', 'Royal Palm Marquee, Bahawalpur', 4, NULL, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Lights + stands","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (5, 4, '2026-11-22', 'Chenab Club, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Lights + stands","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (6, 5, '2026-12-03', 'Hira residence, Bahawalpur', 4, NULL, '17:00', '[{"item":"Camera body","done":true},{"item":"35mm lens","done":true},{"item":"Lights","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (7, 6, '2026-12-06', 'Noor Mahal Marquee, Bahawalpur', 5, NULL, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Drone + batteries","done":false},{"item":"Lights + stands","done":false}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (8, 7, '2026-11-28', 'The Grand Marquee, Bahawalpur', 4, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Drone + batteries","done":false},{"item":"Lights + stands","done":false},{"item":"Memory cards (spare)","done":false}]', 1, 'Clash on 28 Nov: Usman Ali was booked at two venues. Resolved - Hamza and Nida reassigned to Hassan Raza.')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (9, 8, '2026-11-28', 'City Palace Marquee, Bahawalpur', 5, NULL, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 1, 'Clash on 28 Nov resolved - reassigned from Usman Ali to Hassan Raza.')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (10, 9, '2026-12-05', 'Serena Hotel, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Drone + batteries","done":false},{"item":"Lights + stands","done":false}]', 0, 'Day 1 of 3')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (11, 9, '2026-12-06', 'Serena Hotel, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 0, 'Day 2 of 3')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (12, 9, '2026-12-07', 'Serena Hotel, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 0, 'Day 3 of 3')`,
  // Editing jobs (Ayesha Khan = jobs 1, 2; E1 + E3 overdue)
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (1, 1, 1, 1200, 'Editing', '2026-11-23', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (2, 3, 1, 850, 'Colour grade', '2026-11-22', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (3, 6, 2, 900, 'Editing', '2026-12-10', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (4, 4, 3, 700, 'Ready for review', '2026-11-24', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (5, 9, 2, 2500, 'Unedited', '2026-12-20', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (6, 2, 3, 600, 'Ready for review', '2026-11-18', '2026-11-18')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (7, 5, 2, 400, 'Ready for review', '2026-12-06', '2026-12-06')`,
  // Albums (E3 + E6 overdue; E4 has 3 revision rounds, Rs 2,000 extra charge)
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (1, 1, '12x36', 30, 'In progress', NULL, 0, 0, 'Not started', 'Pending', '2026-12-05')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (2, 2, '12x36', 25, 'Approved', '2026-11-16', 1, 0, 'Printed', 'Delivered', '2026-11-20')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (3, 3, '12x18', 20, 'In progress', NULL, 0, 0, 'Not started', 'Pending', '2026-11-18')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (4, 4, '12x36', 30, 'Proof sent', '2026-11-20', 3, 2000, 'Not started', 'Pending', '2026-12-10')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (5, 5, '12x18', 20, 'Approved', '2026-12-04', 0, 0, 'Printed', 'Delivered', '2026-12-06')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (6, 6, '12x36', 25, 'Not started', NULL, 0, 0, 'Not started', 'Pending', '2026-11-20')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (7, 7, '12x36', 30, 'Not started', NULL, 0, 0, 'Not started', 'Pending', '2027-01-15')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (8, 8, '12x18', 20, 'Not started', NULL, 0, 0, 'Not started', 'Pending', '2027-01-15')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (9, 9, '12x36', 40, 'In progress', '2026-11-22', 1, 0, 'Not started', 'Pending', '2026-12-25')`,
  // Proofs
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (1, 1, '1934', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (2, 2, '2847', 'Approved', 'Favourites 42, rejected 8', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (3, 3, '5620', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (4, 4, '4821', 'Awaiting client', 'Favourites 18 so far', 'Round 3: brighten Walima stage shots, swap 2 group photos')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (5, 5, '9031', 'Approved', 'Favourites 30, rejected 5', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (6, 6, '7712', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (7, 7, '3345', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (8, 8, '6189', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (9, 9, '7392', 'Awaiting client', 'Favourites 25 so far', 'Round 1: more Baraat candids in the album')`,
  // Deliveries
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (1, 1, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (2, 2, 'USB drive', '2026-11-18', '2026-11-20', 'Bilal', 'Signed on handover sheet', 1, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (3, 3, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (4, 4, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (5, 5, 'Drive link', '2026-12-04', '2026-12-06', 'Daniyal', 'Signed on handover sheet', 1, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (6, 6, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (7, 7, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (8, 8, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (9, 9, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  // Event costs (total 335,000; paid rows sum 104,000)
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (1, 1, 'Team', 45000, 1, 'Usman Ali 2 days + Omar Farooq 2 days')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (2, 1, 'Printing', 20000, 0, '12x36 album + prints')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (3, 1, 'Travel', 5000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (4, 2, 'Team', 18000, 1, 'Usman Ali + Omar Farooq')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (5, 2, 'Printing', 8000, 1, '12x36 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (6, 2, 'Travel', 2000, 1, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (7, 3, 'Team', 20000, 1, 'Usman Ali + assistant')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (8, 3, 'Printing', 8000, 0, '12x18 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (9, 3, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (10, 4, 'Team', 20000, 0, 'Hassan Raza + Omar Farooq')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (11, 4, 'Printing', 10000, 0, '12x36 album + extra pages')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (12, 4, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (13, 5, 'Team', 10000, 1, 'Usman Ali')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (14, 5, 'Printing', 4000, 0, '12x18 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (15, 5, 'Travel', 1000, 1, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (16, 6, 'Team', 20000, 0, 'Hassan Raza')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (17, 6, 'Printing', 8000, 0, '12x36 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (18, 6, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (19, 7, 'Team', 20000, 0, 'Usman Ali + Omar Farooq')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (20, 7, 'Printing', 8000, 0, '12x36 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (21, 7, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (22, 8, 'Team', 18000, 0, 'Hassan Raza')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (23, 8, 'Printing', 8000, 0, '12x18 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (24, 8, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (25, 9, 'Team', 50000, 0, 'Hassan Raza 3 days + Omar Farooq 3 days')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (26, 9, 'Printing', 18000, 0, '12x36 album + parent album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (27, 9, 'Travel', 4000, 0, 'Venue travel 3 days')`,
  // General studio expenses (total 101,000)
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (1, 'Studio rent', 40000, NULL, '2026-11-01', 'November studio rent')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (2, 'Equipment', 25000, NULL, '2026-11-10', 'Lens rental + memory cards')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (3, 'Printing', 18000, NULL, '2026-11-15', 'Lab printing run')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (4, 'Travel', 10000, NULL, '2026-11-18', 'Fuel + venue travel')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (5, 'Misc', 8000, NULL, '2026-11-20', 'Props and backdrops')`,
  // Attendance (sample: last two working days; today is marked from the Team page)
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (1, 1, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (2, 2, '2026-11-23', 'Absent', 'Sick')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (3, 3, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (4, 4, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (5, 5, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (6, 6, '2026-11-23', 'Leave', 'Family event')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (7, 1, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (8, 2, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (9, 3, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (10, 4, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (11, 5, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (12, 6, '2026-11-24', 'Absent', 'No show')`,
  // Settings
  `INSERT INTO settings (key, value) VALUES ('studio_name', 'Photo Studio Pipeline')`,
  `INSERT INTO settings (key, value) VALUES ('studio_phone', '0300-1234567')`,
  `INSERT INTO settings (key, value) VALUES ('preview_sla_weeks', '4')`,
  `INSERT INTO settings (key, value) VALUES ('album_sla_weeks', '6')`,
  `INSERT INTO settings (key, value) VALUES ('free_revision_rounds', '2')`,
  `INSERT INTO settings (key, value) VALUES ('extra_revision_charge', '2000')`,
  `INSERT INTO settings (key, value) VALUES ('payment_methods', 'Cash, Bank transfer, JazzCash')`,
];
