// Semantic layer. Two interchangeable backends produce vectors:
//   RemoteBackend -> SIE (Superlinked Inference Engine) through /api/embed (and /api/rerank)
//   LocalBackend  -> a hashed character n-gram model that runs in the browser (offline fallback, clearly labelled in the UI)
// The agent never knows which one it is talking to, so moving from the self-hosted SIE to SIE Serverless is a config change.
import { normalize, cosine } from './text.js';

export class LocalBackend {
  constructor(dim = 768) { this.dim = dim; this.name = 'local-ngram'; this.model = 'local-ngram'; this.kind = 'local'; }
  _hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % this.dim; }
  _vec(text) {
    const v = new Float32Array(this.dim);
    const words = normalize(text).split(' ').filter(Boolean);
    for (const w of words) {
      v[this._hash('w:' + w)] += 2;
      const p = ' ' + w + ' ';
      for (let n = 3; n <= 4; n++) for (let i = 0; i + n <= p.length; i++) v[this._hash('c:' + p.slice(i, i + n))] += 1;
    }
    let norm = 0; for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
    norm = Math.sqrt(norm) || 1; for (let i = 0; i < v.length; i++) v[i] /= norm;
    return Array.from(v);
  }
  async embed(texts) { return texts.map((t) => this._vec(t)); }
}

export class RemoteBackend {
  constructor(base = '/api', info = {}) { this.base = base; this.kind = 'sie'; this.name = info.name || 'SIE'; this.model = info.model; this.reranker = info.reranker || null; this.endpoint = info.endpoint; }
  static async probe(base = '/api') {
    try {
      const r = await fetch(base + '/health', { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      if (!j.sie) return null;
      return new RemoteBackend(base, j);
    } catch { return null; }
  }
  async embed(texts, kind = 'query') {
    const r = await fetch(this.base + '/embed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texts, kind }) });
    if (!r.ok) throw new Error('embed failed ' + r.status);
    return (await r.json()).vectors;
  }
  async rerank(query, docs) {
    const r = await fetch(this.base + '/rerank', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, docs }) });
    if (!r.ok) throw new Error('rerank failed ' + r.status);
    return (await r.json()).scores;
  }
}

export class SemanticIndex {
  // docs: [{id, text, group}] ; precomputed: {model, vectors:{id:[...]}} built by scripts/build-vectors.mjs with SIE
  constructor(backend, docs, precomputed) { this.backend = backend; this.docs = docs; this.pre = precomputed; this.vecs = new Map(); this.stats = { sieCalls: 0, localCalls: 0 }; }
  async build() {
    const usePre = this.pre && this.backend.kind === 'sie' && this.pre.model === this.backend.model;
    const missing = [];
    for (const d of this.docs) {
      if (usePre && this.pre.vectors[d.id]) this.vecs.set(d.id, this.pre.vectors[d.id]); else missing.push(d);
    }
    if (missing.length) {
      const out = await this.backend.embed(missing.map((d) => d.text), 'doc');
      missing.forEach((d, i) => this.vecs.set(d.id, out[i]));
    }
    this.source = usePre && !missing.length ? 'precomputed with SIE' : this.backend.kind === 'sie' ? 'embedded live with SIE' : 'local n-gram';
    return this;
  }
  async embedQuery(q) {
    const [v] = await this.backend.embed([q], 'query');
    this.backend.kind === 'sie' ? this.stats.sieCalls++ : this.stats.localCalls++;
    return v;
  }
  rank(qv, group) {
    const res = [];
    for (const d of this.docs) {
      if (group && d.group !== group && !(Array.isArray(group) && group.includes(d.group))) continue;
      res.push({ id: d.id, group: d.group, ref: d.ref, score: cosine(qv, this.vecs.get(d.id)) });
    }
    return res.sort((a, b) => b.score - a.score);
  }
}
