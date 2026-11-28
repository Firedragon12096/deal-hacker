// Deal Hacker — zero-dependency Node server.
// Serves the static frontend in /public and the shared leaderboard API.
// Scores persist to data/scores.json (created at runtime).
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || ''; // moderation key; admin endpoints disabled when unset
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const SCORES_FILE = path.join(DATA_DIR, 'scores.json');
const MAX_ENTRIES_PER_MODE = 100; // stored cap; API returns top 10
const MODES = ['memory', 'rhythm', 'exile'];
const MODE_ERROR = 'mode must be memory, rhythm or exile';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function loadScores() {
  try {
    const raw = fs.readFileSync(SCORES_FILE, 'utf8');
    const data = JSON.parse(raw);
    const out = {};
    for (const m of MODES) out[m] = Array.isArray(data[m]) ? data[m] : [];
    return out;
  } catch { const out = {}; for (const m of MODES) out[m] = []; return out; }
}

function saveScores(scores) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = SCORES_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(scores, null, 2));
  fs.renameSync(tmp, SCORES_FILE);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function top10(list) {
  return [...list].sort((a, b) => b.score - a.score).slice(0, 10);
}

// --- Initials filter -------------------------------------------------------
// Initials are 1-4 chars, so the filter checks the whole entry against a
// blocklist of known rude 2-4 letter combos after normalizing leetspeak
// substitutions (4->A, 1->I, 0->O, 3->E, 5->S, 7->T, @->A, $->S).
// Deliberately scoped to initials only: legit tags like "AAA", "CJ1" or
// "DICE" pass, while entries like FUK, ASS, N1G ( -> NIG), 4SS ( -> ASS),
// FUCK or 5H1T ( -> SHIT) are rejected.
const LEET_MAP = { '0': 'O', '1': 'I', '3': 'E', '4': 'A', '5': 'S', '7': 'T', '@': 'A', '$': 'S' };
const BLOCKED_INITIALS = new Set([
  // profanity / vulgar (2-3 chars)
  'FUK', 'FUC', 'FCK', 'FKU', 'FUX', 'SHT', 'ASS', 'CUM', 'COK', 'COC', 'DIK', 'DIC',
  'PUS', 'PSY', 'TIT', 'VAG', 'SEX', 'FAP', 'JIZ', 'ANL', 'POR', 'HOE', 'WTF',
  // profanity / vulgar (4 chars)
  'FUCK', 'FUKK', 'SHIT', 'DICK', 'CUNT', 'PORN', 'COCK', 'TITS', 'PISS', 'JIZZ',
  'ANAL', 'FART',
  // slurs / hate
  'NIG', 'NGR', 'FAG', 'FGT', 'KYK', 'KKK', 'TRD', 'NIGG', 'FAGG',
  // harassment
  'KYS'
]);
// High-confidence rude combos that are also blocked when embedded inside a
// longer entry (e.g. FUKX, XASS, N1GX). Kept narrower than BLOCKED_INITIALS
// so legit 4-char tags that merely contain a milder substring (DICE, COKE,
// TITO) still pass; those milder words are only blocked as exact entries.
const EMBEDDED_BLOCKED = ['FUK', 'FUC', 'ASS', 'NIG', 'FAG', 'SHT', 'CUM', 'KKK', 'KYS', 'FUCK', 'SHIT', 'DICK', 'CUNT', 'PORN'];

function normalizeInitials(initials) {
  return initials.split('').map(c => LEET_MAP[c] || c).join('');
}

function isBlockedInitials(initials) {
  const norm = normalizeInitials(initials);
  if (BLOCKED_INITIALS.has(norm)) return true;
  // Also catch a high-confidence blocked combo embedded in a longer entry.
  for (const w of EMBEDDED_BLOCKED) {
    if (norm.includes(w)) return true;
  }
  return false;
}

// --- Admin auth ------------------------------------------------------------
// Admin endpoints require the ADMIN_KEY env var, sent as the `x-admin-key`
// header. The key is only ever compared, never logged or returned.
const crypto = require('crypto');
function checkAdmin(req, res) {
  if (!ADMIN_KEY) {
    sendJson(res, 503, { error: 'admin endpoints are disabled (ADMIN_KEY is not set on the server)' });
    return false;
  }
  const provided = String(req.headers['x-admin-key'] || '');
  const a = Buffer.from(provided);
  const b = Buffer.from(ADMIN_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    sendJson(res, 401, { error: 'unauthorized: missing or incorrect x-admin-key header' });
    return false;
  }
  return true;
}

function handleApi(req, res, parsed) {
  if (parsed.pathname === '/api/scores' && req.method === 'GET') {
    const mode = parsed.query.mode;
    if (!MODES.includes(mode)) return sendJson(res, 400, { error: MODE_ERROR });
    return sendJson(res, 200, { mode, scores: top10(loadScores()[mode]) });
  }
  if (parsed.pathname === '/api/scores' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      let data;
      try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'invalid JSON' }); }
      const initials = String(data.initials || '').toUpperCase().trim();
      const mode = data.mode;
      const score = Number(data.score);
      const detail = typeof data.detail === 'string' ? data.detail.slice(0, 60) : '';
      if (!/^[A-Z0-9]{1,4}$/.test(initials)) return sendJson(res, 400, { error: 'initials must be 1-4 letters/numbers' });
      if (isBlockedInitials(initials)) return sendJson(res, 400, { error: 'those initials are not allowed — keep it clean and pick different initials' });
      if (!MODES.includes(mode)) return sendJson(res, 400, { error: MODE_ERROR });
      if (!Number.isFinite(score) || score < 0) return sendJson(res, 400, { error: 'score must be a non-negative number' });
      const scores = loadScores();
      const entry = { initials, score, detail, ts: Date.now() };
      scores[mode].push(entry);
      scores[mode] = top10(scores[mode]).concat(scores[mode].slice(0, 0)); // keep sorted
      scores[mode] = [...scores[mode]].sort((a, b) => b.score - a.score).slice(0, MAX_ENTRIES_PER_MODE);
      saveScores(scores);
      const rank = top10(scores[mode]).findIndex(e => e.ts === entry.ts && e.initials === initials && e.score === score);
      return sendJson(res, 201, { ok: true, rank: rank === -1 ? null : rank + 1, scores: top10(scores[mode]) });
    });
    return;
  }
  // --- Admin: remove matching entries -------------------------------------
  // DELETE /api/scores/entry?mode=memory&initials=AAAA&score=100
  // Removes every stored entry in that mode matching initials AND score.
  if (parsed.pathname === '/api/scores/entry' && req.method === 'DELETE') {
    if (!checkAdmin(req, res)) return;
    const mode = parsed.query.mode;
    const initials = String(parsed.query.initials || '').toUpperCase().trim();
    const score = Number(parsed.query.score);
    if (!MODES.includes(mode)) return sendJson(res, 400, { error: MODE_ERROR });
    if (!/^[A-Z0-9]{1,4}$/.test(initials)) return sendJson(res, 400, { error: 'initials query param must be 1-4 letters/numbers' });
    if (parsed.query.score === undefined || !Number.isFinite(score) || score < 0) return sendJson(res, 400, { error: 'score query param must be a non-negative number' });
    const scores = loadScores();
    const before = scores[mode].length;
    scores[mode] = scores[mode].filter(e => !(e.initials === initials && e.score === score));
    const removed = before - scores[mode].length;
    if (removed > 0) saveScores(scores);
    return sendJson(res, 200, { ok: true, mode, initials, score, removed, scores: top10(scores[mode]) });
  }
  // --- Admin: clear a whole board ------------------------------------------
  // DELETE /api/scores?mode=memory
  if (parsed.pathname === '/api/scores' && req.method === 'DELETE') {
    if (!checkAdmin(req, res)) return;
    const mode = parsed.query.mode;
    if (!MODES.includes(mode)) return sendJson(res, 400, { error: MODE_ERROR });
    const scores = loadScores();
    const removed = scores[mode].length;
    scores[mode] = [];
    saveScores(scores);
    return sendJson(res, 200, { ok: true, mode, removed, scores: [] });
  }
  return sendJson(res, 404, { error: 'not found' });
}

function serveStatic(req, res, parsed) {
  let pathname = decodeURIComponent(parsed.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, content) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(filePath).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
    if (ext === '.html' || pathname === '/sw.js') headers['Cache-Control'] = 'no-cache';
    res.writeHead(200, headers);
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  if (parsed.pathname.startsWith('/api/')) return handleApi(req, res, parsed);
  return serveStatic(req, res, parsed);
});

server.listen(PORT, () => console.log(`Deal Hacker running at http://localhost:${PORT}`));
