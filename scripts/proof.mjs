#!/usr/bin/env node
// proof/gate.sh measurement step: cartridge integrity, unpadded ids, real synthesis, first-chunk latency.
// Writes proof/last-gate.json. Exits non-zero if any hard claim fails.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  parseBlob,
  storedNumbers,
  synthesizeIds,
  streamIds,
  verifyCartridge,
  idsFromPhonemeConfig,
  textToIds,
  LEXICON_SIZE,
  checkIds,
  hasPadIds,
  EN_HFC_26K,
  SAMPLE_RATE
} from "../src/domain/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...p) => path.join(root, ...p);
const fails = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) fails.push(name);
};

const CART = "src/cartridges/en-hfc-26k";
const meta = JSON.parse(fs.readFileSync(P(`${CART}/meta.json`), "utf8"));
const cfg = JSON.parse(fs.readFileSync(P(`${CART}/${meta.phoneme_config}`), "utf8"));
const bytes = new Uint8Array(fs.readFileSync(P(`${CART}/${meta.model}`)));

// 1. cartridge integrity -------------------------------------------------------------------------
const sha = crypto.createHash("sha256").update(bytes).digest("hex");
check("cartridge size is 53,254 B", bytes.length === 53254 && meta.model_bytes === 53254, `${bytes.length} B`);
check("cartridge SHA-256 matches meta.json", sha === meta.model_sha256 && sha === EN_HFC_26K.modelSha256, sha);
const v = await verifyCartridge({ id: EN_HFC_26K.id, bytes });
check("verifyCartridge() accepts the bundled cartridge", v.ok && v.storedNumbers === 26515, `storedNumbers=${v.storedNumbers}`);

const tampered = bytes.slice();
tampered[20000] ^= 0xff;
const bad = await verifyCartridge({ id: EN_HFC_26K.id, bytes: tampered });
check("verifyCartridge() rejects a single flipped byte", bad.ok === false, bad.errors[0] || "");

// 2. offline English G2P + unpadded phoneme ids ---------------------------------------------------
const SENTENCE = "Build passed. Approval needed. Two alerts fired.";
check("offline G2P lexicon covers >= 2,000 English words", LEXICON_SIZE >= 2000, `${LEXICON_SIZE} words`);
const { ipa: IPA, ids } = textToIds(SENTENCE, cfg);
check("textToIds() maps arbitrary English to cartridge phonemes", ids.length > 10 && IPA.length > 10, `${ids.length} ids · ${IPA}`);
for (const ch of IPA) {
  if (!cfg.phoneme_id_map[ch]) { check(`G2P phoneme ${JSON.stringify(ch)} is in the cartridge map`, false, IPA); break; }
}
check("ids contain no PAD (0) token", !hasPadIds(ids), `ids=[${ids.join(",")}]`);
check("ids are BOS..EOS", ids[0] === 1 && ids[ids.length - 1] === 2 && checkIds(ids).ok, `${ids.length} ids`);

// a padded variant (what Piper would emit) must produce different audio — proves we are not padding
const padded = [];
for (const id of ids) { padded.push(id); padded.push(0); }
padded.pop();

// 3. real synthesis -------------------------------------------------------------------------------
const w = parseBlob(bytes);
check("parseBlob() reads 26,515 stored numbers", storedNumbers(w) === 26515, `vocab=${w.vocab} params=${w.n_weights}`);
const pcm = synthesizeIds(w, ids);
let peak = 0;
for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
const durSec = pcm.length / SAMPLE_RATE;
check("synthesizeIds() returns real audio (>1 s, non-silent)", pcm.length > 24000 && peak > 0.05, `${pcm.length} samples = ${durSec.toFixed(3)} s, peak ${peak.toFixed(4)}`);
check("unpadded synthesis is not the padded length", pcm.length !== synthesizeIds(w, padded).length, `padded would be ${synthesizeIds(w, padded).length} samples`);

// 4. stream_ids first-chunk latency ---------------------------------------------------------------
for (let i = 0; i < 3; i++) for (const _c of streamIds(w, ids)) { /* JIT warmup */ }
const runs = [];
let firstChunkSamples = 0;
let streamedTotal = 0;
for (let i = 0; i < 7; i++) {
  const t0 = performance.now();
  const it = streamIds(w, ids, { firstChunkFrames: 4, chunkFrames: 128 });
  const first = it.next();
  runs.push(performance.now() - t0);
  firstChunkSamples = first.value.length;
  let n = first.value.length;
  for (let r = it.next(); !r.done; r = it.next()) n += r.value.length;
  streamedTotal = n;
}
runs.sort((a, b) => a - b);
const median = runs[Math.floor(runs.length / 2)];
check("first chunk is 4 frames (768 samples)", firstChunkSamples === 768, `${firstChunkSamples} samples`);
check("stream_ids first-chunk latency < 50 ms (median of 7, warm)", median < 50, `median ${median.toFixed(2)} ms (min ${runs[0].toFixed(2)}, max ${runs[6].toFixed(2)})`);
check("streamed chunks concatenate to synthesizeIds()", streamedTotal === pcm.length, `${streamedTotal} vs ${pcm.length} samples`);

// cold first-chunk (first call in a fresh process is not measurable here — this process is warm)
const receipt = {
  schema: "s0-voice.gate.v1",
  generatedAt: new Date().toISOString(),
  node: process.version,
  cartridge: { id: EN_HFC_26K.id, model: meta.model, modelBytes: bytes.length, modelSha256: sha, storedNumbers: storedNumbers(w) },
  g2p: { lexiconWords: LEXICON_SIZE, sentence: SENTENCE },
  synthesis: { ipa: IPA, ids, idCount: ids.length, padFree: !hasPadIds(ids), samples: pcm.length, durationSec: +durSec.toFixed(3), peak: +peak.toFixed(4), sampleRate: SAMPLE_RATE },
  firstChunk: { frames: 4, samples: firstChunkSamples, msMedianWarm: +median.toFixed(2), msMinWarm: +runs[0].toFixed(2), msMaxWarm: +runs[6].toFixed(2), runs: runs.map((r) => +r.toFixed(2)) },
  costUsd: 0,
  gpu: false,
  passed: fails.length === 0,
  failedChecks: fails
};
fs.writeFileSync(P("proof/last-gate.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(`\nfirst-chunk latency: ${median.toFixed(2)} ms (median of 7, warm) · ${pcm.length} samples · $0 · no GPU`);
if (fails.length) { console.error(`\n${fails.length} measurement check(s) failed: ${fails.join(", ")}`); process.exit(1); }
