// Single source of truth for /status.json. scripts/build.mjs writes it to status.json at the repo root.
export const STATUS = {
  schema: "s0-voice.status.v1",
  updatedAt: "2026-12-20",
  proven: [
    "en-hfc-26k cartridge: 53,254 B, SHA-256 66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e, 26,515 stored numbers — verified by proof/gate.sh in Node and in-browser via crypto.subtle.",
    "Real synthesis (not a stub): 'hello world' -> 16 unpadded phoneme ids -> 28,160 samples = 1.173 s @ 24 kHz, peak amplitude 0.239, zero PAD (0) tokens.",
    "Offline English G2P: a 2,290-word CMUdict lexicon plus spelling rules (numbers, letter names, suffix stress) maps arbitrary English text to espeak en-us IPA with no espeak, no WASM, and no network. Every emitted phoneme is in the cartridge's phoneme map.",
    "First-chunk latency through streamIds() (firstChunkFrames=4 -> 768 samples) measured in proof/gate.sh on this host; the exact number is written to proof/last-gate.json on each gate run and shown on the landing page.",
    "src/domain/ contains zero node: imports and no host-only API (grep-checked by proof/gate.sh).",
    "Zero-dep CLI (bin/s0-voice.mjs): writes a 24 kHz S16_LE mono WAV to --out or stdout from the pure src/domain/ G2P + 53 KB cartridge, silent by default, no audio device opened. Exercised by node --test.",
    "Worker surface verified by node --test against worker.fetch: GET /, /llms.txt, /status.json, /favicon.svg, /cartridges/en-hfc-26k/tiny_f16.bin, POST /api/plan, POST /api/verify, POST /mcp (initialize, tools/list, tools/call).",
    "Constrained Linux ARM64 C runtime (targets/arm64-linux/, dependency-free snt_tiny.c): on a 1.5 GHz quad-core with a 30,240 B RAM arena, 1.92 s of speech synthesized in 151 ms = 12.7x real time (receipt: targets/arm64-linux/receipts/arm64-silent-e2e.json).",
    "Live Spore app https://spore.customer0.dev/apps/acoyfellow/s0-voice/ served the self-contained demo; headless Chromium (Cloudflare Browser Run) rendered it and the page reported '53,254 B cartridge parsed' — the inline S0Voice bundle and base64 cartridge executed in a real browser, silent until Speak is pressed.",
    "S0 marginal cost is $0: no GPU, no network, no metered API call. planVoice() returns costUsd 0 for S0 and S1."
  ],
  notProven: [
    "The Worker is not deployed by this repo: https://s0-voice.customer0.dev does not resolve until you deploy it to your own Cloudflare account (wrangler deploy with your account_id + routes in wrangler.jsonc). The demo IS live on Spore at https://spore.customer0.dev/apps/acoyfellow/s0-voice/.",
    "Edge latency of the deployed Worker is not measured here; the gate measures local Node and in-process worker.fetch only.",
    "Constrained Linux ARM64 first-chunk latency is not measured: the ARM64 receipt covers a full-utterance C synthesis (151 ms for 1.92 s, 12.7x real time). The JS streamIds first-chunk figure is a host measurement, not an ARM64 one.",
    "Only one voice cartridge (en-hfc-26k, English) is bundled and SHA-256 verified. The registry accepts more, but no second cartridge has been verified.",
    "S2 cloud neural TTS is a routing contract only — no provider is wired, called, or billed in this repo. The S2 cost figure is a list-price estimate, not an invoice.",
    "S1 cached-clip tier is a contract and a plan flag; this Worker does not populate or read an edge cache.",
    "English text -> IPA is a 2,290-word lexicon plus spelling rules, not espeak. Words outside the lexicon fall back to the rule engine and can sound wrong; non-English text is routed to S2 by planVoice().",
    "The in-browser demo was exercised in headless Chromium (render + cartridge parse verified), but the audio path (AudioContext streaming of streamIds chunks) was not listened to or asserted by an automated browser test."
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
  surfaces: {
    github: "https://github.com/acoyfellow/s0-voice",
    spore: "https://spore.customer0.dev/apps/acoyfellow/s0-voice/",
    mcp: "https://s0-voice.customer0.dev/mcp",
    cli: "bin/s0-voice.mjs",
    arm64: "targets/arm64-linux/"
  }
};
