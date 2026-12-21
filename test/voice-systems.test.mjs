// Zero-weight tests for the two voice-systems patterns harvested from LiquidLilly-stack:
//   1. src/domain/ack-bank.mjs  — pre-synthesized S0 ack bank (getAck() in < 1 ms, 0 synth calls)
//   2. src/domain/barge-in.mjs  — Float32Array packet queue with click-free linear fade on interrupt
// Plus a purity check that src/domain/ still has ZERO node: imports.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseBlob,
  synthesizeIds,
  textToIds,
  createAckBank,
  DEFAULT_ACKS,
  DEFAULT_ACK_KEYS,
  createAudioPacketQueue,
  DEFAULT_FADE_SAMPLES,
  SAMPLE_RATE
} from "../src/domain/index.js";
import worker from "../src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = (...p) => path.join(root, ...p);
const CART = "src/cartridges/en-hfc-26k";
const cfg = JSON.parse(fs.readFileSync(P(`${CART}/piper-phoneme-config.json`), "utf8"));
const bytes = new Uint8Array(fs.readFileSync(P(`${CART}/tiny_f16.bin`)));
const weights = parseBlob(bytes);

// The existing s0-voice synthesis pipeline: text -> unpadded ids -> Float32Array PCM @ 24 kHz.
const synth = (text) => synthesizeIds(weights, textToIds(text, cfg).ids);

test("domain purity: src/domain/ has zero node: imports and zero host-only API", () => {
  const dir = P("src/domain");
  const files = fs.readdirSync(dir).filter((f) => /\.(m?js)$/.test(f));
  assert.ok(files.length >= 12, `expected the full domain layer, saw ${files.length} files`);
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(!/["'`]node:/.test(src), `${f} must not import node:`);
    assert.ok(!/\brequire\s*\(/.test(src), `${f} must not use require()`);
    assert.ok(!/\bprocess\./.test(src), `${f} must not touch process`);
    assert.ok(!/\b__dirname\b/.test(src), `${f} must not use __dirname`);
  }
  // the two new modules specifically
  for (const f of ["ack-bank.mjs", "barge-in.mjs"]) {
    assert.ok(files.includes(f), `${f} should exist in src/domain/`);
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(!/\bimport\b[^;]*node:/.test(src), `${f} must have zero node: imports`);
  }
});

test("ack-bank: createAckBank pre-caches all 5 acks and getAck('got_it') hits cache with 0 synth calls and < 1 ms", () => {
  assert.deepEqual(DEFAULT_ACK_KEYS, ["got_it", "checking", "one_second", "on_it", "done"]);
  assert.equal(Object.keys(DEFAULT_ACKS).length, 5);

  let calls = 0;
  const bank = createAckBank((text, key) => {
    calls += 1;
    return synth(text);
  });

  // boot-time pre-synthesis: exactly one synth call per ack, all cached
  assert.equal(calls, 5, "boot should synthesize the 5 acks exactly once each");
  assert.equal(bank.size, 5);
  assert.deepEqual(bank.keys, ["got_it", "checking", "one_second", "on_it", "done"]);
  const bootStats = bank.stats();
  assert.equal(bootStats.synthCalls, 5);
  assert.equal(bootStats.sampleRate, SAMPLE_RATE);
  assert.ok(bootStats.samples > 0 && bootStats.bytes === bootStats.samples * 4);

  for (const key of DEFAULT_ACK_KEYS) {
    const pcm = bank.getAck(key);
    assert.ok(pcm instanceof Float32Array, `${key} -> Float32Array PCM`);
    assert.ok(pcm.length > 0, `${key} should have samples`);
    assert.ok(pcm.some((v) => v !== 0), `${key} should not be silence`);
    assert.equal(bank.has(key), true);
    assert.equal(bank.text(key), DEFAULT_ACKS[key]);
  }

  // cache hits: zero synthesis, same Float32Array reference, sub-millisecond
  const before = calls;
  const gotIt = bank.getAck("got_it");
  assert.equal(bank.getAck("got_it"), gotIt, "getAck returns the cached reference");
  assert.equal(calls, before, "cache hit must not call synthFn");

  const N = 1000;
  let worst = 0;
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    const s = performance.now();
    const pcm = bank.getAck("got_it");
    const dt = performance.now() - s;
    if (dt > worst) worst = dt;
    assert.equal(pcm, gotIt);
  }
  const mean = (performance.now() - t0) / N;

  assert.equal(calls, before, "1000 cache hits -> still 0 synth calls");
  assert.ok(mean < 1, `mean getAck() should be < 1 ms, got ${mean.toFixed(4)} ms`);
  assert.ok(worst < 1, `worst getAck() should be < 1 ms, got ${worst.toFixed(4)} ms`);

  const stats = bank.stats();
  assert.equal(stats.synthCalls, 5, "synthCalls stays at 5 after all hits");
  assert.ok(stats.hits >= N, `hits should count cache reads, got ${stats.hits}`);
  assert.equal(stats.misses, 0);

  // unknown key: null, no synthesis
  assert.equal(bank.getAck("not_an_ack"), null);
  assert.equal(bank.has("not_an_ack"), false);
  assert.equal(bank.text("not_an_ack"), null);
  assert.equal(bank.stats().synthCalls, 5);
  assert.equal(bank.stats().misses, 1);

  // key normalization: "Got It" / "got-it" hit the same cached clip
  assert.equal(bank.getAck("Got It"), gotIt);
  assert.equal(bank.getAck("got-it"), gotIt);

  // rebuild re-synthesizes exactly 5 more times
  bank.rebuild();
  assert.equal(calls, 10);
  assert.equal(bank.stats().synthCalls, 5);
});

test("ack-bank: createAckBank validates its inputs", () => {
  assert.throws(() => createAckBank(), /needs a synth function/);
  assert.throws(() => createAckBank("nope"), /needs a synth function/);
  assert.throws(() => createAckBank(() => []), /empty PCM/);
  assert.throws(() => createAckBank(() => "not pcm"), /Float32Array PCM/);
  const bank = createAckBank(() => new Float32Array([0.1, -0.1]));
  assert.equal(bank.size, 5);
  assert.equal(bank.getAck("done").length, 2);
});

test("barge-in: interrupt(360) drops all queued packets, ramps active packet to 0.0 with no discontinuity, droppedPackets > 0", () => {
  assert.equal(DEFAULT_FADE_SAMPLES, 360);

  // 24 kHz mono ramp packets: a loud, non-zero signal so any click would be visible.
  const mk = (n, v) => Float32Array.from({ length: n }, (_, i) => v * Math.sin((i / 24) * 0.35));
  const q = createAudioPacketQueue({ maxPackets: 16 });
  assert.equal(q.maxPackets, 16);
  assert.equal(q.sampleRate, 24000);

  const activePcm = mk(2048, 0.6);
  const original = activePcm.slice();
  q.enqueue(activePcm);
  for (let i = 0; i < 4; i++) q.enqueue(mk(1024, 0.5));
  assert.equal(q.queuedCount, 5, "active is not queued; 5 packets are waiting");

  // play 128 samples of the active packet -> active is now mid-packet
  const first = q.read(128);
  assert.equal(first.length, 128);
  assert.equal(q.playedSamples, 128);
  assert.equal(q.queuedCount, 4);
  assert.equal(q.activeRemaining, 2048 - 128);

  const before = q.activePcm();
  const preInterruptLast = before[before.length - 1];
  assert.ok(Math.abs(preInterruptLast) > 1e-4, "signal before interrupt is non-zero (would click)");

  const receipt = q.interrupt(360);

  // 1. all unplayed queued packets discarded immediately
  assert.equal(q.queuedCount, 0, "interrupt must drop every queued unplayed packet");
  assert.equal(receipt.queuedCount, 0);
  assert.equal(receipt.droppedPackets, 4);
  assert.ok(q.droppedPackets > 0, "droppedPackets > 0");
  assert.equal(receipt.droppedPacketsTotal, 4);
  assert.equal(q.interrupts, 1);
  assert.equal(receipt.fadedSamples, 360);
  assert.equal(q.activeRemaining, 360);

  // 2. the active packet is now the faded tail: 360 samples, starts continuous, ends at exactly 0.0
  const tail = q.activePcm();
  assert.ok(tail instanceof Float32Array);
  assert.equal(tail.length, 360);
  assert.equal(tail[359], 0, "tail sample must be exactly 0.0");

  const origTail = original.subarray(128, 128 + 360);
  assert.ok(Math.abs(tail[0] - origTail[0]) < 1e-6, "fade starts at gain 1.0 (continuous from what was playing)");

  // 3. linear gain ramp 1.0 -> 0.0: tail[i] == origTail[i] * (1 - i/(n-1)) within float rounding
  let maxEnvelopeErr = 0;
  let prevGain = Infinity;
  for (let i = 0; i < 360; i++) {
    const g = 1 - i / 359;
    assert.ok(g <= prevGain + 1e-12, "gain must be monotonically decreasing");
    prevGain = g;
    maxEnvelopeErr = Math.max(maxEnvelopeErr, Math.abs(tail[i] - origTail[i] * g));
  }
  assert.ok(maxEnvelopeErr < 1e-6, `linear envelope error ${maxEnvelopeErr} should be float-rounding only`);

  // 4. no discontinuity: the largest sample-to-sample step inside the faded tail is no larger than
  //    the largest step of the original signal (the fade adds no jump of its own)
  const maxStep = (arr) => {
    let m = 0;
    for (let i = 1; i < arr.length; i++) m = Math.max(m, Math.abs(arr[i] - arr[i - 1]));
    return m;
  };
  const origStep = maxStep(origTail);
  const fadedStep = maxStep(tail);
  assert.ok(fadedStep <= origStep + 1e-6, `faded tail step ${fadedStep} must not exceed original step ${origStep}`);
  assert.ok(Math.abs(tail[tail.length - 1] - 0) === 0, "zero click at the end");
  // and the junction step from the last played sample into the fade's first sample is the original one
  const lastPlayed = first[first.length - 1];
  assert.ok(Math.abs(tail[0] - lastPlayed) <= origStep + 1e-6, "no click at the interrupt boundary");

  // 5. the caller's buffer was not mutated (fade works on a copy)
  for (let i = 0; i < original.length; i++) {
    assert.equal(activePcm[i], original[i], "enqueued packet must not be mutated in place");
  }

  // 6. the faded tail drains to empty and nothing else plays
  const drained = q.read(1000);
  assert.equal(drained.length, 360);
  assert.equal(q.activeRemaining, 0);
  assert.equal(q.queuedCount, 0);
  assert.equal(q.read(128).length, 0, "queue is empty after the fade drains");
  assert.equal(q.playedSamples, 128 + 360);
});

test("barge-in: interrupt() default fade is 360, short packets fade over their own length, fade 0 is a hard stop", () => {
  const q = createAudioPacketQueue();
  q.enqueue(new Float32Array(64).fill(0.5));
  q.next(); // promote to active (i.e. playback has started)
  const r = q.interrupt();
  assert.equal(r.fadedSamples, 64, "a packet shorter than the fade fades over its remaining length");
  assert.equal(q.activePcm()[63], 0);

  const q2 = createAudioPacketQueue({ maxPackets: 2 });
  q2.enqueue(new Float32Array(1000).fill(0.25));
  q2.enqueue(new Float32Array(1000).fill(0.25));
  q2.read(10);
  const r2 = q2.interrupt(0);
  assert.equal(r2.fadedSamples, 0);
  assert.equal(q2.activeRemaining, 0);
  assert.equal(q2.queuedCount, 0);
  assert.equal(q2.read(10).length, 0);

  assert.throws(() => q2.interrupt(-1), /fadeSamples/);
});

test("barge-in: maxPackets caps queued packets (drop-oldest), read() promotes and tracks played samples", () => {
  const q = createAudioPacketQueue({ maxPackets: 2 });
  assert.throws(() => createAudioPacketQueue({ maxPackets: 0 }), /maxPackets/);

  q.enqueue(new Float32Array(4).fill(1));
  q.enqueue(new Float32Array(4).fill(2));
  q.enqueue(new Float32Array(4).fill(3));
  q.enqueue(new Float32Array(4).fill(4));
  assert.equal(q.queuedCount, 2, "maxPackets=2 keeps two queued packets");
  assert.equal(q.droppedPackets, 2, "overflow drops the two oldest");

  // oldest surviving packet is the 3s (lowest latency wins)
  const a = q.next();
  assert.equal(a.length, 4);
  assert.equal(a[0], 3);
  assert.equal(q.queuedCount, 1, "next() promotes the head out of the queue");
  assert.equal(q.activePcm()[0], 3);

  const chunk = q.read(2);
  assert.equal(chunk.length, 2);
  assert.equal(q.playedSamples, 2);
  assert.equal(q.activeRemaining, 2);
  assert.equal(q.read(10).length, 2, "read() clamps to the active packet");
  assert.equal(q.activeRemaining, 0);
  assert.equal(q.queuedCount, 1);

  // the next read promotes the 4s packet
  const b = q.read(4);
  assert.equal(b[0], 4);
  assert.equal(q.queuedCount, 0);
  assert.equal(q.playedSamples, 8);

  // empty packets are ignored
  assert.equal(q.enqueue(new Float32Array(0)), false);
  assert.throws(() => q.enqueue("nope"), /Float32Array PCM/);

  // clear() counts queued + active as dropped and empties everything
  q.enqueue(new Float32Array(8).fill(0.1));
  q.enqueue(new Float32Array(8).fill(0.1));
  q.next();
  const s = q.clear();
  assert.equal(s.queuedCount, 0);
  assert.equal(s.activeRemaining, 0);
  assert.ok(s.droppedPackets >= 3);

  const z = q.reset();
  assert.equal(z.playedSamples, 0);
  assert.equal(z.droppedPackets, 0);
  assert.equal(z.interrupts, 0);
});

test("Worker /status.json exposes s0_voice_ack_bank metadata and keeps /mcp at four tools", async () => {
  const res = await worker.fetch(new Request("https://s0-voice.customer0.dev/status.json"));
  assert.equal(res.status, 200);
  const status = await res.json();
  assert.equal(status.ackBank.tool, "s0_voice_ack_bank");
  assert.deepEqual(status.ackBank.defaultAcks, ["got_it", "checking", "one_second", "on_it", "done"]);
  assert.equal(status.ackBank.preSynthesizedAtBoot, true);
  assert.equal(status.ackBank.synthCallsOnCacheHit, 0);
  assert.equal(status.bargeIn.defaultFadeSamples, 360);
  assert.equal(status.bargeIn.defaultFadeMs, 15);

  const list = await worker.fetch(new Request("https://s0-voice.customer0.dev/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  }));
  const body = await list.json();
  assert.deepEqual(body.result.tools.map((t) => t.name), [
    "s0_voice_list",
    "s0_voice_verify",
    "s0_voice_plan",
    "s0_voice_synth_stats"
  ]);
});
