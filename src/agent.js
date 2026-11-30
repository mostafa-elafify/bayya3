// Bayya3 (بيّاع): an autonomous Egyptian-dialect salesperson.
// Language understanding and product matching come from SIE embeddings (semantic.js).
// The selling policy below (ask, recommend, handle objection, offer, close) is explicit code the store owner can audit,
// and the negotiation can never leave the limits the owner sets in `settings`.
import { normalize, egp, toWesternDigits } from './text.js';
import { INTENTS } from '../data/intents.js';
import { SemanticIndex } from './semantic.js';

export const DEFAULT_SETTINGS = { agentName: 'كريم', maxDiscountPct: 12, minMarginPct: 6, tone: 'friendly', bundleHint: true };

export function productText(p) { return `${p.nameAr}. ${p.nameEn}. ${p.descAr} ${p.descEn} ${p.use.join('. ')}`; }

export function buildDocs(catalog) {
  const docs = catalog.map((p) => ({ id: 'p:' + p.id, text: productText(p), group: 'product', ref: p.id }));
  for (const [intent, list] of Object.entries(INTENTS)) list.forEach((t, i) => docs.push({ id: `i:${intent}:${i}`, text: t, group: 'intent', ref: intent }));
  return docs;
}

// Hybrid ranking: SIE similarity plus a small lexical hint for the product family the customer literally names.
const FAMILY = { chargers: /شاحن|شحن لاسلكي|charger/, cables: /كابل|سلك|cable/, powerbanks: /باور بانك|powerbank|power bank|بطاريه خارجيه/, audio: /سماع|هيدفون|سبيكر|earbuds|headphone|speaker/, cases: /كفر|جراب|case/, 'screen-protectors': /اسكرين|زجاج|حمايه للشاشه|screen/, car: /عربيه|سياره|car/, storage: /ميموري|فلاش|storage|sd/, laptop: /لاب توب|لابتوب|ماوس|هاب|laptop|mouse/, wearables: /ساعه ذكيه|smart ?watch/ };
const NEEDS_DEVICE = new Set(['cases', 'screen-protectors', 'cables', 'chargers']);

// ---------- entity parsing ----------
export function parseEntities(raw) {
  const t = normalize(raw);
  const e = {};
  let m;
  if ((m = t.match(/(?:ايفون|iphone|ايفونى)\s*(\d{2})/))) e.device = 'iphone' + m[1];
  else if (/ايفون|iphone/.test(t)) e.device = 'iphone';
  if ((m = t.match(/(?:s|اس)\s*(2\d)/)) && /سامسونج|جالاكسي|galaxy|samsung|s\s*2\d|اس\s*2\d/.test(t)) e.device = 's' + m[1] === 's24' ? 's24' : 'samsung';
  if (!e.device && /سامسونج|جالاكسي|galaxy|samsung/.test(t)) e.device = 'samsung';
  if (!e.device && /شاومي|اوبو|ريلمي|هواوي|انفينكس|اندرويد|android|xiaomi|oppo|realme|infinix/.test(t)) e.device = 'android';
  if ((m = t.match(/(?:ميزانيتي|ميزانيه|ف حدود|في حدود|حدود|budget|لحد|مش اكتر من|اقصي حاجه)\D{0,6}(\d{2,5})/))) e.budget = +m[1];
  const phone = toWesternDigits(raw).replace(/[\s-]/g, '').match(/(?:\+?20|0)?(1[0125]\d{8})/);
  if (phone) e.phone = '0' + phone[1];
  if ((m = raw.match(/(?:اسمي|انا اسمي|اسمى|معاك)\s+([\u0600-\u06FFA-Za-z]{2,12})/))) e.name = m[1];
  if ((m = raw.match(/(?:ساكن|عنواني|العنوان|انا ف|انا في|من|في محافظه|ف)\s+([\u0600-\u06FF ]{3,30})/)) ) e.area = m[1].trim();
  const qty = t.match(/(?:عدد|(\d)\s*(?:حته|قطعه|حتت|قطع))/); if (qty && qty[1]) e.qty = +qty[1];
  if (/\b(2|اتنين|اتنين)\b/.test(t) && /(حتتين|اتنين)/.test(t)) e.qty = 2;
  return e;
}

const RULES = {
  price_objection: /غال[يى]|غلي|اغلي|عالي|كتير عل|مش قادر|ارخص من برا|اوفر من|too expensive|مبالغ/,
  ask_discount: /خصم|اخر سعر|آخر سعر|نزل|فاصل|تفاصل|هتنزل|عملي حسابك|discount|last price|ارخص شويه|مفيش تخفيض/,
  accept: /^(تمام|ماشي|موافق|اوك|ok|okay|اتفقنا|خلاص|يلا|ايوه|ايوا|اه|حلو|عجبني)\b|هاخد|هشتري|هاخده|اكتب|نقفل|اضيفه|ضيفه|خدها|قفل/,
  reject: /^(لا|لأ|no)\b|مش عاوز|مش عايز|مش هاخد|مش محتاج|هفكر|كنسل|سيبك|مش عجبني/,
  ask_cheaper: /ارخص|اوفر|ميزانيتي|اقل سعر|بديل|حاجه تانيه رخيصه|حاجة رخيصة|رخيص/,
  ask_delivery: /توصيل|بتوصل|توصلوا|الشحن كام|شحن كام|شحنه|هيوصل|استلام|كاش|الدفع|ادفع|delivery/,
  ask_info: /اصلي|ضمان|مقاس|الفرق|فرق|مميزات|بيشتغل|مناسب|compat|original|warranty|بطاريه كام|كام مللي|وات كام/,
  greeting: /^(السلام عليكم|سلام عليكم|اهلا|اهلين|ازيك|هاي|هلو|hello|hi|صباح|مساء|يا باشا|مرحبا)/,
  bye: /شكرا|متشكر|تسلم|مع السلامه|سلام$|bye|thanks/,
  need: /عاو[زذ]|عاي[زذ]|محتاج|بدور|عندك|اشتري|i need|looking for|شاحن|كفر|جراب|سماع|كابل|سلك|اسكرين|باور|حامل|هيدفون|فلاش|ميموري|ماوس|ساع[هة]|بطاريه|بتخلص|بتفصل/,
  add_more: /وكمان|كمان|ضيف|اضيف|معاه|معاها|حاجه تاني|اكسسوار/,
};
Object.assign(RULES, {
  not_now: /مش (?:عاوز|عايز|عاوزه|عايزه|محتاج)[^ ]* (?:اشتري|اشتر|حاجه|حاجة)[^.]*دلوقتي|مش دلوقتي|بتفرج|لسه بدور|هفكر|بعدين|just looking|not now|مش ناوي/,
  ask_returns: /ارجع|استرجاع|ارجاع|استبدل|بدل المنتج|بايظ|refund|return/,
  complaint: /اشتك|شكوي|شكوى|زعلان|وحش|اتاخر|اتأخر|اتنصب|نصب|مش راضي|complain|مش شغال|باظ/,
  ask_bot: /روبوت|بوت\b|ذكاء اصطناعي|انسان|بني ادم|بنى ادم|حقيقي|\bai\b|bot\b|robot/,
  ask_store: /فين المحل|فين مكانكم|عنوانكم|عنوان المحل|بتفتحوا|بتقفلوا|مواعيد|ساعات الشغل|فرع|رقم المحل|رقمكم|location|مكانكم|لفين|محافظات|مناطق التوصيل|بتغطوا/,
  smalltalk: /عامل ايه|عامله ايه|اخبارك|اخباركم|ايه الاخبار|اسمك ايه|انت اسمك|how are you|الحمد لله|ايه يا عم/,
  rude: /غبي|حمار|زفت|اسكت|فاشل|حيوان|كلب|يلعن|يخرب|stupid|idiot|shut up/,
  offtopic: /ماتش|الاهلي|الزمالك|كوره|كورة|الجو|الطقس|انتخاب|سياس|نكته|نكتة|وصفه|وصفة|كشري|رئيس|فيلم|مسلسل|اغنيه|اغنية|weather|football|joke/,
});
const SOCIAL = ['not_now', 'ask_returns', 'complaint', 'ask_bot', 'ask_store', 'smalltalk', 'rude', 'offtopic'];
const SOCIAL_FIRST = ['rude', 'complaint', 'ask_returns', 'not_now', 'ask_bot', 'ask_store', 'offtopic', 'smalltalk'];
const WEIGHT = 0.3;

// ---------- helpers ----------
const first = (d) => d.split('،')[0].replace(/[.،\s]+$/, '');
const addr = (tone) => ({ friendly: ['يا باشا', 'يا فندم', 'يا هندسة'], professional: ['حضرتك', 'يا فندم', 'حضرتك'], street: ['يا صاحبي', 'يا نجم', 'يا كبير'] }[tone] || ['يا فندم']);
const v = (arr, seed) => arr[Math.abs(seed) % arr.length];

export function floorPrice(p, settings) {
  const byDiscount = Math.round(p.price * (1 - settings.maxDiscountPct / 100));
  const byMargin = p.cost * (1 + settings.minMarginPct / 100);
  return Math.ceil(Math.max(byDiscount, byMargin));
}

export function priceCart(state, catalog, settings, store) {
  const lines = state.cart.map((c) => ({ ...c, p: catalog.find((x) => x.id === c.id) }));
  const subtotal = lines.reduce((s, l) => s + l.p.price * l.qty, 0);
  let discountAmt = 0;
  const detail = lines.map((l) => {
    const floor = floorPrice(l.p, settings);
    const want = Math.round(l.p.price * (1 - state.discountPct / 100));
    const unit = Math.max(want, floor);
    discountAmt += (l.p.price - unit) * l.qty;
    return { id: l.p.id, nameAr: l.p.nameAr, qty: l.qty, listPrice: l.p.price, unitPrice: unit, lineTotal: unit * l.qty };
  });
  const afterDiscount = subtotal - discountAmt;
  const shipping = afterDiscount >= store.freeShippingOver ? 0 : store.shipping;
  return { lines: detail, subtotal, discount: discountAmt, discountPct: subtotal ? Math.round((discountAmt / subtotal) * 1000) / 10 : 0, shipping, total: afterDiscount + shipping };
}

export class SalesAgent {
  constructor({ catalog, store, settings, index }) { this.catalog = catalog; this.store = store; this.settings = { ...DEFAULT_SETTINGS, ...settings }; this.index = index; }

  static newState() { return { stage: 'greet', turn: 0, device: null, budget: null, cart: [], focus: null, alt: null, shown: [], pushes: 0, discountPct: 0, pendingQuery: null, upsellOffered: false, awaiting: null, customer: {}, order: null, log: [] }; }
  product(id) { return this.catalog.find((p) => p.id === id); }

  // ----- understanding -----
  async understand(text) {
    const qv = await this.index.embedQuery(text);
    const intentRanks = this.index.rank(qv, 'intent');
    const prodRanks = this.index.rank(qv, 'product');
    const best = {};
    for (const r of intentRanks) if (!(r.ref in best)) best[r.ref] = r.score;
    const t = normalize(text);
    const scores = {};
    for (const k of Object.keys(INTENTS)) scores[k] = (best[k] || 0) + (RULES[k] && RULES[k].test(t) ? WEIGHT : 0);
    const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    return { qv, intent: ranked[0][0], scores, ranked: ranked.slice(0, 3), prods: prodRanks.slice(0, 6), top: prodRanks[0] };
  }

  // compat-aware product search on top of SIE similarity
  search(prods, device) {
    const out = [];
    for (const r of prods) {
      const p = this.product(r.ref);
      let s = r.score; let ok = true;
      const c = p.compat;
      if (device) {
        const family = device.startsWith('iphone') ? 'iphone' : device.startsWith('s2') || device === 'samsung' ? 'samsung' : 'android';
        const modelSpecific = c.find((x) => /^(iphone\d\d|s\d\d)$/.test(x));
        if (modelSpecific && modelSpecific !== device) ok = false;
        if (modelSpecific === device) s += 0.1;
        if (!modelSpecific) {
          if (c.includes(family) || c.includes('universal')) s += 0.05;
          else if (c.includes('usbc') && family !== 'iphone') s += 0.02;
          else if (!c.includes('laptop')) s -= 0.12;
          if (family === 'iphone' && c.length === 1 && c[0] === 'samsung') ok = false;
          if (family !== 'iphone' && c.length === 1 && c[0] === 'iphone') ok = false;
        }
      }
      const q = this._q || '';
      for (const [cat, re] of Object.entries(FAMILY)) if (re.test(q)) s += p.category === cat ? 0.1 : 0;
      if (ok && p.stock > 0) out.push({ p, score: s });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  // ----- the turn -----
  async respond(prev, userText) {
    const state = structuredClone(prev);
    state.turn++;
    const seed = state.turn * 7 + userText.length;
    const a = v(addr(this.settings.tone), seed);
    const ent = parseEntities(userText);
    const u = await this.understand(userText);
    const t = normalize(userText);
    const out = []; const say = (text, href) => out.push(href ? { type: 'text', text, href } : { type: 'text', text });
    const dbg = { intent: u.intent, ranked: u.ranked.map(([k, s]) => [k, +s.toFixed(3)]), entities: ent, hits: u.prods.slice(0, 3).map((r) => [r.ref, +r.score.toFixed(3)]), backend: this.index.backend.name, source: this.index.source, actions: [] };
    let intent = u.intent;

    if (ent.device) state.device = ent.device;
    if (ent.budget) state.budget = ent.budget;
    if (ent.name) state.customer.name = ent.name;
    if (ent.phone) state.customer.phone = ent.phone;

    const words = t.split(' ').filter(Boolean);
    const deviceOnly = ent.device && words.length <= 4 && !RULES.need.test(t) && !RULES.accept.test(t);
    const strongProduct = u.top && u.top.score > (this.index.backend.kind === 'sie' ? 0.55 : 0.3);

    // 0. Anything that is not a sales move (small talk, returns, complaints, "not now", off-topic, rude) is handled first
    //    and never forces the sale. Deterministic rule match, or SIE intent score clearly above every sales intent.
    const ruled = SOCIAL_FIRST.find((k) => RULES[k].test(t));
    const salesBest = Math.max(...u.ranked.filter(([k]) => !SOCIAL.includes(k)).map(([, sc]) => sc), 0);
    const socialSie = ['not_now', 'ask_returns', 'complaint', 'ask_bot', 'ask_store', 'smalltalk', 'rude', 'offtopic'].map((k) => [k, u.scores[k] || 0]).sort((x, y) => y[1] - x[1])[0];
    const ruleHitsSales = RULES.price_objection.test(t) || RULES.ask_discount.test(t);
    let social = ruled && !(ruled === 'smalltalk' && (RULES.need.test(t) || RULES.accept.test(t))) && !((ruled === 'ask_returns' || ruled === 'offtopic') && ruleHitsSales) ? ruled : null;
    if (!social && socialSie[1] > salesBest + 0.04 && socialSie[1] > (this.index.backend.kind === 'sie' ? 0.6 : 0.45) && !strongProduct) social = socialSie[0];
    if (social) { intent = social; dbg.actions.push('non-sales intent: no pressure'); }

    // 1. Context beats raw intent guesses.
    if (social) { /* handled below */ } else if (state.awaiting === 'details' && words.length <= 2 && RULES.accept.test(t) && !ent.phone) {
      intent = 'redo_details';
    } else if (state.awaiting === 'details' && !RULES.price_objection.test(t) && !RULES.ask_discount.test(t) && !/^(لا|مش)\b/.test(t) && !RULES.ask_delivery.test(t)) {
      intent = 'give_details'; this.captureDetails(state, userText);
    } else if (state.stage === 'upsell') {
      if (RULES.reject.test(t) || /^لا|شكرا/.test(t)) intent = 'decline_upsell';
      else if (RULES.accept.test(t)) intent = 'accept';
      else if (ent.phone || ent.area) { intent = 'decline_upsell'; }
    } else if (deviceOnly && (state.pendingQuery || state.lastNeed)) {
      intent = 'device_answer';
    } else if (state.stage === 'greet' && intent === 'greeting' && words.length <= 4 && !RULES.need.test(t)) {
      intent = 'first_greeting';
    } else if (!['price_objection', 'ask_discount', 'accept', 'reject', 'ask_delivery', 'bye'].includes(intent) || RULES.need.test(t) && !RULES.price_objection.test(t) && !RULES.ask_discount.test(t) && !RULES.accept.test(t)) {
      if (RULES.need.test(t) || strongProduct) { if (intent !== 'ask_cheaper' && intent !== 'ask_info' && intent !== 'add_more') intent = 'need'; }
    }
    if (state.stage === 'greet') state.stage = 'discover';
    dbg.intent = intent;

    switch (intent) {
      case 'first_greeting':
        say(v([`اهلا وسهلا بيك في ${this.store.name} معاك ${this.settings.agentName}`, `يا اهلا ${a}! نورتنا في ${this.store.name}`, `اهلين ${a}، معاك ${this.settings.agentName} من ${this.store.name}`], seed));
        say(v(['تحب تدور على ايه النهاردة؟', 'قولي محتاج ايه وانا اظبطهولك', 'محتاج ايه بالظبط؟ شاحن ولا سماعة ولا حاجة تانية؟'], seed)); break;
      case 'device_answer': say(v([`تمام، ${userText.trim()}`, 'حلو، كده عرفت اظبطلك'], seed)); await this.recommend(state, state.pendingQuery || state.lastNeed, ent, null, say, out, dbg, a, seed, false); break;
      case 'need': case 'add_more': await this.recommend(state, userText, ent, u, say, out, dbg, a, seed, intent === 'add_more'); break;
      case 'ask_cheaper': if (state.focus) this.cheaper(state, u, say, a, seed, out, dbg); else await this.recommend(state, userText, ent, u, say, out, dbg, a, seed, false); break;
      case 'ask_info': if (state.focus) this.answerInfo(state, t, say, a, seed); else await this.recommend(state, userText, ent, u, say, out, dbg, a, seed, false); break;
      case 'price_objection': case 'ask_discount': this.haggle(state, intent, say, out, dbg, a, seed); break;
      case 'accept': this.accept(state, say, out, dbg, a, seed); break;
      case 'decline_upsell': state.upsellId = null; state.stage = 'close'; dbg.actions.push('upsell-declined'); say(v(['ولا يهمك، كده تمام', 'تمام ولا يهمك'], seed)); this.askDetails(state, say, out, dbg, a, seed); break;
      case 'reject': this.reject(state, say, a, seed); break;
      case 'ask_delivery': if (/لفين|محافظ|مناطق/.test(t)) { say(`بنوصل ${this.info().deliveryAreas}`); say(`الشحن ${this.store.shipping} جنيه، ومجاني لو الطلب فوق ${this.store.freeShippingOver} جنيه`); break; } say(v([`التوصيل لحد باب البيت ${this.store.shipping} جنيه، ومجاني لو الطلب فوق ${this.store.freeShippingOver} جنيه`, `الشحن ${this.store.shipping} جنيه وببقى ببلاش لو فوق ${this.store.freeShippingOver}`], seed)); say('بيوصل خلال يوم لتلات ايام والدفع كاش عند الاستلام، تفتح الشحنة وتتأكد الاول'); if (state.awaiting !== 'details') this.nudge(state, say, a, seed); break;
      case 'redo_details': say(v(['تمام، ابعتلي بياناتك بس وانا اقفل الاوردر', 'حلو، محتاج بس الاسم والمنطقة ورقم الموبايل'], seed)); break;
      case 'give_details': this.details(state, say, out, dbg, a, seed); break;
      case 'bye': say(v([`تسلم ${a}، لو احتجت اي حاجة انا موجود`, `الله يسلمك، نورتنا وفي انتظارك في اي وقت`], seed)); break;
      case 'not_now': case 'ask_returns': case 'complaint': case 'ask_bot': case 'ask_store': case 'smalltalk': case 'rude': case 'offtopic': this.social(intent, state, say, a, seed, t); break;
      case 'greeting': case 'first_greeting_late': say(`اهلا ${a}، محتاج ايه؟`); break;
      default: say(v([`مش فاهم قصدك اوي ${a}، قولي هتستخدمه في ايه وانا اقترحلك`, `ممكن توضحلي اكتر؟ محتاج ايه بالظبط؟`], seed));
    }
    return this.finish(state, out, dbg);
  }

  // Non-sales replies. They answer first, never push, and leave a door open back to helping.
  info() { return { ...this.store, ...(this.settings.storeInfo || {}) }; }
  social(kind, state, say, a, seed, t) {
    const st = this.info(); const cur = state.focus ? this.product(state.focus) : null;
    const door = cur
      ? v([`ولو لسه مهتم بـ ${cur.nameAr} انا موجود وقت ما تحب`, `${cur.nameAr} هيفضل متاح، قولي بس لو حابب نكمل`], seed)
      : v(['ولو احتجت حاجة للموبايل، شاحن او كفر او سماعة، قولي', 'وقت ما تحتاج اي اكسسوار انا هنا'], seed + 1);
    switch (kind) {
      case 'not_now':
        state.awaiting = null; state.stage = 'discover';
        say(v([`ولا يهمك ${a}، خد وقتك وبتفرج براحتك`, `تمام ${a}، مفيش ضغط خالص`, `براحتك خالص ${a}، الشراء مش لازم النهاردة`], seed));
        say(cur ? `سيبتلك ${cur.nameAr} في بالي، ولما ترجع قولي وهكمل معاك من عند ما وقفنا` : 'ولما ترجع قولي محتاج ايه وهساعدك'); break;
      case 'ask_returns':
        say(v([`الاستبدال والاسترجاع متاح خلال ${st.returnDays} يوم من الاستلام، بشرط المنتج يكون بحالته ومعاه الفاتورة`, `تقدر ترجع او تبدل خلال ${st.returnDays} يوم لو المنتج سليم ومعاك الفاتورة`], seed));
        say(v(['لو المنتج جالك بايظ او فيه عيب قولي رقم الاوردر واتصرف معاك فورا', 'وده بيشمل اي عيب تصنيع، قولي رقم الاوردر ونظبطها'], seed + 1)); break;
      case 'complaint':
        say(v([`حقك عليا ${a}، اسف جدا لو حصلت مشكلة`, `اسف جدا ${a}، مش ده المستوى اللي عايزينه ليك`], seed));
        say(v(['قولي حصل ايه بالظبط ورقم الاوردر لو معاك، وانا هسجل المشكلة وصاحب المحل هيتواصل معاك بنفسه', 'احكيلي التفاصيل ورقم الاوردر وهحولها لصاحب المحل علشان تتحل بسرعة'], seed + 1)); break;
      case 'ask_bot':
        say(v(['انا المساعد الذكي بتاع المحل، مش بني ادم، بس بعرف الاسعار والمنتجات والخصومات اللي مسموحلي بيها', 'بصراحة انا مساعد ذكي بيرد باسم المحل. لو عايز تكلم صاحب المحل بنفسه قولي واحوله'], seed));
        say(v(['وفي الاخر الاوردر بيوصل لصاحب المحل ويأكده معاك', 'قولي محتاج ايه ونشوف'], seed + 1)); break;
      case 'ask_store': {
        const hours = /بتفتح|بتقفل|مواعيد|ساعات|امتى/.test(t); const areas = /لفين|محافظ|مناطق|بتغط|توصل/.test(t);
        const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(st.address + ' ' + st.name)}`;
        if (areas) { say(`بنوصل ${st.deliveryAreas}`); say(`الشحن ${st.shipping} جنيه، ومجاني لو الطلب فوق ${st.freeShippingOver} جنيه`); }
        else if (hours) { say(`${st.name} بتفتح ${st.hours}`); say(`العنوان: ${st.address}`); }
        else { say(`${st.name} في ${st.address}`); say('ده مكانه على الخريطة', map); say(`وبنفتح ${st.hours}`); }
        break; }
      case 'smalltalk':
        say(v([`الحمد لله تمام، اخبارك ايه انت ${a}؟`, `تمام الحمد لله، نورتنا ${a}`, `الله يسلمك، انا ${this.settings.agentName} من ${st.name}، تحت امرك`], seed));
        say(door); break;
      case 'rude':
        say(v(['انا هنا اساعدك ومش عايز اضايقك، لو في حاجة مضايقاك قولي', 'خلينا نتكلم بهدوء، انا عايز اساعدك'], seed));
        say(door); break;
      case 'offtopic': default:
        say(v([`ههه دي بعيدة عن شغلي ${a}، انا بتاع موبايلات واكسسوارات`, `مليش في الموضوع ده ${a}، انا تخصصي موبايلات واكسسواراتها`, `مش هقدر افيدك في ده ${a}، بس في الموبايلات انا اخرك`], seed));
        say(door); break;
    }
  }

  captureDetails(state, raw) {
    const c = state.customer; const ent = parseEntities(raw);
    if (ent.phone) c.phone = ent.phone;
    let rest = normalize(raw).replace(/(?:\+?20|0)?1[0125]\d{8}/g, ' ').replace(/اسمي\s+\S+/, ' ').replace(/\b(انا|ساكن|عنواني|العنوان|في|ف|من|محافظه|مدينه)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const ws = rest.split(' ').filter(Boolean);
    if (ent.name) c.name = ent.name;
    if (ws.length) {
      if (!c.name && ws.length >= 2 && !ent.area) { c.name = raw.trim().split(/\s+/)[0]; c.area = ws.slice(1).join(' '); }
      else if (!c.area) c.area = ent.area || ws.join(' ');
    }
    if (ent.area && !c.area) c.area = ent.area;
  }

  finish(state, out, dbg) { state.log.push({ intent: dbg.intent, t: state.turn }); return { state, messages: out, debug: dbg }; }

  // ----- policies -----
  async recommend(state, text, ent, u, say, out, dbg, a, seed, addOn) {
    let prods = u ? u.prods : null; let query = text;
    if (!prods) { const qv = await this.index.embedQuery(query); prods = this.index.rank(qv, 'product').slice(0, 6); state.pendingQuery = null; }
    state.lastNeed = query; this._q = normalize(query);
    const found = this.search(prods, state.device);
    const top = found[0];
    if (!top || top.score < (this.index.backend.kind === 'sie' ? 0.4 : 0.12)) {
      say(v([`مش لاقي حاجة مطابقة تماما ${a}. تحب تقولي هتستخدمه في ايه وانا اشوفلك؟`, `معنديش حاجة بالمواصفات دي بالظبط، ممكن توصفلي احتياجك بطريقة تانية؟`], seed)); dbg.actions.push('no-match'); return;
    }
    if (NEEDS_DEVICE.has(top.p.category) && !state.device && top.p.compat.some((c) => /iphone|s\d\d|samsung/.test(c)) === false && !top.p.compat.includes('universal') ) {
      state.pendingQuery = query; state.stage = 'discover';
      say(v([`تمام ${a}. بس عشان ما اديكش حاجة متنفعش، موبايلك ايه؟ ايفون ولا سامسونج ولا حاجة تانية؟`, `حاضر. الاول قولي نوع الموبايل (ايفون كام او سامسونج ايه)؟`], seed));
      dbg.actions.push('clarify-device'); return;
    }
    let pick = top;
    if (state.budget) { const within = found.filter((f) => f.p.price <= state.budget); if (within.length) { pick = within[0]; dbg.actions.push('budget-filter ' + state.budget); } }
    const alt = found.find((f) => f.p.id !== pick.p.id && f.p.category === pick.p.category) || found.find((f) => f.p.id !== pick.p.id);
    state.focus = pick.p.id; state.alt = alt ? alt.p.id : null; state.stage = 'recommend'; state.pushes = state.pushes; state.shown.push(pick.p.id);
    dbg.actions.push('recommend ' + pick.p.id);
    const p = pick.p;
    say(v([`بص ${a}، اللي هيناسبك اوي ${p.nameAr}`, `ده اللي انا هرشحهولك: ${p.nameAr}`, `اسمع مني ${a}، خد ${p.nameAr}`], seed));
    out.push({ type: 'product', id: p.id });
    say(v([`${first(p.descAr)}. وبـ ${egp(p.price)} بس، اصلي ومعاه ضمان`, `${first(p.descAr)}، السعر ${egp(p.price)} واصلي 100%`], seed));
    if (alt && alt.p.price !== p.price) say(`وفي كمان ${alt.p.nameAr} بـ ${egp(alt.p.price)} لو عايز تقارن. تحب ناخد ${p.nameAr.split(' ').slice(0, 2).join(' ')} ولا افرجك على التاني؟`);
    else say('تحب نكمل بيه؟');
  }

  cheaper(state, u, say, a, seed, out, dbg) {
    const cur = this.product(state.focus);
    const cands = this.search(u.prods.length ? u.prods : [], state.device).filter((f) => f.p.price < cur.price && f.p.category === cur.category);
    const pool = this.catalog.filter((p) => p.category === cur.category && p.price < cur.price && p.stock > 0).map((p) => ({ ref: p.id, score: 0.5 }));
    const all = this.search(pool, state.device).map((f) => f.p).sort((x, y) => y.price - x.price);
    const alt = (cands[0] && cands[0].p) || all[0];
    if (alt) {
      state.alt = state.focus; state.focus = alt.id; dbg.actions.push('cheaper ' + alt.id);
      say(`ممكن ${a}، عندي ${alt.nameAr} بـ ${egp(alt.price)} وفرق ${egp(cur.price - alt.price)} عن اللي قبله`);
      out.push({ type: 'product', id: alt.id });
      say('بيعمل الشغلانة الاساسية وبضمان برضو. تحب اجهزه؟');
    } else {
      say(`ده اوفر حاجة عندي في النوع ده ${a}. بس خليني اشوفلك حاجة في السعر`);
      this.haggle(state, 'price_objection', say, out, dbg, a, seed);
    }
  }

  haggle(state, intent, say, out, dbg, a, seed) {
    if (!state.focus && !state.cart.length) { say(`لسه ما اخترناش حاجة ${a}! قولي محتاج ايه وانا اجبلك احسن سعر`); return; }
    const S = this.settings; state.pushes++;
    const max = S.maxDiscountPct;
    const ladder = [0, Math.round(max * 0.4), Math.round(max * 0.75), max];
    const level = Math.min(state.pushes, 4);
    const pct = ladder[level - 1];
    const target = state.cart.length ? state.cart.map((c) => this.product(c.id)) : [this.product(state.focus)];
    const p = target[0];
    dbg.actions.push(`haggle level ${level}/4 -> ${pct}%`);
    if (level === 1) {
      say(v([`فاهمك ${a}، بس ده سعر السوق الاصلي والضمان معاك سنة كاملة`, `السعر ده على الاصلي ${a}، ومتلاقيش نفس الجودة بنفس السعر`], seed));
      this.deviceHint = state.device; const comp = this.companion(p);
      if (S.bundleHint && comp && !state.cart.length) say(`بس لو حبيت تاخد معاه ${comp.nameAr} هعملك خصم على الاتنين، قولي ايه رأيك؟`);
      else say('وانا ممكن اساعدك لو الميزانية هي المشكلة، قولي رقم مناسب ليك');
      return;
    }
    const f = floorPrice(p, S);
    let applied = Math.min(pct, max);
    if (Math.round(p.price * (1 - applied / 100)) < f) applied = Math.max(0, Math.floor((1 - f / p.price) * 100));
    state.discountPct = Math.max(state.discountPct, applied);
    const price = Math.max(Math.round(p.price * (1 - state.discountPct / 100)), f);
    const msgs = {
      2: [`طيب عشانك بس ${a}، هنزلهولك ${state.discountPct}%، يبقى ${egp(price)}`, `خلاص هعملك حاجة، ${state.discountPct}% خصم والسعر ${egp(price)}`],
      3: [`انت صعبت عليا ${a} هزودهالك ${state.discountPct}%، يبقى ${egp(price)}`, `طيب اخر مرة هتنازل، ${state.discountPct}% يعني ${egp(price)}`],
      4: [`ده اخر سعر عندي ${a}، ${egp(price)} وتحت كده بخسر`, `وحياتك ده الاخر، ${egp(price)} وما اقدرش انزل اكتر من كده`],
    };
    say(v(msgs[level], seed));
    if (level >= 3) say(v(['لو تمام نقفل دلوقتي ولا ايه؟', 'نقفل على كده؟'], seed));
    else say('ايه رأيك، نقفل؟');
    state.stage = 'offer';
  }

  companion(p) {
    const map = { chargers: ['cables'], cables: ['chargers'], cases: ['screen-protectors'], 'screen-protectors': ['cases'], powerbanks: ['cables'], audio: ['cables'], car: ['car'] };
    const model = (p.compat.find((x) => /^(iphone\d\d|s\d\d)$/.test(x))) || this.deviceHint;
    for (const cat of map[p.category] || []) {
      const c = this.catalog.filter((x) => x.category === cat && x.id !== p.id && x.stock > 0 && (!this.state_device || true))
        .filter((x) => x.price < p.price * 2 + 100)
        .filter((x) => { const m = x.compat.find((k) => /^(iphone\d\d|s\d\d)$/.test(k)); return !m || m === model; })
        .filter((x) => !p.compat.includes('iphone') || x.compat.includes('iphone') || x.compat.includes('usbc') || x.compat.includes('universal'));
      if (c.length) return c.sort((x, y) => y.price - x.price)[0];
    }
    return null;
  }

  accept(state, say, out, dbg, a, seed) {
    if (!state.focus && !state.cart.length) { say(`حلو ${a}! بس لسه ما حددناش المنتج، محتاج ايه؟`); return; }
    if (state.focus && !state.cart.find((c) => c.id === state.focus)) { state.cart.push({ id: state.focus, qty: 1 }); dbg.actions.push('add-to-cart ' + state.focus); }
    const p = this.product(state.focus);
    if (!state.upsellOffered && state.stage !== 'upsell') {
      state.upsellOffered = true;
      this.deviceHint = state.device; const comp = this.companion(p);
      if (comp && !state.cart.find((c) => c.id === comp.id)) {
        state.upsellId = comp.id;
        say(v([`تمام ${a}، ${p.nameAr} اتضاف`, `اختيار ممتاز ${a}، اتضاف للطلب`], seed));
        say(`وبما انك واخد ده، كتير بيضيفوا معاه ${comp.nameAr} بـ ${egp(comp.price)} عشان يكمل الطقم. تضيفه؟`);
        out.push({ type: 'product', id: comp.id }); dbg.actions.push('upsell ' + comp.id); state.stage = 'upsell'; return;
      }
    }
    if (state.stage === 'upsell' && state.upsellId) {
      if (!state.cart.find((c) => c.id === state.upsellId)) state.cart.push({ id: state.upsellId, qty: 1 });
      dbg.actions.push('upsell-accepted ' + state.upsellId); state.upsellId = null;
      say(v(['تمام اتضاف', 'حلو اوي، اتضاف'], seed));
    }
    state.stage = 'close'; this.askDetails(state, say, out, dbg, a, seed);
  }

  askDetails(state, say, out, dbg, a, seed) {
    const c = state.customer;
    state.awaiting = 'details';
    if (c.phone && c.area) return this.details(state, say, out, dbg, a, seed);
    const need = [];
    if (!c.name) need.push('اسمك'); if (!c.area) need.push('المحافظة/المنطقة'); if (!c.phone) need.push('رقم موبايلك');
    say(v([`عشان اجهزلك الاوردر محتاج منك ${need.join(' و')}`, `تمام، ابعتلي ${need.join(' و')} وانا اقفلهولك على طول`], seed));
  }

  details(state, say, out, dbg, a, seed) {
    const c = state.customer;
    const miss = []; if (!c.area) miss.push('المحافظة/المنطقة'); if (!c.phone) miss.push('رقم الموبايل');
    if (miss.length) { say(`تمام${c.name ? ' يا ' + c.name : ''}، ناقصني ${miss.join(' و')} بس`); return; }
    if (!state.cart.length && state.focus) state.cart.push({ id: state.focus, qty: 1 });
    const priced = priceCart(state, this.catalog, this.settings, this.store);
    const order = { id: 'BY-' + (1000 + Math.floor((seed * 37) % 9000)), customer: { name: c.name || 'عميل', phone: c.phone, area: c.area }, ...priced, payment: 'كاش عند الاستلام', eta: '1-3 ايام', status: 'confirmed', createdAt: new Date().toISOString() };
    state.order = order; state.stage = 'done'; state.awaiting = null; dbg.actions.push('order ' + order.id);
    say(`تمام ${c.name ? 'يا ' + c.name : a}، الاوردر اتسجل`);
    out.push({ type: 'order', order });
    say(v(['هيوصلك في خلال 1-3 ايام والمندوب هيكلمك قبلها. شكرا ليك وربنا يخليك', 'هنتواصل معاك على الرقم ده عشان التوصيل. نورتنا ومنتظرينك تاني'], seed));
  }

  reject(state, say, a, seed) {
    if (state.focus) { say(v([`ولا يهمك ${a}. قولي ايه اللي مش عاجبك، السعر ولا المواصفات؟ يمكن اقدر اظبطهالك`, `براحتك ${a}، بس قولي السبب وانا اشوفلك بديل`], seed)); state.stage = 'discover'; }
    else say(`ولا يهمك ${a}، لو احتجت اي حاجة انا هنا`);
  }

  nudge(state, say, a, seed) { if (state.focus) say(v([`نكمل على ${this.product(state.focus).nameAr}؟`, 'تحب نقفل الاوردر؟'], seed)); }

  answerInfo(state, t, say, a, seed) {
    const p = this.product(state.focus);
    if (/ضمان|warranty/.test(t)) say(`${p.nameAr} اصلي وعليه ضمان سنة من المحل، ولو فيه اي عيب مصنع بنبدله`);
    else if (/اصلي|original/.test(t)) say(`اصلي 100% ${p.brand !== 'Generic' ? 'من ' + p.brand : ''} وبفاتورة من المحل`);
    else if (/الفرق|فرق/.test(t) && state.alt) { const b = this.product(state.alt); say(`${p.nameAr} (${egp(p.price)}): ${first(p.descAr)}`); say(`${b.nameAr} (${egp(b.price)}): ${first(b.descAr)}`); }
    else say(p.descAr);
    this.nudge(state, say, a, seed);
  }
}

export async function createAgent({ catalog, store, settings, backend, precomputed }) {
  const index = await new SemanticIndex(backend, buildDocs(catalog), precomputed).build();
  return new SalesAgent({ catalog, store, settings, index });
}
