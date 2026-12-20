// Pure domain: multi-voice 53 KB cartridge registry + SHA-256 integrity verification.
// Zero Node built-in imports, zero I/O. Callers hand in the cartridge bytes; this module only checks them.

import { parse_blob, sha256Hex, sha256HexSync, stored_numbers } from "./tiny_voice.js";

export const CARTRIDGE_SCHEMA = "s0-voice.cartridge.v1";

/** The bundled, verified cartridge: en-hfc-26k (53,254 B). */
export const EN_HFC_26K = Object.freeze({
  id: "en-hfc-26k",
  schema: CARTRIDGE_SCHEMA,
  label: "en-hfc-26k · 53 KB tiny voice",
  runtime: "tiny",
  model: "tiny_f16.bin",
  modelBytes: 53254,
  modelSha256: "66976709c89539ae4420beb34b613943cee1fdfbfddc1deb7b7376daa3977b4e",
  phonemeConfig: "piper-phoneme-config.json",
  phonemeConfigSha256: "8c7ed7408e7a37602ad6aff4785f44ecb69616b0153ec6a23e920713eba51fac",
  sampleRate: 24000,
  hop: 256,
  vocabSize: 166,
  params: 26435,
  storedNumbers: 26515,
  language: "en",
  frontend: "piper-espeak",
  espeakVoice: "en-us",
  license: "MIT",
  provenance: "https://github.com/acoyfellow/r36s-voice"
});

/** Registry of known voice cartridges. Add another 53 KB voice with registerCartridge(). */
const registry = new Map([[EN_HFC_26K.id, EN_HFC_26K]]);

export function listCartridges() {
  return [...registry.values()].map((c) => ({ ...c }));
}

export function getCartridge(id = EN_HFC_26K.id) {
  const c = registry.get(String(id));
  if (!c) throw new Error(`s0-voice: unknown cartridge "${id}" (known: ${[...registry.keys()].join(", ")})`);
  return { ...c };
}

export function hasCartridge(id) {
  return registry.has(String(id));
}

/** Register another cartridge descriptor. Validates shape; does not trust any bytes. */
export function registerCartridge(entry) {
  if (!entry || typeof entry !== "object") throw new TypeError("s0-voice: cartridge descriptor must be an object");
  const id = String(entry.id || "").trim();
  if (!id) throw new Error("s0-voice: cartridge needs an id");
  if (!Number.isInteger(entry.modelBytes) || entry.modelBytes <= 0) throw new Error("s0-voice: cartridge needs an integer modelBytes");
  if (!/^[0-9a-f]{64}$/.test(String(entry.modelSha256 || ""))) throw new Error("s0-voice: cartridge needs a 64-hex modelSha256");
  const normalized = Object.freeze({
    id,
    schema: CARTRIDGE_SCHEMA,
    label: entry.label || `${id} · tiny voice`,
    runtime: entry.runtime || "tiny",
    model: entry.model || "tiny_f16.bin",
    modelBytes: entry.modelBytes,
    modelSha256: entry.modelSha256,
    phonemeConfig: entry.phonemeConfig || "piper-phoneme-config.json",
    phonemeConfigSha256: entry.phonemeConfigSha256 || null,
    sampleRate: entry.sampleRate || 24000,
    hop: entry.hop || 256,
    vocabSize: entry.vocabSize || null,
    params: entry.params || null,
    storedNumbers: entry.storedNumbers || null,
    language: entry.language || "en",
    frontend: entry.frontend || "piper-espeak",
    espeakVoice: entry.espeakVoice || "en-us",
    license: entry.license || "MIT",
    provenance: entry.provenance || null
  });
  registry.set(id, normalized);
  return { ...normalized };
}

export function resetRegistry() {
  registry.clear();
  registry.set(EN_HFC_26K.id, EN_HFC_26K);
}

/** SHA-256 hex of a cartridge, sync (plain JS, works everywhere). */
export function cartridgeDigest(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("s0-voice: cartridgeDigest expects a Uint8Array");
  return sha256HexSync(bytes);
}

/**
 * Verify a cartridge: byte length, SHA-256, and a real parse of the blob header/weights.
 * Never throws for bad bytes — returns { ok, errors[] } so callers can fail closed.
 */
export async function verifyCartridge({ id = EN_HFC_26K.id, bytes, expectedSha256 = null, expectedBytes = null } = {}) {
  const errors = [];
  let cartridge = null;
  try {
    cartridge = id ? getCartridge(id) : null;
  } catch (err) {
    errors.push(err.message);
  }
  const wantSha = expectedSha256 || (cartridge && cartridge.modelSha256) || null;
  const wantBytes = expectedBytes ?? (cartridge ? cartridge.modelBytes : null);
  if (!wantSha) errors.push("no expected SHA-256 to verify against");
  if (!(bytes instanceof Uint8Array)) {
    errors.push("cartridge bytes missing (expected a Uint8Array)");
    return { ok: false, id, modelBytes: 0, modelSha256: null, expectedSha256: wantSha, storedNumbers: null, errors };
  }
  const modelBytes = bytes.length;
  if (wantBytes !== null && modelBytes !== wantBytes) {
    errors.push(`byte length ${modelBytes} != expected ${wantBytes}`);
  }
  let modelSha256 = null;
  try {
    modelSha256 = await sha256Hex(bytes);
  } catch (err) {
    errors.push(`sha256 failed: ${err.message}`);
  }
  if (wantSha && modelSha256 && modelSha256 !== wantSha) {
    errors.push(`sha256 ${modelSha256} != expected ${wantSha} (corrupt or tampered cartridge)`);
  }
  let storedNumbers = null;
  let sampleRate = null;
  try {
    const w = parse_blob(bytes);
    storedNumbers = stored_numbers(w);
    sampleRate = 24000;
    if (cartridge && cartridge.storedNumbers !== null && storedNumbers !== cartridge.storedNumbers) {
      errors.push(`stored numbers ${storedNumbers} != expected ${cartridge.storedNumbers}`);
    }
    if (cartridge && cartridge.vocabSize !== null && w.vocab !== cartridge.vocabSize) {
      errors.push(`vocab ${w.vocab} != expected ${cartridge.vocabSize}`);
    }
    if (cartridge && cartridge.params !== null && w.n_weights !== cartridge.params) {
      errors.push(`params ${w.n_weights} != expected ${cartridge.params}`);
    }
  } catch (err) {
    errors.push(`parse failed: ${err.message}`);
  }
  return {
    ok: errors.length === 0,
    id: cartridge ? cartridge.id : id,
    modelBytes,
    modelSha256,
    expectedSha256: wantSha,
    storedNumbers,
    sampleRate,
    errors
  };
}
