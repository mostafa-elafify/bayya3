// Optional LLM phrasing layer. The agent code (SIE retrieval + deterministic pricing) makes every decision and
// produces a draft reply. The LLM only rewrites that draft in natural Egyptian Arabic. It never sets a number:
// every number in its output must already appear in the draft, the customer's message, or the catalog.
// Any failure, timeout or violation falls back to the template draft. Works with any OpenAI-compatible endpoint.
const AR = '٠١٢٣٤٥٦٧٨٩';
const nums = (s) => new Set((String(s).replace(/[٠-٩]/g, (d) => AR.indexOf(d)).match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(/,/g, '')));

export function allowedNumbers({ drafts, userText, catalog }) {
  const ok = new Set(['1', '2', '3']);
  for (const t of [...drafts, userText]) for (const n of nums(t)) ok.add(n);
  for (const p of catalog) { ok.add(String(p.price)); }
  return ok;
}
export function validate(out, ok) { for (const n of nums(out)) if (!ok.has(n)) return false; return true; }

export class LlmPhraser {
  constructor(cfg = {}) { this.cfg = cfg; }
  get enabled() { return !!(this.cfg.proxy || (this.cfg.baseUrl && this.cfg.apiKey)); }
  label() { return this.enabled ? `LLM · ${this.cfg.model || 'default'}` : 'Templates'; }

  prompt({ settings, history, userText, drafts, catalog, focus }) {
    const facts = catalog.slice(0, 40).map((p) => `${p.id}: ${p.nameAr} (${p.price} EGP)`).join('\n');
    const sys = `انت "${settings.agentName}" مندوب مبيعات مصري في محل موبايلات واكسسوارات، بتكلم العميل على واتساب. اسلوبك: ${settings.tone === 'professional' ? 'رسمي ومحترم (حضرتك)' : settings.tone === 'street' ? 'شبابي (يا صاحبي)' : 'ودود (يا باشا)'}.
هتاخد "مسودة الرد" اللي قرره النظام وتعيد صياغتها بلهجة مصرية طبيعية وقصيرة زي ما بيكتب بني ادم على واتساب، من غير ايموجي كتير ومن غير قوايم.
قواعد صارمة: (1) متغيرش اي رقم او سعر او خصم او اسم منتج في المسودة ومتخترعش ارقام جديدة. (2) كل المعاني التجارية في المسودة (عرض سعر، خصم، طلب بيانات، تأكيد) لازم تفضل زي ما هي. (3) لو العميل قال حاجة خارج المسودة (سؤال جانبي او هزار) رد عليها بجملة قصيرة الاول وبعدين كمل مع المسودة. (4) متقولش انك ذكاء اصطناعي الا لو اتسألت مباشرة. (5) رجّع JSON array من نصوص بنفس عدد رسائل المسودة، من غير اي شرح.
منتجات المحل للمعلومية فقط:\n${facts}`;
    const msgs = [{ role: 'system', content: sys }];
    for (const h of history.slice(-6)) msgs.push({ role: h.role === 'agent' ? 'assistant' : 'user', content: h.text });
    msgs.push({ role: 'user', content: `رسالة العميل: ${userText}\nالمنتج الحالي: ${focus || '-'}\nمسودة الرد (JSON): ${JSON.stringify(drafts)}` });
    return msgs;
  }

  async rephrase(ctx) {
    if (!this.enabled || !ctx.drafts.length) return null;
    const body = { model: this.cfg.model, messages: this.prompt(ctx), temperature: 0.6, max_tokens: 400 };
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), this.cfg.timeoutMs || 7000);
    try {
      const url = this.cfg.proxy ? this.cfg.proxy : `${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
      const headers = { 'content-type': 'application/json' }; if (!this.cfg.proxy) headers.authorization = `Bearer ${this.cfg.apiKey}`;
      const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
      if (!res.ok) return null;
      const j = await res.json(); const raw = j.choices?.[0]?.message?.content || '';
      const m = raw.match(/\[[\s\S]*\]/); if (!m) return null;
      const arr = JSON.parse(m[0]);
      if (!Array.isArray(arr) || arr.length !== ctx.drafts.length || !arr.every((x) => typeof x === 'string' && x.trim() && x.length < 400)) return null;
      const ok = allowedNumbers(ctx);
      if (!arr.every((x) => validate(x, ok))) return null;
      return arr.map((x) => x.trim());
    } catch { return null; } finally { clearTimeout(to); }
  }
}
