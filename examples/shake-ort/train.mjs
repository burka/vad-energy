// Profiled by wasmshake: whatever does not run here is removed from the binary.
import { probabilities } from "./silero.mjs";
import { signals } from "./signals.mjs";

for (const pcm of signals(1)) console.log((await probabilities(pcm)).join(" "));
