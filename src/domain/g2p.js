// g2p.js — offline English text -> stressed en-us IPA for s0-voice (zero deps, zero network).
//
//   1. normalize.js turns writing into words: 911, $5.99, 10:30 pm, 5 mg, Dr. Smith, don’t.
//   2. The lexicon: hand-checked IPA, plus every frequent word the letter-to-sound tree would get wrong.
//   3. lts.js: a decision tree distilled from CMUdict, for every other word.
//
// The same code runs in the browser page, a Worker isolate, the CLI, and the tests.

import { LEXICON as CORE } from "./lexicon.js";
import { LTS_OUTS, LTS_OFFSETS, LTS_TREE_B64, PHONES, EXCEPTIONS } from "./g2p_model.js";
import { lettersToPhones, phonesToIpa } from "./lts.js";
import { speechTokens, numberWords } from "./normalize.js";

const LETTERS = {
  a: "eɪ", b: "biː", c: "siː", d: "diː", e: "iː", f: "ɛf", g: "dʒiː", h: "eɪtʃ", i: "aɪ", j: "dʒeɪ", k: "keɪ", l: "ɛl", m: "ɛm",
  n: "ɛn", o: "oʊ", p: "piː", q: "kjuː", r: "ɑːɹ", s: "ɛs", t: "tiː", u: "juː", v: "viː", w: "dʌbəljuː", x: "ɛks", y: "waɪ", z: "ziː"
};

// Corrections to the core lexicon, and a few names no dictionary has.
const OVERRIDES = {
  read: "ɹˈiːd", dr: "dˈɑːktɚ", miz: "mˈɪz", etcetera: "ɛtsˈɛtɚɹə", "o'clock": "əklˈɑːk", sqlite: "ˌɛskjuˌɛlˈaɪt",
  json: "dʒˈeɪsən", oauth: "ˈoʊˌɔːθ", wifi: "wˈaɪfaɪ", hashtag: "hˈæʃtæɡ", spo: "spˈoʊ", emoji: "ɪmˈoʊdʒi"
};

// --------------------------------------------------------------------------------------------- lexicon

const symbolIndex = (c) => { const n = c.charCodeAt(0); return n - 48 - (n > 92 ? 1 : 0); };
function unpackExceptions(packed) {
  const out = {};
  for (const line of packed.split("\n")) {
    const cut = line.indexOf(" ");
    if (cut > 0) out[line.slice(0, cut)] = phonesToIpa([...line.slice(cut + 1)].map((c) => PHONES[symbolIndex(c)]));
  }
  return out;
}

/** word -> IPA for every stored word. */
export const LEXICON = Object.assign(Object.create(null), unpackExceptions(EXCEPTIONS), CORE, OVERRIDES);
/** Number of words stored in the lexicon. */
export const LEXICON_SIZE = Object.keys(LEXICON).length;
/** Back-compat alias for the s0-voice 0.1 API. */
export const LEX = LEXICON;

// plain base64 decode: some hosts (bare JS contexts) have no atob
const treeBytes = (() => {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", s = LTS_TREE_B64.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor(s.length * 3 / 4));
  for (let i = 0, bits = 0, n = 0, o = 0; i < s.length; i++) {
    n = (n << 6) | A.indexOf(s[i]); bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (n >> bits) & 255; }
  }
  return out;
})();
/** The distilled letter-to-sound model (tree bytes, per-letter offsets, output chunks). */
export const LTS_MODEL = Object.freeze({ bytes: treeBytes, offsets: LTS_OFFSETS, outs: LTS_OUTS });

// --------------------------------------------------------------------------------------------- words

/** Letter names run together, stress on the last: "USB" -> jˌuːˌɛsbˈiː. */
function spellIpa(letters) {
  return letters.map((l, i) => LETTERS[l.toLowerCase()].replace(/(eɪ|aɪ|oʊ|iː|uː|ɑː|ɛ|ʌ)/, (i === letters.length - 1 ? "ˈ" : "ˌ") + "$1")).join("");
}

const SIBILANT = /(s|z|ʃ|ʒ)$/, VOICELESS = /[ptkfθ]$/;
const plural = (ipa) => ipa + (SIBILANT.test(ipa) ? "ɪz" : VOICELESS.test(ipa) ? "s" : "z");
const past = (ipa) => ipa + (/[td]$/.test(ipa) ? "ɪd" : /[pkfθsʃ]$/.test(ipa) ? "t" : "d");
const known = (w) => LEXICON[w];

// Inflections of stored words: nurses, hugged, baking, parent's
function inflected(w) {
  let m;
  if ((m = /^(.+)'s$/.exec(w))) return plural(wordToIpa(m[1]));
  if ((m = /^(.+s)'$/.exec(w))) return wordToIpa(m[1]);
  if (w.length < 4) return null;
  if (/[^s]s$/.test(w)) {
    const base = known(w.slice(0, -1)) || (/(ch|sh|x|ss|z)es$/.test(w) && known(w.slice(0, -2))) || (/ies$/.test(w) && known(w.slice(0, -3) + "y"));
    if (base) return plural(base);
  }
  for (const [suf, add] of [["ed", past], ["ing", (b) => b + "ɪŋ"]]) {
    if (!w.endsWith(suf) || w.length - suf.length < 3) continue;
    const b = w.slice(0, -suf.length);
    const base = (/(.)\1$/.test(b) && !/(ll|ss|zz|ff)$/.test(b) ? known(b.slice(0, -1)) : null) || known(b + "e") || known(b) || (suf === "ed" && /i$/.test(b) && known(b.slice(0, -1) + "y"));
    if (base) return add(base);
  }
  return null;
}

/** One word -> IPA: lexicon, then inflections of lexicon words, then the letter-to-sound tree. */
export function wordToIpa(raw) {
  const s = String(raw);
  if (/^[A-Z]$/.test(s)) return spellIpa([s]);
  if (/^[A-Z]+\+s$/.test(s)) return plural(spellIpa([...s.slice(0, -2)]));
  const allCaps = s[0] === "?"; // an ALL CAPS word: say it if we know it, spell it if it is short
  const w = s.toLowerCase().replace(/[^a-z0-9']/g, "").replace(/^'+/, "");
  if (!w) return "";
  if (/^\d+$/.test(w)) return numberWords(w).map(wordToIpa).join(" ");
  if (/\d/.test(w)) return w.match(/\d+|[a-z']+/g).map((p) => (p.length === 1 && /[a-z]/.test(p) ? spellIpa([p]) : wordToIpa(p))).join(" ");
  if (known(w)) return known(w);
  if (w.length === 1) return /[a-z]/.test(w) ? spellIpa([w]) : "";
  const inf = inflected(w);
  if (inf) return inf;
  const bare = w.replace(/'/g, "");
  if (known(bare)) return known(bare);
  if (allCaps && bare.length <= 4) return spellIpa([...bare]);
  return phonesToIpa(lettersToPhones(bare, LTS_MODEL));
}

/** One token's `say` list -> IPA. Consecutive letters are run together as one initialism. */
export function sayToIpa(say) {
  const out = [];
  for (let i = 0; i < say.length; i++) {
    let j = i;
    while (j < say.length && /^[A-Z]$/.test(say[j])) j++;
    if (j > i) { out.push(spellIpa(say.slice(i, j))); i = j - 1; } else out.push(wordToIpa(say[i]));
  }
  return out.filter(Boolean).join(" ");
}

/** Plain English text -> stressed en-us IPA (words and punctuation separated by single spaces). */
export function englishToIpa(text) {
  return speechTokens(text).map((t) => (t.say ? sayToIpa(t.say) : t.punct || "")).filter(Boolean).join(" ");
}

/** Alias of englishToIpa() kept for the 0.1 surface. */
export const ipaForText = (text) => englishToIpa(text);
