// Modelos HTML salvos neste aparelho (IndexedDB: podem ter imagens grandes embutidas).
// Registro: { id, name, html, values: { campo: valor }, updated }
import { idb } from '/lib/core/idb.js';
import { prepare } from '/lib/doc/template.js';

const listeners = new Set();
const bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel('modelos') : null;
bc?.addEventListener('message', (e) => listeners.forEach((fn) => fn(e.data)));
const emit = (id) => { listeners.forEach((fn) => fn(id)); bc?.postMessage(id); };

export const uid = () => 'm' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export const onModels = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export async function listModels() { return (await idb.all('templates')).sort((a, b) => b.updated - a.updated); }
export const getModel = (id) => idb.get('templates', id);
export async function saveModel(m) { m.updated = Date.now(); await idb.put('templates', m); emit(m.id); return m; }
export async function deleteModel(id) { await idb.del('templates', id); emit(id); }

/** Campos do modelo com o valor atual de cada um. */
export function modelFields(m) {
  const { fields, mode } = prepare(m.html);
  return { mode, fields: fields.map((f) => ({ ...f, value: m.values?.[f.key] ?? null })) };
}
