// Ajustes "de músico" (ganho, graves, reverb…) -> preset da M-VAVE MK-300 (mesmo formato de spec do resto
// do site, com os blocos da MK-300). Os nomes dos modelos são os do visor/editor da pedaleira.
import { curveAt } from '/lib/audio/tone.js';
import { TIERS, tierOf } from './tone.js';
import { MODULES, modelByName } from '/lib/mvave/mk300.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);

/** Amp e caixa por faixa de ganho (modelos da MK-300; leituras dos nomes pelo catálogo do mvave). */
function pickAmp(m) {
  const g = m.gain / 100;
  if (m.instrument === 'bass') return g < 0.45 ? { amp: '102ApSVT_BS', cab: '83AmpgSVT810' } : { amp: '103DgM900_BS', cab: '88DgD210C', ds: true };
  const t = tierOf(g), bright = m.treble + m.presence / 2;
  if (t === 0) return bright > 2 ? { amp: '1J120_CL', cab: '77J120Rolnd' } : bright < -2 ? { amp: '33OR_CL', cab: '41OR_V30_212' } : { amp: '17FD_CH1', cab: '4DELUXE REV' };
  if (t === 1) return bright > 1 ? { amp: '29VXO_CL', cab: '17VOX_AC30' } : { amp: '18FD_CH1_HOT', cab: '69FenDeluX' };
  if (t === 2) return m.bass > 2 ? { amp: '23J800_OD', cab: '10MAR1960_412' } : { amp: '30VXO_OD', cab: '17VOX_AC30' };
  if (t === 3) return { amp: '24J800_DS', cab: '10MAR1960_412', ds: g > 0.72 };
  if (m.mid < -2) return { amp: '16MES_RED', cab: '11MESA_412_57', ds: true };
  if (bright > 2) return { amp: '67EHV5150_DS', cab: '53Pey5150', ds: true };
  return { amp: '85BOG_LEAD', cab: '5BOG_57', ds: true };
}
const REVERB = { Room: 'Room', Spring: 'Spring', 'Plate 1': 'Plate', Hall: 'Hall', Church: 'Hall stereo', Air: 'Cloud', Dream: 'Shimmer' };
function reverbModel(m) {
  if (m.reverbType && m.reverbType !== 'auto') return REVERB[m.reverbType] || 'Room';
  const rt = m.rt || 0.8;
  if (m.instrument !== 'bass' && m.gain < 30 && rt < 1.2 && rt > 0.5) return 'Spring';
  return rt < 0.5 ? 'Room' : rt < 1.2 ? 'Plate' : rt < 2.5 ? 'Hall' : 'Hall stereo';
}
const MOD = {
  chorus: ['Chorus', { Speed: 8, Depth: 45, Mix: 50 }],
  phaser: ['Phaser', { Speed: 6 }],
  flanger: ['Flanger', { Speed: 3, Depth: 50, Fb: 40, Mix: 50 }],
  tremolo: ['Tremolo', { Speed: 40, Depth: 60, Level: 50 }],
  vibe: ['Univibe', { Speed: 12, Depth: 50, Mix: 50 }],
  vibrato: ['Vibrato', { Speed: 40, Depth: 30 }],
};

/** Preset com os padrões do modelo, mais os valores dados. */
function block(map, key, name, on, params = {}) {
  const m = modelByName(map, key, name) || map.models[key][0];
  return { model: m.name, on, params: { ...Object.fromEntries(m.params.map((p) => [p.name, p.default])), ...params } };
}

export function buildSpecMk(m, map) {
  const g = m.gain / 100, t = tierOf(g), pick = pickAmp(m);
  const knob = (dev, k = 2) => Math.round(clamp(50 + k * dev, 10, 90));
  const blocks = {};
  // amp: ganho dentro da faixa e os controles de tom
  const tier = m.instrument === 'bass' ? { knob: [15, 70] } : TIERS[t];
  const lo = t > 0 ? TIERS[t - 1].max : 0;
  const local = m.instrument === 'bass' ? g : (g - lo) / (TIERS[t].max - lo);
  blocks.amp = block(map, 'amp', pick.amp, true, {
    Gain: Math.round(lerp(tier.knob[0], tier.knob[1], local)), Level: 60,
    Bass: knob(m.bass), Middle: knob(m.mid), Treble: knob(m.treble), Pres: knob(m.presence), Bright: m.treble > 1 ? 70 : 40,
  });
  blocks.cab = block(map, 'cab', pick.cab, true);
  // o resto da curva no equalizador (em dB)
  const dev = m.dev || [];
  const fix = (f, base) => (dev.length ? curveAt(dev, f) : 0) * 0.5 + base * 0.5;
  const db = (v) => Math.round(clamp(v * 0.8, -12, 12));
  if (m.instrument === 'bass') {
    const eq = { '50Hz': db(fix(50, m.bass)), '120Hz': db(fix(120, m.bass)), '400Hz': db(fix(400, m.mid)), '500Hz': db(fix(500, m.mid)), '800Hz': db(fix(800, m.mid)), '4.5kHz': db(fix(4500, m.treble)), '10k': db(fix(8000, m.presence)) };
    blocks.eq = block(map, 'eq', 'Bass EQ 7', Object.values(eq).some((v) => Math.abs(v) >= 3), eq);
  } else {
    const eq = { '100Hz': db(fix(100, m.bass)), '200Hz': db(fix(200, m.bass)), '400Hz': db(fix(400, m.mid)), '800Hz': db(fix(800, m.mid)), '1.6kHz': db(fix(1600, (m.mid + m.treble) / 2)), '3.2kHz': db(fix(3200, m.treble)) };
    blocks.eq = block(map, 'eq', 'Guitar EQ 6', Object.values(eq).some((v) => Math.abs(v) >= 3), eq);
  }
  // drive só para apertar o som nos ganhos altos (TS8 com pouco ganho e volume alto)
  blocks.ds = pick.ds
    ? (m.instrument === 'bass' ? block(map, 'ds', '38Black-BOX', true, { Gain: Math.round(lerp(20, 70, (g - 0.45) / 0.55)), Level: 50 }) : block(map, 'ds', '2TS8', true, { Gain: t >= 4 ? 10 : 25, Level: 75, Treble: knob(m.treble) }))
    : block(map, 'ds', '2TS8', false, { Gain: 30, Level: 60 });
  blocks.gate = block(map, 'gate', 'Hard Gate', g > 0.6, { Thd: Math.round(lerp(-70, -45, (g - 0.6) / 0.4)) });
  // FX: compressor, ou o oitavador (que na MK-300 fica no bloco FX)
  if (m.comp) blocks.fx = block(map, 'fx', 'Compress', true, { Sustain: 40, Attack: 50, Level: 55, Blend: 100 });
  else if (m.mod === 'octave') blocks.fx = block(map, 'fx', 'Octave', true, { 'High Level': 0, 'Low Level': 50, 'Dry Level': 60 });
  else blocks.fx = block(map, 'fx', 'Compress', false, { Sustain: 20, Level: 50 });
  const mod = MOD[m.mod];
  blocks.mod = mod ? block(map, 'mod', mod[0], true, mod[1]) : block(map, 'mod', 'Chorus', false);
  blocks.wah = block(map, 'wah', 'X-Wah', false);
  // delay (Time em ms; Mix 0–100)
  const beat = 60000 / (m.bpm || 100), mix = Math.round(m.delayMix ?? 20);
  const dly = {
    slap: ['Echo', { Time: 110, Fb: 5, Mix: mix + 5 }],
    tempo: ['Analog', { Time: Math.round(clamp(beat * 0.75, 20, 2000)), Fb: 30, Mix: mix }],
    quarter: ['Analog', { Time: Math.round(clamp(beat, 20, 2000)), Fb: 30, Mix: mix }],
    long: ['Clean', { Time: Math.round(clamp(beat * 1.5, 20, 2000)), Fb: 45, Mix: mix }],
  }[m.delay];
  blocks.dly = dly ? block(map, 'dly', dly[0], true, dly[1]) : block(map, 'dly', 'Clean', false);
  // reverb
  blocks.rev = block(map, 'rev', reverbModel(m), m.reverb >= 8, { Mix: Math.round(lerp(8, 45, m.reverb / 100)), Decay: Math.round(clamp(15 + 22 * (m.rt || 0.8), 10, 90)) });
  return { chain: [...MODULES].filter((k) => k !== 'vol'), preset_volume: 60, blocks };
}
