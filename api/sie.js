// Thin client for the SIE REST API. Works against SIE Serverless (https://api.superlinked.com) or a self-hosted `sie-server`.
//   SIE_API_KEY   key for SIE Serverless (omit for a local sie-server)
//   SIE_BASE_URL  default https://api.superlinked.com
//   SIE_MODEL     embedding model, default BAAI/bge-m3
//   SIE_RERANKER  optional cross-encoder, e.g. BAAI/bge-reranker-v2-m3
const cfg = () => ({
  base: (process.env.SIE_BASE_URL || 'https://api.superlinked.com').replace(/\/$/, ''),
  key: process.env.SIE_API_KEY || '',
  model: process.env.SIE_MODEL || 'BAAI/bge-m3',
  reranker: process.env.SIE_RERANKER || '',
});

async function call(path, body, tries = 6) {
  const c = cfg();
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (c.key) headers.authorization = 'Bearer ' + c.key;
  for (let i = 0; i < tries; i++) {
    const r = await fetch(c.base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    if (r.ok) return r.json();
    // A cold model or a brand-new key answers 503/429 with Retry-After: wait and retry, as the SDKs do.
    if ([429, 503].includes(r.status) || (r.status === 404 && false)) { const wait = Math.min(+r.headers.get('retry-after') || 3, 20); await new Promise((x) => setTimeout(x, wait * 1000)); continue; }
    throw new Error(`SIE ${path} -> ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  throw new Error('SIE not ready');
}

export function info() { const c = cfg(); return { sie: true, name: c.base.includes('superlinked.com') ? 'SIE Serverless' : 'SIE (self-hosted)', model: c.model, reranker: c.reranker || null, endpoint: c.base }; }

export async function embed(texts, kind = 'query') {
  const c = cfg();
  const out = [];
  for (let i = 0; i < texts.length; i += 32) {
    const chunk = texts.slice(i, i + 32);
    const j = await call('/v1/encode/' + c.model, { items: chunk.map((text) => ({ text })), params: { output_types: ['dense'], is_query: kind === 'query' } });
    for (const it of j.items) out.push(it.dense.values.map((x) => Math.round(x * 1e5) / 1e5));
  }
  return out;
}

export async function rerank(query, docs) {
  const c = cfg();
  if (!c.reranker) return null;
  const j = await call('/v1/score/' + c.reranker, { query: { text: query }, items: docs.map((text, i) => ({ id: String(i), text })) });
  const scores = new Array(docs.length).fill(0);
  for (const s of j.scores || []) scores[+(s.item_id ?? s.id)] = s.score;
  return scores;
}
