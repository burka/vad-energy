// Held-out inputs: the shaken binary must give identical output (or trap).
import { probabilities } from "./silero.mjs";
import { signals } from "./signals.mjs";

for (const pcm of [...signals(2), ...signals(3)]) console.log((await probabilities(pcm)).join(" "));
