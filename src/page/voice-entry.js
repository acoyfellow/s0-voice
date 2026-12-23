// Browser IIFE entry: exposes the s0-voice domain and the player on globalThis.S0Voice.
// Bundled by scripts/build.mjs into src/generated/s0-voice.iife.js (no network, no imports at runtime).
import * as domain from "../domain/index.js";
import { createPlayer } from "../player.js";

globalThis.S0Voice = { ...domain, createPlayer };
