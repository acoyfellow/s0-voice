// Pure domain: pre-synthesized S0 acknowledgment bank. Zero Node built-in imports, zero I/O, zero network.
//
// Masks S2 cloud latency: the five reflex acknowledgments are synthesized once at boot through the
// existing s0-voice pipeline (textToIds -> synthesizeIds) and kept as Float32Array PCM at 24 kHz, so
// getAck(key) is a single map lookup (< 0.1 ms, 0 ms synthesis wait) while a slow cloud reply is in flight.

/** The default reflex acks: short, spoken in < 1 s each, all English (S0). */
export const DEFAULT_ACKS = Object.freeze({
  got_it: "Got it.",
  checking: "Checking.",
  one_second: "One second.",
  on_it: "On it.",
  done: "Done."
});

/** Canonical key order of DEFAULT_ACKS. */
export const DEFAULT_ACK_KEYS = Object.freeze(Object.keys(DEFAULT_ACKS));

/** 24 kHz: the s0-voice cartridge sample rate. */
const ACK_SAMPLE_RATE = 24000;

/** Normalize a caller key: "Got It" / "got-it" / "GOT_IT" -> "got_it". */
function normKey(key) {
  return String(key ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/** Coerce a synthFn result to Float32Array without importing anything. */
function toPcm(value) {
  if (value instanceof Float32Array) return value;
  if (value && ArrayBuffer.isView(value) && value.BYTES_PER_ELEMENT === 4) {
    return new Float32Array(value.buffer, value.byteOffset, value.length);
  }
  if (value instanceof ArrayBuffer) return new Float32Array(value);
  if (Array.isArray(value)) return Float32Array.from(value);
  throw new TypeError("s0-voice ack-bank: synthFn must return Float32Array PCM");
}

/**
 * Build an acknowledgment bank.
 *
 *   const bank = createAckBank((text) => synthesizeIds(weights, textToIds(text, cfg).ids));
 *   const pcm = bank.getAck("got_it"); // Float32Array, cached, 0 synth calls
 *
 * synthFn(text, key) is called exactly once per ack, synchronously, at creation time.
 * opts.acks may override/extend the default ack texts.
 */
export function createAckBank(synthFn, opts = {}) {
  if (typeof synthFn !== "function") {
    throw new TypeError("s0-voice ack-bank: createAckBank(synthFn) needs a synth function");
  }
  const texts = { ...DEFAULT_ACKS, ...(opts.acks && typeof opts.acks === "object" ? opts.acks : {}) };
  const cache = new Map();
  let synthCalls = 0;
  let samples = 0;

  for (const key of Object.keys(texts)) {
    const text = String(texts[key]);
    synthCalls += 1;
    const pcm = toPcm(synthFn(text, key));
    if (!pcm || pcm.length === 0) {
      throw new RangeError(`s0-voice ack-bank: synthFn returned empty PCM for ack "${key}"`);
    }
    cache.set(key, pcm);
    samples += pcm.length;
  }

  let hits = 0;
  let misses = 0;

  const bank = {
    sampleRate: ACK_SAMPLE_RATE,
    keys: Object.freeze(Array.from(cache.keys())),
    get size() {
      return cache.size;
    },
    /** Cached PCM for an ack key, or null. Never synthesizes: a miss costs one Map lookup. */
    getAck(key) {
      const k = normKey(key);
      const pcm = cache.get(k);
      if (pcm) {
        hits += 1;
        return pcm;
      }
      misses += 1;
      return null;
    },
    has(key) {
      return cache.has(normKey(key));
    },
    /** The ack text for a key, or null. */
    text(key) {
      const k = normKey(key);
      return Object.prototype.hasOwnProperty.call(texts, k) ? String(texts[k]) : null;
    },
    /** Snapshot of bank state. synthCalls is the total number of synthesis invocations since creation. */
    stats() {
      return {
        keys: Array.from(cache.keys()),
        size: cache.size,
        synthCalls,
        hits,
        misses,
        samples,
        bytes: samples * 4,
        sampleRate: ACK_SAMPLE_RATE
      };
    },
    /** Drop every cached clip and re-synthesize (boot-time warm again). */
    rebuild() {
      cache.clear();
      synthCalls = 0;
      hits = 0;
      misses = 0;
      samples = 0;
      for (const key of Object.keys(texts)) {
        synthCalls += 1;
        const pcm = toPcm(synthFn(String(texts[key]), key));
        if (!pcm || pcm.length === 0) {
          throw new RangeError(`s0-voice ack-bank: synthFn returned empty PCM for ack "${key}"`);
        }
        cache.set(key, pcm);
        samples += pcm.length;
      }
      return bank.stats();
    }
  };

  return bank;
}
