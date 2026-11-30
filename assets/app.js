import { CATALOG as SEED, STORE } from '../data/catalog.js';
import { LocalBackend, RemoteBackend } from '../src/semantic.js';
import { createAgent, SalesAgent, DEFAULT_SETTINGS } from '../src/agent.js';
import { egp } from '../src/text.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const FAST = params.has('fast');
const LS = { settings: 'bayya3.settings', prices: 'bayya3.prices', sales: 'bayya3.sales' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let settings = { ...DEFAULT_SETTINGS, ...load(LS.settings, {}) };
const prices = load(LS.prices, {});
const catalog = SEED.map((p) => ({ ...p, price: prices[p.id] ?? p.price }));
let agent, state = SalesAgent.newState(), busy = false, backendInfo;

// ---------- backend selection: SIE through /api when available, local fallback otherwise ----------
async function boot() {
  let backend = await RemoteBackend.probe(params.get('api') || '/api');
  let pre;
  if (backend) {
    try { pre = await (await fetch(`data/vectors.${backend.model.replace(/\//g, '_')}.json`)).json(); } catch { pre = null; }
  } else backend = new LocalBackend();
  agent = await createAgent({ catalog, store: STORE, settings, backend, precomputed: pre });
  backendInfo = { kind: backend.kind, name: backend.name, model: backend.model, source: agent.index.source };
  const b = $('#backendBadge');
  if (backend.kind === 'sie') { b.textContent = `SIE · ${backend.model} · ${agent.index.source}`; b.title = backend.endpoint || ''; }
  else { b.textContent = 'Offline fallback (no SIE endpoint reachable)'; b.classList.add('local'); b.title = 'Run server.js with SIE_API_KEY to use SIE'; }
  $('#howModel').textContent = backend.model || 'BAAI/bge-m3';
  renderChips(); renderOwner(); resetChat(false);
}

// ---------- chat UI ----------
const box = () => $('#messages');
const time = () => new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, FAST ? 0 : ms));
function scroll() { const m = box(); m.scrollTop = m.scrollHeight; }
function bubble(who, text, href) { const d = document.createElement('div'); d.className = 'msg ' + who; if (href) { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '📍 ' + text; d.append(a); } else d.textContent = text; const t = document.createElement('time'); t.textContent = time(); d.append(t); box().append(d); scroll(); }
function typing(on) { let t = $('#typingDots'); if (on && !t) { t = document.createElement('div'); t.id = 'typingDots'; t.className = 'typing'; t.innerHTML = '<i></i><i></i><i></i>'; box().append(t); $('#presence').textContent = 'بيكتب...'; } if (!on && t) { t.remove(); $('#presence').textContent = 'متصل الآن'; } scroll(); }
function productCard(id) { const p = catalog.find((x) => x.id === id); const d = document.createElement('div'); d.className = 'pcard'; d.innerHTML = `<div class="cat"></div><h4></h4><div class="en2"></div><div class="price"></div>`; d.querySelector('.cat').textContent = p.category; d.querySelector('h4').textContent = p.nameAr; d.querySelector('.en2').textContent = `${p.nameEn} · ${p.brand}`; d.querySelector('.price').textContent = egp(p.price); box().append(d); scroll(); }
function orderCard(o) {
  const d = document.createElement('div'); d.className = 'order'; d.dataset.testid = 'order-card';
  const rows = o.lines.map((l) => `<tr><td>${esc(l.nameAr)}${l.qty > 1 ? ' ×' + l.qty : ''}</td><td>${l.unitPrice !== l.listPrice ? `<s style="color:#9ca3af">${l.listPrice}</s> ` : ''}${l.lineTotal}</td></tr>`).join('');
  d.innerHTML = `<h4><span>تأكيد الطلب</span><span class="stamp">${o.status === 'confirmed' ? 'مؤكد ✔' : o.status}</span></h4>
  <table>${rows}
  <tr class="sum"><td>المجموع</td><td>${o.subtotal} EGP</td></tr>
  <tr><td>خصم ${o.discountPct}%</td><td>-${o.discount} EGP</td></tr>
  <tr><td>الشحن</td><td>${o.shipping ? o.shipping + ' EGP' : 'مجاني'}</td></tr>
  <tr class="tot"><td>الاجمالي</td><td>${o.total} EGP</td></tr></table>
  <div class="meta">رقم الطلب ${o.id} · ${esc(o.customer.name)} · ${esc(o.customer.area)} · ${esc(o.customer.phone)}<br>الدفع: ${o.payment} · التوصيل: ${o.eta}</div>`;
  box().append(d); scroll();
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

import { LlmPhraser } from '../src/llm.js';
const LLM_KEY = 'bayya3.llm';
let llm = new LlmPhraser(JSON.parse(localStorage.getItem(LLM_KEY) || '{}'));
let history = [];
function llmBadge() { const b = $('#llmBadge'); if (b) { b.textContent = llm.enabled ? `ردود: ${llm.label()}` : 'ردود: Templates'; b.className = 'badge ' + (llm.enabled ? 'on' : ''); } }
async function initLlm() {
  if (!llm.enabled) { try { const h = await (await fetch('/api/health')).json(); if (h.llm) llm = new LlmPhraser({ proxy: '/api/chat', model: h.llm }); } catch {} }
  llmBadge();
  const f = $('#llmForm'); if (!f) return;
  const c = llm.cfg; f.baseUrl.value = c.baseUrl || 'https://api.groq.com/openai/v1'; f.model.value = c.model || 'llama-3.3-70b-versatile';
  f.onsubmit = (e) => { e.preventDefault(); const cfg = f.apiKey.value ? { baseUrl: f.baseUrl.value.trim(), model: f.model.value.trim(), apiKey: f.apiKey.value.trim() } : {}; if (cfg.apiKey) localStorage.setItem(LLM_KEY, JSON.stringify(cfg)); else localStorage.removeItem(LLM_KEY); llm = new LlmPhraser(cfg); f.apiKey.value = ''; llmBadge(); };
}

async function send(text) {
  text = text.trim(); if (!text || busy || !agent) return;
  busy = true; bubble('user', text); $('#input').value = '';
  await sleep(500);
  typing(true);
  let r;
  try { r = await agent.respond(state, text); } catch (e) { typing(false); bubble('agent', 'حصلت مشكلة في الاتصال، جرب تاني من فضلك'); console.error(e); busy = false; return; }
  state = r.state;
  history.push({ role: 'user', text });
  if (llm.enabled) {
    const idx = r.messages.map((m, i) => (m.type === 'text' && !m.href ? i : -1)).filter((i) => i >= 0);
    const out = await llm.rephrase({ settings: agent.settings, history, userText: text, drafts: idx.map((i) => r.messages[i].text), catalog: agent.catalog, focus: state.focus });
    if (out) { idx.forEach((i, k) => { r.messages[i].text = out[k]; }); r.debug.actions.push('LLM phrasing (numbers verified)'); } else r.debug.actions.push('template fallback');
  }
  for (const m of r.messages) if (m.type === 'text') history.push({ role: 'agent', text: m.text });
  for (const m of r.messages) {
    if (m.type === 'text') { typing(true); await sleep(Math.min(450 + m.text.length * 24, 2400)); typing(false); bubble('agent', m.text, m.href); await sleep(250); }
    else if (m.type === 'product') { productCard(m.id); await sleep(200); }
    else if (m.type === 'order') { orderCard(m.order); recordSale(m.order); await sleep(200); }
  }
  typing(false); renderBrain(text, r.debug); busy = false; $('#input').focus();
}

function renderBrain(userText, d) {
  const el = document.createElement('div'); el.className = 'turn';
  const hits = d.hits.map(([id, s], i) => `<span class="pill ${i === 0 ? 'hot' : ''}">${id} ${s}</span>`).join('');
  const intents = d.ranked.map(([k, s], i) => `<span class="pill ${i === 0 ? 'hot' : ''}">${k} ${s}</span>`).join('');
  const acts = d.actions.map((a) => `<span class="pill act">${esc(a)}</span>`).join('');
  const ent = Object.entries(d.entities).map(([k, v]) => `${k}=${esc(v)}`).join(' ');
  el.innerHTML = `<div><b>"${esc(userText)}"</b></div><div>intent → <b>${esc(d.intent)}</b></div><div>SIE intent match: ${intents}</div><div>SIE product match: ${hits}</div>${ent ? `<div>entities: ${ent}</div>` : ''}<div>${acts}</div>`;
  const b = $('#brainBody'); if (b.querySelector('p')) b.innerHTML = ''; b.prepend(el);
}

function renderChips() {
  const samples = ['السلام عليكم', 'عاوز شاحن سريع لايفون 15', 'البطارية بتخلص قبل الضهر', 'عاوز سماعة للجيم', 'محتاج كفر لسامسونج S24', 'عندك حاجة للعربية؟'];
  $('#chips').innerHTML = ''; for (const s of samples) { const b = document.createElement('button'); b.type = 'button'; b.textContent = s; b.onclick = () => send(s); $('#chips').append(b); }
}
function resetChat(greet = true) {
  state = SalesAgent.newState(); box().innerHTML = ''; $('#brainBody').innerHTML = '<p class="muted">ابدأ محادثة وهتشوف هنا القرار بتاع كل رد.</p>';
  const d = document.createElement('div'); d.className = 'msg agent'; d.style.alignSelf = 'center'; d.style.background = '#fff7d6'; d.style.fontSize = '.78rem'; d.textContent = 'ده محاكي واتساب. اكتب زي ما بتكلم اي مندوب: "عاوز شاحن"، "غالي"، "اخر سعر"، "تمام هاخده".'; box().append(d);
}
$('#form').addEventListener('submit', (e) => { e.preventDefault(); send($('#input').value); });
$('#resetBtn').onclick = () => resetChat();

// ---------- owner panel ----------
function recordSale(o) { const s = load(LS.sales, []); s.unshift(o); save(LS.sales, s.slice(0, 50)); renderOwner(); }
function renderOwner() {
  $('#setMax').value = settings.maxDiscountPct; $('#setMargin').value = settings.minMarginPct; $('#setName').value = settings.agentName; $('#setTone').value = settings.tone; $('#setBundle').checked = !!settings.bundleHint;
  renderStore();
  $('#agentTitle').textContent = `${settings.agentName} | ${STORE.name}`;
  const sales = load(LS.sales, []);
  const rev = sales.reduce((s, o) => s + o.total, 0), saved = sales.reduce((s, o) => s + o.discount, 0);
  $('#kpis').innerHTML = [[sales.length, 'صفقات مقفولة'], [new Intl.NumberFormat('en-US').format(rev) + ' EGP', 'ايراد'], [sales.length ? Math.round(rev / sales.length) + ' EGP' : '-', 'متوسط الطلب'], [new Intl.NumberFormat('en-US').format(saved) + ' EGP', 'خصومات اتدفعت']].map(([a, b]) => `<div class="kpi"><b>${a}</b><span>${b}</span></div>`).join('');
  $('#sales').innerHTML = sales.length ? sales.map((o) => `<div class="sale"><b>${o.id}</b> · ${esc(o.customer.name)} · ${esc(o.customer.area)} · ${esc(o.customer.phone)}<br>${o.lines.map((l) => esc(l.nameAr)).join(' + ')}<br>الاجمالي <b>${o.total} EGP</b> (خصم ${o.discountPct}%)</div>`).join('') : '<p class="muted">لسه مفيش صفقات. جرب المحادثة وقفل صفقة.</p>';
  $('#catalog').innerHTML = '<tr><th>المنتج</th><th>القسم</th><th>السعر</th><th>التكلفة</th><th>ادنى سعر مسموح</th><th>مخزون</th></tr>' + catalog.map((p) => { const floor = Math.ceil(Math.max(Math.round(p.price * (1 - settings.maxDiscountPct / 100)), p.cost * (1 + settings.minMarginPct / 100))); return `<tr><td>${esc(p.nameAr)}<br><span class="en">${esc(p.nameEn)}</span></td><td>${p.category}</td><td><input type="number" data-id="${p.id}" value="${p.price}" min="1"></td><td>${p.cost}</td><td><b>${floor}</b></td><td>${p.stock}</td></tr>`; }).join('');
  document.querySelectorAll('#catalog input').forEach((i) => (i.onchange = () => { const p = catalog.find((x) => x.id === i.dataset.id); p.price = Math.max(1, +i.value || p.price); prices[p.id] = p.price; save(LS.prices, prices); renderOwner(); }));
}
function storeInfo() { return { ...STORE, ...(settings.storeInfo || {}) }; }
const mapLink = (i) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.address + ' ' + STORE.name)}`;
function renderStore() { const i = storeInfo(); $('#stAddr').value = i.address; $('#stHours').value = i.hours; $('#stAreas').value = i.deliveryAreas; $('#stFee').value = i.shipping; $('#stReturn').value = i.returnDays; $('#stMap').innerHTML = `<a href="${mapLink(i)}" target="_blank" rel="noopener">رابط الخريطة / Map link</a>`; }
function applyStore() { settings = { ...settings, storeInfo: { address: $('#stAddr').value, hours: $('#stHours').value, deliveryAreas: $('#stAreas').value, shipping: Math.max(0, +$('#stFee').value || 0), returnDays: Math.max(0, +$('#stReturn').value || 0) } }; save(LS.settings, settings); if (agent) { agent.settings = { ...agent.settings, storeInfo: settings.storeInfo }; agent.store = { ...STORE, ...settings.storeInfo }; } renderStore(); }
['stAddr', 'stHours', 'stAreas', 'stFee', 'stReturn'].forEach((id) => $('#' + id).addEventListener('change', applyStore));
function applySettings() { settings = { ...settings, maxDiscountPct: Math.max(0, Math.min(40, +$('#setMax').value || 0)), minMarginPct: Math.max(0, +$('#setMargin').value || 0), agentName: $('#setName').value || 'كريم', tone: $('#setTone').value, bundleHint: $('#setBundle').checked }; save(LS.settings, settings); if (agent) agent.settings = { ...agent.settings, ...settings }; renderOwner(); }
['setMax', 'setMargin', 'setName', 'setTone', 'setBundle'].forEach((id) => $('#' + id).addEventListener('change', applySettings));
$('#clearSales').onclick = () => { save(LS.sales, []); renderOwner(); };
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t)); document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + t.dataset.tab)); }));

window.__bayya3 = { send, resetChat, get state() { return state; }, get backend() { return backendInfo; } };
initLlm();
boot();
