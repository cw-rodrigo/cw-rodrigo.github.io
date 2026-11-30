// Uma conexão com a MK-300 para o site todo e as cópias de segurança dos presets (no navegador e na conta).
import { MK300, loadMap, midiSupported, slotLabel, cleanName, SLOTS } from './mk300.js';
import { syncedStore, mergeArrays, mergeTombs } from '../core/sync.js';
import { uid } from '../core/ui.js';

export { midiSupported, slotLabel, cleanName, SLOTS };
export const canConnect = midiSupported;

export const backupStore = syncedStore('mk300', 'mk300.v1', { backups: [], deleted: {} }, (a, b) => {
  const deleted = mergeTombs(a.deleted, b.deleted);
  return { ...a, deleted, backups: mergeArrays(a.backups, b.backups, deleted, (x) => x.date || 0).sort((x, y) => y.date - x.date) };
});

let dev = null, connecting = null;
const listeners = new Set();
const emit = (type, data) => listeners.forEach((fn) => fn(type, data));
export function onDevice(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function device() { return dev?.connected ? dev : null; }
export const map = loadMap;
export const via = () => (dev?.connected ? 'usb' : null);

export async function connect() {
  if (dev?.connected) return dev;
  connecting ||= (async () => {
    const d = new MK300(await loadMap());
    d.on((type, data) => { if (type === 'disconnect') { dev = null; emit('disconnect'); return; } emit(type, data); });
    await d.connect();
    dev = d;
    emit('connect', d);
    d.readNames().catch(() => {}); // em segundo plano: os nomes chegam aos poucos
    return d;
  })();
  try { return await connecting; } finally { connecting = null; }
}
export function disconnect() { dev?.disconnect(); }
export function connectError(err) {
  if (err?.name === 'SecurityError' || err?.name === 'NotAllowedError') return 'Permissão negada. Libere o acesso a aparelhos MIDI (com SysEx) nas configurações do site e tente de novo.';
  return err?.message || 'Não consegui conectar à MK-300.';
}
export function connectButtonsHtml() {
  if (!midiSupported()) return '<div class="alert alert-secondary mb-0">Este navegador não conversa com aparelhos MIDI. Use o Chrome, o Edge ou o Opera no computador (no Firefox, só com a permissão de MIDI do site).</div>';
  return `<div class="d-flex flex-wrap gap-2"><button class="btn btn-primary" type="button" data-connect="usb"><i class="bi bi-usb-symbol"></i> Conectar a MK-300 pelo USB</button></div>
  <p class="small text-body-secondary mt-2 mb-0">Cabo USB-C de dados. Feche o editor M-EFCS (só um programa conversa com ela por vez). O navegador vai pedir permissão para aparelhos MIDI; nada é gravado sem você pedir.</p>`;
}
export function currentLabel() {
  if (!dev?.connected) return '';
  const i = dev.current;
  return i != null ? `${slotLabel(i)}${dev.names[i] ? ' ' + dev.names[i] : ''}` : 'conectada';
}

const b64 = (a) => btoa(String.fromCharCode(...a));
const unb64 = (s) => Array.from(atob(s), (c) => c.charCodeAt(0));
export function addBackup(slot, name, image) {
  const b = { id: uid(), slot, name, image: b64(image), date: Date.now() };
  backupStore.data.backups.unshift(b);
  backupStore.data.backups = backupStore.data.backups.slice(0, 40);
  backupStore.save();
  return b;
}
export function removeBackup(id) {
  backupStore.data.backups = backupStore.data.backups.filter((b) => b.id !== id);
  backupStore.data.deleted = { ...backupStore.data.deleted, [id]: Date.now() };
  backupStore.save();
}
/** Grava um timbre num preset, guardando antes uma cópia do que estava lá. */
export async function saveWithBackup(slot, name, spec) {
  const d = device();
  if (!d) throw new Error('A MK-300 não está conectada.');
  const before = await d.readSlot(slot);
  addBackup(slot, d.names[slot] || slotLabel(slot), before);
  await d.apply(spec);
  await d.save(slot, name);
  emit('names', d.names);
  return d;
}
export async function restoreBackup(b) {
  const d = device();
  if (!d) throw new Error('A MK-300 não está conectada.');
  const img = unb64(b.image);
  await d.writeImage(b.slot, img);
  d.names[b.slot] = String.fromCharCode(...img.slice(0, 20)).split('\0')[0].trim();
  emit('names', d.names);
}
