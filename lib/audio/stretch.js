// Mudar velocidade e tom de forma independente (como no Moises): phase vocoder com travamento de
// fase nos picos (Laroche & Dolson) para esticar o tempo sem mudar o tom, e reamostragem para mudar
// o tom. Funções puras: rodam num worker (stretch-worker.js) e no Node (testes).
import { fft, hann } from './fft.js';

/**
 * Estica o tempo por `alpha` (2 = dobro da duração) sem mudar o tom.
 * N: tamanho da janela; Hs: salto de síntese (N/4 dá 75% de sobreposição).
 */
export function timeStretch(x, alpha, { N = 2048, Hs = 512, onProgress = null } = {}) {
  if (Math.abs(alpha - 1) < 1e-4) return Float32Array.from(x);
  const Ha = Hs / alpha;
  const half = N / 2 + 1;
  const win = hann(N);
  const nFrames = Math.max(1, Math.ceil(x.length / Ha));
  const outLen = Math.round(x.length * alpha);
  const y = new Float32Array(nFrames * Hs + N), wsum = new Float32Array(nFrames * Hs + N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const mag = new Float64Array(half), ph = new Float64Array(half), prevPh = new Float64Array(half);
  const syn = new Float64Array(half), adv = new Float64Array(half);
  const peaks = new Int32Array(half);
  const TWO_PI = 2 * Math.PI;
  const wrap = (a) => a - TWO_PI * Math.round(a / TWO_PI);
  let prevPos = 0;
  for (let f = 0; f < nFrames; f++) {
    const pos = Math.round(f * Ha) - N / 2; // quadro centrado (o começo também sai inteiro)
    for (let i = 0; i < N; i++) { const j = pos + i; re[i] = (j >= 0 && j < x.length ? x[j] : 0) * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < half; k++) { mag[k] = Math.hypot(re[k], im[k]); ph[k] = Math.atan2(im[k], re[k]); }
    if (f === 0) {
      syn.set(ph);
    } else {
      const dh = Math.max(1, pos - prevPos);
      // frequência instantânea de cada canal -> avanço de fase no salto de síntese
      for (let k = 0; k < half; k++) {
        const omega = (TWO_PI * k) / N;
        const delta = wrap(ph[k] - prevPh[k] - omega * dh);
        adv[k] = (omega + delta / dh) * Hs;
      }
      // picos e travamento de fase: cada canal segue o pico da sua região
      let np = 0;
      for (let k = 2; k < half - 2; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > mag[k - 2] && mag[k] >= mag[k + 2]) peaks[np++] = k;
      if (!np) { for (let k = 0; k < half; k++) syn[k] += adv[k]; }
      else {
        const newSyn = new Float64Array(half);
        for (let i = 0; i < np; i++) { const p = peaks[i]; newSyn[p] = syn[p] + adv[p]; }
        for (let i = 0; i < np; i++) {
          const p = peaks[i];
          const lo = i === 0 ? 0 : Math.ceil((peaks[i - 1] + p) / 2), hi = i === np - 1 ? half - 1 : Math.floor((p + peaks[i + 1]) / 2);
          for (let k = lo; k <= hi; k++) if (k !== p) newSyn[k] = newSyn[p] + (ph[k] - ph[p]);
        }
        syn.set(newSyn);
      }
    }
    prevPh.set(ph);
    prevPos = pos;
    // volta para o tempo com as fases novas
    for (let k = 0; k < half; k++) { re[k] = mag[k] * Math.cos(syn[k]); im[k] = mag[k] * Math.sin(syn[k]); }
    for (let k = half; k < N; k++) { re[k] = re[N - k]; im[k] = -im[N - k]; }
    fft(re, im, true);
    const o = f * Hs;
    for (let i = 0; i < N; i++) { const w = win[i]; y[o + i] += (re[i] / N) * w; wsum[o + i] += w * w; }
    if (onProgress && f % 256 === 0) onProgress(f / nFrames);
  }
  const out = new Float32Array(outLen);
  const shift = N / 2; // o primeiro quadro estava centrado em 0
  for (let i = 0; i < outLen; i++) { const w = wsum[i + shift]; out[i] = w > 1e-3 ? y[i + shift] / w : 0; }
  return out;
}

/** Reamostra lendo a `ratio` amostras por amostra (ratio > 1 = mais agudo e mais curto). Cúbica. */
export function resampleBy(x, ratio) {
  if (Math.abs(ratio - 1) < 1e-6) return x;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  const at = (i) => x[Math.max(0, Math.min(x.length - 1, i))];
  for (let i = 0; i < n; i++) {
    const t = i * ratio, i0 = Math.floor(t), fr = t - i0;
    const a = at(i0 - 1), b = at(i0), c = at(i0 + 1), d = at(i0 + 2);
    out[i] = b + 0.5 * fr * (c - a + fr * (2 * a - 5 * b + 4 * c - d + fr * (3 * (b - c) + d - a)));
  }
  return out;
}

/**
 * Velocidade (1 = normal, 1,25 = 25% mais rápido) e tom (semitons) independentes.
 * Estica o tempo por p/v e depois reamostra por p: a duração vira dur/v e o tom sobe p.
 */
export function speedAndPitch(x, speed = 1, semis = 0, opts = {}) {
  const p = Math.pow(2, semis / 12);
  if (Math.abs(speed - 1) < 1e-4 && Math.abs(semis) < 1e-4) return Float32Array.from(x);
  return resampleBy(timeStretch(x, p / speed, opts), p);
}
