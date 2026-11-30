import assert from 'node:assert';
import { allowedNumbers, validate } from '../src/llm.js';
const ok = allowedNumbers({ drafts: ['السعر 450 جنيه'], userText: 'عاوز 2', catalog: [{ price: 300 }] });
assert(validate('تمام يا باشا بـ٤٥٠ جنيه', ok));
assert(!validate('هخليهالك بـ 399', ok));
assert(validate('ب 300', ok));
console.log('llm guard ok');
