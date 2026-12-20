// Single source of truth for /status.json. scripts/build.mjs writes it to status.json at the repo root.
export const STATUS = {
  schema: "s0-voice.status.v1",
  updatedAt: "2026-12-20",
  proven: [
    "en-hfc-26k cartridge: 53,254 B, SHA-256 66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e, 26,515 stored numbers — verified by proof/gate.sh in Node and in-browser via crypto.subtle.",
    "Real synthesis (not a stub): 'hello world' -> 26,880 samples = 1.120 s @ 24 kHz, peak amplitude 0.208, unpadded BOS..EOS ids with zero PAD (0) tokens.",
    "First-chunk latency through streamIds() (firstChunkFrames=4 -> 768 samples) measured in proof/gate.sh on this host; the exact number is written to proof/last-gate.json on each gate run.",
    "src/domain/ contains zero node: imports (grep-checked by proof/gate.sh).",
    "Worker surface verified by node --test against worker.fetch: GET /, /llms.txt, /status.json, /favicon.svg, /cartridges/en-hfc-26k/tiny_f16.bin, POST /mcp (initialize, tools/list, tools/call).",
    "Live Spore app https://spore.customer0.dev/apps/acoyfellow/s0-voice/ served the self-contained demo; headless Chromium (Cloudflare Browser Run) rendered it and the page reported '53,254 B cartridge parsed' — the inline S0Voice bundle and base64 cartridge executed in a real browser, silent until Speak is pressed.",
    "S0 marginal cost is $0: no GPU, no network, no metered API call. planVoice() returns costUsd 0 for S0 and S1."
  ],
  notProven: [
    "The Worker is not deployed by this repo: https://s0-voice.customer0.dev does not resolve yet. Run `npx wrangler deploy` from your own Cloudflare account to serve the same surface on the edge. The demo IS live on Spore at https://spore.customer0.dev/apps/acoyfellow/s0-voice/.",
    "Edge latency of the deployed Worker is not measured here; the gate measures local Node and in-process worker.fetch only.",
    "Physical R36S ARM64 first-chunk latency is not measured. r36s-voice measured 2.79 s for a full 6.3 s sentence on the R36S CPU with espeak G2P; browser/device first-chunk on that hardware is untested.",
    "Only one voice cartridge (en-hfc-26k, English) is bundled and SHA-256 verified. The registry accepts more, but no second cartridge has been verified.",
    "S2 cloud neural TTS is a routing contract only — no provider is wired, called, or billed in this repo. The S2 cost figure is a list-price estimate, not an invoice.",
    "S1 cached-clip tier is a contract and a plan flag; this Worker does not populate or read an edge cache.",
    "English text -> IPA in the demo and in s0_voice_synth_stats uses a small built-in lexicon plus spelling heuristics, not espeak. Unlisted words fall back to letter rules and can sound wrong.",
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
  }
};
