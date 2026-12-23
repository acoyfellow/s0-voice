// player.js — the browser audio path. Everything it plays comes from src/domain/ (pure); this file owns AudioContext.
import { speakStream, prepareSpeech, createFinish, SAMPLE_RATE } from "./domain/index.js";

const AHEAD_SEC = 4; // keep this much audio scheduled, so long texts start at once and Stop wastes nothing

/**
 * createPlayer({ weights, config }) -> { speak, stop, speaking }
 *   speak(text, { rate, gain, warmth, onStart, onWord }) resolves { completed, unspoken, firstChunkMs, seconds }
 *     onWord({ start, end } | null)  character range being spoken now; null when speech ends
 *     onStart({ firstChunkMs })      first audio has been scheduled
 *   stop() fades out over 15 ms and resolves the pending speak() with completed: false
 */
export function createPlayer({ weights, config }) {
  let ac = null, current = null;

  function audio() {
    // iPhones mute web audio when the ring switch is off; a reading voice should still be heard
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* not supported */ }
    if (!ac) {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) throw new Error("this browser has no audio output");
      try { ac = new Ctx({ sampleRate: SAMPLE_RATE }); } catch { ac = new Ctx(); }
    }
    return ac;
  }

  function stop() {
    const run = current;
    if (!run) return;
    current = null;
    run.cancelled = true;
    const t = ac.currentTime;
    run.out.gain.setValueAtTime(1, t);
    run.out.gain.linearRampToValueAtTime(0, t + 0.015);
    setTimeout(() => { for (const n of run.nodes) { try { n.stop(); } catch { /* already ended */ } } run.out.disconnect(); }, 40);
    run.wake();
  }

  async function speak(text, { rate = 1, gain, warmth, onStart, onWord } = {}) {
    stop();
    const t0 = performance.now();
    const ctx = audio();
    const run = { cancelled: false, nodes: new Set(), out: ctx.createGain(), wake() {} };
    current = run;
    run.out.connect(ctx.destination);
    if (ctx.state !== "running") await ctx.resume();
    const finish = createFinish({ gain, warmth });
    const cues = [];
    let at = 0, begin = 0, firstChunkMs = null, frame = 0, shown = null;
    const sleep = (ms) => new Promise((r) => { const id = setTimeout(r, ms); run.wake = () => { clearTimeout(id); r(); }; });

    const tick = () => {
      if (run.cancelled) return;
      const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
      while (cues.length > 1 && cues[1].from <= now) cues.shift();
      if (cues.length && cues[0].from <= now && cues[0] !== shown) { shown = cues[0]; onWord(shown); }
      frame = requestAnimationFrame(tick);
    };

    try {
      for (const piece of speakStream(weights, text, config, { rate })) {
        if (run.cancelled) break;
        const samples = finish(piece.samples);
        const buf = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
        buf.copyToChannel(samples, 0);
        const node = ctx.createBufferSource();
        node.buffer = buf;
        node.connect(run.out);
        // a slow phone that falls behind continues from now instead of overlapping
        if (at < ctx.currentTime + 0.01) at = ctx.currentTime + 0.02;
        if (firstChunkMs === null) {
          firstChunkMs = performance.now() - t0; begin = at;
          if (onStart) onStart({ firstChunkMs });
          if (onWord) frame = requestAnimationFrame(tick);
        }
        if (piece.words) for (const w of piece.words) cues.push({ start: w.start, end: w.end, from: at + w.from });
        node.start(at);
        run.nodes.add(node);
        node.onended = () => run.nodes.delete(node);
        at += samples.length / SAMPLE_RATE;
        // let the page paint between pieces, and do not run far ahead of the listener
        await sleep(at - ctx.currentTime > AHEAD_SEC ? (at - ctx.currentTime - AHEAD_SEC + 0.5) * 1000 : 0);
      }
      while (!run.cancelled && ctx.currentTime < at + 0.03) await sleep(Math.max(10, (at + 0.03 - ctx.currentTime) * 1000));
    } finally {
      cancelAnimationFrame(frame);
      if (current === run) { current = null; run.out.disconnect(); }
      if (onWord) onWord(null);
    }
    return { completed: !run.cancelled, unspoken: prepareSpeech(text, config).unspoken, firstChunkMs, seconds: Math.max(0, at - begin) };
  }

  return { speak, stop, get speaking() { return !!current; } };
}
