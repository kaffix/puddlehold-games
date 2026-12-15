-- Puddlehold Chronik. Idempotent so the deploy workflow can apply it on every run.
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  game TEXT NOT NULL,
  mode TEXT NOT NULL,
  dur INTEGER NOT NULL,
  result TEXT NOT NULL,
  kills INTEGER NOT NULL,
  wave INTEGER,
  hero TEXT,
  fac TEXT,
  diff TEXT,
  key_h TEXT,
  name TEXT
);
CREATE INDEX IF NOT EXISTS ix_matches_key ON matches (key_h, ts);
CREATE INDEX IF NOT EXISTS ix_matches_name ON matches (name);
CREATE INDEX IF NOT EXISTS ix_matches_ts ON matches (ts);

-- First device key that reports a name owns it.
CREATE TABLE IF NOT EXISTS names (
  norm TEXT PRIMARY KEY,
  display TEXT NOT NULL,
  key_h TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_names_key ON names (key_h);

-- 2026-10-20: the Chronik became fully anonymous. Drop any names and device-key hashes stored before.
-- Columns stay so old rows keep counting; idempotent on every deploy.
DELETE FROM names;
UPDATE matches SET key_h = NULL, name = NULL WHERE key_h IS NOT NULL OR name IS NOT NULL;

-- 2026-10-22: arcade-style high score list (Siege). A row is created when a match qualifies and
-- holds only a one-time token until the player types a nickname; unnamed rows expire.
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  game TEXT NOT NULL,
  score INTEGER NOT NULL,
  wave INTEGER,
  kills INTEGER NOT NULL,
  dur INTEGER NOT NULL,
  result TEXT NOT NULL,
  hero TEXT,
  diff TEXT,
  nick TEXT,
  token TEXT,
  exp INTEGER
);
CREATE INDEX IF NOT EXISTS ix_scores_rank ON scores (game, score DESC, ts);
CREATE UNIQUE INDEX IF NOT EXISTS ix_scores_token ON scores (token);
-- 2026-11-20: the operator asked to take his own two high score entries off the public lists
-- (Survivor and Schlammschlacht). Matched by game, time and score, so no one else is touched; idempotent.
DELETE FROM scores WHERE game = 'survivor' AND ts = 1792875077 AND score = 46635;
DELETE FROM scores WHERE game = 'dotp' AND ts = 1792956878 AND score = 8692;

-- 2026-10-22: who is playing right now (town sign on puddlehold.com). sid is a random value a
-- game tab keeps only in memory while a match runs; rows expire within minutes.
CREATE TABLE IF NOT EXISTS presence (
  sid TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_presence_ts ON presence (ts);

-- 2026-10-24: open multiplayer rooms (Survivor). The hosting tab announces its room code, head
-- count and whether a password is set; key is a random value only that tab knows, so nobody
-- else can change or remove the entry. No names, no addresses; rows expire within two minutes.
CREATE TABLE IF NOT EXISTS rooms (
  game TEXT NOT NULL,
  room TEXT NOT NULL,
  key TEXT NOT NULL,
  n INTEGER NOT NULL,
  max INTEGER NOT NULL,
  lock INTEGER NOT NULL,
  run INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  name TEXT,
  mode TEXT,
  PRIMARY KEY (game, room)
);
CREATE INDEX IF NOT EXISTS ix_rooms_ts ON rooms (ts);
-- 2026-10-27: optional display name of a room (word-filtered). Existing databases get the column
-- from the deploy workflow (ALTER TABLE, which fails harmlessly once the column exists).
-- 2026-11-04: optional game mode of a room (unified lobby), added the same way: rooms.mode TEXT.

-- 2026-11-03: optional player accounts with cloud saves (Raid). Name and a hash of a key the game
-- derives from the password (the password itself never arrives), a hash of the recovery code,
-- and the game's own encrypted save blobs. No e-mail, no IP. Idle accounts go after two years.
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  game TEXT NOT NULL,
  norm TEXT NOT NULL,
  name TEXT NOT NULL,
  salt TEXT NOT NULL,
  auth TEXT NOT NULL,
  rec TEXT NOT NULL,
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_accounts_name ON accounts (game, norm);
CREATE INDEX IF NOT EXISTS ix_accounts_created ON accounts (created);
CREATE INDEX IF NOT EXISTS ix_accounts_seen ON accounts (seen);

CREATE TABLE IF NOT EXISTS sessions (
  token_h TEXT PRIMARY KEY,
  acct INTEGER NOT NULL,
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sessions_acct ON sessions (acct);
CREATE INDEX IF NOT EXISTS ix_sessions_exp ON sessions (exp);

CREATE TABLE IF NOT EXISTS cloud_saves (
  acct INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  meta TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (acct, slot)
);

-- 2026-11-04: lobby chat (unified lobby in every game and on puddlehold.com). Only the channel,
-- time, chosen player name and the word-filtered text; no IP, no key. Lines go after 24 hours.
CREATE TABLE IF NOT EXISTS chat (
  id INTEGER PRIMARY KEY,
  ch TEXT NOT NULL,
  ts INTEGER NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  src TEXT
);
CREATE INDEX IF NOT EXISTS ix_chat_ch ON chat (ch, id);
CREATE INDEX IF NOT EXISTS ix_chat_ts ON chat (ts);

-- 2026-11-06: match tickets. A game takes one when a match starts and hands it back with its
-- report; only a report with a ticket at least as old as the match can earn a high score place.
-- Holds a random id, the game and the start time; rows go after four hours or on first use.
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tickets_ts ON tickets (ts);

-- 2026-11-20: offline play. Spare tickets a game saved for offline use keeps on the device, for
-- matches that start without a connection; same content as tickets, rows go after 14 days or on use.
CREATE TABLE IF NOT EXISTS spares (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_spares_ts ON spares (ts);

-- 2026-11-20: random ids of match reports and plays sent through the offline outbox, so a report
-- that is sent again after a lost answer counts once. Only the id and the time; rows go after 15 days.
CREATE TABLE IF NOT EXISTS once (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_once_ts ON once (ts);

-- 2026-11-05: reported chat lines (Melden-Knopf, Digital Services Act). A copy of the line, the
-- reason and a hash of reporter address + line (only to count each reporter once; the address
-- itself is never stored). Lobby lines with REPORT_HIDE reports are deleted from chat for everyone.
-- In-game chats (peer to peer) send name and text along. Rows go after 30 days.
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  game TEXT NOT NULL,
  ch TEXT NOT NULL,
  line_id INTEGER,
  line_ts INTEGER,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  reason TEXT NOT NULL,
  rk TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_reports_rk ON reports (rk);
CREATE INDEX IF NOT EXISTS ix_reports_line ON reports (line_id);
CREATE INDEX IF NOT EXISTS ix_reports_ts ON reports (ts);

-- 2026-11-11: small key/value store of the worker (report_key: HMAC key for the reporter hash).
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- 2026-11-19: play counter for the order of games on puddlehold.com (most played first). Only the
-- UTC day number, the game and how often it was played that day; no id, no IP. Rows go after 400 days.
CREATE TABLE IF NOT EXISTS plays (
  day INTEGER NOT NULL,
  game TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, game)
);
