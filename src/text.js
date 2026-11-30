// Arabic-aware text helpers shared by the browser and Node.
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toWesternDigits(s) {
  return s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

// Normalise Egyptian Arabic for matching: strip diacritics/tatweel, unify alef/yaa/taa-marbuta, lowercase Latin.
export function normalize(s = '') {
  return toWesternDigits(String(s))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي')
    .replace(/(.)\1{2,}/g, '$1$1') // "غالييييي" -> "غالي"-ish
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+.%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(s) {
  return normalize(s).split(' ').filter(Boolean);
}

export function egp(n) {
  const v = Math.round(n);
  return new Intl.NumberFormat('en-US').format(v) + ' جنيه';
}

export function pick(arr, seed = Math.random()) {
  return arr[Math.floor(seed * arr.length) % arr.length];
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
