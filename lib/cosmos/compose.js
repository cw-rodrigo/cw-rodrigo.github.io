// Transforma uma receita (números + alturas + ritmo + timbre) em notas para o sintetizador do site,
// com a explicação de cada parte. Funções puras (o áudio fica com quem chama).
import { SOURCES, SCALES, RHYTHMS, PLANETS, PULSARS, SCHUMANN, noteName } from './sources.js';
import { presetParams } from '../synth/render.js';

const PHI = 1.6180339887;
const hzToNote = (hz) => 69 + 12 * Math.log2(hz / 440);

/** Timbres: motor + parâmetros; mod(hz) devolve ajustes por nota (para modular com uma frequência do cosmos). */
export const TIMBRES = {
  am_schumann: {
    name: 'AM pulsando na ressonância de Schumann', engine: 'am', params: { carWave: 0, modWave: 0, depth: 0.55, amMode: 0, aeA: 0.01, aeD: 0.6, aeS: 0.6, aeR: 0.8, cutoff: 6000 },
    mod: (hz) => ({ modRatio: SCHUMANN / hz, modFine: 0 }),
    about: `Síntese AM: um oscilador mexe no volume de outro. Aqui o modulador não acompanha a nota — fica sempre em ${SCHUMANN} Hz, a ressonância de Schumann: a frequência em que a cavidade entre o chão e a ionosfera “ressoa” com os raios do planeta inteiro (prevista por Winfried Schumann em 1952). Toda nota pulsa 7,83 vezes por segundo.`,
  },
  am_vela: {
    name: 'AM no ritmo do pulsar Vela', engine: 'am', params: { carWave: 1, modWave: 0, depth: 0.8, amMode: 0, aeA: 0.005, aeD: 0.8, aeS: 0.5, aeR: 0.6, cutoff: 5000 },
    mod: (hz) => ({ modRatio: PULSARS[3].hz / hz, modFine: 0 }),
    about: `Síntese AM com o modulador fixo em ${PULSARS[3].hz.toFixed(2)} Hz: a velocidade de rotação do pulsar Vela. Cada nota “pisca” como o feixe dele passando pela Terra.`,
  },
  fm_aureo: {
    name: 'FM com a proporção áurea', engine: 'fm', params: { ...presetParams('fm', 'Sino FM'), op2Ratio: PHI, op3Ratio: PHI * PHI, op4Ratio: PHI ** 3 },
    about: 'Síntese FM: um oscilador acelera e freia o outro. Com os osciladores em φ, φ² e φ³ da nota (números irracionais), os parciais nunca se alinham com a série harmônica — o som fica de sino, metálico, como um gongo.',
  },
  harmonicos: {
    name: 'Órgão de harmônicos', engine: 'additive', params: presetParams('additive', 'Coral de senos'),
    about: 'Síntese aditiva: soma senos nas frequências 1×, 2×, 3×… da nota, com volumes caindo como 1/n — a receita de Fourier (1822) para montar qualquer som periódico.',
  },
  marimba: {
    name: 'Marimba (modelo físico)', engine: 'physical', params: presetParams('physical', 'Marimba'),
    about: 'Modelagem física: a página simula uma barra de madeira vibrando, com os modos de vibração dela (que, numa barra, não seguem a série harmônica: 1 : 2,76 : 5,40…).',
  },
  sino: {
    name: 'Sino de igreja (modelo físico)', engine: 'physical', params: presetParams('physical', 'Sino de igreja'),
    about: 'Modelagem física de um sino: parciais inarmônicos que decaem em tempos diferentes, por isso o som muda enquanto some.',
  },
  pad: {
    name: 'Pad espacial (wavetable)', engine: 'wavetable', params: presetParams('wavetable', 'PWM pad'),
    about: 'Wavetable com várias vozes levemente desafinadas: um fundo largo e lento, bom para as escalas dos astros.',
  },
};

/** Receitas prontas (o usuário pode mudar qualquer parte). */
export const RECIPES = [
  { id: 'fib-orbita', title: 'Fibonacci em órbita', source: 'fibonacci', scale: 'planetas', rhythm: 'fibword', timbre: 'am_schumann', bpm: 84, count: 48, blurb: 'Fibonacci escolhe, entre as notas dos planetas, qual tocar; a Terra faz cada nota pulsar.' },
  { id: 'kepler', title: 'A harmonia dos mundos (Kepler)', source: 'kepler', scale: 'kepler', rhythm: 'kepler', timbre: 'harmonicos', bpm: 66, count: 48, blurb: 'Cada planeta canta o intervalo entre a sua velocidade mais lenta e a mais rápida, como Kepler calculou em 1619.' },
  { id: 'pi-pent', title: 'π em pentatônica', source: 'pi', scale: 'pentatonica', rhythm: 'cinquillo', timbre: 'marimba', bpm: 110, count: 64, blurb: 'Os dígitos de π numa marimba, no ritmo do cinquillo que sai do algoritmo de Euclides.' },
  { id: 'balmer', title: 'Acorde do hidrogênio', source: 'recaman', scale: 'balmer', rhythm: 'igual', timbre: 'fm_aureo', bpm: 96, count: 48, blurb: 'As cores do hidrogênio viram notas; a sequência de Recamán passeia por elas.' },
  { id: 'pulsares', title: 'Farol de pulsares', source: 'primes', scale: 'pulsares', rhythm: 'primos', timbre: 'am_vela', bpm: 100, count: 48, blurb: 'Rotação de estrelas de nêutrons como notas; os primos dão as notas e o espaço entre eles.' },
  { id: 'caos', title: 'Caos determinístico', source: 'logistic', scale: 'menor', rhythm: 'tresillo', timbre: 'pad', bpm: 92, count: 64, blurb: 'Uma conta simples que nunca se repete, num pad e no tresillo.' },
  { id: 'collatz', title: 'A montanha de Collatz', source: 'collatz', scale: 'harmonicos', rhythm: 'igual', timbre: 'sino', bpm: 120, count: 112, blurb: 'Os 111 passos do número 27 até chegar a 1, subindo pela série harmônica.' },
  { id: 'aurea', title: 'Tudo em φ', source: 'sqrt2', scale: 'aurea', rhythm: 'fibword', timbre: 'fm_aureo', bpm: 76, count: 48, blurb: 'Escala, ritmo e timbre feitos da proporção áurea; os dígitos de √2 escolhem as notas.' },
];

const KEPLER_ABOUT = 'Em “Harmonices Mundi” (1619), Johannes Kepler comparou a velocidade de cada planeta no ponto mais longe do Sol (afélio) e no mais perto (periélio): pela 2ª lei dele, essa razão é ((1+e)/(1−e))², onde e é a excentricidade da órbita. Ele ouviu nelas intervalos musicais. Com os dados de hoje: ' + PLANETS.map((p) => `${p.name} ${p.kepler.toFixed(3)}`).join(', ') + '. A Terra dá 1,069 — quase o semitom 16:15 (Kepler brincou que a Terra canta “mi-fá”, de miséria e fome); Marte, quase uma quinta; Júpiter, uma terça menor; Saturno, uma terça maior. Aqui cada planeta, na sua nota da oitava cósmica, alterna afélio e periélio; os mais lentos tocam notas mais longas.';

/**
 * Monta as notas. r: { source, scale, rhythm, timbre, bpm, count }.
 * Devolve { notes: [{ i, value, hz, t, dur, label }], seconds, about: { source, scale, rhythm, timbre } }.
 */
export function compose(r) {
  const spb = 60 / (r.bpm || 90);
  let notes = [];
  if (r.source === 'kepler') {
    let t = 0;
    for (const p of PLANETS) {
      const lo = p.f, hi = p.f * p.kepler, dur = Math.min(2, 0.35 + Math.log10(p.days) * 0.25); // mais longe do Sol, notas mais longas
      for (let k = 0; k < 6; k++) {
        const hz = k % 2 ? hi : lo;
        notes.push({ value: k % 2 ? 'periélio' : 'afélio', hz, t, dur, label: `${p.name} (${k % 2 ? 'periélio' : 'afélio'})` });
        t += dur;
      }
      t += 0.5;
    }
  } else {
    const S = SOURCES[r.source], sc = SCALES[r.scale].notes(), R = RHYTHMS[r.rhythm] || RHYTHMS.igual;
    const vals = S.values(r.count), durs = R.durs(r.count);
    let t = 0;
    vals.forEach((v, i) => {
      const idx = S.kind === 'unit' ? Math.min(sc.length - 1, Math.floor(Number(v) * sc.length)) : Number(BigInt(v) % BigInt(sc.length));
      const hz = sc[idx];
      notes.push({ value: typeof v === 'bigint' ? v.toString() : S.kind === 'unit' ? Number(v).toFixed(3) : v, idx, hz, t, dur: durs[i] ?? 0.5 });
      t += durs[i] ?? 0.5;
    });
  }
  notes = notes.map((n, i) => ({ ...n, i, t: n.t * spb, dur: n.dur * spb, ...noteName(n.hz) }));
  const last = notes[notes.length - 1];
  const S = SOURCES[r.source], sc = SCALES[r.scale];
  const size = sc ? sc.notes().length : 0;
  return {
    notes, seconds: last ? last.t + last.dur + 2.5 : 1,
    about: {
      source: r.source === 'kepler' ? KEPLER_ABOUT : S.about(size),
      scale: r.source === 'kepler' ? 'As notas são as dos próprios planetas na oitava cósmica (1/período orbital, dobrado até virar som), e a outra nota de cada um fica acima dela na razão de Kepler.' : sc.about(),
      rhythm: r.source === 'kepler' ? 'Cada planeta toca 3 vezes o seu par de notas; quanto maior a órbita, mais longa a nota (cresce com o logaritmo do período).' : (RHYTHMS[r.rhythm] || RHYTHMS.igual).about(),
      timbre: TIMBRES[r.timbre].about,
    },
  };
}

/** Eventos do sintetizador (notas fracionárias = frequência exata; param = modulação por nota). */
export function toEvents(notes, timbre, t0 = 0) {
  const T = TIMBRES[timbre], out = [];
  for (const n of notes) {
    const note = hzToNote(n.hz), at = t0 + n.t;
    if (T.mod) for (const [id, value] of Object.entries(T.mod(n.hz))) out.push({ type: 'param', id, value, at: at - 0.002 });
    out.push({ type: 'note', note, vel: 96, at }, { type: 'off', note, at: at + n.dur * 0.92 });
  }
  return out;
}
