// Self-contained ES module, served at /s0-voice.js: the whole voice (cartridge, dictionary, player) in one file.
//   import { speak, stop } from "./s0-voice.js";
//   button.onclick = () => speak("Build passed.");
export * from "../domain/index.js";
export { createPlayer } from "../player.js";

import { parseBlob, sha256HexSync } from "../domain/index.js";
import { createPlayer } from "../player.js";
import { MODEL_B64, MODEL_SHA256, PHONEME_CONFIG } from "../generated/cartridge.js";

const bytes = Uint8Array.from(atob(MODEL_B64), (c) => c.charCodeAt(0));
if (sha256HexSync(bytes) !== MODEL_SHA256) throw new Error("s0-voice: cartridge failed its SHA-256 check");

export const phonemeConfig = PHONEME_CONFIG;
export const weights = parseBlob(bytes);

let player = null;
/** Speak now (call from a click or key press; browsers block audio before that). */
export function speak(text, options) {
  player ||= createPlayer({ weights, config: PHONEME_CONFIG });
  return player.speak(text, options);
}
export function stop() { if (player) player.stop(); }
