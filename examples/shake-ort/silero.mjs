// Silero VAD v5 on onnxruntime-web (WASM). WASMSHAKE_WASM_PATH selects the binary under test.
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web/wasm";

const FRAME = 512;
const CONTEXT = 64; // v5 expects the last 64 samples of the previous frame in front

ort.env.wasm.numThreads = 1;
if (process.env.WASMSHAKE_WASM_PATH) ort.env.wasm.wasmBinary = readFileSync(process.env.WASMSHAKE_WASM_PATH);

const session = await ort.InferenceSession.create(readFileSync(new URL("silero_vad.onnx", import.meta.url)));
const sr = new ort.Tensor("int64", BigInt64Array.from([16000n]));

export async function probabilities(pcm) {
  let state = new ort.Tensor("float32", new Float32Array(2 * 128), [2, 1, 128]);
  const input = new Float32Array(CONTEXT + FRAME);
  const probs = [];
  for (let i = 0; i + FRAME <= pcm.length; i += FRAME) {
    input.copyWithin(0, FRAME);
    input.set(pcm.subarray(i, i + FRAME), CONTEXT);
    const out = await session.run({ input: new ort.Tensor("float32", input, [1, input.length]), state, sr });
    state = out.stateN;
    probs.push(out.output.data[0]);
  }
  return probs;
}
