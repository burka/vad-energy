# vad-energy

Cut the CPU cost of a neural VAD (e.g. Silero): a self-calibrating energy gate decides which audio frames the model actually has to look at. Zero dependencies, ESM, typed.

```sh
npm i vad-energy
```

## Drop-in

```js
import { createVad } from "vad-energy";

const vad = createVad({ model: (pcm) => silero(pcm), onSpeechStart, onSpeechEnd });
mic.onFrame = vad.push; // Float32Array frames, floats in [-1, 1]
```

`model` is any `(Float32Array) => probability | Promise<probability>` — leave it out for pure energy detection. Frames are queued in order, model errors fail open (ambiguous counts as speech) and go to `onError`.

With Silero VAD v5 (onnxruntime, 512-sample frames at 16 kHz) the `model` is ~8 lines: see [`examples/silero.js`](examples/silero.js). To shrink the browser WASM of ONNX Runtime, see [`examples/shake-ort`](examples/shake-ort).

### React

```jsx
useEffect(() => {
  const vad = createVad({ model: silero, onSpeechStart: start, onSpeechEnd: stop });
  const off = mic.subscribe(vad.push);
  return () => { off(); vad.reset(); };
}, []);
```

## How it works

Each frame's RMS (dBFS) lands in a zone: below `low` → silence, above `high` → speech, between → ambiguous. Only ambiguous frames (plus 5 % probes of the rest) go to the model. Its verdicts feed back into slow EMAs that move `low`/`high`, so the gate adapts to the room and microphone. Per-frame results are debounced (2 speech frames to start, 8 silence frames to end).

## Options

Everything has a default; override what you need.

| Option | Default | |
|---|---|---|
| `speechThreshold` | `0.5` | model probability at/above which a frame is speech |
| `maxPending` | `64` | queued frames before new ones are dropped |
| `onError` | `console.error` | model/callback failures (never thrown) |
| `debounce.startFrames` / `endFrames` | `2` / `8` | frames = duration / frame length |
| `gate.alpha` | `0.005` | EMA weight, ≈ 1/alpha in-band verdicts to settle |
| `gate.probeRate` | `0.05` | share of certain frames still checked by the model |
| `gate.lowMarginDb` / `highMarginDb` | `10` / `6` | `low = emaOnset − 10`, `high = emaConfident + 6` |
| `gate.lowCeilingDbfs` | `-45` | `low` never rises above this |
| `gate.warmupSamples` | `10` | informative verdicts before thresholds adapt |
| `gate.onsetAbove` / `onsetBelow` / `confidentAbove` | `0.2` / `0.5` / `0.85` | probability bands that calibrate `low` / `high` |
| `gate.initialOnsetDbfs` / `initialConfidentDbfs` | `-40` / `-25` | starting EMAs |
| `gate.initialLowDbfs` / `initialHighDbfs` | `-80` / `-5` | starting thresholds (wide open) |
| `gate.random` | `Math.random` | inject for deterministic probes |

Invalid options throw a `RangeError`/`TypeError` naming the option. `vad.gate.thresholds` shows the current thresholds; `vad.speaking` the state; `vad.reset()` returns to silence and discards in-flight frames.

## Building blocks

`createEnergyGate`, `createDebounce` and `rmsDbfs` are exported for custom pipelines.

```js
const gate = createEnergyGate();
const { zone, ask } = gate.classify(rmsDbfs(frame));
if (ask) gate.feedback(rmsDbfs(frame), await model(frame));
```

## Notes

- Input is float PCM in [-1, 1]; ESM only, Node ≥ 20 and browsers.
- Frame size matters: `alpha` and debounce counts are per frame — scale them if your frames differ from ~30–60 ms.
- Skipped frames mean the model's recurrent state sees gaps; verify accuracy with your model before relying on it.

MIT © Florian Burka
