// g2p.js — offline English grapheme-to-phoneme for s0-voice (zero deps, zero network).
//
// Pure ES module, zero imports besides the generated lexicon. Maps arbitrary plain English
// text to stressed en-us IPA in espeak's en-us phoneme set, which is exactly what
// piper-phoneme-config.json / tiny_f16.bin expect.
//
//   1. LEXICON (2,290 words: CMUdict + frequency list + hand-checked overrides) — exact IPA.
//   2. Rule engine for everything else: longest-match grapheme rules, magic-e, vowel+r,
//      digraphs, suffix-aware stress (Latin suffix rules, unstressed prefixes).
//
// No network, no WASM, no dependencies. Same code runs in the browser page and in Node tests.

import { LEXICON } from "./lexicon.js";

const VOWEL_CHARS = "aeiou";
const VOWEL_SOUNDS = "aeiouæɑɔəɚɛɜɪʊʌ";
const DIPHTHONGS = ["aɪ", "aʊ", "ɔɪ", "eɪ", "oʊ"];
const STRESS_PREFIXES = [
  "be", "de", "re", "con", "com", "ex", "in", "im", "en", "em", "pre", "pro", "per",
  "sub", "ad", "ac", "af", "ap", "as", "at", "ob", "oc", "dis", "mis", "un", "up",
  "sur", "trans", "fore", "a",
];

// ------------------------------------------------------------------------------------ numbers

const DIGIT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion"];
const LETTER_WORDS = {
  a: "ˈeɪ", b: "bˈiː", c: "sˈiː", d: "dˈiː", e: "ˈiː", f: "ˈɛf", g: "dʒˈiː", h: "ˈeɪtʃ",
  i: "ˈaɪ", j: "dʒˈeɪ", k: "kˈeɪ", l: "ˈɛl", m: "ˈɛm", n: "ˈɛn", o: "ˈoʊ", p: "pˈiː",
  q: "kjˈuː", r: "ˈɑːɹ", s: "ˈɛs", t: "tˈiː", u: "jˈuː", v: "vˈiː", w: "dˈʌbəljˌuː",
  x: "ˈɛks", y: "wˈaɪ", z: "zˈiː",
};

function below100(n) {
  if (n < 10) return DIGIT_WORDS[n];
  if (n < 20) return TEENS[n - 10];
  const t = Math.floor(n / 10), r = n % 10;
  return r ? TENS[t] + " " + DIGIT_WORDS[r] : TENS[t];
}

function numberToIpa(digits) {
  const n = parseInt(digits, 10);
  if (!Number.isFinite(n) || n > 999999999999) {
    return digits.split("").map((d) => wordToIpa(DIGIT_WORDS[+d])).join(" ");
  }
  if (n === 0) return wordToIpa("zero");
  const parts = [];
  let rest = n, scale = 0;
  while (rest > 0) {
    const group = rest % 1000;
    if (group) {
      let s = "";
      if (group >= 100) s += wordToIpa(DIGIT_WORDS[Math.floor(group / 100)]) + " " + wordToIpa("hundred") + " ";
      if (group % 100) s += below100(group % 100).split(" ").map((w) => wordToIpa(w)).join(" ") + " ";
      parts.unshift(s + (SCALES[scale] ? wordToIpa(SCALES[scale]) + " " : ""));
    }
    rest = Math.floor(rest / 1000);
    scale++;
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

// ------------------------------------------------------------------------------------ rules

// Longest-match grapheme rules, checked in order at the current letter position.
// `re` is matched against the remaining slice; `out` is the IPA it emits.
const RULES = [
  [/^tion/, "ʃən"],
  [/^ture/, "tʃɚ"],
  [/^ough/, "ɔː"],
  [/^augh/, "ɔː"],
  [/^eigh/, "eɪ"],
  [/^igh/, "aɪ"],
  [/^dge/, "dʒ"],
  [/^tch/, "tʃ"],
  [/^air/, "ɛɹ"],
  [/^ear/, "ɪɹ"],
  [/^eer/, "ɪɹ"],
  [/^oor/, "ɔːɹ"],
  [/^ing$/, "ɪŋ"],
  [/^sh/, "ʃ"],
  [/^ch/, "tʃ"],
  [/^ph/, "f"],
  [/^th/, "θ"],
  [/^wh/, "w"],
  [/^ck/, "k"],
  [/^gh/, ""],
  [/^qu/, "kw"],
  [/^nk/, "ŋk"],
  [/^ng(?![aeiouy])/, "ŋ"],
  [/^ng/, "ŋɡ"],
  [/^cc/, "k"],
  [/^([bcdfgklmnpstvz])\1/, "$1"],
  [/^kn(?=.)/, "n"],
  [/^wr/, "ɹ"],
  [/^gn/, "n"],
  [/^ps/, "s"],
  [/^mb$/, "m"],
  [/^bt$/, "t"],
  // vowel + r
  [/^ar/, "ɑːɹ"],
  [/^er/, "ɚ"],
  [/^ir/, "ɜː"],
  [/^ur/, "ɜː"],
  [/^or/, "ɔːɹ"],
  [/^yr/, "ɚ"],
  // vowel digraphs
  [/^ee/, "iː"],
  [/^ea/, "iː"],
  [/^ei/, "eɪ"],
  [/^ey/, "eɪ"],
  [/^eu/, "uː"],
  [/^ew/, "uː"],
  [/^oa/, "oʊ"],
  [/^oe/, "oʊ"],
  [/^oo/, "uː"],
  [/^ou/, "aʊ"],
  [/^oi/, "ɔɪ"],
  [/^oy/, "ɔɪ"],
  [/^au/, "ɔː"],
  [/^aw/, "ɔː"],
  [/^ai/, "eɪ"],
  [/^ay/, "eɪ"],
  [/^ui/, "uː"],
  [/^ue/, "uː"],
  [/^ie$/, "aɪ"],
  [/^ie/, "iː"],
  [/^ow$/, "oʊ"],
  [/^ow/, "aʊ"],
  // magic e: vowel + single consonant + final e
  [/^a[bcdfgklmnpstvz]e$/, "eɪ"],
  [/^e[bcdfgklmnpstvz]e$/, "iː"],
  [/^i[bcdfgklmnpstvz]e$/, "aɪ"],
  [/^o[bcdfgklmnpstvz]e$/, "oʊ"],
  [/^u[bcdfgklmnpstvz]e$/, "uː"],
  [/^y[bcdfgklmnpstvz]e$/, "aɪ"],
  // single vowels
  [/^a(?=l[bcdfgkpt])/, "ɔː"],
  [/^a(?=ng)/, "eɪ"],
  [/^a/, "æ"],
  [/^e/, "ɛ"],
  [/^i/, "ɪ"],
  [/^o(?=ld)/, "oʊ"],
  [/^o(?=ng|nk)/, "ɔː"],
  [/^o$/, "oʊ"],
  [/^o/, "ɑː"],
  [/^u/, "ʌ"],
  // consonants
  [/^c(?=[eiy])/, "s"],
  [/^c/, "k"],
  [/^g(?=[eiy])/, "dʒ"],
  [/^g/, "ɡ"],
  [/^x/, "ks"],
  [/^j/, "dʒ"],
  [/^r/, "ɹ"],
  [/^y(?=[aeiou])/, "j"],
  [/^y/, "ɪ"],
  [/^s(?=[aeiouy])/, "z"],
  [/^./, null], // identity for b d f h k l m n p s t v w z
];

// Split an IPA fragment into tokens, grouping diphthongs into one nucleus.
function tokenize(ipa) {
  const toks = [];
  for (let i = 0; i < ipa.length; ) {
    const two = ipa.slice(i, i + 2);
    if (DIPHTHONGS.includes(two)) {
      toks.push({ ipa: two, nuc: true });
      i += 2;
      continue;
    }
    const ch = ipa[i];
    toks.push({ ipa: ch, nuc: VOWEL_SOUNDS.includes(ch) });
    i++;
  }
  return toks;
}

// Letter scan -> tokens (each {ipa, nuc}).
function scanLetters(w) {
  const toks = [];
  let i = 0;
  while (i < w.length) {
    // silent final e (after a consonant letter); magic-e patterns are consumed earlier
    if (i === w.length - 1 && w[i] === "e" && w.length > 2 && !VOWEL_CHARS.includes(w[i - 1])) {
      i++;
      continue;
    }
    const rest = w.slice(i);
    let matched = false;
    for (const [re, out] of RULES) {
      const m = rest.match(re);
      if (!m) continue;
      let emit = out;
      if (out === "$1") emit = m[1];
      if (out === null) emit = rest[0];
      // magic-e rules consume vowel+consonant+e and still emit the consonant
      if (/^[aeiouy][bcdfgklmnpstvz]e$/.test(m[0])) {
        toks.push(...tokenize(emit));
        toks.push({ ipa: rest[1] === "c" ? (VOWEL_CHARS.includes(rest[1]) ? "k" : "k") : rest[1], nuc: false });
        i += m[0].length;
      } else {
        if (emit) toks.push(...tokenize(emit));
        i += m[0].length;
      }
      matched = true;
      break;
    }
    if (!matched) i++;
  }
  return toks;
}

// Pick which nucleus carries primary stress. mode: "auto" | "last" | "first" | "second"
function stressIndex(w, nuclei, mode) {
  if (nuclei.length <= 1) return 0;
  if (mode === "last") return nuclei.length - 1;
  if (mode === "first") return 0;
  if (mode === "second") return 1;
  // auto
  const lower = w.toLowerCase();
  const isPrefixed = STRESS_PREFIXES.some((p) => lower.startsWith(p) && lower.length > p.length + 2);
  if (nuclei.length === 2) return isPrefixed ? 1 : 0;
  // 3+ syllables: default antepenult (first), prefixes pull stress one syllable right
  return isPrefixed ? Math.min(1, nuclei.length - 1) : 0;
}

function render(toks, stressIdx) {
  let out = "", nucSeen = 0;
  for (const t of toks) {
    if (t.nuc) {
      if (nucSeen === stressIdx) out += "ˈ";
      nucSeen++;
    }
    out += t.ipa;
  }
  return out;
}

function scanWord(w, mode) {
  const toks = scanLetters(w);
  const nuclei = toks.filter((t) => t.nuc);
  if (!nuclei.length) return toks.map((t) => t.ipa).join("");
  return render(toks, stressIndex(w, nuclei, mode));
}

// Suffix table, longest first. `stress` tells the base where its primary stress goes;
// `ipa` is appended after the base; `join` optionally replaces the base's last consonant.
const SUFFIXES = [
  { suf: "ation", ipa: "ˈeɪʃən", stress: "first", nuc: true },
  { suf: "ition", ipa: "ˈɪʃən", stress: "first", nuc: true },
  { suf: "tion", ipa: "ʃən", stress: "last", nuc: true },
  { suf: "sion", ipa: "ʃən", stress: "last", nuc: true },
  { suf: "ical", ipa: "ɪkəl", stress: "last", nuc: true },
  { suf: "ness", ipa: "nəs", stress: "auto", nuc: true },
  { suf: "ment", ipa: "mənt", stress: "auto", nuc: true },
  { suf: "able", ipa: "əbəl", stress: "auto", nuc: true },
  { suf: "ible", ipa: "əbəl", stress: "auto", nuc: true },
  { suf: "less", ipa: "ləs", stress: "auto", nuc: true },
  { suf: "ful", ipa: "fəl", stress: "auto", nuc: true },
  { suf: "ity", ipa: "əti", stress: "last", nuc: true },
  { suf: "ify", ipa: "ɪfaɪ", stress: "auto", nuc: true },
  { suf: "ive", ipa: "ɪv", stress: "auto", nuc: true },
  { suf: "ize", ipa: "aɪz", stress: "auto", nuc: true },
  { suf: "ise", ipa: "aɪz", stress: "auto", nuc: true },
  { suf: "ous", ipa: "əs", stress: "auto", nuc: true },
  { suf: "ing", ipa: "ɪŋ", stress: "auto", nuc: true },
  { suf: "est", ipa: "ɪst", stress: "auto", nuc: true },
  { suf: "ist", ipa: "ɪst", stress: "auto", nuc: true },
  { suf: "ic", ipa: "ɪk", stress: "last", nuc: true },
  { suf: "al", ipa: "əl", stress: "auto", nuc: true },
  { suf: "ly", ipa: "li", stress: "auto", nuc: true },
  { suf: "er", ipa: "ɚ", stress: "auto", nuc: true },
  { suf: "ed", ipa: null, stress: "auto", nuc: false },
  { suf: "es", ipa: null, stress: "auto", nuc: true },
  { suf: "le", ipa: "əl", stress: "auto", nuc: true },
  { suf: "y", ipa: "i", stress: "auto", nuc: true },
  { suf: "s", ipa: null, stress: "auto", nuc: false },
];

const VOICELESS_END = /[ptkfθsʃ]$/;
const SIBILANT_END = /(s|z|ʃ|ʒ|tʃ|dʒ)$/;

function baseIpa(base, stress) {
  if (LEXICON[base]) return LEXICON[base];
  const withE = base + "e";
  if (LEXICON[withE]) return LEXICON[withE];
  return scanWord(base, stress);
}

function wordToIpa(raw) {
  const clean = String(raw).toLowerCase().replace(/[^a-z0-9']/g, "");
  if (!clean) return "";
  if (LEXICON[clean]) return LEXICON[clean];
  if (/^[0-9]+$/.test(clean)) return numberToIpa(clean);
  if (/[0-9]/.test(clean)) {
    // mixed alphanumerics: spell the digits, then the letters
    return clean
      .split("")
      .map((ch) => (/[0-9]/.test(ch) ? wordToIpa(DIGIT_WORDS[+ch]) : wordToIpa(ch)))
      .filter(Boolean)
      .join(" ");
  }
  const bare = clean.replace(/'/g, "");
  if (!bare) return "";
  if (LEXICON[bare]) return LEXICON[bare];
  if (bare.length === 1) return LETTER_WORDS[bare] || scanWord(bare, "auto");
  if (bare.length === 2 && !/[aeiouy]/.test(bare)) {
    // acronym-like consonant cluster (e.g. "mr", "dr"): speak the letters
    return bare.split("").map((ch) => LETTER_WORDS[ch] || "").filter(Boolean).join(" ");
  }
  // word-initial x is /z/ (xylophone, xenon)
  const scanned = bare.startsWith("x") ? "z" + bare.slice(1) : bare;

  // suffix pass
  for (const s of SUFFIXES) {
    if (!bare.endsWith(s.suf) || bare.length - s.suf.length < 2) continue;
    const base = bare.slice(0, -s.suf.length);
    if (!/[aeiouy]/.test(base)) continue;
    // don't strip a suffix off a stem that would lose its only vowel sound
    let stem = baseIpa(base, s.stress);
    if (!stem) continue;
    let tail = s.ipa;
    if (s.suf === "ed") {
      tail = /[td]$/.test(stem) ? "ɪd" : VOICELESS_END.test(stem) ? "t" : "d";
    } else if (s.suf === "es") {
      tail = SIBILANT_END.test(stem) ? "ɪz" : VOICELESS_END.test(stem) ? "s" : "z";
    } else if (s.suf === "s") {
      // plural / 3rd person: voiced after vowels and voiced consonants
      tail = SIBILANT_END.test(stem) ? "ɪz" : VOICELESS_END.test(stem) ? "s" : "z";
    } else if (s.suf === "y" && /[aeiou]/.test(base[base.length - 1])) {
      // vowel + y ("play"): the y is a glide, not a syllable
      tail = "";
    } else if (s.suf === "sion" && /[aeiou]/.test(base[base.length - 1])) {
      tail = "ʒən";
    } else if (s.suf === "al" && /ic$/.test(base)) {
      // -ical
      continue;
    }
    return stem + tail;
  }

  return scanWord(scanned, "auto");
}

// ------------------------------------------------------------------------------------ text

const SENTENCE_PUNCT = { ".": ".", "!": "!", "?": "?", ",": ",", ":": ":", ";": ";" };

/** Plain English text -> stressed en-us IPA string (words joined by single spaces). */
export function englishToIpa(text) {
  const out = [];
  const tokens = String(text).toLowerCase().match(/[a-z0-9']+|[.,!?;:]/g) || [];
  for (const tk of tokens) {
    if (SENTENCE_PUNCT[tk]) {
      out.push(tk);
      continue;
    }
    const ipa = wordToIpa(tk);
    if (ipa) out.push(ipa);
  }
  // collapse punctuation spacing: IPA string uses spaces as phoneme separators
  return out.join(" ").replace(/\s+([.,!?;:])/g, " $1").trim();
}

/** One word -> IPA (lexicon first, rules second). */
export { wordToIpa };

/** Number of words covered by the embedded CMUdict lexicon. */
export const LEXICON_SIZE = Object.keys(LEXICON).length;

/** Back-compat aliases for the s0-voice 0.1 API. */
export const LEX = LEXICON;

/** Alias of englishToIpa() kept for the 0.1 surface. */
export function ipaForText(text) {
  return englishToIpa(text);
}

/** The raw word -> IPA lexicon (2,290 entries). */
export { LEXICON };
