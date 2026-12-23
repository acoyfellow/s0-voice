// s0-voice Cloudflare Worker: landing page, llms.txt, status.json, cartridge bytes, and POST /mcp.
import { MCP_TOOLS, handleMcpCall, cartridgeBytes, decodeBase64, META } from "./mcp.js";
import { planVoice, verifyCartridge, listCartridges } from "./domain/index.js";
import { STATUS } from "./status.js";
import { LANDING_HTML, MARK_SVG } from "./generated/landing.js";
import { EVAL_REPORT } from "./generated/eval.js";
import { LIB_JS } from "./generated/lib.js";
import { MANIFEST, SW_JS, ICONS } from "./generated/pwa.js";
import { CARTRIDGE_ID, MODEL_BYTES, MODEL_SHA256 } from "./generated/cartridge.js";

const LLMS_TXT = `# s0-voice — System 0 Voice
> Stop paying cloud TTS latency (300-800 ms), API keys, and GPU bills for short reflex speech. A 53 KB zero-GPU voice cartridge + offline English pronunciation that speaks in under 25 ms for $0 — browser, CLI, Worker isolate, MCP, or constrained ARM64.

Site: https://s0-voice.customer0.dev
Repo: https://github.com/acoyfellow/s0-voice
Spore: https://spore.customer0.dev/apps/acoyfellow/s0-voice/

## Why
- Cloud neural TTS is S2: 300-800 ms network + queue, an API key, and a GPU bill per utterance.
- s0-voice is S0: 53 KB cartridge, local arithmetic, no GPU, no network, $0 marginal cost.
- Built for agent status readouts, coding-agent alerts, approval prompts, offline PWAs, airgapped and embedded devices.

## When (S0 vs S2)
- S0 (this library): agent status readouts, coding-agent alerts, approval prompts, offline PWAs, airgapped/embedded devices, short reflex speech.
- S2 (cloud neural TTS): long-form narration, unsupported languages, studio expressiveness.
- S1: a previously synthesized S0 clip served from cache — zero synthesis, $0.

## How (no registry, no install step — GitHub or Spore only)
- Browser / offline PWA: save https://s0-voice.customer0.dev/s0-voice.js next to your page (one ES module, voice included): import { speak, stop } from "./s0-voice.js"; speak("Build passed.").
- Local CLI / agent hook: node bin/s0-voice.mjs "Build passed." --out build.wav  (zero dependencies, silent by default)
- Agent MCP: POST https://s0-voice.customer0.dev/mcp (JSON-RPC 2.0)
- Constrained ARM64 C: targets/arm64-linux/ (snt_tiny.c, snt_tiny.h, snt_tiny_cli.c; 30,240 B arena; 12.7x real time on a 1.5 GHz quad-core)

## What it is
- Pure src/domain/ (zero node: imports): parseBlob, synthesizeIds, streamIds, textToIds, verifyCartridge, planVoice, idsFromIpa, englishToIpa, createAckBank, createAudioPacketQueue.
- Ack bank (src/domain/ack-bank.mjs): createAckBank(synthFn) pre-synthesizes 5 reflex acks at boot (got_it, checking, one_second, on_it, done); getAck(key) is a cached Map lookup, 0 synth calls, < 1 ms — instant S0 ack that masks S2 cloud latency.
- Barge-in (src/domain/barge-in.mjs): createAudioPacketQueue({ maxPackets, sampleRate }) tracks played samples; interrupt(360) drops every unplayed queued packet and fades the active packet linearly 1.0 -> 0.0 over 360 samples (15 ms @ 24 kHz), zero click.
- Offline G2P: a lexicon of common words plus a 37 KB letter-to-sound tree, both distilled from CMUdict -> espeak en-us IPA. No espeak, no WASM, no network.
- Text normalization: 911, phone numbers, $5.99, 10:30 p.m., 5 mg, 98.6°F, July 4, 2026, Dr. Smith, initialisms, curly quotes.
- speakStream(weights, text, phonemeConfig, { rate }): any length of text, one sentence at a time, with { start, end, from, to } word timings for read-along. rate 0.25-4, pitch unchanged.
- createFinish({ gain, warmth }): loudness for phone speakers with a soft limiter, optional warmer tone.
- Multi-voice cartridge registry with SHA-256 integrity verification. Bundled: en-hfc-26k (53,254 B, 26,515 stored numbers, 24 kHz mono Float32).
- Phoneme ids are unpadded BOS..EOS: no Piper interleaved PAD (0) tokens; diphthongs (aɪ aʊ ɔɪ eɪ oʊ) map to single tokens.
- Streaming: streamIds(weights, ids, { firstChunkFrames: 4 }) yields 768 samples (~32 ms of audio) first.

## HTTP
GET  /                                        interactive demo (silent by default)
GET  /llms.txt                                this file
GET  /status.json                             honest proven vs not-proven claims
GET  /s0-voice.js                              self-contained ES module: speak(), stop(), and the whole library
GET  /manifest.webmanifest, /sw.js            installable offline app; accepts text shared from other apps
GET  /favicon.svg, /icon-192.png, /icon-512.png
GET  /cartridges/en-hfc-26k/meta.json
GET  /cartridges/en-hfc-26k/tiny_f16.bin      the 53 KB cartridge (x-s0-sha256 header)
POST /api/plan        { text, voice?, language?, cached?, quality? } -> S0/S1/S2 plan
POST /api/verify                              -> SHA-256 + parse of the bundled cartridge
POST /mcp             JSON-RPC 2.0: initialize, tools/list, tools/call

## MCP tools (POST /mcp)
- s0_voice_list          list cartridges + tiers
- s0_voice_verify        verify byte length, SHA-256 and parse of a cartridge
- s0_voice_plan          S0/S1/S2 routing plan for an utterance
- s0_voice_synth_stats   run real synthesis and return measured first-chunk latency, samples, duration, peak

## Library
import { speak, stop, weights, phonemeConfig, speakStream, verifyCartridge, planVoice } from "https://s0-voice.customer0.dev/s0-voice.js";

## CLI
node bin/s0-voice.mjs "Build passed." --out build.wav
node bin/s0-voice.mjs --ipa "Approval needed." | --plan | --verify | --list | --help
`;

function jsonRes(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders }
  });
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type"
};

export default {
  async fetch(request) {
    // HEAD is GET without the body (link checkers, uptime monitors)
    if (request.method === "HEAD") {
      const res = await this.fetch(new Request(request.url, { headers: request.headers }));
      return new Response(null, { status: res.status, headers: res.headers });
    }
    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;

    if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (p === "/" && method === "GET") {
      return new Response(LANDING_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    }
    if (p === "/s0-voice.js" && method === "GET") {
      return new Response(LIB_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=3600", ...CORS } });
    }
    if (p === "/manifest.webmanifest" && method === "GET") {
      return new Response(MANIFEST, { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "no-cache" } });
    }
    if (p === "/sw.js" && method === "GET") {
      return new Response(SW_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
    }
    const iconSize = /^\/icon-(192|512)\.png$/.exec(p);
    if (iconSize && method === "GET") {
      return new Response(decodeBase64(ICONS[iconSize[1]]), { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
    }
    if (p === "/favicon.svg") {
      return new Response(MARK_SVG, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400" } });
    }
    if (p === "/llms.txt") {
      return new Response(LLMS_TXT, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
    }
    if (p === "/status.json") {
      return jsonRes(STATUS, 200, { "cache-control": "public, max-age=60" });
    }
    if (p === "/eval.json") {
      return jsonRes(EVAL_REPORT, 200, { "cache-control": "public, max-age=60", ...CORS });
    }
    if (p === `/cartridges/${CARTRIDGE_ID}/meta.json` && method === "GET") {
      return jsonRes(META, 200, { "cache-control": "public, max-age=86400", "x-s0-sha256": MODEL_SHA256 });
    }
    if (p === `/cartridges/${CARTRIDGE_ID}/tiny_f16.bin` && method === "GET") {
      const bytes = cartridgeBytes();
      return new Response(bytes, {
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(bytes.length),
          "cache-control": "public, max-age=31536000, immutable",
          "x-s0-cartridge": CARTRIDGE_ID,
          "x-s0-sha256": MODEL_SHA256,
          "x-s0-bytes": String(MODEL_BYTES),
          "access-control-allow-origin": "*"
        }
      });
    }
    if (p === "/api/plan" && method === "POST") {
      try {
        return jsonRes(planVoice(await request.json()), 200, CORS);
      } catch (err) {
        return jsonRes({ ok: false, error: err.message }, 400, CORS);
      }
    }
    if (p === "/api/verify" && method === "POST") {
      try {
        const body = method === "POST" ? await request.json().catch(() => ({})) : {};
        const res = await verifyCartridge({ id: body.id || CARTRIDGE_ID, bytes: cartridgeBytes(), expectedSha256: body.expectedSha256 || null });
        return jsonRes(res, res.ok ? 200 : 409, CORS);
      } catch (err) {
        return jsonRes({ ok: false, error: err.message }, 400, CORS);
      }
    }
    if (p === "/api/cartridges" && method === "GET") {
      return jsonRes({ cartridges: listCartridges() }, 200, CORS);
    }
    if (p === "/mcp") {
      if (method === "GET") {
        return jsonRes({ jsonrpc: "2.0", error: { code: -32600, message: "POST JSON-RPC 2.0 to /mcp (initialize, tools/list, tools/call)" } }, 405, CORS);
      }
      if (method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: CORS });
      let rpc;
      try {
        rpc = await request.json();
      } catch (err) {
        return jsonRes({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: body must be JSON" } }, 400, CORS);
      }
      const id = rpc.id ?? null;
      // notifications (no id, for example notifications/initialized) get no JSON-RPC reply
      if (rpc.id === undefined && typeof rpc.method === "string" && rpc.method.startsWith("notifications/")) {
        return new Response(null, { status: 202, headers: CORS });
      }
      if (rpc.method === "ping") return jsonRes({ jsonrpc: "2.0", id, result: {} }, 200, CORS);
      try {
        if (rpc.method === "initialize") {
          return jsonRes({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2024-11-05",
              serverInfo: { name: "s0-voice", version: "0.1.0" },
              capabilities: { tools: {} }
            }
          }, 200, CORS);
        }
        if (rpc.method === "tools/list") {
          return jsonRes({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } }, 200, CORS);
        }
        if (rpc.method === "tools/call") {
          const out = await handleMcpCall(rpc.params?.name, rpc.params?.arguments || {});
          return jsonRes({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(out) }] } }, 200, CORS);
        }
        return jsonRes({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${rpc.method}` } }, 404, CORS);
      } catch (err) {
        return jsonRes({ jsonrpc: "2.0", id, error: { code: -32000, message: err.message } }, 500, CORS);
      }
    }
    return new Response("Not Found", { status: 404, headers: CORS });
  }
};
