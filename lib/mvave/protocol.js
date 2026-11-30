// Protocolo USB (SysEx) da M-VAVE MK-300. Portado do projeto mvave (MIT, João Paulo Faria,
// https://github.com/jpfaria/mvave — ver LICENSE nesta pasta), que o descobriu espionando o editor M-EFCS.
//
// Quadro: F0 00 32 | CLS | CMD(4) | 02 | FIELD(4) | SUB(4) | packed(payload + ck8) | F7
//   CLS  09 escrita, 0D leitura/resposta, 01 confirmação
//   CMD  41 leitura, 49 escreve 1 byte, 51 escreve 2 bytes (4 dígitos de 7 bits, little-endian)
//   FIELD posição em bytes no espaço de memória; SUB = (tamanho << 4) | espaço
//   payload + soma de verificação, empacotados LSB primeiro, 7 bits por byte de SysEx
// Espaços: 0 banco de presets (160 × 448 bytes), 1 preset em edição, 2 estado global (86 bytes),
// E comandos (carregar preset), F "commit" depois de gravar no banco.
export const CLS_WRITE = 0x09, CLS_READ = 0x0d, CLS_ACK = 0x01;
export const CMD_READ = 0x41, CMD_WRITE_U8 = 0x49, CMD_WRITE_U16 = 0x51;
export const SPACE_BANK = 0x0, SPACE_PRESET = 0x1, SPACE_STATUS = 0x2, SPACE_COMMAND = 0xe, SPACE_COMMIT = 0xf;
export const ACK = [0xf0, 0x00, 0x32, 0x01, 0x08, 0x00, 0x00, 0x00, 0x00, 0x7f, 0x01, 0xf7];
export const PRESET_SIZE = 448, SLOTS = 160, STATUS_SIZE = 86;

/** Bytes de 8 bits -> bytes de SysEx de 7 bits, LSB primeiro. */
export function pack7(data) {
  const out = [];
  let bits = 0, n = 0;
  for (const b of data) {
    bits |= b << n; n += 8;
    while (n >= 7) { out.push(bits & 0x7f); bits >>>= 7; n -= 7; }
  }
  if (n) out.push(bits & 0x7f);
  return out;
}
/** Inverso do pack7 (sobras com menos de 8 bits são descartadas). */
export function unpack7(data) {
  const out = [];
  let bits = 0, n = 0;
  for (const b of data) {
    bits |= (b & 0x7f) << n; n += 7;
    while (n >= 8) { out.push(bits & 0xff); bits >>>= 8; n -= 8; }
  }
  return out;
}
const u32x7 = (v) => [v & 0x7f, (v >>> 7) & 0x7f, (v >>> 14) & 0x7f, (v >>> 21) & 0x7f];
const fromU32x7 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14) | (b[o + 3] << 21);
const bytes4 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const sum = (a) => a.reduce((s, x) => s + x, 0);

export function checksum(field, length, space, payload) {
  const sub8 = ((length << 8) | (space << 4)) >>> 0;
  return (0xfb - (sum(payload) + sum(bytes4(field)) + sum(bytes4(sub8)))) & 0xff;
}

/** Monta um quadro. length = tamanho do que é endereçado (na escrita, = payload.length). */
export function build(cls, cmd, field, length, space, payload = []) {
  const ck = checksum(field, length, space, payload);
  return [0xf0, 0x00, 0x32, cls, ...u32x7(cmd), 0x02, ...u32x7(field), ...u32x7((length << 4) | space), ...pack7([...payload, ck]), 0xf7];
}

/** Lê um quadro recebido: { cls, cmd, field, length, space, payload } (ou null se não for da MK-300 / soma errada). */
export function parse(frame, verify = true) {
  const f = Array.from(frame);
  if (f[0] !== 0xf0 || f[1] !== 0x00 || f[2] !== 0x32 || f[f.length - 1] !== 0xf7 || f.length < 18) return null;
  const body = f.slice(3, -1);
  const sub = fromU32x7(body, 10);
  const dec = unpack7(body.slice(14));
  if (!dec.length) return null;
  const payload = dec.slice(0, -1), ck = dec[dec.length - 1];
  const out = { cls: body[0], cmd: fromU32x7(body, 1), field: fromU32x7(body, 6), length: sub >> 4, space: sub & 0xf, payload };
  if (verify && ck !== checksum(out.field, out.length, out.space, payload)) return null;
  return out;
}
export const isAck = (frame) => frame.length === ACK.length && ACK.every((b, i) => frame[i] === b);

export const read = (field, length, space = SPACE_PRESET) => build(CLS_READ, CMD_READ, field, length, space);
export const writeU8 = (field, value, space = SPACE_PRESET) => build(CLS_WRITE, CMD_WRITE_U8, field, 1, space, [value & 0xff]);
export const writeU16 = (field, value, space = SPACE_PRESET) => build(CLS_WRITE, CMD_WRITE_U16, field, 2, space, [value & 0xff, (value >> 8) & 0xff]);
/** Carrega o preset `index` (0 = [001]) no preset em edição. */
export const loadPreset = (index) => build(CLS_WRITE, CMD_WRITE_U8, index, 1, SPACE_COMMAND, [1]);
/** Grava a imagem de 448 bytes no banco (slot 0-based); depois mande COMMIT e carregue o slot. */
export const writeImage = (slot, image) => build(CLS_WRITE, CMD_READ | ((image.length / 16) << 7), slot * image.length, image.length, SPACE_BANK, image);
export const COMMIT = build(CLS_WRITE, CMD_READ, 0, 0, SPACE_COMMIT);
export const POLL = read(0, STATUS_SIZE, SPACE_STATUS);

// ---------------------------------------------------------------- preset (448 bytes)
export const BLOCK_IDS = { wah: 0, fx: 1, gate: 2, ds: 3, amp: 4, cab: 5, eq: 6, mod: 7, dly: 8, rev: 9, vol: 10 };
export const OFF = { name: 0x00, vol: 0x18, bpm: 0x1a, pan: 0x1c, chain: 0x20, on: 0x2b, model: 0x36, knobs: 0x42 };
export const knobOffset = (block, k) => OFF.knobs + 24 * block + 2 * k;
export const NAME_LEN = 20;
const i16 = (b, o) => { const v = b[o] | (b[o + 1] << 8); return v & 0x8000 ? v - 0x10000 : v; };
export function presetInfo(img) {
  const name = String.fromCharCode(...img.slice(0, NAME_LEN)).split('\0')[0];
  const blocks = {};
  for (const [key, id] of Object.entries(BLOCK_IDS)) blocks[key] = { id, on: !!img[OFF.on + id], model: img[OFF.model + id], knobs: Array.from({ length: 12 }, (_, k) => i16(img, knobOffset(id, k))) };
  return { name, volume: i16(img, OFF.vol), bpm: i16(img, OFF.bpm), chain: Array.from(img.slice(OFF.chain, OFF.chain + 11)), blocks };
}
export function setName(img, name) {
  const out = img.slice();
  for (let i = 0; i < NAME_LEN; i++) out[i] = i < name.length ? name.charCodeAt(i) & 0x7f : 0;
  return out;
}
