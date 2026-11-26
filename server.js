'use strict';
/* =========================== ALFFA WAR · SERVIDOR ===========================
 * - Serve o jogo (public/index.html) no mesmo link do servidor.
 * - WebSocket em /ws: salas, lobby, seleção de agentes e partidas em tempo real.
 * - Porta: a fornecida pela hospedagem (process.env.PORT) ou 3000 localmente.
 * ========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');
const { RoomManager, netAttach } = require('./rooms');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = __dirname;
// versão "pasta única" (fácil de enviar ao GitHub pelo celular): só estes arquivos são servidos
const STATIC = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'maskable-512.png', 'apple-touch-icon.png']);
const manager = new RoomManager();

/* ------------------------------ arquivos estáticos ------------------------------ */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const cache = new Map();
function loadStatic(file) {
  const st = fs.statSync(file); const c = cache.get(file);
  if (c && c.mtime === st.mtimeMs) return c;
  const raw = fs.readFileSync(file); const e = { mtime: st.mtimeMs, raw, gz: zlib.gzipSync(raw, { level: 9 }), etag: '"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"' };
  cache.set(file, e); return e;
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain', 'x-alffa-war': '1', 'cache-control': 'no-store' }); res.end('ok'); return; }
  if (url.pathname === '/status') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ rooms: manager.rooms.size, players: [...manager.rooms.values()].reduce((s, r) => s + r.players.size, 0) })); return;
  }
  let p = decodeURIComponent(url.pathname); if (p === '/' || p.startsWith('/sala/')) p = '/index.html';
  const name = p.replace(/^\/(icons\/)?/, '');
  const file = path.join(PUBLIC, name);
  if (!STATIC.has(name) || !fs.existsSync(file)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Não encontrado'); return; }
  const e = loadStatic(file);
  const headers = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', etag: e.etag, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
  if (req.headers['if-none-match'] === e.etag) { res.writeHead(304, headers); res.end(); return; }
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { headers['content-encoding'] = 'gzip'; res.writeHead(200, headers); res.end(e.gz); }
  else { res.writeHead(200, headers); res.end(e.raw); }
});

/* ------------------------------ WebSocket ------------------------------ */
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const h = netAttach(manager, ws, ip, false);   // mesma lógica de salas do modo sem servidor
  let alive = true; ws.on('pong', () => { alive = true; });
  const hb = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; try { ws.ping(); } catch (_) { } }, 15000);
  ws.on('message', (data, isBinary) => { if (!isBinary) h.message(data.toString('utf8')); });
  ws.on('close', () => { clearInterval(hb); h.closed(); });
  ws.on('error', () => { });
});

function start(port = PORT) {
  server.listen(port, () => console.log(`Alffa War online em http://localhost:${port}`));
  return { server, manager };
}
process.on('uncaughtException', e => console.error('[erro]', e));
if (require.main === module) start();
module.exports = { start, manager };
