// vad-energy + Silero VAD v5 (ONNX). Same Tensor API in onnxruntime-node and onnxruntime-web.
//   npm i vad-energy onnxruntime-node      model: https://github.com/snakers4/silero-vad (silero_vad.onnx)
// Input: 16 kHz mono float frames of exactly 512 samples.
import * as ort from "onnxruntime-node";
import { createVad } from "vad-energy";

const session = await ort.InferenceSession.create("silero_vad.onnx");
const sr = new ort.Tensor("int64", BigInt64Array.from([16000n]));
const freshState = () => new ort.Tensor("float32", new Float32Array(2 * 128), [2, 1, 128]);
let state = freshState();
// v5 expects the last 64 samples of the previous frame in front of each frame.
const input = new Float32Array(64 + 512);

// Silero is recurrent; frames are fed in order (createVad guarantees that).
const silero = async (pcm) => {
  input.copyWithin(0, 512); // previous tail -> context
  input.set(pcm, 64);
  const out = await session.run({ input: new ort.Tensor("float32", input, [1, input.length]), state, sr });
  state = out.stateN;
  return Number(out.output.data[0]);
};

export const vad = createVad({
  model: silero,
  onSpeechStart: () => console.log("speech start"),
  onSpeechEnd: () => console.log("speech end"),
});

// New session: reset both the gate and Silero's recurrent state.
export const reset = () => { vad.reset(); state = freshState(); input.fill(0); };

// for await (const frame of micFrames512At16k) vad.push(frame);
