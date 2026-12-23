# Smaller ONNX Runtime for Silero VAD

`vad-energy` has no WASM. The large binary in a browser setup is `onnxruntime-web`.
[wasmshake](https://github.com/sudo-kw/wasmshake) removes the code that your model never runs.

```sh
npm i
npm run model   # download Silero VAD v5.1.2
npm run shake   # -> dist/shaken.wasm
```

## Result (onnxruntime-web 1.31.1, wasmshake 0.10.3)

| `ort-wasm-simd-threaded.wasm` | raw | brotli |
|---|---:|---:|
| original | 14.16 MiB | 2.67 MiB |
| shaken | 3.88 MiB (-73 %) | 568 KiB (-79 %) |

## Use it

Ship `dist/shaken.wasm` and set it before you create the session:

```js
import * as ort from "onnxruntime-web/wasm"; // not the default entry (larger JSEP binary)
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: "/assets/ort-silero.wasm" };
```

## Limits

- The binary is correct only for what `train.mjs` runs: this model, 16 kHz, one thread.
  Other code paths can trap (other models, other ops). Keep the original file as a fallback.
- Run `npm run shake` again after each change of the model or of ONNX Runtime.
- `--host-table-calls` assumes that the Emscripten glue only calls table entries.
- Tested in Node. Test in your target browser before you ship.
