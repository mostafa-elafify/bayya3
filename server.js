// Zero-dependency server: static files + /api/* backed by SIE. `SIE_API_KEY=sk-sie-... node server.js`
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as sie from './api/sie.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const readBody = (req) => new Promise((res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => res(b ? JSON.parse(b) : {})); });
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/health') return json(res, 200, { ...sie.info(), llm: process.env.LLM_API_KEY ? (process.env.LLM_MODEL || 'llama-3.3-70b-versatile') : null });
    if (url.pathname === '/api/chat' && req.method === 'POST' && process.env.LLM_API_KEY) { const b = await readBody(req); const r = await fetch(`${process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.LLM_API_KEY}` }, body: JSON.stringify({ ...b, model: process.env.LLM_MODEL || b.model }) }); res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(await r.text()); }
    if (url.pathname === '/api/embed' && req.method === 'POST') { const { texts, kind } = await readBody(req); if (!Array.isArray(texts) || texts.length > 64) return json(res, 400, { error: 'bad request' }); return json(res, 200, { vectors: await sie.embed(texts, kind) }); }
    if (url.pathname === '/api/rerank' && req.method === 'POST') { const { query, docs } = await readBody(req); const scores = await sie.rerank(query, docs); return json(res, scores ? 200 : 404, { scores }); }
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p === '/' || p === '\\') p = '/index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || /\/(api|node_modules|scripts|tests)\//.test(p) || /server\.js$/.test(p)) { res.writeHead(404); return res.end('not found'); }
    fs.readFile(file, (err, data) => { if (err) { res.writeHead(404); return res.end('not found'); } res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(data); });
  } catch (e) { json(res, 502, { error: String(e.message || e) }); }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3000;
  server.listen(port, () => console.log(`Bayya3 on http://localhost:${port}  (SIE: ${sie.info().endpoint}, model ${sie.info().model})`));
}
