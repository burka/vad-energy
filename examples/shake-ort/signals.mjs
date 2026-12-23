// Deterministic test audio (1 s at 16 kHz): no binary fixtures in the repo.
const RATE = 16000;

function random(seed) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

export function signals(seed) {
  const rnd = random(seed);
  const make = (sample) => Float32Array.from({ length: RATE }, (_, i) => sample(i / RATE));
  const f0 = 90 + 120 * rnd();
  const voiced = (t) => {
    let s = 0;
    for (let h = 1; h <= 12; h++) s += Math.sin(2 * Math.PI * f0 * h * t) / h;
    return 0.2 * s * Math.max(0, Math.sin(2 * Math.PI * 4 * t)); // ~4 syllables/s
  };
  return [make(() => 0), make(() => 0.001 * (rnd() - 0.5)), make(() => rnd() - 0.5), make(voiced)];
}
