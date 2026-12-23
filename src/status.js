// Single source of truth for /status.json. scripts/build.mjs writes it to status.json at the repo root.
export const STATUS = {
  schema: "s0-voice.status.v1",
  updatedAt: "2026-12-23",
  proven: [
    "en-hfc-26k cartridge: 53,254 B, SHA-256 66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e, 26,515 stored numbers — verified by proof/gate.sh in Node and in-browser via crypto.subtle.",
    "Real synthesis (not a stub): 'hello world' -> 16 unpadded phoneme ids -> 28,160 samples = 1.173 s @ 24 kHz, peak amplitude 0.239, zero PAD (0) tokens.",
    "Offline English pronunciation: common words are exact and every other word goes through a 37 KB letter-to-sound tree, both distilled from CMUdict. On 12,113 CMUdict words the tree never saw, 51.7% are exactly right and phone error is 10.6% (proof/g2p-train.json). Every emitted phoneme is in the cartridge's phoneme map.",
    "First-chunk latency through streamIds() (firstChunkFrames=4 -> 768 samples) measured in proof/gate.sh on this host; the exact number is written to proof/last-gate.json on each gate run and shown on the landing page.",
    "src/domain/ contains zero node: imports and no host-only API (grep-checked by proof/gate.sh).",
    "Zero-dep CLI (bin/s0-voice.mjs): writes a 24 kHz S16_LE mono WAV to --out or stdout from the pure src/domain/ G2P + 53 KB cartridge, silent by default, no audio device opened. Exercised by node --test.",
    "Worker surface verified by node --test against worker.fetch: GET and HEAD, /, /s0-voice.js, /manifest.webmanifest, /sw.js, icons, /llms.txt, /status.json, /favicon.svg, /cartridges/en-hfc-26k/tiny_f16.bin, POST /api/plan, POST /api/verify, POST /mcp (initialize, ping, notifications, tools/list, tools/call).",
    "Constrained Linux ARM64 C runtime (targets/arm64-linux/, dependency-free snt_tiny.c): on a 1.5 GHz quad-core with a 30,240 B RAM arena, 1.92 s of speech synthesized in 151 ms = 12.7x real time (receipt: targets/arm64-linux/receipts/arm64-silent-e2e.json).",
    "Intelligibility: a speech recognizer (Whisper base.en) mishears 10.9% of words in 40 neutral Harvard sentences, down from 16.0% in the last release; on 30 everyday sentences written to target known mistakes, 2.9%, down from 16.9%. One recognizer, not people (proof/listen.json).",
    "S0 marginal cost is $0: no GPU, no network, no metered API call. planVoice() returns costUsd 0 for S0 and S1.",
    "Ack bank (src/domain/ack-bank.mjs): createAckBank(synthFn) pre-synthesizes the 5 default reflex acks (got_it, checking, one_second, on_it, done) through the real s0-voice pipeline at boot; getAck() is a Map lookup with 0 synth calls, measured < 1 ms in node --test. Masks S2 cloud latency with an instant S0 acknowledgment.",
    "Barge-in (src/domain/barge-in.mjs): createAudioPacketQueue({ maxPackets, sampleRate }) tracks played samples, drops unplayed queued packets immediately on interrupt(360), and fades the active packet linearly 1.0 -> 0.0 over 360 samples (15 ms @ 24 kHz) so the tail sample is exactly 0.0 — zero click/pop. Asserted in node --test."
  ],
  notProven: [
    "Edge timing: Cloudflare Workers freeze the clock while code runs, so s0_voice_synth_stats on the live Worker returns null timings and says so. First-chunk numbers come from Node and Chromium.",
    "Constrained Linux ARM64 first-chunk latency is not measured: the ARM64 receipt covers a full-utterance C synthesis (151 ms for 1.92 s, 12.7x real time). The JS streamIds first-chunk figure is a host measurement, not an ARM64 one.",
    "Only one voice cartridge (en-hfc-26k, English) is bundled and SHA-256 verified. The registry accepts more, but no second cartridge has been verified.",
    "S2 cloud neural TTS is a routing contract only — no provider is wired, called, or billed in this repo. The S2 cost figure is a list-price estimate, not an invoice.",
    "S1 cached-clip tier is a contract and a plan flag; this Worker does not populate or read an edge cache.",
    "About half of rare words and names outside the lexicon get at least one sound wrong. Non-English text is skipped and reported, not spoken.",
    "Not tested on a physical phone, with a screen reader, or by human listeners. Reading, word highlighting, stop, WAV download and offline reload were driven in headless Chromium.",
    "Ack-bank hit latency and barge-in fade are asserted in Node (host timing), not on a phone or Mac audio device; the 15 ms fade is an arithmetic ramp over the packet tail, not a listening test on real speakers.",
    "s0_voice_ack_bank is exposed as status.json metadata (ackBank block); it is not an MCP tool — the /mcp tools/list surface stays at the four existing tools."
  ],
  cartridges: [
    {
      id: "en-hfc-26k",
      model: "tiny_f16.bin",
      modelBytes: 53254,
      modelSha256: "66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e",
      sampleRate: 24000,
      storedNumbers: 26515,
      license: "MIT",
      provenance: "https://github.com/acoyfellow/r36s-voice"
    }
  ],
  tiers: {
    S0: { name: "System 0 · local cartridge", gpu: false, network: false, costUsdPer1kChars: 0, firstChunkTargetMs: 50 },
    S1: { name: "System 1 · cached S0 clip", gpu: false, network: true, costUsdPer1kChars: 0, firstChunkTargetMs: 50 },
    S2: { name: "System 2 · cloud neural TTS fallback", gpu: true, network: true, costUsdPer1kChars: 15, firstChunkTargetMs: 400 }
  },
  ackBank: {
    tool: "s0_voice_ack_bank",
    module: "src/domain/ack-bank.mjs",
    defaultAcks: ["got_it", "checking", "one_second", "on_it", "done"],
    preSynthesizedAtBoot: true,
    synthCallsOnCacheHit: 0,
    lookupTargetMs: 0.1,
    sampleRate: 24000
  },
  bargeIn: {
    module: "src/domain/barge-in.mjs",
    defaultFadeSamples: 360,
    defaultFadeMs: 15,
    maxPacketsDefault: 16,
    maxPacketsLowLatency: 2
  },
  surfaces: {
    github: "https://github.com/acoyfellow/s0-voice",
    spore: "https://spore.customer0.dev/acoyfellow/s0-voice",
    mcp: "https://s0-voice.customer0.dev/mcp",
    cli: "bin/s0-voice.mjs",
    arm64: "targets/arm64-linux/"
  }
};
