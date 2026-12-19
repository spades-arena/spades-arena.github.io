#!/usr/bin/env node
/**
 * Spades Arena (by Hadzz) - Live Multiplayer, Friends & Presence Server
 * ============================================================================
 * Zero dependencies (Node.js 18+). Run:   node server/server.js
 *
 *  - Serves the app (index.html, styles.css, js/*.js, manifest.json) over HTTP
 *  - WebSocket endpoint at /ws for lobbies, friends, presence, invites & chat
 *  - Server-authoritative Spades matches (see server/match.js)
 *  - Player directory persisted to server/data/db.json (override with DATA_DIR)
 *
 * Env: SPADES_ADMIN_USERNAME + SPADES_ADMIN_PASSWORD (owner account with unlimited Coins & Diamonds),
 *      PORT (default 8787), HOST (default 0.0.0.0), DATA_DIR, SPADES_MSG_LIMIT (msgs / 5s / socket),
 *      UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (optional free cloud backup of accounts)
 * ============================================================================
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { attachWebSocketServer } = require('./ws-lite');
const { OnlineMatch, COMPASS, DIFFICULTIES } = require('./match');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const DB_PATH = path.join(DATA_DIR, 'db.json');

const USERNAME_RE = /^[A-Za-z0-9_.-]{2,18}$/;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_DISCONNECT_GRACE_MS = 20000;
const INVITE_TTL_MS = 120000;
const ROOM_IDLE_TTL_MS = 3 * 60 * 60 * 1000;
const MSG_LIMIT_PER_5S = Number(process.env.SPADES_MSG_LIMIT) || 120;

const QUICK_CHAT_IDS = new Set(['qc_well_played', 'qc_good_game', 'qc_good_move', 'qc_good_luck', 'qc_playing_well']);
const EMOJI_IDS = new Set(['em_crying', 'em_happy', 'em_laughing', 'em_sad', 'em_sunglasses']);

const log = (...args) => console.log(new Date().toISOString(), ...args);

// ============================================================================
// Persistent player directory
// ============================================================================
const db = { users: {} };
const usernameIndex = new Map(); // lowercase username -> userId
const sessionIndex = new Map(); // sha256(session token) -> userId

// Optional free cloud backup (Upstash Redis REST) so accounts survive restarts on free hosts
// like Render, whose disk is wiped whenever the server sleeps or redeploys.
const CLOUD_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const CLOUD_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const CLOUD_KEY = 'spades_royale_db';
const cloudEnabled = Boolean(CLOUD_URL && CLOUD_TOKEN && typeof fetch === 'function');

async function cloudLoad() {
  const res = await fetch(`${CLOUD_URL}/get/${CLOUD_KEY}`, { headers: { Authorization: `Bearer ${CLOUD_TOKEN}` } });
  if (!res.ok) throw new Error(`cloud load HTTP ${res.status}`);
  const body = await res.json();
  return body && body.result ? JSON.parse(body.result) : null;
}

function cloudSave(json) {
  if (!cloudEnabled) return Promise.resolve();
  return fetch(`${CLOUD_URL}/set/${CLOUD_KEY}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${CLOUD_TOKEN}` },
    body: json
  }).then((res) => { if (!res.ok) log('Cloud save failed: HTTP', res.status); })
    .catch((e) => log('Cloud save failed:', e.message));
}

function loadDb(raw) {
  try {
    if (!raw) raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    db.users = raw.users || {};
  } catch (e) {
    db.users = {};
  }
  usernameIndex.clear();
  sessionIndex.clear();
  for (const u of Object.values(db.users)) {
    u.friends = u.friends || [];
    u.incoming = u.incoming || [];
    u.outgoing = u.outgoing || [];
    usernameIndex.set(u.username.toLowerCase(), u.id);
    u.sessions = u.sessions || [];
    for (const h of u.sessions) sessionIndex.set(h, u.id);
  }
}

let saveTimer = null;
function saveDbSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${DB_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
      fs.renameSync(tmp, DB_PATH);
    } catch (e) {
      log('DB save failed:', e.message);
    }
    cloudSave(JSON.stringify(db));
  }, 400);
}

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const getUser = (id) => db.users[id] || null;

// ============================================================================
// Live connections & presence
// ============================================================================
const userConns = new Map(); // userId -> Set<conn>
const rooms = new Map(); // code -> room
const userRoom = new Map(); // userId -> code
const invites = new Map(); // inviteId -> invite
const p2pPresence = new Map(); // userId -> { roomCode, inMatch, roundNumber } reported by clients in peer-to-peer rooms

function sendTo(conn, type, payload = {}) {
  if (conn && conn.isOpen) conn.send(JSON.stringify({ t: type, ...payload }));
}

function sendToUser(userId, type, payload = {}) {
  const set = userConns.get(userId);
  if (!set) return;
  for (const conn of set) sendTo(conn, type, payload);
}

function sendError(conn, code, message, scope = 'lobby') {
  sendTo(conn, 'error', { code, message, scope });
}

function isOnline(userId) {
  const set = userConns.get(userId);
  return Boolean(set && set.size > 0);
}

function presenceOf(userId) {
  const user = getUser(userId);
  if (!isOnline(userId)) {
    return { presence: 'offline', lastSeen: user ? user.lastSeen : null };
  }
  const room = rooms.get(userRoom.get(userId));
  if (room && room.status === 'playing' && room.match) {
    return { presence: 'in_match', roundNumber: room.match.roundNumber };
  }
  const p2p = p2pPresence.get(userId);
  if (p2p && p2p.inMatch) return { presence: 'in_match', roundNumber: p2p.roundNumber };
  return { presence: 'online', inLobby: Boolean(room || (p2p && p2p.roomCode)) };
}

function publicUser(userId) {
  const u = getUser(userId);
  if (!u) return null;
  return { id: u.id, username: u.username, avatar: u.avatar, ...presenceOf(userId) };
}

function sendSocial(userId) {
  const u = getUser(userId);
  if (!u || !isOnline(userId)) return;
  sendToUser(userId, 'social:state', {
    friends: u.friends.map(publicUser).filter(Boolean),
    incoming: u.incoming.map(publicUser).filter(Boolean),
    outgoing: u.outgoing.map(publicUser).filter(Boolean),
    invites: [...invites.values()]
      .filter(inv => inv.toId === userId && inv.expiresAt > Date.now())
      .map(publicInvite)
  });
}

/** Push fresh presence to everyone who has this user in their friend graph. */
function broadcastPresence(userId) {
  const u = getUser(userId);
  if (!u) return;
  const audience = new Set([...u.friends, ...u.incoming, ...u.outgoing]);
  for (const id of audience) sendSocial(id);
}

// ============================================================================
// Rooms
// ============================================================================
function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = 'HDZ-';
    for (let i = 0; i < 4; i++) code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Could not allocate room code');
}

function normalizeRoomCode(raw) {
  let code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.startsWith('HDZ')) code = code.slice(3);
  return code.length === 4 ? `HDZ-${code}` : null;
}

// Room modes = number of humans: 2 (+2 bots, teams), 3 (cutthroat, every player solo), 4 (teams)
const parseMode = (m) => ([2, 3, 4].includes(Number(m)) ? Number(m) : 4);
const seatCount = (room) => (room.mode === 3 ? 3 : 4);
const SOLO_COLORS = ['blue', 'red', 'yellow'];
const COMPASS_3 = ['South', 'West', 'East'];
const compassOf = (room, seat) => (room.mode === 3 ? COMPASS_3 : COMPASS)[seat];
const teamSeats = (team) => (team === 'red' ? [1, 3] : [0, 2]);
const seatTeam = (seat, room) => (room && room.mode === 3 ? SOLO_COLORS[seat] : (seat % 2 === 0 ? 'blue' : 'red'));

function seatTakenBy(room, seat) {
  for (const [uid, m] of room.members) if (m.seat === seat) return uid;
  return null;
}

function freeSeatOnTeam(room, team) {
  if (room.mode === 3) return [0, 1, 2].find(s => !seatTakenBy(room, s));
  return teamSeats(team).find(s => !seatTakenBy(room, s));
}

function serializeRoom(room) {
  const humans = room.members.size;
  const seats = Array.from({ length: seatCount(room) }, (_, seat) => seat).map(seat => {
    const uid = seatTakenBy(room, seat);
    const base = { seat, compass: compassOf(room, seat), team: seatTeam(seat, room) };
    if (uid) {
      const u = getUser(uid);
      const m = room.members.get(uid);
      const matchPlayer = room.match ? room.match.players[seat] : null;
      return {
        ...base,
        kind: 'human',
        userId: uid,
        name: u ? u.username : 'Player',
        avatar: u ? u.avatar : 'free_ace',
        ready: m.ready,
        connected: m.connected,
        isHost: uid === room.hostId,
        botControlled: Boolean(matchPlayer && (!matchPlayer.connected || matchPlayer.away)),
        away: Boolean(matchPlayer && matchPlayer.away)
      };
    }
    if (room.match) {
      const p = room.match.players[seat];
      return { ...base, kind: 'bot', name: p.name, avatar: p.avatar, ready: true, connected: true };
    }
    if (room.mode === 2) {
      return { ...base, kind: humans >= 2 ? 'bot' : 'open_or_bot', ready: true };
    }
    return { ...base, kind: 'open', ready: false };
  });

  return {
    code: room.code,
    hostId: room.hostId,
    mode: room.mode,
    status: room.status,
    settings: room.settings,
    humans,
    capacity: room.mode,
    matchId: room.match ? room.match.matchId : null,
    seats
  };
}

function broadcastRoom(room) {
  const payload = serializeRoom(room);
  for (const uid of room.members.keys()) sendToUser(uid, 'room:state', { room: payload });
}

function broadcastMatch(room) {
  if (!room.match) return;
  for (const [uid] of room.members) {
    const seat = room.match.seatOfUser(uid);
    if (seat >= 0) sendToUser(uid, 'match:state', { match: room.match.snapshotFor(seat) });
  }
}

function sanitizeSettings(raw = {}) {
  return {
    targetScore: Number(raw.targetScore) === 250 ? 250 : 500,
    difficulty: DIFFICULTIES.includes(raw.difficulty) ? raw.difficulty : 'Medium',
    speed: ['relaxed', 'normal', 'fast'].includes(raw.speed) ? raw.speed : 'normal'
  };
}

function createRoomFor(userId, { mode, team, settings }) {
  leaveCurrentRoom(userId);
  const room = {
    code: generateRoomCode(),
    hostId: userId,
    mode: parseMode(mode),
    status: 'lobby',
    settings: sanitizeSettings(settings),
    members: new Map(),
    match: null,
    touchedAt: Date.now()
  };
  rooms.set(room.code, room);
  const seat = freeSeatOnTeam(room, team === 'red' ? 'red' : 'blue');
  room.members.set(userId, { seat, ready: false, connected: true, graceTimer: null });
  userRoom.set(userId, room.code);
  log(`room ${room.code} created by ${getUser(userId).username} (${room.mode}-human)`);
  broadcastRoom(room);
  broadcastPresence(userId);
  return room;
}

/** Returns an error code or null. */
function joinRoom(userId, code, preferredTeam) {
  const room = rooms.get(code);
  if (!room) return 'invalid_code';
  if (room.members.has(userId)) {
    broadcastRoom(room);
    if (room.match) broadcastMatch(room);
    return null;
  }
  if (room.status === 'playing') return 'in_progress';
  if (room.members.size >= room.mode) return 'full_room';

  leaveCurrentRoom(userId);
  const want = preferredTeam === 'red' ? 'red' : 'blue';
  let seat = freeSeatOnTeam(room, want);
  if (seat === undefined) seat = freeSeatOnTeam(room, want === 'red' ? 'blue' : 'red');
  if (seat === undefined) return 'full_room';

  room.members.set(userId, { seat, ready: false, connected: true, graceTimer: null });
  userRoom.set(userId, room.code);
  room.touchedAt = Date.now();
  log(`${getUser(userId).username} joined ${room.code} at ${compassOf(room, seat)}`);
  broadcastRoom(room);
  broadcastPresence(userId);
  return null;
}

function leaveCurrentRoom(userId) {
  const code = userRoom.get(userId);
  if (!code) return;
  const room = rooms.get(code);
  userRoom.delete(userId);
  if (!room) return;
  const member = room.members.get(userId);
  if (member) clearTimeout(member.graceTimer);
  room.members.delete(userId);

  if (room.match) {
    const seat = room.match.seatOfUser(userId);
    if (seat >= 0) room.match.convertSeatToBot(seat);
  }

  if (room.members.size === 0) {
    destroyRoom(room);
  } else {
    if (room.hostId === userId) room.hostId = room.members.keys().next().value;
    broadcastRoom(room);
  }
  sendToUser(userId, 'room:state', { room: null });
  broadcastPresence(userId);
}

function destroyRoom(room) {
  if (room.match) room.match.destroy();
  for (const uid of room.members.keys()) userRoom.delete(uid);
  rooms.delete(room.code);
  log(`room ${room.code} closed`);
}

function tryAutoStart(room) {
  if (room.status !== 'lobby') return;
  if (room.members.size !== room.mode) return;
  for (const m of room.members.values()) if (!m.ready || !m.connected) return;
  startMatch(room);
}

function startMatch(room) {
  const seats = Array.from({ length: seatCount(room) }, (_, seat) => seat).map(seat => {
    const uid = seatTakenBy(room, seat);
    const u = uid ? getUser(uid) : null;
    return u ? { userId: uid, name: u.username, avatar: u.avatar } : { userId: null, avatar: ['free_ace', 'free_blaze', 'free_velvet', 'free_frost'][seat] };
  });

  room.status = 'playing';
  room.touchedAt = Date.now();
  room.match = new OnlineMatch({
    seats,
    targetScore: room.settings.targetScore,
    difficulty: room.settings.difficulty,
    speed: room.settings.speed,
    onUpdate: () => {
      room.touchedAt = Date.now();
      broadcastMatch(room);
    },
    onGameOver: () => finishMatch(room)
  });
  log(`room ${room.code} match ${room.match.matchId} started`);
  broadcastRoom(room);
  room.match.start();
  for (const uid of room.members.keys()) broadcastPresence(uid);
}

function finishMatch(room) {
  // Final snapshot was already broadcast; return the room to its lobby.
  const match = room.match;
  if (match) match.destroy();
  room.match = null;
  room.status = 'lobby';
  for (const [uid, m] of [...room.members]) {
    m.ready = false;
    if (!m.connected) {
      room.members.delete(uid);
      userRoom.delete(uid);
    }
  }
  if (room.members.size === 0) {
    destroyRoom(room);
    return;
  }
  if (!room.members.has(room.hostId)) room.hostId = room.members.keys().next().value;
  broadcastRoom(room);
  for (const uid of room.members.keys()) broadcastPresence(uid);
}

// ============================================================================
// Invites
// ============================================================================
function publicInvite(inv) {
  const from = getUser(inv.fromId);
  const room = rooms.get(inv.roomCode);
  return {
    id: inv.id,
    roomCode: inv.roomCode,
    mode: room ? room.mode : null,
    expiresAt: inv.expiresAt,
    from: from ? { id: from.id, username: from.username, avatar: from.avatar } : null
  };
}

function pruneInvites() {
  const now = Date.now();
  for (const [id, inv] of invites) if (inv.expiresAt <= now || (!inv.p2p && !rooms.has(inv.roomCode))) invites.delete(id);
}

// ============================================================================
// Message handlers
// ============================================================================
const SESSION_MAX = 10;
const PASSWORD_MIN = 6;
const LOGIN_MAX_FAILS = 8;
const LOGIN_LOCK_MS = 5 * 60 * 1000;
const loginFailures = new Map(); // lowercase username -> { count, lockedUntil }

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}

function passwordMatches(user, password) {
  const a = Buffer.from(hashPassword(password, user.passwordSalt), 'hex');
  const b = Buffer.from(user.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Creates a new login session; only its SHA-256 hash is stored server-side. */
function issueSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  const h = hashToken(token);
  user.sessions = [...(user.sessions || []), h];
  while (user.sessions.length > SESSION_MAX) sessionIndex.delete(user.sessions.shift());
  sessionIndex.set(h, user.id);
  return token;
}

function validateCredentials(conn, username, password) {
  if (!USERNAME_RE.test(username)) {
    sendError(conn, 'invalid_username', 'Usernames must be 2–18 characters using only letters, numbers, _ - or .', 'auth');
    return false;
  }
  if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > 128) {
    sendError(conn, 'weak_password', `Passwords must be at least ${PASSWORD_MIN} characters.`, 'auth');
    return false;
  }
  return true;
}

const PIN_RE = /^\d{4}$/;
const GIFT_ITEM_KINDS = { avatar: 'ownedAvatars', card: 'ownedCardSkins', table: 'ownedTableThemes' };
const GIFT_DEFAULT_ITEMS = new Set(['av_panther', 'classic', 'emerald', 'free_ace', 'free_knight', 'free_velvet', 'free_shadow', 'free_wave']);

// Players on old app versions must update before logging in (MIN_APP_VERSION='' turns this off).
const MIN_APP_VERSION = process.env.MIN_APP_VERSION === undefined ? '4.0.0' : process.env.MIN_APP_VERSION; // 4.0.x = Spades Arena
function versionTooOld(v) {
  if (!MIN_APP_VERSION) return false;
  if (v === 'dev') return false; // local test copies
  if (typeof v !== 'string' || !/^\d+(\.\d+)*$/.test(v)) return true; // apps from before version checks
  const a = v.split('.').map(Number);
  const b = MIN_APP_VERSION.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  }
  return false;
}
function requireUpdate(conn) {
  sendError(conn, 'update_required', '⚠️ Spades Royale has shut down. Download the all-new SPADES ARENA to keep playing — spades-arena.github.io (your account, Coins, Diamonds and items come with you).', 'auth');
}

/** Recovery PIN (any 4 digits) — stored hashed like a password; used only to reset a forgotten password. */
function setPin(user, pin) {
  user.pinSalt = crypto.randomBytes(16).toString('hex');
  user.pinHash = hashPassword(`pin:${pin}`, user.pinSalt);
}

function pinMatches(user, pin) {
  if (!user.pinHash || !PIN_RE.test(String(pin || ''))) return false;
  const a = Buffer.from(hashPassword(`pin:${pin}`, user.pinSalt), 'hex');
  const b = Buffer.from(user.pinHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function setPassword(user, password) {
  user.passwordSalt = crypto.randomBytes(16).toString('hex');
  user.passwordHash = hashPassword(password, user.passwordSalt);
}

/** Counts a failed password / PIN attempt; too many locks the username for a while. Returns true if locked. */
function noteAuthFailure(key, strict = false, lockMs = 0) {
  const max = strict ? 5 : LOGIN_MAX_FAILS;
  const fails = loginFailures.get(key);
  const f = fails && fails.lockedUntil <= Date.now() && fails.count >= max ? { count: 0, lockedUntil: 0 } : (fails || { count: 0, lockedUntil: 0 });
  f.count += 1;
  if (f.count >= max) f.lockedUntil = Date.now() + (lockMs || (strict ? 15 * 60 * 1000 : LOGIN_LOCK_MS));
  loginFailures.set(key, f);
}

function authLocked(conn, key) {
  const fails = loginFailures.get(key);
  if (fails && fails.lockedUntil > Date.now()) {
    const mins = Math.ceil((fails.lockedUntil - Date.now()) / 60000);
    sendError(conn, 'locked', `Too many failed attempts. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`, 'auth');
    return true;
  }
  return false;
}

/** Forgot password: username + recovery PIN → new password; all old logins are signed out. */
function handleReset(conn, msg) {
  if (versionTooOld(msg.appVersion)) return requireUpdate(conn);
  const username = String(msg.username || '').trim();
  const key = username.toLowerCase();
  if (authLocked(conn, key)) return;
  const user = getUser(usernameIndex.get(key));
  if (typeof msg.password !== 'string' || msg.password.length < PASSWORD_MIN || msg.password.length > 128) {
    return sendError(conn, 'weak_password', `Passwords must be at least ${PASSWORD_MIN} characters.`, 'auth');
  }
  if (user && !user.pinHash) {
    return sendError(conn, 'no_pin', `${user.username} has no recovery PIN yet, so the password can’t be reset this way. Log in on a device that’s still signed in and set a PIN in Profile.`, 'auth');
  }
  if (!user || !pinMatches(user, msg.pin)) {
    noteAuthFailure(key);
    return sendError(conn, 'bad_credentials', 'Wrong username or PIN.', 'auth');
  }
  loginFailures.delete(key);
  setPassword(user, msg.password);
  for (const h of user.sessions || []) sessionIndex.delete(h); // sign out everywhere else
  user.sessions = [];
  log(`password reset with PIN for ${user.username}`);
  attachUser(conn, user, issueSession(user));
  sendTo(conn, 'notice', { tone: 'success', message: '🔑 Password changed — you’re logged in with your new password.' });
}

function handleRegister(conn, msg) {
  if (versionTooOld(msg.appVersion)) return requireUpdate(conn);
  const username = String(msg.username || '').trim();
  const password = msg.password;
  // Option B: a 4-digit login code instead of a password (convenience — protected by a stricter lockout)
  const useCode = msg.useCode === true;
  if (useCode) {
    if (!USERNAME_RE.test(username)) return sendError(conn, 'invalid_username', 'Usernames must be 2–18 characters using only letters, numbers, _ - or .', 'auth');
    if (!PIN_RE.test(String(password || ''))) return sendError(conn, 'weak_password', 'Your login code must be exactly 4 numbers.', 'auth');
  } else if (!validateCredentials(conn, username, password)) return;
  if (msg.pin !== undefined && msg.pin !== '' && !PIN_RE.test(String(msg.pin))) {
    return sendError(conn, 'bad_pin', 'Your recovery PIN must be exactly 4 numbers.', 'auth');
  }
  if (usernameIndex.has(username.toLowerCase())) {
    return sendError(conn, 'taken_username', `The username "${username}" is already taken by another player. Please choose a different one.`, 'auth');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const user = {
    id: `u_${crypto.randomBytes(6).toString('hex')}`,
    username,
    passwordSalt: salt,
    passwordHash: hashPassword(password, salt),
    sessions: [],
    avatar: 'av_panther',
    friends: [],
    incoming: [],
    outgoing: [],
    createdAt: Date.now(),
    lastSeen: Date.now()
  };
  if (PIN_RE.test(String(msg.pin || ''))) setPin(user, String(msg.pin));
  if (useCode) user.codeLogin = true;
  user.avatar = cleanAvatar(user, msg.avatar);
  db.users[user.id] = user;
  usernameIndex.set(username.toLowerCase(), user.id);
  log(`registered ${username}`);
  attachUser(conn, user, issueSession(user));
}

function handleLogin(conn, msg) {
  if (versionTooOld(msg.appVersion)) return requireUpdate(conn);
  const username = String(msg.username || '').trim();
  const key = username.toLowerCase();
  const fails = loginFailures.get(key);
  if (fails && fails.lockedUntil > Date.now()) {
    const mins = Math.ceil((fails.lockedUntil - Date.now()) / 60000);
    return sendError(conn, 'locked', `Too many failed attempts. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`, 'auth');
  }
  const user = getUser(usernameIndex.get(key));
  if (!user || typeof msg.password !== 'string' || !passwordMatches(user, msg.password)) {
    // 4-digit PIN accounts lock after 5 wrong tries (15 min); the owner account locks for 6 hours
    noteAuthFailure(key, Boolean(user && user.codeLogin), user && user.unlimited ? 6 * 60 * 60 * 1000 : 0);
    return sendError(conn, 'bad_credentials', 'Incorrect username, password or code.', 'auth');
  }
  loginFailures.delete(key);
  if (msg.avatar) user.avatar = cleanAvatar(user, msg.avatar);
  attachUser(conn, user, issueSession(user));
}

/** Resumes a saved login session (app reopen / reconnect). */
function handleHello(conn, msg) {
  if (versionTooOld(msg.appVersion)) return requireUpdate(conn);
  const user = getUser(sessionIndex.get(hashToken(String(msg.session || ''))));
  if (!user) return sendError(conn, 'session_expired', 'Your login session has expired. Please log in again.', 'auth');
  if (msg.avatar) user.avatar = cleanAvatar(user, msg.avatar);
  attachUser(conn, user, null);
}

function handleLogout(conn, msg) {
  const user = getUser(conn.userId);
  if (user && msg.session) {
    const h = hashToken(String(msg.session));
    user.sessions = (user.sessions || []).filter(x => x !== h);
    sessionIndex.delete(h);
    saveDbSoon();
  }
  // Seat is kept (a bot covers it) so the player can log back in and resume
  detachConn(conn);
  sendTo(conn, 'auth:logged_out');
}

/** Gifts wait in the receiver's inbox until their app confirms it added them (works while they're offline). */
function deliverGiftInbox(user) {
  for (const g of user.giftInbox || []) {
    sendToUser(user.id, 'gift', { giftId: g.giftId, lions: g.lions, diamonds: g.diamonds, item: g.item || null, fromName: g.fromName });
  }
}

function attachUser(conn, user, newSession) {
  user.lastSeen = Date.now();
  saveDbSoon();

  if (conn.userId && conn.userId !== user.id) detachConn(conn);
  conn.userId = user.id;
  if (!userConns.has(user.id)) userConns.set(user.id, new Set());
  userConns.get(user.id).add(conn);

  sendTo(conn, 'welcome', {
    user: { id: user.id, username: user.username, avatar: user.avatar, unlimited: Boolean(user.unlimited), hasPin: Boolean(user.pinHash) },
    profile: user.profile || null, // { data, updatedAt } — Coins, Diamonds, items & stats saved for this account
    session: newSession
  });
  deliverGiftInbox(user);

  // Restore lobby / match seat after a reconnect
  const room = rooms.get(userRoom.get(user.id));
  if (room) {
    const member = room.members.get(user.id);
    if (member) {
      clearTimeout(member.graceTimer);
      member.connected = true;
    }
    if (room.match) {
      const seat = room.match.seatOfUser(user.id);
      if (seat >= 0) {
        room.match.players[seat].avatar = user.avatar;
        room.match.setSeatConnected(seat, true);
        sendTo(conn, 'match:state', { match: room.match.snapshotFor(seat) });
      }
    }
    broadcastRoom(room);
  } else {
    sendTo(conn, 'room:state', { room: null });
  }

  sendSocial(user.id);
  broadcastPresence(user.id);
}

function detachConn(conn) {
  const userId = conn.userId;
  if (!userId) return;
  conn.userId = null;
  const set = userConns.get(userId);
  if (set) {
    set.delete(conn);
    if (set.size > 0) return;
    userConns.delete(userId);
  }

  const user = getUser(userId);
  if (user) {
    user.lastSeen = Date.now();
    saveDbSoon();
  }
  p2pPresence.delete(userId);

  const room = rooms.get(userRoom.get(userId));
  if (room) {
    const member = room.members.get(userId);
    if (member) member.connected = false;
    if (room.match) {
      const seat = room.match.seatOfUser(userId);
      if (seat >= 0) room.match.setSeatConnected(seat, false); // Bot takes over until they return
      const anyoneConnected = [...room.members.values()].some(m => m.connected);
      if (!anyoneConnected) {
        // Nobody left at the table: keep the room briefly for reconnects, then close.
        clearTimeout(room.emptyTimer);
        room.emptyTimer = setTimeout(() => {
          if ([...room.members.values()].every(m => !m.connected)) destroyRoom(room);
        }, 30 * 60 * 1000);
      }
    } else if (member) {
      member.ready = false;
      member.graceTimer = setTimeout(() => {
        if (!isOnline(userId)) leaveCurrentRoom(userId);
      }, LOBBY_DISCONNECT_GRACE_MS);
    }
    broadcastRoom(room);
  }
  broadcastPresence(userId);
}

function requireRoom(conn) {
  const room = rooms.get(userRoom.get(conn.userId));
  if (!room) sendError(conn, 'not_in_room', 'You are not in a room. Create one or join with a room code.');
  return room;
}


// ============================================================================
// Profile photos: players upload a small square JPEG; everyone sees it as their avatar.
// Stored apart from the main account list (one Upstash key per player) so that list stays small.
// Avatar id for a photo = "photo:<userId>:<version>"; the picture is served at /photo/<userId>?v=<version>.
// ============================================================================
const PHOTO_DATA_RE = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;
const PHOTO_MAX_CHARS = 60000; // about 44 KB of JPEG
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const photoCache = new Map(); // userId -> Buffer (most recent at the end)
const photoKey = (userId) => `spades_photo_${userId}`;
const photoRef = (user) => (user && user.photoVer ? `photo:${user.id}:${user.photoVer}` : null);

/** Avatar ids from apps: a photo id is only accepted if it is this player's own, current photo. */
function cleanAvatar(user, raw) {
  const a = String(raw || '').slice(0, 40);
  if (a.startsWith('photo')) return photoRef(user) || 'av_panther';
  return /^[a-z0-9_]{2,40}$/.test(a) ? a : 'av_panther';
}

function cachePhoto(userId, buf) {
  photoCache.delete(userId);
  if (buf) photoCache.set(userId, buf);
  while (photoCache.size > 300) photoCache.delete(photoCache.keys().next().value);
}

async function loadPhoto(userId) {
  if (photoCache.has(userId)) return photoCache.get(userId);
  let buf = null;
  try { buf = fs.readFileSync(path.join(PHOTO_DIR, `${userId}.jpg`)); } catch (e) { /* not on this disk */ }
  if (!buf && cloudEnabled) {
    try {
      const res = await fetch(`${CLOUD_URL}/get/${photoKey(userId)}`, { headers: { Authorization: `Bearer ${CLOUD_TOKEN}` } });
      const body = res.ok ? await res.json() : null;
      if (body && typeof body.result === 'string') buf = Buffer.from(body.result, 'base64');
    } catch (e) { log('Photo load failed:', e.message); }
  }
  if (buf) cachePhoto(userId, buf);
  return buf;
}

function storePhoto(userId, base64) {
  const buf = base64 ? Buffer.from(base64, 'base64') : null;
  cachePhoto(userId, buf);
  try {
    fs.mkdirSync(PHOTO_DIR, { recursive: true });
    const file = path.join(PHOTO_DIR, `${userId}.jpg`);
    if (buf) fs.writeFileSync(file, buf); else fs.rmSync(file, { force: true });
  } catch (e) { log('Photo save failed:', e.message); }
  if (!cloudEnabled) return;
  const req = base64
    ? fetch(`${CLOUD_URL}/set/${photoKey(userId)}`, { method: 'POST', headers: { Authorization: `Bearer ${CLOUD_TOKEN}` }, body: base64 })
    : fetch(`${CLOUD_URL}/del/${photoKey(userId)}`, { headers: { Authorization: `Bearer ${CLOUD_TOKEN}` } });
  req.then((res) => { if (!res.ok) log('Cloud photo save failed: HTTP', res.status); })
    .catch((e) => log('Cloud photo save failed:', e.message));
}

/** Everyone who can see this player's avatar gets the new one. */
function announceAvatar(user) {
  sendToUser(user.id, 'account:updated', { user: { id: user.id, username: user.username, avatar: user.avatar } });
  const room = rooms.get(userRoom.get(user.id));
  if (room) {
    if (room.match) {
      const seat = room.match.seatOfUser(user.id);
      if (seat >= 0) room.match.players[seat].avatar = user.avatar;
    }
    broadcastRoom(room);
  }
  broadcastPresence(user.id);
}

const handlers = {
  'account:rename'(conn, msg) {
    const user = getUser(conn.userId);
    const username = String(msg.username || '').trim();
    if (!USERNAME_RE.test(username)) return sendError(conn, 'invalid_username', 'Usernames must be 2–18 characters using only letters, numbers, _ - or .', 'auth');
    const owner = usernameIndex.get(username.toLowerCase());
    if (owner && owner !== user.id) return sendError(conn, 'taken_username', `The username "${username}" is already taken by another player.`, 'auth');
    usernameIndex.delete(user.username.toLowerCase());
    user.username = username;
    usernameIndex.set(username.toLowerCase(), user.id);
    saveDbSoon();
    sendToUser(user.id, 'account:updated', { user: { id: user.id, username: user.username, avatar: user.avatar } });
    const room = rooms.get(userRoom.get(user.id));
    if (room) broadcastRoom(room);
    broadcastPresence(user.id);
  },

  'account:change_password'(conn, msg) {
    const user = getUser(conn.userId);
    const reply = (ok, message) => sendTo(conn, 'account:result', { action: 'change_password', ok, message });
    const key = user.username.toLowerCase();
    if (authLocked(conn, key)) return;
    if (typeof msg.oldPassword !== 'string' || !passwordMatches(user, msg.oldPassword)) {
      noteAuthFailure(key);
      return reply(false, 'Your current password is wrong.');
    }
    const newIsPin = PIN_RE.test(String(msg.newPassword || ''));
    if (typeof msg.newPassword !== 'string' || (!newIsPin && (msg.newPassword.length < PASSWORD_MIN || msg.newPassword.length > 128))) {
      return reply(false, 'Your new PIN must be exactly 4 numbers.');
    }
    setPassword(user, msg.newPassword);
    user.codeLogin = newIsPin; // 4-digit PIN accounts get the stricter lockout
    saveDbSoon();
    reply(true, newIsPin ? '🔑 PIN changed — log in with your new 4-digit PIN.' : '🔑 Password changed.');
  },

  'account:set_pin'(conn, msg) {
    const user = getUser(conn.userId);
    const reply = (ok, message) => sendTo(conn, 'account:result', { action: 'set_pin', ok, message });
    const key = user.username.toLowerCase();
    if (authLocked(conn, key)) return;
    if (typeof msg.password !== 'string' || !passwordMatches(user, msg.password)) {
      noteAuthFailure(key);
      return reply(false, 'Your password is wrong.');
    }
    if (!PIN_RE.test(String(msg.pin || ''))) return reply(false, 'The PIN must be exactly 4 numbers.');
    setPin(user, String(msg.pin));
    saveDbSoon();
    reply(true, '🔢 Recovery PIN saved. Use it on the login screen if you ever forget your password.');
  },

  'profile:sync'(conn, msg) {
    // The account's progress (Coins, Diamonds, owned items, stats). Devices send changes on top of the
    // version they last saw; if another device saved in between, they get the newer copy to rebase on.
    const user = getUser(conn.userId);
    const data = msg.profile;
    let json = '';
    try { json = JSON.stringify(data); } catch (e) { return; }
    if (!data || typeof data !== 'object' || Array.isArray(data) || json.length > 60000) return;
    const stored = user.profile;
    if (stored && Number(msg.base) !== stored.updatedAt) {
      sendTo(conn, 'profile:state', stored);
      return;
    }
    const updatedAt = Math.max(Date.now(), stored ? stored.updatedAt + 1 : 0);
    user.profile = { data: JSON.parse(json), updatedAt };
    saveDbSoon();
    sendTo(conn, 'profile:saved', { updatedAt });
    for (const other of userConns.get(user.id) || []) {
      if (other !== conn) sendTo(other, 'profile:state', user.profile); // other logged-in devices update live
    }
  },

  'profile:update'(conn, msg) {
    const user = getUser(conn.userId);
    user.avatar = cleanAvatar(user, msg.avatar || user.avatar);
    saveDbSoon();
    const room = rooms.get(userRoom.get(user.id));
    if (room) broadcastRoom(room);
    broadcastPresence(user.id);
  },


  'photo:set'(conn, msg) {
    const user = getUser(conn.userId);
    const reply = (ok, message, ref) => sendTo(conn, 'photo:result', { ok, message, ref: ref || null });
    const data = String(msg.data || '');
    const m = PHOTO_DATA_RE.exec(data);
    if (!m || data.length > PHOTO_MAX_CHARS) return reply(false, 'That photo couldn’t be saved — try a different one.');
    if (user.photoAt && Date.now() - user.photoAt < 5000) return reply(false, 'Please wait a few seconds before changing your photo again.');
    user.photoAt = Date.now();
    user.photoVer = Date.now().toString(36);
    storePhoto(user.id, m[1]);
    user.avatar = photoRef(user);
    saveDbSoon();
    reply(true, '📷 Your photo is saved — other players can see it now.', user.avatar);
    announceAvatar(user);
  },

  'photo:remove'(conn) {
    const user = getUser(conn.userId);
    if (!user.photoVer) return;
    const wasUsing = String(user.avatar || '').startsWith('photo');
    user.photoVer = null;
    storePhoto(user.id, null);
    if (wasUsing) user.avatar = 'av_panther';
    saveDbSoon();
    sendTo(conn, 'photo:result', { ok: true, removed: true, ref: null });
    if (wasUsing) announceAvatar(user);
  },

  'room:create'(conn, msg) {
    createRoomFor(conn.userId, msg);
  },

  'room:join'(conn, msg) {
    const code = normalizeRoomCode(msg.code);
    const err = code ? joinRoom(conn.userId, code, msg.team) : 'invalid_code';
    if (err === 'invalid_code') return sendError(conn, err, `No active room matches "${String(msg.code || '').toUpperCase() || '(empty)'}". The code may be wrong or the room has closed.`);
    if (err === 'full_room') {
      const room = rooms.get(code);
      return sendError(conn, err, `Room ${code} already has all ${room ? room.mode : 4} human seats filled (${room ? `${room.members.size}/${room.mode}` : '4/4'}).`);
    }
    if (err === 'in_progress') return sendError(conn, err, `Room ${code} is already playing a match. Wait for it to finish and try again.`);
  },

  'room:leave'(conn) {
    leaveCurrentRoom(conn.userId);
  },

  'room:mode'(conn, msg) {
    const room = requireRoom(conn);
    if (!room) return;
    if (room.hostId !== conn.userId) return sendError(conn, 'not_host', 'Only the room host can change the player mode.');
    if (room.status !== 'lobby') return sendError(conn, 'in_progress', 'The match has already started.');
    const mode = parseMode(msg.mode);
    if (mode < room.members.size) return sendError(conn, 'full_room', `There are already ${room.members.size} humans in the room, so it can't switch to ${mode}-player mode.`);
    room.mode = mode;
    // Re-seat anyone left outside the seats of the new mode (3-player uses seats 0–2)
    for (const m of room.members.values()) {
      if (m.seat >= seatCount(room)) m.seat = undefined;
    }
    for (const m of room.members.values()) {
      if (m.seat === undefined) m.seat = [0, 1, 2, 3].find(x => x < seatCount(room) && !seatTakenBy(room, x));
    }
    for (const m of room.members.values()) m.ready = false;
    broadcastRoom(room);
  },

  'room:settings'(conn, msg) {
    const room = requireRoom(conn);
    if (!room || room.hostId !== conn.userId || room.status !== 'lobby') return;
    room.settings = sanitizeSettings(msg.settings);
    broadcastRoom(room);
  },

  'room:team'(conn, msg) {
    const room = requireRoom(conn);
    if (!room) return;
    if (room.status !== 'lobby') return sendError(conn, 'in_progress', 'Teams are locked once the match starts.');
    if (room.mode === 3) return broadcastRoom(room); // 3-player: no teams, each seat has its own colour
    const team = msg.team === 'red' ? 'red' : 'blue';
    const member = room.members.get(conn.userId);
    if (seatTeam(member.seat, room) === team) return broadcastRoom(room);
    const seat = freeSeatOnTeam(room, team);
    if (seat === undefined) return sendError(conn, 'team_full', `Team ${team === 'blue' ? 'Blue' : 'Red'} already has 2 players.`);
    member.seat = seat;
    member.ready = false;
    broadcastRoom(room);
  },

  'room:ready'(conn, msg) {
    const room = requireRoom(conn);
    if (!room || room.status !== 'lobby') return;
    room.members.get(conn.userId).ready = Boolean(msg.ready);
    broadcastRoom(room);
    tryAutoStart(room);
  },

  'room:start'(conn) {
    const room = requireRoom(conn);
    if (!room) return;
    if (room.hostId !== conn.userId) return sendError(conn, 'not_host', 'Only the room host can start the match.');
    if (room.status !== 'lobby') return sendError(conn, 'in_progress', 'The match has already started.');
    if (room.members.size !== room.mode) {
      return sendError(conn, 'not_ready', `Waiting for players: ${room.members.size}/${room.mode} humans have joined.`);
    }
    const notReady = [...room.members.entries()].filter(([, m]) => !m.ready || !m.connected);
    if (notReady.length) {
      return sendError(conn, 'not_ready', `Waiting for ${notReady.map(([uid]) => getUser(uid).username).join(', ')} to mark Ready.`);
    }
    startMatch(room);
  },

  'game:bid'(conn, msg) {
    const room = requireRoom(conn);
    if (!room || !room.match) return;
    const res = room.match.submitBid(room.match.seatOfUser(conn.userId), msg.bid);
    if (!res.ok) sendError(conn, res.code, res.message, 'game');
  },

  'game:play'(conn, msg) {
    const room = requireRoom(conn);
    if (!room || !room.match) return;
    const res = room.match.playCard(room.match.seatOfUser(conn.userId), String(msg.cardId || ''));
    if (!res.ok) sendError(conn, res.code, res.message, 'game');
  },

  'gift:send'(conn, msg) {
    // 🎁 Coins / Diamonds / an owned design to any registered player (by username or id).
    // The server checks the sender's saved balance & items, takes them from the sender, and
    // keeps the gift in the receiver's inbox until their app adds it — exactly once, even offline.
    const giftId = String(msg.giftId || '').replace(/[^a-f0-9]/g, '').slice(0, 40);
    const lions = Math.floor(Number(msg.lions) || 0);
    const diamonds = Math.floor(Number(msg.diamonds) || 0);
    const item = msg.item && typeof msg.item === 'object' && GIFT_ITEM_KINDS[msg.item.kind] && /^[a-z0-9_]{2,40}$/.test(String(msg.item.id || ''))
      ? { kind: msg.item.kind, id: String(msg.item.id) } : null;
    const fail = (message) => sendTo(conn, 'error', { code: 'gift_failed', giftId, message, scope: 'gift' });
    const me = getUser(conn.userId);
    const to = getUser(msg.userId) || getUser(usernameIndex.get(String(msg.username || '').trim().toLowerCase()));
    if (!giftId || !Number.isSafeInteger(lions) || !Number.isSafeInteger(diamonds) || lions < 0 || diamonds < 0 || lions > 1e15 || diamonds > 1e15) return fail('That gift amount isn’t valid.');
    if (lions + diamonds === 0 && !item) return fail('Choose Coins, Diamonds or an item to send.');
    if (msg.item && !item) return fail('That item can’t be gifted.');
    if (!to) return fail('No Spades Arena player has that username.');
    if (to.id === me.id) return fail('You can’t send a gift to yourself.');
    me.sentGiftIds = me.sentGiftIds || [];
    if (me.sentGiftIds.includes(giftId)) return; // already sent (retry) — never take it twice

    const viaUsername = msg.username !== undefined && !msg.userId;
    const serverChecked = viaUsername || item;
    if (serverChecked && !me.unlimited) {
      // Check & take from the sender's saved progress on the server
      const data = me.profile && me.profile.data;
      if (!data) return fail('Your account hasn’t synced yet — open the app online for a moment and try again.');
      if ((Number(data.coins) || 0) < lions) return fail('You don’t have that many Coins.');
      if ((Number(data.diamonds) || 0) < diamonds) return fail('You don’t have that many Diamonds.');
      if (item) {
        const list = Array.isArray(data[GIFT_ITEM_KINDS[item.kind]]) ? data[GIFT_ITEM_KINDS[item.kind]] : [];
        if (!list.includes(item.id) || GIFT_DEFAULT_ITEMS.has(item.id)) return fail('You can only gift paid items you own.');
      }
    }
    if (item) {
      const rdata = to.profile && to.profile.data;
      const rlist = rdata && Array.isArray(rdata[GIFT_ITEM_KINDS[item.kind]]) ? rdata[GIFT_ITEM_KINDS[item.kind]] : [];
      const pending = (to.giftInbox || []).some(g => g.item && g.item.kind === item.kind && g.item.id === item.id);
      if (rlist.includes(item.id) || pending) return fail(`${to.username} already owns that item.`);
    }
    to.giftInbox = to.giftInbox || [];
    if (to.giftInbox.some(g => g.giftId === giftId)) return;
    if (to.giftInbox.length >= 200) return fail(`${to.username}’s gift box is full right now.`);

    if (serverChecked && !me.unlimited) {
      const data = me.profile.data;
      data.coins = (Number(data.coins) || 0) - lions;
      data.diamonds = (Number(data.diamonds) || 0) - diamonds;
      if (item) {
        const key = GIFT_ITEM_KINDS[item.kind];
        data[key] = data[key].filter(x => x !== item.id);
        const sel = { avatar: 'selectedAvatar', card: 'selectedCardSkin', table: 'selectedTableTheme' }[item.kind];
        if (data[sel] === item.id) data[sel] = { avatar: 'av_panther', card: 'classic', table: 'emerald' }[item.kind];
      }
      me.profile.updatedAt = Math.max(Date.now(), me.profile.updatedAt + 1);
      for (const c of userConns.get(me.id) || []) sendTo(c, 'profile:state', me.profile); // every device of the sender updates
    }
    me.sentGiftIds = [...me.sentGiftIds, giftId].slice(-200);
    to.giftInbox.push({ giftId, lions, diamonds, item, fromName: me.username, at: Date.now() });
    const entry = (dir, other) => ({ at: Date.now(), dir, with: other, lions, diamonds, item });
    me.giftLog = [entry('sent', to.username), ...(me.giftLog || [])].slice(0, 60);
    to.giftLog = [entry('received', me.username), ...(to.giftLog || [])].slice(0, 60);
    saveDbSoon();
    if (isOnline(to.id)) sendToUser(to.id, 'gift', { giftId, lions, diamonds, item, fromName: me.username });
    sendTo(conn, 'gift:sent', { giftId, toName: to.username, lions, diamonds, item, queued: !isOnline(to.id), serverChecked: Boolean(serverChecked) });
  },

  'gift:history'(conn) {
    const me = getUser(conn.userId);
    sendTo(conn, 'gift:history', { log: (me.giftLog || []).slice(0, 60) });
  },

  'gift:ack'(conn, msg) {
    const me = getUser(conn.userId);
    const giftId = String(msg.giftId || '');
    if (!me.giftInbox || !me.giftInbox.length) return;
    const before = me.giftInbox.length;
    me.giftInbox = me.giftInbox.filter(g => g.giftId !== giftId);
    if (me.giftInbox.length !== before) saveDbSoon();
  },

  'stats:report'(conn, msg) {
    // Leaderboard numbers come from the player's own app (balances & stats live on devices)
    const me = getUser(conn.userId);
    const n = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
    const gamesPlayed = n(msg.gamesPlayed, 1e6);
    const stats = {
      gamesPlayed,
      gamesWon: Math.min(gamesPlayed, n(msg.gamesWon, 1e6)),
      bestStreak: n(msg.bestStreak, 1e5),
      updatedAt: Date.now()
    };
    const old = me.stats || {};
    if (old.gamesPlayed === stats.gamesPlayed && old.gamesWon === stats.gamesWon && old.bestStreak === stats.bestStreak) return;
    me.stats = stats;
    saveDbSoon();
  },

  'leaderboard:get'(conn) {
    const me = getUser(conn.userId);
    const row = (u) => {
      const st = u.stats || {};
      return {
        username: u.username,
        avatar: u.avatar || 'free_ace',
        gamesWon: st.gamesWon || 0,
        gamesPlayed: st.gamesPlayed || 0,
        bestStreak: st.bestStreak || 0,
        me: u.id === me.id
      };
    };
    const rank = (a, b) => b.gamesWon - a.gamesWon
      || (b.gamesPlayed ? b.gamesWon / b.gamesPlayed : 0) - (a.gamesPlayed ? a.gamesWon / a.gamesPlayed : 0)
      || b.bestStreak - a.bestStreak
      || a.username.localeCompare(b.username);
    const everyone = Object.values(db.users).filter(u => (u.stats && u.stats.gamesPlayed) || u.id === me.id).map(row).sort(rank);
    const myRank = everyone.findIndex(r => r.me) + 1;
    const friends = [me, ...me.friends.map(getUser).filter(Boolean)].map(row).sort(rank);
    sendTo(conn, 'leaderboard', { top: everyone.slice(0, 25), friends, myRank, total: everyone.length });
  },

  'user:lookup'(conn, msg) {
    // Exact username check (Shop → Send a gift)
    const query = String(msg.username || '').trim().slice(0, 24);
    const u = getUser(usernameIndex.get(query.toLowerCase()));
    sendTo(conn, 'user:lookup:result', {
      query,
      found: Boolean(u),
      self: Boolean(u && u.id === conn.userId),
      user: u ? { id: u.id, username: u.username, avatar: u.avatar } : null
    });
  },

  'presence:set'(conn, msg) {
    const code = typeof msg.roomCode === 'string' && /^HDZ-[A-Z2-9]{4}$/.test(msg.roomCode) ? msg.roomCode : null;
    const next = { roomCode: code, inMatch: Boolean(msg.inMatch), roundNumber: Number(msg.roundNumber) || null };
    const prev = p2pPresence.get(conn.userId);
    p2pPresence.set(conn.userId, next);
    if (!prev || prev.inMatch !== next.inMatch || prev.roomCode !== next.roomCode) broadcastPresence(conn.userId);
  },

  'game:away'(conn, msg) {
    const room = rooms.get(userRoom.get(conn.userId));
    if (!room || !room.match) return;
    const seat = room.match.seatOfUser(conn.userId);
    if (seat >= 0) room.match.setSeatAway(seat, Boolean(msg.away));
    broadcastRoom(room);
  },

  'game:next_round'(conn) {
    const room = requireRoom(conn);
    if (!room || !room.match) return;
    room.match.ackNextRound(room.match.seatOfUser(conn.userId));
  },

  'game:resync'(conn) {
    const room = rooms.get(userRoom.get(conn.userId));
    if (room && room.match) {
      const seat = room.match.seatOfUser(conn.userId);
      if (seat >= 0) sendTo(conn, 'match:state', { match: room.match.snapshotFor(seat) });
    }
  },

  'chat:send'(conn, msg) {
    const room = rooms.get(userRoom.get(conn.userId));
    if (!room) return;
    const kind = msg.kind === 'emoji' ? 'emoji' : 'quick_chat';
    const id = String(msg.id || '');
    if (!(kind === 'emoji' ? EMOJI_IDS : QUICK_CHAT_IDS).has(id)) return;
    const now = Date.now();
    if (conn.lastChatAt && now - conn.lastChatAt < 1200) return sendError(conn, 'rate_limited', 'Slow down — one reaction per second.', 'game');
    conn.lastChatAt = now;
    const member = room.members.get(conn.userId);
    for (const uid of room.members.keys()) {
      sendToUser(uid, 'chat', { seat: member.seat, kind, id, fromId: conn.userId, at: now });
    }
  },

  'user:search'(conn, msg) {
    const query = String(msg.query || '').trim().slice(0, 24);
    if (query.length < 2) return sendTo(conn, 'search:result', { query, state: 'idle', results: [] });
    const me = getUser(conn.userId);
    const q = query.toLowerCase();
    const exactId = usernameIndex.get(q);
    const ids = [];
    if (exactId) ids.push(exactId);
    for (const [name, id] of usernameIndex) {
      if (ids.length >= 8) break;
      if (id !== exactId && name.startsWith(q)) ids.push(id);
    }
    const results = ids.map(id => {
      const pub = publicUser(id);
      let relation = 'none';
      if (id === me.id) relation = 'self';
      else if (me.friends.includes(id)) relation = 'friend';
      else if (me.outgoing.includes(id)) relation = 'outgoing';
      else if (me.incoming.includes(id)) relation = 'incoming';
      return { ...pub, relation, exact: id === exactId };
    });
    sendTo(conn, 'search:result', { query, state: results.length ? 'found' : 'not_found', results });
  },

  'friend:request'(conn, msg) {
    const me = getUser(conn.userId);
    const target = getUser(msg.userId) || getUser(usernameIndex.get(String(msg.username || '').toLowerCase()));
    if (!target) return sendError(conn, 'not_found', 'That player does not exist.', 'friends');
    if (target.id === me.id) return sendError(conn, 'bad_request', "You can't add yourself as a friend.", 'friends');
    if (me.friends.includes(target.id)) return sendError(conn, 'already_friends', `${target.username} is already your friend.`, 'friends');

    if (me.incoming.includes(target.id)) {
      acceptFriendship(me, target);
      sendToUser(target.id, 'notice', { tone: 'success', message: `🎉 ${me.username} is now your friend.` });
      sendTo(conn, 'notice', { tone: 'success', message: `🎉 You and ${target.username} are now friends.` });
    } else {
      if (!me.outgoing.includes(target.id)) {
        me.outgoing.push(target.id);
        target.incoming.push(me.id);
      }
      // Live prompt with ✓ / ✗ on the other player's screen (even mid-game)
      sendToUser(target.id, 'friend:incoming', { fromId: me.id, fromName: me.username, avatar: me.avatar || 'free_ace' });
      sendTo(conn, 'notice', { tone: 'success', message: `Friend request sent to ${target.username}.` });
    }
    saveDbSoon();
    sendSocial(me.id);
    sendSocial(target.id);
  },

  'friend:respond'(conn, msg) {
    const me = getUser(conn.userId);
    const other = getUser(msg.userId);
    if (!other || !me.incoming.includes(other.id)) return sendError(conn, 'not_found', 'That friend request no longer exists.', 'friends');
    if (msg.accept) {
      acceptFriendship(me, other);
      sendToUser(other.id, 'notice', { tone: 'success', message: `🎉 ${me.username} accepted your friend request.` });
    } else {
      me.incoming = me.incoming.filter(id => id !== other.id);
      other.outgoing = other.outgoing.filter(id => id !== me.id);
      sendToUser(other.id, 'notice', { tone: 'info', message: `${me.username} declined your friend request.` });
    }
    saveDbSoon();
    sendSocial(me.id);
    sendSocial(other.id);
  },

  'friend:remove'(conn, msg) {
    const me = getUser(conn.userId);
    const other = getUser(msg.userId);
    if (!other) return;
    me.friends = me.friends.filter(id => id !== other.id);
    other.friends = other.friends.filter(id => id !== me.id);
    me.outgoing = me.outgoing.filter(id => id !== other.id);
    other.incoming = other.incoming.filter(id => id !== me.id);
    saveDbSoon();
    sendSocial(me.id);
    sendSocial(other.id);
  },

  'invite:send'(conn, msg) {
    const me = getUser(conn.userId);
    const friend = getUser(msg.userId);
    if (!friend || !me.friends.includes(friend.id)) return sendError(conn, 'not_found', 'You can only invite players on your friends list.', 'friends');

    const p = presenceOf(friend.id);
    if (p.presence !== 'online') {
      return sendError(conn, 'unavailable_friend', p.presence === 'in_match'
        ? `${friend.username} is currently busy in another match and cannot join right now.`
        : `${friend.username} is currently offline.`, 'friends');
    }

    // Peer-to-peer room hosted on the inviter's phone: just pass the code along
    const p2pCode = typeof msg.p2pCode === 'string' && /^HDZ-[A-Z2-9]{4}$/.test(msg.p2pCode) ? msg.p2pCode : null;
    if (p2pCode) {
      pruneInvites();
      const inv = { id: `inv_${crypto.randomBytes(5).toString('hex')}`, fromId: me.id, toId: friend.id, roomCode: p2pCode, p2p: true, expiresAt: Date.now() + INVITE_TTL_MS };
      invites.set(inv.id, inv);
      sendToUser(friend.id, 'invite:received', { invite: publicInvite(inv) });
      sendSocial(friend.id);
      return sendTo(conn, 'notice', { tone: 'success', message: `Invite sent to ${friend.username} for room ${p2pCode}.` });
    }

    let room = rooms.get(userRoom.get(me.id));
    if (room && room.members.has(friend.id)) return sendError(conn, 'bad_request', `${friend.username} is already in your room.`, 'friends');
    if (room && room.status === 'playing') return sendError(conn, 'in_progress', 'You can invite friends once your current match ends.', 'friends');
    if (room && room.members.size >= room.mode) return sendError(conn, 'full_room', `Room ${room.code} is already full (${room.members.size}/${room.mode}).`, 'friends');
    if (!room) room = createRoomFor(me.id, { mode: msg.mode, team: msg.team, settings: msg.settings });

    pruneInvites();
    const inv = {
      id: `inv_${crypto.randomBytes(5).toString('hex')}`,
      fromId: me.id,
      toId: friend.id,
      roomCode: room.code,
      expiresAt: Date.now() + INVITE_TTL_MS
    };
    invites.set(inv.id, inv);
    sendToUser(friend.id, 'invite:received', { invite: publicInvite(inv) });
    sendSocial(friend.id);
    sendTo(conn, 'notice', { tone: 'success', message: `Invite sent to ${friend.username} for room ${room.code}.` });
  },

  'invite:respond'(conn, msg) {
    pruneInvites();
    const inv = invites.get(String(msg.inviteId || ''));
    if (!inv || inv.toId !== conn.userId) {
      sendError(conn, 'invalid_code', 'That invite has expired or its room has closed.', 'lobby');
      return sendSocial(conn.userId);
    }
    invites.delete(inv.id);
    const me = getUser(conn.userId);
    if (inv.p2p) {
      // The invited player's app joins the host's phone directly with the code
      sendToUser(inv.fromId, 'notice', { tone: msg.accept ? 'success' : 'info', message: msg.accept ? `${me.username} is joining your room.` : `${me.username} declined your invite.` });
      return sendSocial(conn.userId);
    }
    if (msg.accept) {
      const err = joinRoom(conn.userId, inv.roomCode, msg.team);
      if (err === 'invalid_code') sendError(conn, err, `Room ${inv.roomCode} has closed.`);
      else if (err === 'full_room') sendError(conn, err, `Room ${inv.roomCode} is already full.`);
      else if (err === 'in_progress') sendError(conn, err, `Room ${inv.roomCode} has already started its match.`);
      else sendToUser(inv.fromId, 'notice', { tone: 'success', message: `${me.username} joined your room.` });
    } else {
      sendToUser(inv.fromId, 'notice', { tone: 'info', message: `${me.username} declined your invite.` });
    }
    sendSocial(conn.userId);
  }
};

function acceptFriendship(a, b) {
  a.incoming = a.incoming.filter(id => id !== b.id);
  a.outgoing = a.outgoing.filter(id => id !== b.id);
  b.incoming = b.incoming.filter(id => id !== a.id);
  b.outgoing = b.outgoing.filter(id => id !== a.id);
  if (!a.friends.includes(b.id)) a.friends.push(b.id);
  if (!b.friends.includes(a.id)) b.friends.push(a.id);
}

function onConnection(conn) {
  conn.userId = null;
  conn.msgWindowStart = Date.now();
  conn.msgCount = 0;

  conn.on('message', (raw) => {
    conn.isAlive = true;
    const now = Date.now();
    if (now - conn.msgWindowStart > 5000) {
      conn.msgWindowStart = now;
      conn.msgCount = 0;
    }
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      return sendError(conn, 'bad_request', 'Malformed message.');
    }
    if (!msg || typeof msg.t !== 'string') return;
    if (++conn.msgCount > MSG_LIMIT_PER_5S) {
      return sendError(conn, 'rate_limited', 'Too many requests — slow down.', msg.t.startsWith('game:') ? 'game' : 'lobby');
    }
    if (msg.t === 'ping') return sendTo(conn, 'pong', { at: now });
    if (msg.t === 'hello') return handleHello(conn, msg);
    if (msg.t === 'auth:register') return handleRegister(conn, msg);
    if (msg.t === 'auth:reset') return handleReset(conn, msg);
    if (msg.t === 'auth:login') return handleLogin(conn, msg);
    if (!conn.userId) return sendError(conn, 'not_identified', 'Please log in to play online.', 'auth');
    if (msg.t === 'auth:logout') return handleLogout(conn, msg);

    const handler = handlers[msg.t];
    if (!handler) return;
    try {
      handler(conn, msg);
    } catch (e) {
      log('handler error', msg.t, e);
      sendError(conn, 'server_error', 'Something went wrong on the server.');
    }
  });

  conn.on('close', () => detachConn(conn));
}

// ============================================================================
// HTTP (static app hosting) + boot
// ============================================================================
const ASSET_RE = /^\/assets\/(logo\.jpg|mark\.jpg|icon-192\.png|icon-512\.png)$/;
const ASSET_TYPES = { jpg: 'image/jpeg', png: 'image/png' };
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/manifest.json': ['manifest.json', 'application/manifest+json']
};
const JS_MODULE_RE = /^\/js\/[a-z-]+\.js$/;

const httpServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, online: userConns.size }));
    return;
  }

  const photoMatch = /^\/photo\/(u_[a-f0-9]{12})$/.exec(url.pathname);
  if (photoMatch && req.method === 'GET') {
    loadPhoto(photoMatch[1]).then((buf) => {
      if (!buf) {
        res.writeHead(404, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
        res.end('No photo');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'X-Content-Type-Options': 'nosniff',
        // Each new photo gets a new ?v=, so a stored copy never goes stale
        'Cache-Control': url.searchParams.get('v') ? 'public, max-age=31536000, immutable' : 'no-cache'
      });
      res.end(buf);
    }, () => {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Error');
    });
    return;
  }

  if (url.pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  let entry = STATIC_FILES[url.pathname];
  if (!entry && JS_MODULE_RE.test(url.pathname)) entry = [url.pathname.slice(1), 'text/javascript; charset=utf-8'];
  if (!entry && ASSET_RE.test(url.pathname)) entry = [url.pathname.slice(1), ASSET_TYPES[url.pathname.split('.').pop()]];
  if (!entry || req.method !== 'GET') {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }

  fs.readFile(path.join(ROOT, entry[0]), (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

attachWebSocketServer(httpServer, { path: '/ws', onConnection });

setInterval(() => {
  pruneInvites();
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status === 'lobby' && now - room.touchedAt > ROOM_IDLE_TTL_MS) destroyRoom(room);
  }
}, 60000).unref();

/**
 * Owner account with unlimited Coins & Diamonds. Set SPADES_ADMIN_USERNAME (+ SPADES_ADMIN_PASSWORD to create it
 * if it doesn't exist yet). The password lives only in the server's environment, never in the code.
 */
function ensureAdminAccount() {
  const username = String(process.env.SPADES_ADMIN_USERNAME || '').trim();
  if (!username || !USERNAME_RE.test(username)) return;
  let user = getUser(usernameIndex.get(username.toLowerCase()));
  const password = process.env.SPADES_ADMIN_PASSWORD || '';
  if (!user && password.length >= PASSWORD_MIN) {
    const salt = crypto.randomBytes(16).toString('hex');
    user = {
      id: `u_${crypto.randomBytes(6).toString('hex')}`,
      username,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      sessions: [],
      avatar: 'free_ace',
      friends: [],
      incoming: [],
      outgoing: [],
      createdAt: Date.now(),
      lastSeen: Date.now()
    };
    db.users[user.id] = user;
    usernameIndex.set(username.toLowerCase(), user.id);
    log(`created owner account ${username}`);
  }
  if (user && !user.unlimited) {
    user.unlimited = true;
    saveDbSoon();
  }
}

async function boot() {
  loadDb();
  if (cloudEnabled) {
    try {
      const raw = await cloudLoad();
      if (raw) loadDb(raw);
      log('Cloud backup connected');
    } catch (e) {
      log('Cloud load failed, using local data:', e.message);
    }
  }
  ensureAdminAccount();
  httpServer.listen(PORT, HOST, () => {
    log(`Spades Arena server running → http://localhost:${PORT}  (WebSocket: ws://<host>:${PORT}/ws)`);
    log(`${Object.keys(db.users).length} registered players loaded${cloudEnabled ? ' (cloud backup on)' : ` from ${DB_PATH}`}`);
  });
}
boot();

function shutdown() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 1));
  } catch (e) { /* ignore */ }
  const timeout = new Promise((r) => setTimeout(r, 3000));
  Promise.race([cloudSave(JSON.stringify(db)), timeout]).then(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
