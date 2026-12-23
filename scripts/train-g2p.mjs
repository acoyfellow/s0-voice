#!/usr/bin/env node
// Distill CMUdict into a compact offline letter-to-sound model for s0-voice.
//   node scripts/train-g2p.mjs --cmu cmudict.dict --freq google-10000-english.txt [--write]
//
// 1. align every spelling with its phones (EM over letter -> 0..2 phone chunks)
// 2. grow one binary decision tree per letter (questions: "is the letter at offset k == c?",
//    "what stress / phone has already been said?")
// 3. score the tree on a held-out 10% of CMUdict it never saw (this is the published number)
// 4. for the most frequent words, store only the entries the tree gets wrong
//
// Output (--write): src/domain/g2p_model.js (tree + exceptions) and proof/g2p-train.json (receipt).
// Data: CMUdict (BSD-2-Clause, Carnegie Mellon University). Dev-time only; nothing here ships to the page.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { lettersToPhones, phonesToIpa, FEATURE_OFFSETS } from "../src/domain/lts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const cmuPath = arg("--cmu", "/tmp/cmu.dict");
const freqPath = arg("--freq", "/tmp/g10k");
const MIN_LEAF = Number(arg("--leaf", 5));
const MIN_GAIN = Number(arg("--gain", 9));
const WRITE = process.argv.includes("--write");

const cmuText = fs.readFileSync(cmuPath, "utf8");
const freq = fs.readFileSync(freqPath, "utf8").split(/\s+/).filter((w) => /^[a-z]+$/.test(w));

// --------------------------------------------------------------------------------- dictionary
const dict = new Map();
for (const line of cmuText.split("\n")) {
  const [w, ...p] = line.split("#")[0].trim().split(/\s+/);
  if (!w || !/^[a-z']+$/.test(w) || !p.length || dict.has(w)) continue;
  dict.set(w, p);
}
// words with an apostrophe are kept for the exception list, not for training
const words = [...dict.keys()].filter((w) => /^[a-z]{2,}$/.test(w));
const heldOut = (w) => crypto.createHash("sha1").update(w).digest()[0] < 26; // ~10%, stable

// --------------------------------------------------------------------------------- alignment (EM)
// each letter emits 0, 1 or 2 phones. Stress digits are ignored while aligning.
const bare = (p) => p.replace(/\d/, "");
let prob = new Map();
const VOW = /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)$/;
const prior = (l, chunk) => {
  if (chunk === "") return 0.05;
  const parts = chunk.split(" ");
  const v = VOW.test(parts[0]) || VOW.test(parts[1] || "");
  const lv = "aeiouy".includes(l);
  return (parts.length === 2 ? 0.002 : 0.1) * (v === lv ? 1 : 0.05);
};
const P = (l, c) => prob.size ? (prob.get(l + "|" + c) ?? 1e-7) : prior(l, c);
function viterbi(w, ph) {
  const n = w.length, m = ph.length;
  const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(-Infinity));
  const B = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
  S[0][0] = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) {
    if (S[i][j] === -Infinity) continue;
    for (let k = 0; k <= 2 && j + k <= m; k++) {
      const c = k === 0 ? "" : k === 1 ? bare(ph[j]) : bare(ph[j]) + " " + bare(ph[j + 1]);
      const s = S[i][j] + Math.log(P(w[i], c));
      if (s > S[i + 1][j + k]) { S[i + 1][j + k] = s; B[i + 1][j + k] = k; }
    }
  }
  if (S[n][m] === -Infinity) return null;
  const out = new Array(n);
  for (let i = n, j = m; i > 0; i--) { const k = B[i][j]; out[i - 1] = ph.slice(j - k, j); j -= k; }
  return out;
}
const train = words.filter((w) => !heldOut(w));
const test = words.filter(heldOut);
for (let it = 0; it < 6; it++) {
  const cnt = new Map(), tot = new Map();
  for (const w of train) {
    const a = viterbi(w, dict.get(w)); if (!a) continue;
    a.forEach((c, i) => {
      const k = w[i] + "|" + c.map(bare).join(" ");
      cnt.set(k, (cnt.get(k) || 0) + 1); tot.set(w[i], (tot.get(w[i]) || 0) + 1);
    });
  }
  prob = new Map([...cnt].map(([k, v]) => [k, v / tot.get(k[0])]));
}

// --------------------------------------------------------------------------------- training rows
const outs = [""]; const outId = new Map([["", 0]]);
const oid = (s) => { if (!outId.has(s)) { outId.set(s, outs.length); outs.push(s); } return outId.get(s); };
const NF = FEATURE_OFFSETS.length + 2;
function rowsFor(list) {
  const by = Array.from({ length: 26 }, () => []);
  for (const w of list) {
    const a = viterbi(w, dict.get(w)); if (!a) continue;
    let stress = 0, prev = 0;
    for (let i = 0; i < w.length; i++) {
      const f = new Uint8Array(NF + 2);
      FEATURE_OFFSETS.forEach((o, k) => { const c = w.charCodeAt(i + o); f[k] = c >= 97 ? c - 96 : 0; });
      f[NF - 2] = stress; f[NF - 1] = prev;
      const o = oid(a[i].join(" "));
      f[NF] = o & 255; f[NF + 1] = o >> 8;
      by[w.charCodeAt(i) - 97].push(f);
      if (a[i].some((p) => p.endsWith("1"))) stress = 1;
      prev = a[i].length ? (a[i].some((p) => /\d/.test(p)) ? 1 : 2) : prev === 0 ? 0 : 3;
    }
  }
  return by;
}

// --------------------------------------------------------------------------------- decision trees
const xlogx = (n) => (n > 0 ? n * Math.log2(n) : 0);
function grow(rows) {
  const count = new Map();
  for (const r of rows) { const o = r[NF] | (r[NF + 1] << 8); count.set(o, (count.get(o) || 0) + 1); }
  let best = 0, bn = -1;
  for (const [o, n] of count) if (n > bn) { bn = n; best = o; }
  const leaf = { out: best };
  if (bn === rows.length || rows.length < MIN_LEAF * 2) return leaf;
  const K = [...count.keys()], idx = new Map(K.map((k, i) => [k, i])), nk = K.length;
  const parent = xlogx(rows.length) - K.reduce((s, k) => s + xlogx(count.get(k)), 0);
  let g = 0, q = null;
  for (let f = 0; f < NF; f++) {
    const h = new Int32Array(27 * nk), t = new Int32Array(27);
    for (const r of rows) { h[r[f] * nk + idx.get(r[NF] | (r[NF + 1] << 8))]++; t[r[f]]++; }
    for (let v = 0; v < 27; v++) {
      const a = t[v], b = rows.length - a;
      if (a < MIN_LEAF || b < MIN_LEAF) continue;
      let ha = xlogx(a), hb = xlogx(b);
      for (let k = 0; k < nk; k++) { const c = h[v * nk + k]; ha -= xlogx(c); hb -= xlogx(count.get(K[k]) - c); }
      const gain = parent - ha - hb;
      if (gain > g) { g = gain; q = [f, v]; }
    }
  }
  if (!q || g < MIN_GAIN) return leaf;
  const y = [], n = [];
  for (const r of rows) (r[q[0]] === q[1] ? y : n).push(r);
  const Y = grow(y), N = grow(n);
  if (Y.out !== undefined && Y.out === N.out) return leaf;
  return { q, y: Y, n: N };
}

// serialized as 3-byte nodes, pre-order, "yes" branch follows immediately:
//   split: [feature, value, skipHi] [skipLo...] -> see encode(). Leaves: [0xC0 | outHi, outLo]
function encode(tree, bytes) {
  if (tree.out !== undefined) { bytes.push(0xc0 | (tree.out >> 8), tree.out & 255); return; }
  const yes = []; encode(tree.y, yes);
  const long = yes.length > 255;
  // feature 0..15 (bits 0-3), long flag bit 5, then value, then the size of the yes-branch
  bytes.push(tree.q[0] | (long ? 0x20 : 0), tree.q[1]);
  if (long) bytes.push(yes.length & 255, (yes.length >> 8) & 255, yes.length >> 16); else bytes.push(yes.length);
  for (const b of yes) bytes.push(b);
  encode(tree.n, bytes);
}
function build(list) {
  const trees = rowsFor(list).map((r) => grow(r));
  const bytes = [], offsets = [];
  for (const t of trees) { offsets.push(bytes.length); encode(t, bytes); }
  return { bytes: Uint8Array.from(bytes), offsets, outs };
}

// --------------------------------------------------------------------------------- scoring
function score(model, list) {
  let exact = 0, noStress = 0, edits = 0, phones = 0;
  for (const w of list) {
    const ref = dict.get(w), hyp = lettersToPhones(w, model);
    const a = phonesToIpa(ref), b = phonesToIpa(hyp);
    if (a === b) exact++;
    if (a.replace(/[ˈˌ]/g, "") === b.replace(/[ˈˌ]/g, "")) noStress++;
    const r = ref.map(bare), h = hyp.map(bare);
    let d = Array.from({ length: h.length + 1 }, (_, i) => i);
    for (let i = 1; i <= r.length; i++) {
      const e = [i];
      for (let j = 1; j <= h.length; j++) e[j] = Math.min(e[j - 1] + 1, d[j] + 1, d[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
      d = e;
    }
    edits += d[h.length]; phones += r.length;
  }
  const pct = (x, n) => +(100 * x / n).toFixed(2);
  return { words: list.length, wordExactPct: pct(exact, list.length), wordIgnoringStressPct: pct(noStress, list.length), phoneErrorPct: pct(edits, phones) };
}

const t0 = Date.now();
const model = build(train);
const held = score(model, test);
console.log(`tree ${model.bytes.length} B, ${outs.length} outputs, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log("held-out CMUdict:", held);

// ship the tree trained on `train` only, so the held-out number describes the shipped artifact exactly.
const { LEXICON: OLD } = await import("../src/domain/lexicon.js");
// words that matter more than their web frequency: safety, medicine, home, school, stories
const VITAL = `ambulance allergic allergy asthma inhaler insulin diabetic seizure stroke choking bleeding unconscious breathe breathing dizzy
fever nausea vomit bandage tourniquet antibiotic aspirin ibuprofen acetaminophen penicillin epinephrine prescription tablet tablets dosage overdose
pharmacy pharmacist paramedic nurse surgeon wheelchair hearing blind braille evacuate evacuation earthquake flood tornado hurricane wildfire smoke
flashlight shelter rescue danger poison toxic sunset sunrise soap sandwich sailor sister dinosaur elephant giraffe rabbit butterfly dragon castle
princess ocean whale dolphin penguin monkey turtle squirrel owl honey bakery breakfast supper grandma grandpa grandmother grandfather whisper
giggle gentle brave kindness courage curious wonder forest meadow lantern lullaby bedtime goodnight zephyr wagon lace grace sage rage hugged
milligram milligrams milliliter milliliters celsius fahrenheit kilometer kilometers missus versus centimeter centimeters microgram micrograms
kilogram kilograms ounce ounces liter liters millimeters megabyte megabytes kilobyte kilobytes gigabyte gigabytes hertz watts volts
first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth
eighteenth nineteenth twentieth thirtieth photograph photography`.split(/\s+/);
const want = new Set([...freq, ...VITAL, ...Object.keys(OLD)]);
const exceptions = {};
let covered = 0;
for (const w of want) {
  const ref = dict.get(w);
  if (OLD[w]) continue; // hand-checked lexicon wins at runtime
  if (!ref) continue;
  covered++;
  if (phonesToIpa(ref) !== phonesToIpa(lettersToPhones(w, model))) exceptions[w] = ref;
}
for (const [w, ref] of dict) if (w.includes("'") && /^[a-z]+'(t|re|ve|ll|d|m)$/.test(w) && !OLD[w]) exceptions[w] = ref;
const phoneSet = [...new Set([...dict.values()].flat())].sort();
const sym = (i) => String.fromCharCode(48 + i + (48 + i >= 92 ? 1 : 0)); // skip backslash
const packed = Object.keys(exceptions).sort().map((w) => w + " " + exceptions[w].map((p) => sym(phoneSet.indexOf(p))).join("")).join("\n");
console.log(`exceptions ${Object.keys(exceptions).length} of ${covered} frequent words, ${packed.length} B`);

if (WRITE) {
  const src = `// GENERATED by scripts/train-g2p.mjs — do not edit. Distilled from CMUdict (BSD-2-Clause, Carnegie Mellon University).
export const LTS_OUTS = ${JSON.stringify(outs)};
export const LTS_OFFSETS = ${JSON.stringify(model.offsets)};
export const LTS_TREE_B64 = ${JSON.stringify(Buffer.from(model.bytes).toString("base64"))};
export const PHONES = ${JSON.stringify(phoneSet)};
/** "word phones" per line; one character per phone (index into PHONES, from "0", skipping backslash). */
export const EXCEPTIONS = ${JSON.stringify(packed)};
`;
  fs.writeFileSync(path.join(root, "src/domain/g2p_model.js"), src);
  const receipt = {
    schema: "s0-voice.g2p-train.v1",
    source: "CMUdict", sourceSha256: crypto.createHash("sha256").update(cmuText).digest("hex"),
    split: "sha1(word)[0] < 26 held out (~10%); the shipped tree never saw these words",
    trainWords: train.length, heldOut: held, treeBytes: model.bytes.length,
    exceptions: Object.keys(exceptions).length, moduleBytes: Buffer.byteLength(src)
  };
  fs.writeFileSync(path.join(root, "proof/g2p-train.json"), JSON.stringify(receipt, null, 2) + "\n");
  console.log("wrote src/domain/g2p_model.js", Buffer.byteLength(src), "B");
}
