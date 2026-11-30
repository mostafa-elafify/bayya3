// Non-sales messages: the agent must answer naturally, never break and never force the sale.
import { CATALOG, STORE } from '../data/catalog.js';
import { LocalBackend } from '../src/semantic.js';
import { createAgent, SalesAgent } from '../src/agent.js';
import fs from 'node:fs';
const mode = process.argv[2] || 'local';
let backend = new LocalBackend(); let pre;
if (mode === 'sie') { const { RemoteBackend } = await import('../src/semantic.js'); const base = process.env.API_BASE || 'http://127.0.0.1:3000/api'; const info = await (await fetch(base + '/health')).json(); backend = new RemoteBackend(base, info); const f = `data/vectors.${info.model.replace(/\//g, '_')}.json`; if (fs.existsSync(f)) pre = JSON.parse(fs.readFileSync(f)); }
const agent = await createAgent({ catalog: CATALOG, store: STORE, backend, precomputed: pre });
const cases = [
  ['السلام عليكم'], ['مش عايز اشتري دلوقتي'], ['بتوصلوا امتى؟'], ['عايز ارجع حاجة'], ['انت روبوت؟'], ['هو ماتش الاهلي امتى'],
  ['فين المحل؟'], ['بتفتحوا امتى؟'], ['بتوصلوا لفين؟'], ['ينفع ارجّع؟'], ['انت غبي'], ['الطلب اتاخر اوي وانا زعلان'], ['عامل ايه'],
  ['عاوز شاحن سريع لايفون 15', 'ايفون 15', 'مش عايز اشتري دلوقتي', 'هو ماتش الاهلي امتى', 'طيب عاوز اخر سعر في الشاحن'],
  ['عاوز كفر لسامسونج s24', 'تمام هاخده', 'لا', 'انت روبوت؟', 'يوسف طنطا 01123456789'],
];
let bad = 0;
for (const c of cases) {
  let st = SalesAgent.newState(); console.log('\n----');
  for (const m of c) {
    const r = await agent.respond(st, m); st = r.state;
    console.log('👤', m, `   [${r.debug.intent}]`);
    for (const x of r.messages) console.log('   🤖', x.type === 'text' ? x.text : `<${x.type}>`);
    if (!r.messages.length) bad++;
  }
}
console.log('\nempty replies:', bad); if (bad) process.exit(1);
