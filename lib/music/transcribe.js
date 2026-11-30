// Transcrição de linhas de guitarra (intro, riff, solo): altura por YIN (de Cheveigné e Kawahara, 2002),
// ataques pela energia, notas com bends e ligados, quantização em semicolcheias e digitação na tab.
// Funciona com uma nota por vez (melodias); acordes viram só a nota mais forte.
import { STEPS, fingerLine, fillDurations } from './tab.js';

const SR = 22050;

/** Reamostra para 22,05 kHz em mono (média simples + interpolação linear; bom para achar alturas). */
export function toMono22(channels, sampleRate) {
  const n = channels[0].length, mono = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) mono[i] += c[i] / channels.length;
  if (sampleRate === SR) return mono;
  const r = sampleRate / SR, out = new Float32Array(Math.floor(n / r));
  // passa-baixa simples antes de reduzir
  let y = 0; const a = Math.exp((-2 * Math.PI * 9000) / sampleRate);
  for (let i = 0; i < n; i++) { y = (1 - a) * mono[i] + a * y; mono[i] = y; }
  for (let i = 0; i < out.length; i++) { const x = i * r, k = Math.floor(x), f = x - k; out[i] = mono[k] * (1 - f) + (mono[k + 1] ?? 0) * f; }
  return out;
}

/**
 * YIN de um quadro: devolve { hz, conf } (conf = 1 − aperiodicidade) ou null.
 * buf: amostras, W: janela, tauMin/tauMax em amostras, sr: taxa (padrão 22,05 kHz).
 */
export function yin(buf, off, W, tauMin, tauMax, d = new Float32Array(tauMax + 1), sr = SR) {
  d[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const v = buf[off + i] - buf[off + i + tau]; s += v * v; }
    run += s;
    d[tau] = run ? (s * tau) / run : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < 0.15) { while (t + 1 <= tauMax && d[t + 1] < d[t]) t++; tau = t; break; }
  }
  if (tau < 0) { // sem mínimo abaixo do limiar: o menor, se razoável
    let best = 1;
    for (let t = tauMin; t <= tauMax; t++) if (d[t] < best) { best = d[t]; tau = t; }
    if (best > 0.35) return null;
  }
  const a = d[tau - 1] ?? d[tau], b = d[tau], c = d[tau + 1] ?? d[tau];
  const den = a + c - 2 * b, shift = den ? (a - c) / (2 * den) : 0;
  return { hz: sr / (tau + shift), conf: 1 - b };
}

/** Curva de altura e energia: [{ t, midi|null, conf, db }] a cada 256 amostras (~11,6 ms). */
export async function pitchTrack(x, { hop = 256, W = 1024, fmin = 70, fmax = 1400, onProgress = () => {} } = {}) {
  const tauMin = Math.floor(SR / fmax), tauMax = Math.ceil(SR / fmin), d = new Float32Array(tauMax + 1), out = [];
  const N = x.length - W - tauMax - 1;
  for (let off = 0, k = 0; off < N; off += hop, k++) {
    let e = 0;
    for (let i = 0; i < W; i++) e += x[off + i] * x[off + i];
    const db = 10 * Math.log10(e / W + 1e-12);
    const p = db > -60 ? yin(x, off, W, tauMin, tauMax, d) : null;
    out.push({ t: (off + W / 2) / SR, midi: p ? 69 + 12 * Math.log2(p.hz / 440) : null, conf: p ? p.conf : 0, db });
    if (k % 200 === 199) { onProgress(off / N); await new Promise((r) => setTimeout(r)); }
  }
  return out;
}

const median = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };

/**
 * Notas a partir da curva: [{ t, dur, midi, bend?, legato?, conf }].
 * Separa nota nova quando a altura salta (mais de ~0,6 semitom de um quadro para o outro, e fica)
 * ou quando há um ataque (subida de energia); subida gradual dentro da nota vira bend.
 */
export function segment(track, { minDur = 0.05 } = {}) {
  if (!track.length) return [];
  const top = Math.max(...track.map((f) => f.db)), gate = Math.max(-55, top - 38);
  const voiced = (f) => f.midi != null && f.db > gate && f.conf > 0.6;
  const notes = [];
  let cur = null, gapN = 0;
  const close = () => {
    if (!cur) return;
    const ps = cur.ps;
    const dur = cur.end - cur.t;
    if (dur >= minDur && ps.length >= 3) {
      const head = ps.slice(ps.length > 8 ? 1 : 0, Math.max(3, Math.min(7, Math.ceil(ps.length * 0.3)))); // o começo (antes de um bend)
      const base = Math.round(median(head));
      const hi = ps.slice(Math.floor(ps.length * 0.2)).sort((a, b) => b - a);
      const peak = hi.length ? median(hi.slice(0, Math.max(1, Math.ceil(hi.length * 0.3)))) : base; // o alto do bend, sem picos de um quadro
      const n = { t: cur.t, dur, midi: base, conf: cur.conf / ps.length, legato: cur.legato };
      const prev = notes[notes.length - 1];
      // harmônico da nota anterior aparecendo no fim dela (sem ataque, curtinho): não é nota
      if (cur.legato && dur < 0.1 && prev && [12, 19, 24].includes(Math.abs(base - prev.midi)) && cur.t - (prev.t + prev.dur) < 0.05) { cur = null; return; }
      const up = peak - base;
      if (up >= 0.8 && ps[ps.length - 1] - base > 0.5) n.bend = Math.min(3, Math.round(up));
      notes.push(n);
    }
    cur = null;
  };
  for (let i = 0; i < track.length; i++) {
    const f = track[i];
    if (!voiced(f)) { gapN++; if (gapN >= 3) close(); continue; }
    gapN = 0;
    const rise = i >= 4 ? f.db - Math.min(track[i - 1].db, track[i - 2].db, track[i - 3].db, track[i - 4].db) : 0;
    const onset = rise > 4;
    if (!cur) { cur = { t: f.t, end: f.t, ps: [f.midi], conf: f.conf }; continue; }
    const last = cur.ps[cur.ps.length - 1];
    const jump = Math.abs(f.midi - last) > 0.6;
    // salto que se mantém nos próximos quadros (não é ruído de um quadro só)
    const stays = jump && [1, 2].every((k) => track[i + k] && track[i + k].midi != null && Math.abs(track[i + k].midi - f.midi) < 0.6);
    const octaveGlitch = jump && Math.abs(Math.abs(f.midi - last) - 12) < 0.5 && !stays;
    if (octaveGlitch || (jump && !stays)) continue;
    if (stays || (onset && cur.end - cur.t > 0.06)) {
      close();
      cur = { t: f.t, end: f.t, ps: [f.midi], conf: f.conf, legato: stays && Math.max(rise, ...[1, 2, 3].map((k) => (track[i + k]?.db ?? -99) - track[i - 1].db)) < 1.5 }; // sem ataque: ligado
      continue;
    }
    cur.ps.push(f.midi); cur.end = f.t; cur.conf += f.conf;
  }
  close();
  return notes;
}

/** Andamento provável pelos ataques (autocorrelação dos intervalos), entre 60 e 180 bpm. */
export function guessBpm(notes) {
  if (notes.length < 4) return 90;
  const on = notes.map((n) => n.t);
  let best = 90, score = -1;
  for (let bpm = 60; bpm <= 180; bpm++) {
    const st = 60 / bpm / 4;
    let s = 0;
    for (const t of on) { const r = (t - on[0]) / st; s += 1 - 2 * Math.abs(r - Math.round(r)); }
    s += bpm >= 70 && bpm <= 140 ? notes.length * 0.05 : 0; // leve preferência por andamentos comuns
    if (s > score) { score = s; best = bpm; }
  }
  return best;
}

/**
 * Quantiza e põe na tab: devolve notas { s, d, str, fret, tech?, bend? } a partir da semicolcheia `at`.
 * t0: tempo (s) do 1º tempo do trecho (padrão: o primeiro ataque).
 */
export function toTabNotes(notes, { bpm, tuning, at = 0, t0 = null, prefer = null }) {
  if (!notes.length) return [];
  const st = 60 / bpm / 4, z = t0 ?? notes[0].t;
  const q = [];
  for (const n of notes) {
    const s = at + Math.round((n.t - z) / st);
    if (s < 0) continue;
    const prev = q[q.length - 1];
    if (prev && prev.s === s) { if (n.dur > prev.dur) q[q.length - 1] = { ...n, s }; continue; } // duas na mesma semicolcheia: fica a mais longa
    q.push({ ...n, s });
  }
  const fing = fingerLine(q.map((n) => ({ midi: n.midi, s: n.s })), tuning, { prefer });
  const out = [];
  q.forEach((n, i) => {
    const p = fing[i];
    if (!p) return;
    const o = { s: n.s, d: 1, _d: Math.max(1, Math.round(n.dur / st)), str: p.str, fret: p.fret };
    const prev = out[out.length - 1];
    if (n.bend) { o.tech = 'b'; o.bend = n.bend; }
    else if (n.legato && prev && prev.str === p.str && prev.s >= n.s - 2) o.tech = p.fret > prev.fret ? 'h' : 'p';
    out.push(o);
  });
  fillDurations(out);
  out.forEach((o) => { o.d = Math.min(o.d, o._d); delete o._d; }); // até a próxima nota, sem passar do que soou
  return out;
}

/** Do áudio à tab: { notes (da tab), raw (notas em segundos), bpm }. */
export async function transcribe(channels, sampleRate, { bpm = null, tuning, at = 0, onProgress } = {}) {
  const x = toMono22(channels, sampleRate);
  const track = await pitchTrack(x, { onProgress });
  const raw = segment(track);
  const tempo = bpm || guessBpm(raw);
  return { raw, bpm: tempo, notes: toTabNotes(raw, { bpm: tempo, tuning, at }) };
}
export { STEPS };
