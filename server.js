// Deal Hacker — zero-dependency Node server.
// Serves the static frontend in /public and the shared leaderboard API.
// Scores persist to data/scores.json (created at runtime).
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const SCORES_FILE = path.join(DATA_DIR, 'scores.json');
const MAX_ENTRIES_PER_MODE = 100; // stored cap; API returns top 10
const MODES = ['memory', 'rhythm'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function loadScores() {
  try {
    const raw = fs.readFileSync(SCORES_FILE, 'utf8');
    const data = JSON.parse(raw);
    return { memory: Array.isArray(data.memory) ? data.memory : [], rhythm: Array.isArray(data.rhythm) ? data.rhythm : [] };
  } catch { return { memory: [], rhythm: [] }; }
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

function handleApi(req, res, parsed) {
  if (parsed.pathname === '/api/scores' && req.method === 'GET') {
    const mode = parsed.query.mode;
    if (!MODES.includes(mode)) return sendJson(res, 400, { error: 'mode must be memory or rhythm' });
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
      if (!/^[A-Z0-9]{1,3}$/.test(initials)) return sendJson(res, 400, { error: 'initials must be 1-3 letters/numbers' });
      if (!MODES.includes(mode)) return sendJson(res, 400, { error: 'mode must be memory or rhythm' });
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
