import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  parseBlob,
  storedNumbers,
  synthesizeIds,
  streamIds,
  verifyCartridge,
  idsFromIpa,
  idsFromPhonemeConfig,
  checkIds,
  hasPadIds,
  EN_HFC_26K,
  listCartridges,
  getCartridge,
  registerCartridge,
  resetRegistry,
  planVoice,
  estimateS2CostUsd,
  offlineTiers,
  TIERS,
  englishToIpa,
  SAMPLE_RATE
} from "../src/domain/index.js";
import worker from "../src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...p) => path.join(root, ...p);
const CART = "src/cartridges/en-hfc-26k";
const meta = JSON.parse(fs.readFileSync(P(`${CART}/meta.json`), "utf8"));
const cfg = JSON.parse(fs.readFileSync(P(`${CART}/piper-phoneme-config.json`), "utf8"));
const bytes = new Uint8Array(fs.readFileSync(P(`${CART}/tiny_f16.bin`)));
const IPA = "həlˈoʊ wˈɜːld";
const IDS = idsFromPhonemeConfig(IPA, cfg);

const BASE = "https://s0-voice.customer0.dev";
const mcp = async (method, params, id = 1) => {
  const res = await worker.fetch(new Request(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
  }));
  return { status: res.status, body: await res.json() };
};

test("cartridge: exact 53,254 B and SHA-256 66976709…7b4e", () => {
  assert.equal(bytes.length, 53254);
  const sha = crypto.createHash("sha256").update(bytes).digest("hex");
  assert.equal(sha, "66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e");
  assert.equal(sha, meta.model_sha256);
  assert.equal(sha, EN_HFC_26K.modelSha256);
});

test("verifyCartridge accepts the real cartridge and rejects tampering", async () => {
  const ok = await verifyCartridge({ id: "en-hfc-26k", bytes });
  assert.equal(ok.ok, true);
  assert.equal(ok.modelBytes, 53254);
  assert.equal(ok.storedNumbers, 26515);
  assert.deepEqual(ok.errors, []);

  const tampered = bytes.slice();
  tampered[12345] ^= 0x01;
  const bad = await verifyCartridge({ id: "en-hfc-26k", bytes: tampered });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes("sha256")));

  const truncated = bytes.slice(0, 53253);
  const short = await verifyCartridge({ id: "en-hfc-26k", bytes: truncated });
  assert.equal(short.ok, false);
  assert.ok(short.errors.some((e) => e.includes("byte length")));

  const missing = await verifyCartridge({ id: "en-hfc-26k" });
  assert.equal(missing.ok, false);
});

test("parseBlob reads 26,515 stored numbers and 166 vocab", () => {
  const w = parseBlob(bytes);
  assert.equal(storedNumbers(w), 26515);
  assert.equal(w.vocab, 166);
  assert.equal(w.n_weights, 26435);
});

test("phoneme ids are unpadded BOS..EOS with zero PAD tokens", () => {
  assert.ok(IDS.length > 3);
  assert.equal(hasPadIds(IDS), false);
  assert.equal(IDS[0], 1);
  assert.equal(IDS[IDS.length - 1], 2);
  assert.deepEqual(checkIds(IDS), { ok: true, errors: [] });
  // idsFromIpa drops PAD ids even if a map hands them over
  const sneaky = { a: [0, 7], b: 0, c: [8] };
  const ids = idsFromIpa("abc", sneaky);
  assert.deepEqual(ids, [1, 7, 8, 2]);
  assert.equal(hasPadIds(ids), false);
  // a padded array is rejected by checkIds
  const padded = [1, 0, 7, 0, 2];
  assert.equal(checkIds(padded).ok, false);
  assert.ok(checkIds(padded).errors.some((e) => e.includes("PAD")));
});

test("real unpadded synthesis produces natural-pacing audio (not the padded length)", () => {
  const w = parseBlob(bytes);
  const pcm = synthesizeIds(w, IDS);
  assert.equal(pcm.length, 26880, "expected 1.120 s at 24 kHz for 'hello world'");
  assert.equal(SAMPLE_RATE, 24000);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  assert.ok(peak > 0.05 && peak < 1.5, `unexpected peak ${peak}`);
  // deterministic for a fixed seed
  const again = synthesizeIds(w, IDS);
  assert.equal(again.length, pcm.length);
  assert.equal(again[1234], pcm[1234]);

  // what Piper's interleaved PAD tokens would have done: a different (padded) utterance
  const padded = [];
  for (const id of IDS) { padded.push(id); padded.push(0); }
  padded.pop();
  assert.notEqual(synthesizeIds(w, padded).length, pcm.length);
});

test("streamIds: first chunk is 4 frames (768 samples) and latency is < 50 ms warm", () => {
  const w = parseBlob(bytes);
  for (let i = 0; i < 3; i++) for (const _c of streamIds(w, IDS)) { /* warm */ }
  const runs = [];
  let firstLen = 0, total = 0, chunks = 0;
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    const it = streamIds(w, IDS, { firstChunkFrames: 4, chunkFrames: 128 });
    const first = it.next();
    runs.push(performance.now() - t0);
    firstLen = first.value.length;
    let n = first.value.length, c = 1;
    for (let r = it.next(); !r.done; r = it.next()) { n += r.value.length; c++; }
    total = n; chunks = c;
  }
  runs.sort((a, b) => a - b);
  const median = runs[3];
  assert.equal(firstLen, 768);
  assert.ok(chunks > 1, "expected multiple streamed chunks");
  assert.ok(median < 50, `first-chunk median ${median.toFixed(2)} ms >= 50 ms`);
  assert.equal(total, synthesizeIds(w, IDS).length);
});

test("streamIds chunks match synthesizeIds within float rounding", () => {
  const w = parseBlob(bytes);
  const full = synthesizeIds(w, IDS);
  const parts = [];
  let n = 0;
  for (const c of streamIds(w, IDS)) { parts.push(c); n += c.length; }
  assert.equal(n, full.length);
  const merged = new Float32Array(n);
  let o = 0;
  for (const c of parts) { merged.set(c, o); o += c.length; }
  let maxDiff = 0;
  for (let i = 0; i < n; i++) maxDiff = Math.max(maxDiff, Math.abs(merged[i] - full[i]));
  assert.ok(maxDiff < 1e-3, `streamed vs full max diff ${maxDiff}`);
});

test("multi-voice registry: register, list, resolve, reset", () => {
  assert.equal(listCartridges().length, 1);
  assert.equal(getCartridge().id, "en-hfc-26k");
  assert.throws(() => getCartridge("nope"), /unknown cartridge/);
  assert.throws(() => registerCartridge({ id: "bad", modelBytes: 1 }), /modelSha256/);

  const added = registerCartridge({
    id: "en-test-26k",
    label: "test cartridge",
    modelBytes: 53254,
    modelSha256: EN_HFC_26K.modelSha256,
    language: "en"
  });
  assert.equal(added.id, "en-test-26k");
  assert.equal(listCartridges().length, 2);
  assert.equal(getCartridge("en-test-26k").modelBytes, 53254);
  resetRegistry();
  assert.equal(listCartridges().length, 1);
  assert.throws(() => getCartridge("en-test-26k"), /unknown cartridge/);
});

test("S0 / S1 / S2 routing contract", () => {
  const s0 = planVoice({ text: "hello world" });
  assert.equal(s0.tier, "S0");
  assert.equal(s0.costUsd, 0);
  assert.equal(s0.gpuRequired, false);
  assert.equal(s0.networkRequired, false);
  assert.equal(s0.firstChunkTargetMs, 50);
  assert.equal(s0.offlineCapable, true);
  assert.equal(s0.cartridge.id, "en-hfc-26k");
  assert.equal(s0.cartridge.modelBytes, 53254);

  const s1 = planVoice({ text: "hello world", cached: true });
  assert.equal(s1.tier, "S1");
  assert.equal(s1.costUsd, 0);
  assert.equal(s1.gpuRequired, false);

  const s2 = planVoice({ text: "hello world", quality: "neural" });
  assert.equal(s2.tier, "S2");
  assert.equal(s2.gpuRequired, true);
  assert.ok(s2.costUsd > 0);
  assert.equal(s2.costUsd, estimateS2CostUsd(11));

  const fr = planVoice({ text: "bonjour", language: "fr" });
  assert.equal(fr.tier, "S2", "no French cartridge -> S2 fallback");
  assert.equal(fr.cartridge, null);

  const missing = planVoice({ text: "hello", available: { "en-hfc-26k": false } });
  assert.equal(missing.tier, "S2");

  assert.deepEqual(Object.keys(TIERS), ["S0", "S1", "S2"]);
  assert.deepEqual(offlineTiers("en-hfc-26k"), ["S0", "S1"]);
  assert.deepEqual(offlineTiers("fr-fr"), ["S1"]);
  assert.equal(estimateS2CostUsd(1000), 15);
});

test("heuristic English -> IPA covers the demo lexicon", () => {
  assert.equal(englishToIpa("Hello world."), "həlˈoʊ wˈɜːld");
  assert.match(englishToIpa("System Zero"), /sˈɪstəm zˈɪɹoʊ/);
});

test("Worker: GET / is the self-contained obsidian demo, silent by default", async () => {
  const res = await worker.fetch(new Request(`${BASE}/`));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /#0a0a0a/);
  assert.match(html, /#38bdf8/);
  assert.match(html, /Obel Mono/);
  assert.match(html, /data:font\/woff2;base64,/);
  assert.match(html, /s0-voice/);
  assert.match(html, /Speak · S0 · 53 KB/);
  assert.match(html, /spore\.customer0\.dev\/apps\/acoyfellow\/s0-voice/);
  assert.match(html, /github\.com\/acoyfellow\/s0-voice/);
  assert.ok(!html.includes("__MODEL_B64__"), "no unresolved template placeholders");
  assert.ok(!/autoplay/i.test(html), "demo must not autoplay audio");
  assert.ok(!/<audio[^>]+autoplay/i.test(html));
  assert.match(html, /globalThis\.S0Voice/);
  assert.match(html, /"66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e"/);
});

test("Worker: /llms.txt, /status.json, /favicon.svg, cartridge bytes", async () => {
  const llms = await worker.fetch(new Request(`${BASE}/llms.txt`));
  assert.equal(llms.status, 200);
  const txt = await llms.text();
  for (const t of ["s0_voice_list", "s0_voice_verify", "s0_voice_plan", "s0_voice_synth_stats", "/mcp", "/status.json"]) {
    assert.ok(txt.includes(t), `llms.txt should mention ${t}`);
  }

  const st = await worker.fetch(new Request(`${BASE}/status.json`));
  assert.equal(st.status, 200);
  const status = await st.json();
  assert.equal(status.schema, "s0-voice.status.v1");
  assert.ok(Array.isArray(status.proven) && status.proven.length > 0);
  assert.ok(Array.isArray(status.notProven) && status.notProven.length > 0);
  assert.equal(status.cartridges[0].modelBytes, 53254);

  const fav = await worker.fetch(new Request(`${BASE}/favicon.svg`));
  assert.equal(fav.status, 200);
  assert.match(await fav.text(), /<svg/);

  const bin = await worker.fetch(new Request(`${BASE}/cartridges/en-hfc-26k/tiny_f16.bin`));
  assert.equal(bin.status, 200);
  assert.equal(bin.headers.get("x-s0-sha256"), "66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e");
  const buf = new Uint8Array(await bin.arrayBuffer());
  assert.equal(buf.length, 53254);
  assert.equal(crypto.createHash("sha256").update(buf).digest("hex"), EN_HFC_26K.modelSha256);

  const metaRes = await worker.fetch(new Request(`${BASE}/cartridges/en-hfc-26k/meta.json`));
  assert.equal(metaRes.status, 200);
  assert.equal((await metaRes.json()).model_sha256, EN_HFC_26K.modelSha256);

  assert.equal((await worker.fetch(new Request(`${BASE}/nope`))).status, 404);
});

test("Worker: /api/plan and /api/verify", async () => {
  const plan = await worker.fetch(new Request(`${BASE}/api/plan`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "hello world" })
  }));
  assert.equal(plan.status, 200);
  const planBody = await plan.json();
  assert.equal(planBody.tier, "S0");
  assert.equal(planBody.costUsd, 0);

  const verify = await worker.fetch(new Request(`${BASE}/api/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({})
  }));
  assert.equal(verify.status, 200);
  const vb = await verify.json();
  assert.equal(vb.ok, true);
  assert.equal(vb.modelBytes, 53254);
});

test("Worker /mcp: initialize, tools/list, and all four tools", async () => {
  const init = await mcp("initialize", {});
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, "s0-voice");
  assert.equal(init.body.result.protocolVersion, "2024-11-05");

  const list = await mcp("tools/list", {});
  assert.deepEqual(list.body.result.tools.map((t) => t.name), [
    "s0_voice_list",
    "s0_voice_verify",
    "s0_voice_plan",
    "s0_voice_synth_stats"
  ]);

  const call = async (name, args) => {
    const r = await mcp("tools/call", { name, arguments: args }, 2);
    assert.equal(r.status, 200);
    return JSON.parse(r.body.result.content[0].text);
  };

  const listed = await call("s0_voice_list", {});
  assert.equal(listed.cartridges.length, 1);
  assert.equal(listed.bundled.modelBytes, 53254);
  assert.equal(listed.tiers.length, 3);

  const verified = await call("s0_voice_verify", {});
  assert.equal(verified.ok, true);
  assert.equal(verified.modelSha256, EN_HFC_26K.modelSha256);
  assert.equal(verified.storedNumbers, 26515);

  const rejected = await call("s0_voice_verify", {
    bytesBase64: Buffer.from("not a cartridge").toString("base64"),
    expectedSha256: EN_HFC_26K.modelSha256
  });
  assert.equal(rejected.ok, false);

  const planned = await call("s0_voice_plan", { text: "hello world", cached: true });
  assert.equal(planned.tier, "S1");
  assert.equal(planned.costUsd, 0);

  const stats = await call("s0_voice_synth_stats", { text: "hello world" });
  assert.equal(stats.ok, true);
  assert.equal(stats.tier, "S0");
  assert.equal(stats.padFree, true);
  assert.equal(stats.idCount, 15);
  assert.equal(stats.samples, 26880);
  assert.equal(stats.firstChunkSamples, 768);
  assert.equal(stats.durationSec, 1.12);
  assert.ok(stats.firstChunkMsWarm < 50, `warm first chunk ${stats.firstChunkMsWarm} ms`);
  assert.equal(stats.costUsd, 0);
  assert.equal(stats.gpuRequired, false);

  const unknown = await mcp("tools/call", { name: "s0_voice_nope", arguments: {} }, 3);
  assert.equal(unknown.status, 500);
  assert.match(unknown.body.error.message, /Unknown MCP tool/);

  const badMethod = await mcp("nope/method", {}, 4);
  assert.equal(badMethod.status, 404);
});

test("browser bundle: S0Voice global parses the cartridge and synthesizes offline", () => {
  const code = fs.readFileSync(P("src/generated/s0-voice.iife.js"), "utf8");
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const V = ctx.S0Voice;
  assert.ok(V && typeof V.parseBlob === "function");
  for (const fn of ["parseBlob", "synthesizeIds", "streamIds", "verifyCartridge", "planVoice", "idsFromIpa", "englishToIpa"]) {
    assert.equal(typeof V[fn], "function", `S0Voice.${fn}`);
  }
  const w = V.parseBlob(bytes);
  const ids = V.idsFromIpa(V.englishToIpa("Hello world."), cfg.phoneme_id_map);
  assert.equal(hasPadIds(ids), false);
  const it = V.streamIds(w, ids);
  const first = it.next();
  assert.equal(first.value.length, 768);
  let n = first.value.length;
  for (let r = it.next(); !r.done; r = it.next()) n += r.value.length;
  assert.equal(n, 26880);
});

test("index.html at repo root is the same self-contained demo Spore serves", () => {
  const html = fs.readFileSync(P("index.html"), "utf8");
  assert.ok(html.length > 200000, "index.html should inline font + cartridge + bundle");
  assert.match(html, /globalThis\.S0Voice/);
  assert.ok(html.includes(EN_HFC_26K.modelSha256));
  assert.ok(!html.includes("__MODEL_B64__"));
});
