// What people hear: text normalization, pronunciation, sentence streaming, word timings, loudness, and the offline app.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  parseBlob, synthesizeIds, speechTokens, splitSentences, prepareSpeech, speakStream, createFinish, wordToIpa, englishToIpa, LTS_MODEL
} from "../src/domain/index.js";
import worker from "../src/index.js";
import { synthStats } from "../src/mcp.js";

const P = (...p) => path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ...p);
const cfg = JSON.parse(fs.readFileSync(P("src/cartridges/en-hfc-26k/piper-phoneme-config.json"), "utf8"));
const w = parseBlob(new Uint8Array(fs.readFileSync(P("src/cartridges/en-hfc-26k/tiny_f16.bin"))));
const said = (text) => speechTokens(text).map((t) => (t.say ? t.say.join(" ") : t.punct || `<${t.unspoken}>`)).join(" ");
const get = (p, init) => worker.fetch(new Request("https://s0-voice.customer0.dev" + p, init));

test("reads numbers the way a person says them", () => {
  const cases = {
    "Call 911 now!": "call nine one one now !",
    "Dial 112.": "dial one one two .",
    "Error 502.": "error five hundred two .",
    "1-800-222-1222": "one , eight hundred , two two two , one two two two",
    "555-0134": "five five five , zero one three four",
    "$1,299.50": "one thousand two hundred ninety nine dollars and fifty cents",
    "$1": "one dollar",
    "$3.5 million": "three point five million dollars",
    "1,000 people": "one thousand people",
    "50% off": "fifty percent off",
    "Take 5 mg": "take five milligrams",
    "Take 1 mg": "take one milligram",
    "98.6°F": "ninety eight point six degrees fahrenheit",
    "-5°C": "minus five degrees celsius",
    "at 10:30 p.m.": "at ten thirty P M .",
    "10:05": "ten oh five",
    "10:00": "ten o'clock",
    "July 4, 2026": "july fourth , twenty twenty six",
    "in 1999": "in nineteen ninety nine",
    "the 21st": "the twenty first",
    "1/2 cup": "one half cup",
    "pages 10-20": "pages ten to twenty",
    "SHA-256": "?sha two hundred fifty six"
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(said(text), want, text);
});

test("reads titles, initialisms, symbols, and typographic quotes", () => {
  const cases = {
    "Dr. Smith lives on Elm Dr. now": "doctor smith lives on elm drive now",
    "12 St. James St. is shut": "twelve saint james street is shut",
    "He said no. Then left.": "he said no . then left .",
    "e.g. this": "for example this",
    "The WebGPU on GitHub": "the web G P U on git hub",
    "IT told us": "I T told us",
    "PLEASE STOP": "?please ?stop",
    "Don\u2019t": "don't",
    "caf\u00e9": "cafe",
    "you & me": "you and me",
    "me@site.org": "me at site dot org",
    "https://x.com/a?b=1.": "X dot com ."
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(said(text), want, text);
  assert.equal(englishToIpa("don\u2019t"), englishToIpa("don't"));
});

test("pronounces words the old rules got wrong", () => {
  const cases = {
    nurse: "nˈɜːs", soap: "sˈoʊp", sunset: "sˈʌnsˌɛt", lace: "lˈeɪs", danger: "dˈeɪndʒɚ", ocean: "ˈoʊʃən", castle: "kˈæsəl",
    princess: "pɹˈɪnsɛs", surgeon: "sˈɜːdʒən", ambulance: "ˈæmbjələns", breathing: "bɹˈiːðɪŋ", hugged: "hˈʌɡd", "nurse's": "nˈɜːsɪz"
  };
  for (const [word, want] of Object.entries(cases)) assert.equal(wordToIpa(word), want, word);
});

test("letter-to-sound receipt describes the shipped tree, and beats 15% phone error on unseen words", () => {
  const r = JSON.parse(fs.readFileSync(P("proof/g2p-train.json"), "utf8"));
  assert.equal(LTS_MODEL.bytes.length, r.treeBytes);
  assert.ok(r.heldOut.words > 10000);
  assert.ok(r.heldOut.phoneErrorPct < 15, `phone error ${r.heldOut.phoneErrorPct}%`);
});

test("any input is safe: every phoneme is in the cartridge map, one primary stress per tree word", () => {
  const nasty = ["", " ", "\u{1F600}", "???", "''''", "....", "$", "%", "-", "1,,2", "$,", "00:99", "a".repeat(500), "\u4f60\u597d", "x\u0000y", "##", "9".repeat(40), "\n\n\n", "(((", "1/0/3", "@@@", "'s", "s'", "$1,", "5mg.", "Q", "\ud800"];
  for (const text of nasty) {
    for (const s of prepareSpeech(text, cfg).sentences) {
      assert.ok(s.ids.length > 2 && s.ids.every((id) => Number.isInteger(id) && id > 0 && id < 166), JSON.stringify(text));
      for (const ch of s.ipa) assert.ok(cfg.phoneme_id_map[ch], `unmapped ${JSON.stringify(ch)} from ${JSON.stringify(text)}`);
    }
  }
  for (const word of ["blorptastic", "zyzzyx", "smorgle", "quintavious"]) assert.equal(wordToIpa(word).split("ˈ").length, 2, word);
  assert.deepEqual(prepareSpeech("Hello \u4f60\u597d", cfg).unspoken, ["\u4f60\u597d"]);
});

test("long text is split into short sentences, so the first sound never waits for the rest", () => {
  const long = "and then we walked along the river ".repeat(60);
  const parts = splitSentences(speechTokens(long));
  assert.ok(parts.length > 10);
  assert.ok(parts.every((p) => p.reduce((n, t) => n + (t.say ? t.say.length : 0), 0) <= 30));
  const words = parts.flat().filter((t) => t.say).length;
  assert.equal(words, speechTokens(long).filter((t) => t.say).length, "no word is lost");
  // same method as proof/gate.sh: warm, median of 7
  const firstMs = () => { const t0 = performance.now(); speakStream(w, long, cfg).next(); return performance.now() - t0; };
  for (let i = 0; i < 3; i++) firstMs();
  const ms = Array.from({ length: 7 }, firstMs).sort((a, b) => a - b)[3];
  assert.ok(ms < 50, `first chunk of 420 words took ${ms.toFixed(1)} ms (median of 7, warm)`);
});

test("word timings point at the right characters and stay inside the audio", () => {
  const text = "Dr. Smith said: call 911. Don\u2019t wait!";
  const pieces = [...speakStream(w, text, cfg)];
  const timed = pieces.filter((p) => p.words);
  assert.equal(timed.length, 2, "one set of timings per sentence");
  assert.deepEqual(timed.flatMap((p) => p.words.map((x) => text.slice(x.start, x.end))), ["Dr.", "Smith", "said", "call", "911", "Don\u2019t", "wait"]);
  for (const s of [0, 1]) {
    const words = timed[s].words;
    const sentence = prepareSpeech(text, cfg).sentences[s];
    const seconds = synthesizeIds(w, sentence.ids).length / 24000;
    let last = 0;
    for (const x of words) { assert.ok(x.from >= last && x.to > x.from, "in order"); last = x.to; }
    assert.ok(last <= seconds + 0.011, `last word ends at ${last}, audio at ${seconds}`);
  }
});

test("rate changes length, not pitch; the raw synthesis is untouched", () => {
  const len = (rate) => [...speakStream(w, "Coffee is ready.", cfg, { rate })].reduce((n, p) => n + p.samples.length, 0);
  assert.ok(len(0.5) > len(1) * 1.7 && len(2) < len(1) * 0.7);
  assert.throws(() => [...speakStream(w, "Hi.", cfg, { rate: 0 })], /rate/);
  const one = prepareSpeech("Coffee is ready.", cfg).sentences[0];
  const batch = synthesizeIds(w, one.ids), stream = [...speakStream(w, "Coffee is ready.", cfg)].flatMap((p) => [...p.samples]);
  assert.equal(stream.length, batch.length);
  assert.ok(stream.every((v, i) => Math.abs(v - batch[i]) < 1e-3));
});

test("finish: louder, never clips, and gives the same result in chunks", () => {
  const x = synthesizeIds(w, prepareSpeech("The nurse is on the way.", cfg).sentences[0].ids);
  const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  for (const warmth of [0, 1]) {
    const y = createFinish({ warmth })(x);
    assert.ok(rms(y) > rms(x) * 2, "at least 6 dB louder");
    assert.ok(y.every((v) => Math.abs(v) < 1));
    const f = createFinish({ warmth }), parts = [...f(x.subarray(0, 1000)), ...f(x.subarray(1000))];
    assert.ok(parts.every((v, i) => v === y[i]));
  }
  assert.ok(createFinish({ gain: 50 })(x).every((v) => Math.abs(v) <= 1), "even absurd gain stays in range");
});

test("offline app: manifest, icons, share target, and a service worker that caches the whole page", async () => {
  const m = await (await get("/manifest.webmanifest")).json();
  assert.equal(m.display, "standalone");
  assert.deepEqual(m.share_target, { action: "/", method: "GET", params: { title: "title", text: "text", url: "url" } });
  for (const icon of m.icons) {
    const png = Buffer.from(await (await get(icon.src)).arrayBuffer());
    assert.equal(png.toString("latin1", 1, 4), "PNG");
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
  // run the real worker file against a fake cache: install, then answer with the network gone
  const store = new Map(), on = {};
  const cache = { addAll: async (rs) => { for (const r of rs) { const res = await get(new URL(r.url).pathname); assert.equal(res.status, 200, r.url); store.set(new URL(r.url).pathname, res); } }, match: async (k) => store.get(k) };
  const Req = class { constructor(u) { this.url = new URL(u, "https://s0-voice.customer0.dev").href; this.method = "GET"; } };
  vm.runInNewContext(await (await get("/sw.js")).text(), {
    self: { addEventListener: (k, f) => { on[k] = f; }, skipWaiting() {}, clients: { claim() {} } }, URL, Request: Req, Promise,
    location: { origin: "https://s0-voice.customer0.dev" }, caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    fetch: async () => { throw new Error("offline"); }
  });
  let wait; on.install({ waitUntil: (p) => { wait = p; } }); await wait;
  let answer; on.fetch({ request: new Req("/?text=hello"), respondWith: (p) => { answer = p; } });
  assert.match(await (await answer).text(), /id="speakBtn"/);
  answer = null; on.fetch({ request: new Req("/status.json"), respondWith: (p) => { answer = p; } });
  assert.equal(answer, null, "live JSON is never served from the cache");
});

test("/s0-voice.js is one importable file with the voice inside", async () => {
  const res = await get("/s0-voice.js");
  assert.match(res.headers.get("content-type"), /javascript/);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const src = await res.text();
  assert.ok(!/(^|[;}\n])\s*import\s*["'{*\w]/.test(src), "no imports"); // a data: URL below could not resolve one either
  const lib = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  assert.equal(typeof lib.speak, "function");
  const n = [...lib.speakStream(lib.weights, "Build passed.", lib.phonemeConfig)].reduce((s, p) => s + p.samples.length, 0);
  assert.ok(n > 20000);
});

test("Worker: HEAD, MCP notifications and ping", async () => {
  const head = await get("/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await get("/nope", { method: "HEAD" })).status, 404);
  const post = (body) => get("/mcp", { method: "POST", body: JSON.stringify(body) });
  const note = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(note.status, 202);
  assert.equal(await note.text(), "");
  assert.deepEqual(await (await post({ jsonrpc: "2.0", id: 9, method: "ping" })).json(), { jsonrpc: "2.0", id: 9, result: {} });
});

test("synth_stats never reports a frozen clock as 0 ms", (t) => {
  t.mock.method(performance, "now", () => 1000);
  const s = synthStats({ text: "Build passed." });
  assert.equal(s.firstChunkMsWarm, null);
  assert.match(s.timing, /not measured/);
  assert.ok(s.samples > 0);
});

test("listening receipt matches this cartridge and is better than the last release on neutral sentences", () => {
  const r = JSON.parse(fs.readFileSync(P("proof/listen.json"), "utf8"));
  const sha = crypto.createHash("sha256").update(fs.readFileSync(P("src/cartridges/en-hfc-26k/tiny_f16.bin"))).digest("hex");
  assert.equal(r.cartridgeSha256, sha);
  assert.ok(r.sets.harvard.now.werPct < r.sets.harvard.before.werPct);
});
