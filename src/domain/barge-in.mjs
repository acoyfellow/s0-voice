// Pure domain: audio packet queue with click-free barge-in. Zero Node built-in imports, zero I/O, zero network.
//
// A player pushes Float32Array PCM packets (e.g. streamIds chunks at 24 kHz). When the user starts
// talking, interrupt(fadeSamples) discards every unplayed queued packet immediately and fades the
// currently playing packet linearly 1.0 -> 0.0 over the tail (default 360 samples = 15 ms @ 24 kHz),
// so the audio stops with no click or pop.

/** 360 samples at 24 kHz = 15 ms. */
export const DEFAULT_FADE_SAMPLES = 360;

/** Accept Float32Array / any 4-byte view / ArrayBuffer / plain array -> Float32Array. */
function toFloat32(pcm) {
  if (pcm instanceof Float32Array) return pcm;
  if (pcm && ArrayBuffer.isView(pcm) && pcm.BYTES_PER_ELEMENT === 4) {
    return new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length);
  }
  if (pcm instanceof ArrayBuffer) return new Float32Array(pcm);
  if (Array.isArray(pcm)) return Float32Array.from(pcm);
  throw new TypeError("s0-voice barge-in: packets must be Float32Array PCM");
}

/**
 * Create a packet queue.
 *
 *   const q = createAudioPacketQueue({ maxPackets: 16 }); // 16 for Mac/browser, 2 for low latency
 *   q.enqueue(chunk);
 *   const frame = q.read(128);        // promotes + consumes the active packet
 *   q.interrupt(360);                 // barge-in: drop queued packets, fade active to 0.0
 *
 * maxPackets caps the *unplayed queued* packets (the active packet is not counted). Overflow drops
 * the oldest queued packet (lowest latency wins) and counts it in droppedPackets.
 */
export function createAudioPacketQueue({ maxPackets = 16, sampleRate = 24000 } = {}) {
  if (!Number.isInteger(maxPackets) || maxPackets < 1) {
    throw new RangeError(`s0-voice barge-in: maxPackets must be a positive integer, got ${maxPackets}`);
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`s0-voice barge-in: sampleRate must be positive, got ${sampleRate}`);
  }

  /** Unplayed packets waiting behind the active one. */
  const queue = [];
  /** { pcm: Float32Array, cursor: number } | null — the packet currently being played. */
  let active = null;

  let enqueuedPackets = 0;
  let playedSamples = 0;
  let droppedPackets = 0;
  let interrupts = 0;
  let lastFadeSamples = 0;

  function promote() {
    if (!active && queue.length) {
      active = queue.shift();
    }
    return active;
  }

  function activeRemaining() {
    return active ? active.pcm.length - active.cursor : 0;
  }

  const q = {
    sampleRate,
    maxPackets,
    /** Unplayed queued packets (excludes the active packet). */
    get queuedCount() {
      return queue.length;
    },
    /** Samples left in the active packet. */
    get activeRemaining() {
      return activeRemaining();
    },
    get playedSamples() {
      return playedSamples;
    },
    get droppedPackets() {
      return droppedPackets;
    },
    get interrupts() {
      return interrupts;
    },

    /** Queue a packet. Returns false if it was empty. Overflow drops the oldest queued packet. */
    enqueue(pcm) {
      const f = toFloat32(pcm);
      if (f.length === 0) return false;
      enqueuedPackets += 1;
      queue.push({ pcm: f, cursor: 0 });
      while (queue.length > maxPackets) {
        queue.shift();
        droppedPackets += 1;
      }
      return true;
    },

    /** Promote the next queued packet to active (no-op if one is already playing). Returns it or null. */
    next() {
      const a = promote();
      return a ? a.pcm.subarray(a.cursor) : null;
    },

    /** The active packet's unplayed PCM view, or null. Promotes a queued packet if none is active. */
    activePcm() {
      const a = promote();
      return a ? a.pcm.subarray(a.cursor) : null;
    },

    /** Consume up to n samples from the active packet. Returns a Float32Array view (possibly empty). */
    read(n = 128) {
      const take = Math.max(0, Math.floor(n));
      const a = promote();
      if (!a || take === 0) return new Float32Array(0);
      const end = Math.min(a.pcm.length, a.cursor + take);
      const out = a.pcm.subarray(a.cursor, end);
      playedSamples += out.length;
      a.cursor = end;
      if (a.cursor >= a.pcm.length) active = null;
      return out;
    },

    /**
     * Barge-in. Drops every unplayed queued packet at once and fades the active packet's remaining
     * tail linearly 1.0 -> 0.0 over at most `fadeSamples` samples (tail sample is exactly 0.0).
     * Returns a summary receipt.
     */
    interrupt(fadeSamples = DEFAULT_FADE_SAMPLES) {
      if (!Number.isFinite(fadeSamples) || fadeSamples < 0) {
        throw new RangeError(`s0-voice barge-in: fadeSamples must be >= 0, got ${fadeSamples}`);
      }
      const fade = Math.floor(fadeSamples);
      const dropped = queue.length;
      droppedPackets += dropped;
      queue.length = 0;

      let faded = 0;
      const remaining = activeRemaining();
      if (active && remaining > 0) {
        if (fade === 0) {
          // Hard stop: nothing of the active packet survives.
          droppedPackets += 1;
          active = null;
        } else {
          const take = Math.min(remaining, fade);
          // Copy so the caller's buffer is never mutated, then ramp the tail to exactly 0.0.
          const tail = active.pcm.slice(active.cursor, active.cursor + take);
          const denom = take > 1 ? take - 1 : 1;
          for (let i = 0; i < take; i++) {
            const gain = take > 1 ? 1 - i / denom : 0;
            tail[i] *= gain;
          }
          tail[take - 1] = 0;
          active = { pcm: tail, cursor: 0 };
          faded = take;
        }
      } else {
        active = null;
      }

      interrupts += 1;
      lastFadeSamples = faded;
      return {
        droppedPackets: dropped,
        droppedPacketsTotal: droppedPackets,
        fadedSamples: faded,
        activeRemaining: activeRemaining(),
        queuedCount: queue.length,
        playedSamples
      };
    },

    /** Drop everything (active + queued) with no fade. Counts queued packets as dropped. */
    clear() {
      droppedPackets += queue.length;
      queue.length = 0;
      if (active) {
        droppedPackets += 1;
        active = null;
      }
      return q.stats();
    },

    /** Zero all counters and empty the queue. */
    reset() {
      queue.length = 0;
      active = null;
      enqueuedPackets = 0;
      playedSamples = 0;
      droppedPackets = 0;
      interrupts = 0;
      lastFadeSamples = 0;
      return q.stats();
    },

    stats() {
      return {
        maxPackets,
        sampleRate,
        queuedCount: queue.length,
        activeRemaining: activeRemaining(),
        enqueuedPackets,
        playedSamples,
        droppedPackets,
        interrupts,
        lastFadeSamples
      };
    }
  };

  return q;
}
