// M-VAVE MK-300 pelo USB (Web MIDI com SysEx): ler e mandar presets, trocar de preset, gravar no banco.
// O formato do "preset" (spec) é o mesmo do resto do site: { chain, preset_volume, blocks: { chave: { model, on, params } } },
// com as chaves dos blocos da MK-300 (gate, wah, fx, ds, amp, cab, eq, mod, dly, rev, vol).
import * as P from './protocol.js';

export const MODULES = ['gate', 'wah', 'fx', 'ds', 'amp', 'cab', 'eq', 'mod', 'dly', 'rev', 'vol'];
export const LABELS = { gate: 'Gate', wah: 'Wah', fx: 'FX', ds: 'Drive (DS)', amp: 'Amp', cab: 'Caixa (CAB)', eq: 'EQ', mod: 'Modulação', dly: 'Delay', rev: 'Reverb', vol: 'Volume' };
export const SLOTS = P.SLOTS;
export const NAME_LEN = 16; // o nome tem 20 bytes; o visor mostra bem até uns 16
export const PEDAL_NAME = /mk-?300|m-?vave|cuvave|usb composite device/i;
export const AUDIO_NAME = /mk-?300|m-?vave|usb-?audio/i;
export const slotLabel = (i) => String(i + 1).padStart(3, '0');
export const cleanName = (name) => String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, NAME_LEN);

// ---------------------------------------------------------------- catálogo -> mapa (mesmo formato do mapa da Pocket Master)
/** Faixa de cada botão (o catálogo traz só nomes e padrões). Valores crus, como a pedaleira guarda. */
function knobSpec(block, name, def) {
  if (name === 'Sync') return { type: 'switch', min: 0, max: 1, default: def ?? 0 };
  if (name === 'Time') return { min: 20, max: 2000, step: 1, unit: 'ms', default: def ?? 500 };
  if (name === 'Speed') return { min: 1, max: 100, step: 1, unit: '×0,1 Hz', default: def ?? 20 };
  if (block === 'eq') return { min: -15, max: 15, step: 1, unit: 'dB', default: def ?? 0 };
  if (name === 'Thd') return { min: -90, max: 0, step: 1, unit: 'dB', default: def ?? -60 };
  if (/Pitch|Semi/.test(name)) return { min: -24, max: 24, step: 1, unit: 'st', default: def ?? 0 };
  if (/^(Mode|T-Mode|Pattern|Stage|Lfo|Bits|Bit)$/.test(name)) return { min: 0, max: name === 'Bit' ? 16 : 20, step: 1, default: def ?? 0 };
  if (name === 'High Cut') return { min: 0, max: 127, step: 1, default: def ?? 117 };
  if (name === 'Reso') return { min: 0, max: 100, step: 1, default: def ?? 0 };
  return { min: 0, max: 100, step: 1, default: def ?? 50 };
}
let mapPromise = null;
export function loadMap() {
  mapPromise ||= fetch(new URL('./catalog.json', import.meta.url)).then((r) => r.json()).then((cat) => {
    const models = {};
    for (const b of cat.blocks) {
      const key = MODULES.find((k) => P.BLOCK_IDS[k] === b.id);
      models[key] = b.models.map((m) => ({
        name: m.name, index: m.index, // nomes como no visor (os números evitam nomes repetidos, ex.: 34OR_CRUNCH e 83OR_CRUNCH)
        params: m.knobs.map((k, i) => ({ name: k, alg: i, ...knobSpec(key, k, m.defaults?.[i]) })),
      }));
    }
    return { device: 'mk300', models };
  });
  return mapPromise;
}
export const modelByName = (map, key, name) => (map.models[key] || []).find((m) => m.name === name);
const modelByIndex = (map, key, index) => (map.models[key] || []).find((m) => m.index === index);

// ---------------------------------------------------------------- spec <-> imagem do preset
/** Imagem (448 bytes) -> spec. */
export function specFromImage(map, img) {
  const info = P.presetInfo(img);
  const blocks = {};
  for (const key of MODULES) {
    const b = info.blocks[key];
    const m = modelByIndex(map, key, b.model);
    blocks[key] = { model: m?.name || String(b.model), on: b.on, params: Object.fromEntries((m?.params || []).map((p) => [p.name, b.knobs[p.alg]])) };
  }
  const chain = [...new Set(info.chain.map((id) => MODULES.find((k) => P.BLOCK_IDS[k] === id)).filter(Boolean))];
  return { name: info.name, chain: chain.length === MODULES.length ? chain : [...MODULES], preset_volume: info.volume, bpm: info.bpm, blocks };
}

/**
 * Mensagens para levar o preset em edição de `prev` (o que está na pedaleira, se souber) até `spec`.
 * Ordem: modelo (a pedaleira volta os botões ao padrão do modelo), depois botões, depois liga/desliga.
 */
export function specFrames(map, spec, prev = null) {
  const out = [];
  if (spec.preset_volume != null && spec.preset_volume !== prev?.preset_volume) out.push(P.writeU16(P.OFF.vol, Math.round(spec.preset_volume)));
  for (const key of MODULES) {
    const b = spec.blocks[key];
    if (!b) continue;
    const id = P.BLOCK_IDS[key];
    const pb = prev?.blocks?.[key];
    const m = modelByName(map, key, b.model);
    const modelChanged = m && (!pb || pb.model !== b.model);
    if (modelChanged) out.push(P.writeU8(P.OFF.model + id, m.index));
    if (m) for (const p of m.params) {
      const v = b.params?.[p.name];
      if (v == null) continue;
      if (!modelChanged && pb && pb.params?.[p.name] === v) continue;
      out.push(P.writeU16(P.knobOffset(id, p.alg), Math.round(v) & 0xffff));
    }
    if (b.on != null && (!pb || modelChanged || !!pb.on !== !!b.on)) out.push(P.writeU8(P.OFF.on + id, b.on ? 1 : 0));
  }
  return out;
}

// ---------------------------------------------------------------- aparelho
export const midiSupported = () => typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;

export class MK300 {
  constructor(map) {
    this.map = map;
    this.via = 'usb';
    this.name = 'MK-300';
    this.names = Array(SLOTS).fill('');
    this.current = null;
    this.connected = false;
    this.listeners = new Set();
    this.waiters = new Set();
    this.queue = Promise.resolve();
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { this.listeners.forEach((fn) => fn(type, data)); }

  /** Acha a MK-300 entre as portas MIDI: pelo nome e, se não der, perguntando a cada porta (só leitura). */
  async connect() {
    const access = await navigator.requestMIDIAccess({ sysex: true });
    const ins = [...access.inputs.values()], outs = [...access.outputs.values()];
    const pairs = outs.map((o) => ({ out: o, inp: ins.find((i) => i.name === o.name) || ins.find((i) => PEDAL_NAME.test(i.name) && PEDAL_NAME.test(o.name)) })).filter((p) => p.inp);
    pairs.sort((a, b) => (PEDAL_NAME.test(b.out.name) ? 1 : 0) - (PEDAL_NAME.test(a.out.name) ? 1 : 0));
    for (const p of pairs) {
      this.attach(p.inp, p.out);
      try {
        const st = await this.read(0, P.STATUS_SIZE, P.SPACE_STATUS, 900);
        this.current = st[0];
        this.connected = true;
        this.name = p.out.name || 'MK-300';
        this.access = access;
        access.onstatechange = (e) => { if (e.port.state === 'disconnected' && (e.port === this.inp || e.port === this.out)) this.lost(); };
        this.emit('connect', this);
        this.poller = setInterval(() => this.pollStatus(), 1500);
        return this;
      } catch { this.detach(); }
    }
    throw Object.assign(new Error(pairs.length ? 'Achei portas MIDI, mas nenhuma respondeu como a MK-300. Confira o cabo USB (de dados) e se o editor M-EFCS está fechado.' : 'Nenhum aparelho MIDI encontrado. Ligue a MK-300 pelo cabo USB e tente de novo.'), { name: 'NotFoundError' });
  }
  attach(inp, out) {
    this.inp = inp; this.out = out;
    inp.onmidimessage = (e) => { const d = e.data; if (d[0] === 0xf0) for (const w of [...this.waiters]) w(d); };
  }
  detach() { if (this.inp) this.inp.onmidimessage = null; this.inp = this.out = null; }
  lost() { if (!this.connected) return; this.connected = false; clearInterval(this.poller); this.detach(); this.emit('disconnect'); }
  disconnect() { this.lost(); }

  /** Um comando por vez (a pedaleira responde em ordem). */
  exclusive(fn) { const r = this.queue.then(fn, fn); this.queue = r.catch(() => {}); return r; }
  waitFor(pred, timeout) {
    return new Promise((ok, no) => {
      const t = setTimeout(() => { this.waiters.delete(w); no(new Error('A MK-300 não respondeu.')); }, timeout);
      const w = (d) => { const r = pred(d); if (r) { clearTimeout(t); this.waiters.delete(w); ok(r === true ? d : r); } };
      this.waiters.add(w);
    });
  }
  sendRaw(frame) { this.out.send(frame); }
  /** Escrita com confirmação (quadros com soma errada são ignorados pela pedaleira, sem resposta). */
  write(frame, timeout = 1500) {
    return this.exclusive(async () => {
      const ack = this.waitFor((d) => P.isAck(d), timeout);
      this.sendRaw(frame);
      await ack;
    });
  }
  read(field, length, space = P.SPACE_PRESET, timeout = 2000) {
    return this.exclusive(async () => {
      const got = this.waitFor((d) => { const f = P.parse(d); return f && f.cls === P.CLS_READ && f.field === field && f.space === space && f.payload.length >= length ? f.payload.slice(0, length) : null; }, timeout);
      this.sendRaw(P.read(field, length, space));
      return got;
    });
  }

  async pollStatus() {
    if (!this.connected || this.busy) return;
    try {
      const st = await this.read(0, P.STATUS_SIZE, P.SPACE_STATUS, 1200);
      if (st[0] !== this.current) { this.current = st[0]; this.emit('preset', this.current); }
    } catch { /* ocupada */ }
  }
  async readEdit() { return this.read(0, P.PRESET_SIZE, P.SPACE_PRESET, 3000); }
  async readSlot(slot) { return this.read(slot * P.PRESET_SIZE, P.PRESET_SIZE, P.SPACE_BANK, 3000); }
  async readState() { return specFromImage(this.map, await this.readEdit()); }

  /** Nomes dos 160 presets: lê só os 20 bytes do nome de cada um (ou a imagem inteira, se precisar). */
  async readNames(onProgress) {
    for (let i = 0; i < SLOTS && this.connected; i++) {
      let bytes;
      try { bytes = await this.read(i * P.PRESET_SIZE, P.NAME_LEN, P.SPACE_BANK, 1200); } catch { bytes = (await this.readSlot(i)).slice(0, P.NAME_LEN); }
      this.names[i] = String.fromCharCode(...bytes).split('\0')[0].trim();
      if (i % 10 === 9 || i === SLOTS - 1) { onProgress?.(i + 1); this.emit('names', this.names); }
    }
    return this.names;
  }

  /** Carrega o preset `index` e espera a pedaleira dizer que ele é o atual. */
  async select(index) {
    this.busy = true;
    try {
      const t0 = Date.now();
      while (Date.now() - t0 < 8000) {
        try { await this.write(P.loadPreset(index)); } catch { /* ocupada: confere e tenta de novo */ }
        for (let k = 0; k < 5; k++) {
          try { const st = await this.read(0, P.STATUS_SIZE, P.SPACE_STATUS, 800); if (st[0] === index) { this.current = index; this.emit('preset', index); await new Promise((r) => setTimeout(r, 200)); return this.readState(); } } catch { /* ok */ }
          await new Promise((r) => setTimeout(r, 200));
        }
      }
      throw new Error(`A MK-300 não carregou o preset ${slotLabel(index)}.`);
    } finally { this.busy = false; }
  }

  /** Manda um timbre para o preset em edição (não grava). Com prev, manda só o que mudou. */
  async apply(spec, prev = null) {
    const frames = specFrames(this.map, spec, prev);
    for (const f of frames) await this.write(f);
    return frames.length;
  }

  /** Grava o preset em edição no banco, com nome, e carrega o slot (como o "Save to" do editor). */
  async save(slot, name) {
    this.busy = true;
    try {
      const img = P.setName(await this.readEdit(), cleanName(name) || 'Timbre');
      await this.writeImage(slot, img);
      this.names[slot] = cleanName(name);
      this.emit('names', this.names);
    } finally { this.busy = false; }
  }
  async writeImage(slot, img) {
    await this.write(P.writeImage(slot, img), 5000);
    await this.write(P.COMMIT, 5000);
    // a gravação na memória leva uns segundos; espera o slot ler de volta igual
    const t0 = Date.now();
    for (;;) {
      try { const back = await this.readSlot(slot); if (back.every((b, i) => b === img[i])) break; } catch { /* ocupada */ }
      if (Date.now() - t0 > 15000) throw new Error(`O preset ${slotLabel(slot)} não gravou (a MK-300 não leu de volta igual).`);
      await new Promise((r) => setTimeout(r, 500));
    }
    this.busy = false;
    await this.select(slot);
  }
}
