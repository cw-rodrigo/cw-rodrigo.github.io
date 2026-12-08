// Tablatura: modelo, digitação automática (corda/casa), texto (exportar e colar) e notas para tocar.
// Modelo: { id, name, artist, bpm, tuning: [midi da 6ª corda … 1ª], bars, notes: [{ s, d, str, fret, tech?, bend?, flag? }] }
// s = posição em semicolcheias (16 por compasso 4/4), d = duração em semicolcheias,
// str = 0 (6ª corda, Mi grave) … 5 (1ª corda, mi agudo), tech: 'h' (ligado subindo), 'p' (ligado descendo),
// 'b' (bend de `bend` semitons), '/' e '\\' (slide). flag: marca do ajuste ('ok', 'changed', 'new', 'moved', 'missed').
export const STEPS = 16;
export const MAX_FRET = 22;
export const TUNINGS = {
  padrao: { name: 'Padrão (E A D G B E)', notes: [40, 45, 50, 55, 59, 64] },
  meio: { name: 'Meio tom abaixo (Eb)', notes: [39, 44, 49, 54, 58, 63] },
  dropd: { name: 'Drop D (D A D G B E)', notes: [38, 45, 50, 55, 59, 64] },
  tomabaixo: { name: 'Um tom abaixo (D G C F A D)', notes: [38, 43, 48, 53, 57, 62] },
  dropc: { name: 'Drop C (C G C F A D)', notes: [36, 43, 48, 53, 57, 62] },
};
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const pc = (m) => NAMES[((m % 12) + 12) % 12];
/** Nome de cada corda (da 6ª à 1ª); a 1ª em minúscula, como nas tabs. */
export function stringNames(tuning) { return tuning.map((m, i) => (i === tuning.length - 1 ? pc(m).toLowerCase() : pc(m))); }
export const NOTE_PT = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];
export const notePt = (m) => NOTE_PT[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);

export function newTab(o = {}) {
  return { id: o.id || 'tab-' + Math.random().toString(36).slice(2, 10), name: o.name || 'Nova tab', artist: o.artist || '', bpm: o.bpm || 90, tuning: o.tuning || [...TUNINGS.padrao.notes], bars: o.bars || 4, notes: o.notes || [], updated: Date.now() };
}
export const midiOf = (tab, n) => tab.tuning[n.str] + n.fret;
export const barsNeeded = (tab) => Math.max(tab.bars || 1, Math.ceil((Math.max(0, ...tab.notes.map((n) => n.s + 1))) / STEPS));
export const sortNotes = (notes) => notes.sort((a, b) => a.s - b.s || a.str - b.str);

/** Onde dá para tocar essa nota: [{ str, fret }]. */
export function positions(midi, tuning, maxFret = MAX_FRET) {
  const out = [];
  tuning.forEach((t, str) => { const f = midi - t; if (f >= 0 && f <= maxFret) out.push({ str, fret: f }); });
  return out;
}

/**
 * Digitação de uma linha melódica (Viterbi): escolhe corda e casa para cada nota com o menor
 * esforço — pouco movimento da mão, sem esticar demais, preferindo a região onde a frase já está.
 * notes: [{ midi, s }] em ordem. Devolve [{ str, fret }] (ou null se a nota não cabe no braço).
 */
export function fingerLine(notes, tuning, { prefer = null } = {}) {
  // notas que não cabem no braço (abaixo da corda mais grave ou acima da última casa) ficam de fora (null)
  const idx = [];
  notes.forEach((n, i) => { if (positions(n.midi, tuning).length) idx.push(i); });
  const out = new Array(notes.length).fill(null);
  if (!idx.length) return out;
  const fit = fingerPlayable(idx.map((i) => notes[i]), tuning, prefer);
  idx.forEach((i, k) => { out[i] = fit[k]; });
  return out;
}

function fingerPlayable(notes, tuning, prefer) {
  const cand = notes.map((n) => positions(n.midi, tuning));
  // custo de cada posição sozinha: casas altas e regiões longe da preferida custam um pouco mais
  const local = (p) => p.fret * 0.01 + (p.fret > 15 ? (p.fret - 15) * 0.3 : 0) + (prefer != null && p.fret ? Math.abs(p.fret - prefer) * 0.15 : 0);
  // estado = posição + onde a mão está (corda solta não move a mão: herda a posição anterior)
  let states = cand[0].map((p) => ({ p, hand: p.fret ? Math.max(1, p.fret - 1) : null, cost: local(p), prev: null }));
  const hist = [states];
  for (let i = 1; i < notes.length; i++) {
    const gap = Math.max(1, notes[i].s - notes[i - 1].s);
    const next = cand[i].map((p) => {
      let best = null;
      for (const q of states) {
        let c = q.cost;
        const h = q.hand;
        // a mão (o indicador) fica numa casa e alcança dela até 3 casas acima sem se mover
        let hand = h;
        if (p.fret === 0) c += 0.4;
        else if (h == null) hand = p.fret;
        else if (p.fret < h || p.fret > h + 3) {
          const nh = p.fret < h ? p.fret : p.fret - 3;
          c += 1 + Math.abs(nh - h) * 0.15;
          hand = nh;
        }
        c += Math.abs(p.str - q.p.str) * 0.05;
        if (p.str === q.p.str && gap <= 1 && Math.abs(p.fret - q.p.fret) > 5) c += 2; // salto rápido na mesma corda
        if (!best || c < best.cost) best = { p, hand, cost: c, prev: q };
      }
      best.cost += local(p);
      return best;
    });
    states = next;
    hist.push(states);
  }
  let s = states.reduce((a, b) => (b.cost < a.cost ? b : a));
  const out = new Array(notes.length);
  for (let i = notes.length - 1; i >= 0; i--) {
    out[i] = { ...s.p };
    s = s.prev;
  }
  return out;
}

/** Posição mais perto de uma referência (para trocar a nota sem mudar a mão de lugar). */
export function nearestPosition(midi, tuning, ref, taken = new Set()) {
  const ps = positions(midi, tuning).filter((p) => !taken.has(p.str));
  if (!ps.length) return null;
  const rf = ref?.fret || 5;
  ps.sort((a, b) => (Math.abs(a.fret - rf) + (ref && a.str === ref.str ? -0.5 : 0) + Math.abs(a.str - (ref?.str ?? 2)) * 0.3) - (Math.abs(b.fret - rf) + (ref && b.str === ref.str ? -0.5 : 0) + Math.abs(b.str - (ref?.str ?? 2)) * 0.3));
  return ps[0];
}

// ---------------------------------------------------------------- texto
const token = (n) => (n.tech === 'h' || n.tech === 'p' || n.tech === '/' || n.tech === '\\' ? n.tech : '') + n.fret + (n.tech === 'b' ? 'b' + (n.fret + (n.bend || 2)) : '');

/** Tab em texto (ASCII), 4 compassos por linha. */
export function toText(tab, { perLine = 4 } = {}) {
  const names = stringNames(tab.tuning), bars = barsNeeded(tab), W = Math.max(...names.map((x) => x.length));
  const at = new Map(tab.notes.map((n) => [n.s * 8 + n.str, n]));
  const lines = [`${tab.name}${tab.artist ? ' — ' + tab.artist : ''}`, `Afinação: ${names.join(' ')} · ${tab.bpm} bpm`, ''];
  for (let b0 = 0; b0 < bars; b0 += perLine) {
    const rows = names.map((nm) => nm.padEnd(W) + '|').reverse();
    for (let b = b0; b < Math.min(bars, b0 + perLine); b++) {
      for (let k = 0; k < STEPS; k++) {
        const s = b * STEPS + k;
        const toks = [5, 4, 3, 2, 1, 0].map((str) => { const n = at.get(s * 8 + str); return n ? token(n) : ''; });
        const w = Math.max(1, ...toks.map((t) => t.length)) + 1;
        toks.forEach((t, r) => { rows[r] += t.padEnd(w, '-').replace(/^$/, '-'); });
      }
      rows.forEach((_, r) => { rows[r] += '|'; });
    }
    lines.push(...rows, '');
  }
  return lines.join('\n');
}

/**
 * Lê uma tab colada em texto (linhas como "e|---0---3---|"). Cada trecho entre barras vira um
 * compasso de 16 semicolcheias, pela posição dos números na linha. Devolve { tuning?, notes, bars } ou null.
 */
export function parseText(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const isStr = (l) => /^\s*[A-Ga-g][#b]?\s*[|:]?[-0-9|hpbrx/\\~()<> ]*-[-0-9|hpbrx/\\~()<> ]*$/.test(l) && /-{2}/.test(l);
  const notes = [], names = [];
  let bar0 = 0;
  for (let i = 0; i + 5 < lines.length;) {
    const grp = lines.slice(i, i + 6);
    if (!grp.every(isStr)) { i++; continue; }
    if (!names.length) grp.forEach((l) => names.push(l.trim().match(/^[A-Ga-g][#b]?/)[0]));
    const bodies = grp.map((l) => l.trim().replace(/^[A-Ga-g][#b]?\s*[|:]?/, ''));
    // barras pela 1ª linha que tiver mais "|"
    const ref = bodies.reduce((a, b) => ((b.match(/\|/g) || []).length > (a.match(/\|/g) || []).length ? b : a));
    const cuts = [0];
    [...ref].forEach((c, k) => { if (c === '|') cuts.push(k + 1); });
    if (cuts[cuts.length - 1] < ref.length) cuts.push(ref.length + 1);
    let nb = 0;
    for (let c = 0; c + 1 < cuts.length; c++) {
      const a = cuts[c], e = cuts[c + 1] - 1, L = e - a;
      if (L < 3) continue;
      bodies.forEach((body, row) => {
        const str = 5 - row, seg = body.slice(a, e);
        const re = /([hp/\\])?(\d{1,2})(?:b(\d{1,2}))?/g;
        let m;
        while ((m = re.exec(seg))) {
          const fret = Number(m[2]);
          if (fret > 24) continue;
          const step = Math.min(STEPS - 1, Math.round((m.index + (m[1] ? 1 : 0)) / L * STEPS));
          const n = { s: (bar0 + nb) * STEPS + step, d: 2, str, fret };
          if (m[1]) n.tech = m[1];
          if (m[3]) { n.tech = 'b'; n.bend = Math.max(1, Math.min(3, Number(m[3]) - fret)); }
          if (!notes.some((x) => x.s === n.s && x.str === str)) notes.push(n);
        }
      });
      nb++;
    }
    bar0 += nb;
    i += 6;
  }
  if (!notes.length) return null;
  sortNotes(notes);
  fillDurations(notes);
  // afinação pelos nomes das cordas (cada uma na nota mais perto da afinação padrão)
  let tuning = null;
  if (names.length === 6) {
    const pcs = names.slice().reverse().map((x) => { const k = NAMES.findIndex((nm) => nm.toLowerCase() === x.toLowerCase()); return k >= 0 ? k : ({ db: 1, 'd#': 3, gb: 6, ab: 8, 'a#': 10 })[x.toLowerCase()] ?? -1; });
    if (pcs.every((k) => k >= 0)) tuning = TUNINGS.padrao.notes.map((m, i) => { let best = m, bd = 99; for (let d = -5; d <= 3; d++) if (((m + d) % 12 + 12) % 12 === pcs[i] && Math.abs(d) < bd) { bd = Math.abs(d); best = m + d; } return best; });
  }
  return { notes, bars: Math.max(1, bar0), tuning };
}

/** Duração de cada nota até a próxima (frases de uma nota por vez), no máximo um tempo e meio. */
export function fillDurations(notes, max = 6) {
  const starts = [...new Set(notes.map((n) => n.s))].sort((a, b) => a - b);
  for (const n of notes) { const nx = starts.find((s) => s > n.s); n.d = Math.max(1, Math.min(max, (nx ?? n.s + 4) - n.s)); }
  return notes;
}

/** Eventos para o sintetizador (segundos a partir de `from` semicolcheia), com bends (o bend do sintetizador vai de −1 a 1 = ±2 semitons). */
export function toEvents(tab, { from = 0, to = Infinity, t0 = 0, speed = 1 } = {}) {
  const st = 60 / (tab.bpm * speed) / 4, ev = [];
  for (const n of tab.notes) {
    if (n.s < from || n.s >= to) continue;
    const at = t0 + (n.s - from) * st, m = midiOf(tab, n), len = Math.max(0.08, n.d * st * 0.95);
    if (n.tech === 'b') {
      const up = Math.min(len * 0.4, 0.18);
      for (let k = 1; k <= 6; k++) ev.push({ type: 'bend', value: ((n.bend || 2) / 2) * (k / 6), at: at + 0.04 + (up * k) / 6 });
      ev.push({ type: 'bend', value: 0, at: at + len + 0.01 });
    }
    ev.push({ type: 'note', note: m, vel: n.tech === 'h' || n.tech === 'p' ? 70 : 100, at }, { type: 'off', note: m, at: at + len });
  }
  return ev;
}
