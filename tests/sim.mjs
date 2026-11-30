import { CATALOG, STORE } from '../data/catalog.js';
import { LocalBackend } from '../src/semantic.js';
import { createAgent, SalesAgent } from '../src/agent.js';
import fs from 'node:fs';

const mode = process.argv[2] || 'local';
let backend = new LocalBackend(); let pre;
if (mode === 'sie') {
  const { RemoteBackend } = await import('../src/semantic.js');
  const base = process.env.API_BASE || 'http://127.0.0.1:3000/api';
  const info = await (await fetch(base + '/health')).json();
  backend = new RemoteBackend(base, info);
  const f = `data/vectors.${info.model.replace(/\//g, '_')}.json`; if (fs.existsSync(f)) pre = JSON.parse(fs.readFileSync(f));
}
const agent = await createAgent({ catalog: CATALOG, store: STORE, backend, precomputed: pre });
const convos = [
  ['السلام عليكم', 'عاوز شاحن سريع لايفون 15', 'ايفون 15', 'غالي اوي', 'عاوز اخر سعر', 'لسه غالي', 'طيب اخر سعر؟', 'تمام هاخده', 'ايوه ضيفه', 'اسمي احمد من المنصورة 01012345678'],
  ['ازيك', 'البطارية بتخلص قبل الضهر وانا شغال برا', 'تمام ماشي', 'لا شكرا', 'محمد من القاهرة 01099887766'],
  ['عاوز كفر لسامسونج s24', 'عندك ارخص؟', 'هاخده', 'لا', 'يوسف طنطا 01123456789'],
];
for (const c of convos) {
  let st = SalesAgent.newState(); console.log('\n==== conversation');
  for (const m of c) {
    const r = await agent.respond(st, m); st = r.state;
    console.log('👤', m, '\n   [', r.debug.intent, JSON.stringify(r.debug.actions), ']');
    for (const x of r.messages) console.log(x.type === 'text' ? '🤖 ' + x.text : x.type === 'product' ? '🤖 [card] ' + x.id : '🤖 [ORDER] ' + JSON.stringify({ id: x.order.id, total: x.order.total, disc: x.order.discountPct, lines: x.order.lines.map((l) => l.id) }));
  }
}
