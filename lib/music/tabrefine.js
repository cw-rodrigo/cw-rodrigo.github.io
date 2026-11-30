// Ajuste da tab pelo que você tocou: compara as notas da gravação (pela pedaleira ou microfone)
// com as da tab no mesmo trecho e corrige altura, ritmo, notas faltando e sobrando.
import { STEPS, midiOf, nearestPosition, positions, sortNotes, fillDurations } from './tab.js';

/**
 * tab: a tab; played: notas da gravação [{ t, dur, midi, bend? }] (segundos desde o 1º tempo do trecho);
 * from/to: trecho em semicolcheias; speed: fração do andamento em que você tocou.
 * opts.removeMissed: tira as notas da tab que você não tocou.
 * Devolve { tab (nova), stats: { ok, changed, added, moved, missed, offset } }.
 */
export function refineTab(tab, played, { from = 0, to = Infinity, speed = 1, removeMissed = false } = {}) {
  const st = 60 / (tab.bpm * speed) / 4;
  const inRange = tab.notes.filter((n) => n.s >= from && n.s < to);
  const tabT = (n) => (n.s - from) * st;
  // 1) atraso da gravação (placa de som, reação): o deslocamento que mais casa ataques com a tab
  let offset = 0, best = -1;
  for (let o = -0.25; o <= 0.35; o += 0.005) {
    let sc = 0;
    for (const p of played) {
      const t = p.t - o;
      for (const n of inRange) { const d = Math.abs(tabT(n) - t); if (d < st * 0.5) { sc += (1 - d / (st * 0.5)) * (midiOf(tab, n) === p.midi ? 2 : 1); } }
    }
    if (sc > best + 1e-9 || (Math.abs(sc - best) < 1e-9 && Math.abs(o) < Math.abs(offset))) { best = sc; offset = o; }
  }
  const out = tab.notes.filter((n) => n.s < from || n.s >= to).map((n) => ({ ...n, flag: undefined }));
  const used = new Set();
  const stats = { ok: 0, changed: 0, added: 0, moved: 0, missed: 0, offset };
  const pq = played.map((p) => ({ ...p, s: from + Math.round((p.t - offset) / st) })).filter((p) => p.s >= from && p.s < to);
  // 2) cada nota da tab procura a nota tocada mais perto (até meia colcheia de distância)
  const tabSorted = [...inRange].sort((a, b) => a.s - b.s);
  const refOf = (s) => { // posição da mão por perto (para escolher corda e casa de notas novas)
    const near = tabSorted.filter((n) => n.fret > 0).sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
    return near ? { str: near.str, fret: near.fret } : null;
  };
  const chords = new Map(); // notas da tab na mesma posição (acordes): a gravação só vê uma
  for (const n of tabSorted) chords.set(n.s, (chords.get(n.s) || 0) + 1);
  for (const n of tabSorted) {
    let k = -1, bd = Infinity;
    pq.forEach((p, i) => {
      if (used.has(i)) return;
      const d = Math.abs(p.s - n.s) + (p.midi === midiOf(tab, n) ? 0 : 0.6);
      if (Math.abs(p.s - n.s) <= 2 && d < bd) { bd = d; k = i; }
    });
    if (k < 0) {
      if (chords.get(n.s) > 1) { out.push({ ...n, flag: undefined }); continue; } // acorde: não dá para conferir nota a nota
      stats.missed++;
      if (!removeMissed) out.push({ ...n, flag: 'missed' });
      continue;
    }
    used.add(k);
    const p = pq[k], m = midiOf(tab, n);
    const o = { ...n };
    let flag = 'ok';
    if (p.midi !== m) {
      const pos = n.fret + (p.midi - m) >= 0 && n.fret + (p.midi - m) <= 22 && Math.abs(p.midi - m) <= 4 ? { str: n.str, fret: n.fret + (p.midi - m) } : nearestPosition(p.midi, tab.tuning, n);
      if (pos) { o.str = pos.str; o.fret = pos.fret; flag = 'changed'; o.was = `${n.fret}`; }
    }
    if (p.s !== n.s && !out.some((x) => x.s === p.s && x.str === o.str) && !tabSorted.some((x) => x !== n && x.s === p.s)) { o.s = p.s; if (flag === 'ok') flag = 'moved'; }
    if (p.bend && o.tech !== 'b') { o.tech = 'b'; o.bend = p.bend; if (flag === 'ok') flag = 'changed'; }
    if (!p.bend && o.tech === 'b') { delete o.tech; delete o.bend; if (flag === 'ok') flag = 'changed'; }
    stats[flag === 'ok' ? 'ok' : flag]++;
    o.flag = flag;
    out.push(o);
  }
  // 3) notas tocadas que não estão na tab
  pq.forEach((p, i) => {
    if (used.has(i) || p.dur < 0.06) return;
    if (out.some((x) => x.s === p.s)) return;
    const pos = nearestPosition(p.midi, tab.tuning, refOf(p.s)) || positions(p.midi, tab.tuning)[0];
    if (!pos) return;
    const o = { s: p.s, d: 2, str: pos.str, fret: pos.fret, flag: 'new' };
    if (p.bend) { o.tech = 'b'; o.bend = p.bend; }
    out.push(o);
    stats.added++;
  });
  sortNotes(out);
  // durações do trecho: até a próxima nota, sem passar do que soou
  const seg = out.filter((n) => n.s >= from && n.s < to);
  const durOf = new Map(seg.map((n) => [n, n.d]));
  fillDurations(seg);
  for (const n of seg) n.d = Math.max(1, Math.min(n.d, Math.max(durOf.get(n) || 1, 1)));
  return { tab: { ...tab, notes: out, bars: Math.max(tab.bars, Math.ceil((Math.max(0, ...out.map((n) => n.s + 1))) / STEPS)), updated: Date.now() }, stats };
}

/** Texto curto do resultado. */
export function refineSummary(s) {
  const parts = [`${s.ok} certa${s.ok === 1 ? '' : 's'}`];
  if (s.changed) parts.push(`${s.changed} corrigida${s.changed === 1 ? '' : 's'}`);
  if (s.moved) parts.push(`${s.moved} no ritmo ajustado`);
  if (s.added) parts.push(`${s.added} nova${s.added === 1 ? '' : 's'}`);
  if (s.missed) parts.push(`${s.missed} que você não tocou`);
  return parts.join(', ') + ` · atraso compensado: ${Math.round(s.offset * 1000)} ms`;
}
