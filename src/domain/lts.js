// lts.js — letter-to-sound for words that are not in any dictionary. Pure ES module, zero imports.
//
// A decision tree per letter (trained once on CMUdict by scripts/train-g2p.mjs) looks at up to four
// letters on each side plus what has been said so far, and emits 0-2 ARPAbet phones.
// phonesToIpa() then writes those phones in the espeak en-us IPA the cartridge was trained on.

/** Letter offsets the tree may ask about. Two extra features follow: stress-already-said, previous output kind. */
export const FEATURE_OFFSETS = [1, -1, 2, -2, 3, -3, 4, -4];

const STRESS_F = FEATURE_OFFSETS.length, PREV_F = STRESS_F + 1;

/** One lowercase a-z word -> ARPAbet phones with stress digits, exactly one primary stress. */
export function lettersToPhones(word, model) {
  const { bytes, offsets, outs } = model;
  const phones = [];
  let stress = 0, prev = 0;
  for (let i = 0; i < word.length; i++) {
    const letter = word.charCodeAt(i) - 97;
    if (letter < 0 || letter > 25) continue;
    let p = offsets[letter];
    while ((bytes[p] & 0xc0) !== 0xc0) {
      const f = bytes[p] & 0x0f, long = bytes[p] & 0x20, value = bytes[p + 1];
      const size = long ? bytes[p + 2] | (bytes[p + 3] << 8) | (bytes[p + 4] << 16) : bytes[p + 2];
      const body = p + (long ? 5 : 3);
      let have;
      if (f === STRESS_F) have = stress;
      else if (f === PREV_F) have = prev;
      else { const c = word.charCodeAt(i + FEATURE_OFFSETS[f]); have = c >= 97 ? c - 96 : 0; }
      p = have === value ? body : body + size;
    }
    const out = outs[((bytes[p] & 0x3f) << 8) | bytes[p + 1]];
    if (out) {
      let vowel = false;
      for (const ph of out.split(" ")) {
        phones.push(ph);
        if (/\d$/.test(ph)) vowel = true;
        if (ph.endsWith("1")) stress = 1;
      }
      prev = vowel ? 1 : 2;
    } else if (prev !== 0) prev = 3;
  }
  return repairStress(phones);
}

/** Guarantee exactly one primary stress (first full vowel if the tree chose none, first one if it chose two). */
function repairStress(phones) {
  let seen = false;
  for (let i = 0; i < phones.length; i++) {
    if (!phones[i].endsWith("1")) continue;
    if (seen) phones[i] = phones[i].slice(0, -1) + "2";
    seen = true;
  }
  if (!seen) {
    let at = phones.findIndex((p) => p.endsWith("2"));
    if (at < 0) at = phones.findIndex((p) => /\d$/.test(p) && !/^(AH|ER|IH)0/.test(p));
    if (at < 0) at = phones.findIndex((p) => /\d$/.test(p));
    if (at >= 0) phones[at] = phones[at].slice(0, -1) + "1";
  }
  return phones;
}

const IPA = {
  AA: "ɑː", AE: "æ", AH: "ʌ", AO: "ɔː", AW: "aʊ", AY: "aɪ", EH: "ɛ", ER: "ɜː", EY: "eɪ", IH: "ɪ", IY: "iː",
  OW: "oʊ", OY: "ɔɪ", UH: "ʊ", UW: "uː", B: "b", CH: "tʃ", D: "d", DH: "ð", F: "f", G: "ɡ", HH: "h", JH: "dʒ",
  K: "k", L: "l", M: "m", N: "n", NG: "ŋ", P: "p", R: "ɹ", S: "s", SH: "ʃ", T: "t", TH: "θ", V: "v", W: "w",
  Y: "j", Z: "z", ZH: "ʒ"
};
const isVowel = (p) => !!p && /\d$/.test(p);

/** ARPAbet phones -> stressed espeak en-us IPA, stress mark directly before the vowel. */
export function phonesToIpa(phones) {
  let out = "";
  for (let i = 0; i < phones.length; i++) {
    const p = phones[i], next = phones[i + 1], prev = phones[i - 1];
    const base = p.replace(/\d$/, ""), stress = isVowel(p) ? p[p.length - 1] : "";
    if (stress === "1") out += "ˈ";
    else if (stress === "2") out += "ˌ";
    if (base === "T" && isVowel(next) && next.endsWith("0") && isVowel(prev) && !prev.endsWith("0")) {
      out += "ɾ"; // American flap after a stressed vowel: water, city, better
    } else if (p === "AH0") out += "ə";
    else if (p === "ER0") out += "ɚ";
    else if (p === "IY0" || (p === "IY2" && !next)) out = out.replace(/ˌ$/, "") + "i";
    else if (base === "UW" && stress === "0") out += "u";
    else out += IPA[base] || "";
  }
  return out;
}
