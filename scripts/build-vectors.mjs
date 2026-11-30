// Embed the product catalog and the intent exemplars with SIE once, so the app only embeds the customer's message at runtime.
//   SIE_API_KEY=sk-sie-... node scripts/build-vectors.mjs          (SIE Serverless, BAAI/bge-m3)
//   SIE_BASE_URL=http://127.0.0.1:8765 SIE_MODEL=intfloat/multilingual-e5-small node scripts/build-vectors.mjs   (self-hosted)
import fs from 'node:fs';
import { CATALOG } from '../data/catalog.js';
import { buildDocs } from '../src/agent.js';
import * as sie from '../api/sie.js';

const docs = buildDocs(CATALOG);
const { model } = sie.info();
const vecs = await sie.embed(docs.map((d) => d.text), 'doc');
const vectors = Object.fromEntries(docs.map((d, i) => [d.id, vecs[i]]));
const file = `data/vectors.${model.replace(/\//g, '_')}.json`;
fs.writeFileSync(file, JSON.stringify({ model, dims: vecs[0].length, count: docs.length, vectors }));
console.log(`wrote ${file}: ${docs.length} vectors x ${vecs[0].length} dims from ${sie.info().endpoint}`);
