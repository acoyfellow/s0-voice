// s0-voice Cloudflare Worker: landing page, llms.txt, status.json, cartridge bytes, and POST /mcp.
import { MCP_TOOLS, handleMcpCall, cartridgeBytes, META } from "./mcp.js";
import { planVoice, verifyCartridge, listCartridges } from "./domain/index.js";
import { STATUS } from "./status.js";
import { LANDING_HTML, MARK_SVG } from "./generated/landing.js";
import { CARTRIDGE_ID, MODEL_BYTES, MODEL_SHA256 } from "./generated/cartridge.js";

const LLMS_TXT = `# s0-voice — System 0 Voice
> Composable zero-GPU edge/browser TTS: a 53 KB sanoTTS voice cartridge (en-hfc-26k) that speaks offline in under 50 ms for $0, with cloud neural TTS only as an S2 fallback.

Site: https://s0-voice.customer0.dev
Repo: https://github.com/acoyfellow/s0-voice
Spore: https://spore.customer0.dev/apps/acoyfellow/s0-voice/

## What it is
- Pure src/domain/ (zero node: imports): parseBlob, synthesizeIds, streamIds, verifyCartridge, planVoice, idsFromIpa.
- Multi-voice cartridge registry with SHA-256 integrity verification. Bundled: en-hfc-26k (53,254 B, 26,515 stored numbers, 24 kHz mono Float32).
- Routing contract: S0 = 53 KB local/browser synthesis (<50 ms first chunk, $0, no GPU) · S1 = cached S0 clip ($0) · S2 = cloud neural TTS fallback (metered, GPU).
- Phoneme ids are unpadded BOS..EOS: no Piper interleaved PAD (0) tokens.

## HTTP
GET  /                                        interactive demo (silent by default)
GET  /llms.txt                                this file
GET  /status.json                             honest proven vs not-proven claims
GET  /favicon.svg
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
import { parseBlob, streamIds, verifyCartridge, planVoice, idsFromIpa } from "s0-voice";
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
    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;

    if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (p === "/" && method === "GET") {
      return new Response(LANDING_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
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
