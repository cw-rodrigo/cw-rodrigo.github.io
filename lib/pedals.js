// As pedaleiras que o site conhece, com a mesma "cara" para o Timbres, a Pedaleira e o editor de tab:
// conectar, mandar um timbre, gravar num preset com cópia de segurança e achar a entrada de áudio USB.
import * as PMS from './pocketmaster/session.js';
import * as PMX from './pocketmaster/pm.js';
import * as MKS from './mvave/session.js';
import * as MKX from './mvave/mk300.js';

export const PEDALS = {
  pm: {
    id: 'pm', title: 'Sonicake Pocket Master', short: 'Pocket Master',
    session: PMS, labels: PMX.LABELS, modules: PMX.MODULES, find: PMX.modelByName,
    slots: PMX.USER_PRESETS, nameLen: PMX.NAME_LEN, cleanName: PMX.cleanName, slotLabel: PMX.slotLabel,
    audio: PMX.PEDAL_NAME, eqPerDb: 3, eqMax: 50, bluetooth: true,
    nameHint: 'Até 10 letras, sem acentos.',
    backupsAt: '<a href="#/ferramentas/pedaleira">Pedaleira → cópias de segurança</a>',
    /** Quais blocos dependem de cada controle geral (para descartar ajustes finos ao mexer nele). */
    owns: { tone: ['eq'], gain: ['amp', 'ir', 'drv'] },
    build: async () => (await import('/app/timbres/tone.js')).buildSpec,
  },
  mk300: {
    id: 'mk300', title: 'M-VAVE MK-300', short: 'MK-300',
    session: MKS, labels: MKX.LABELS, modules: MKX.MODULES, find: MKX.modelByName,
    slots: MKX.SLOTS, nameLen: MKX.NAME_LEN, cleanName: MKX.cleanName, slotLabel: MKX.slotLabel,
    audio: MKX.AUDIO_NAME, eqPerDb: 1, eqMax: 12, bluetooth: false,
    nameHint: 'Até 16 letras, sem acentos. O visor da MK-300 só mostra o nome novo depois de desligar e ligar.',
    backupsAt: '<a href="#/ferramentas/pedaleira?p=mk300">Pedaleira → MK-300 → cópias de segurança</a>',
    owns: { tone: ['eq'], gain: ['amp', 'cab', 'ds'] },
    build: async () => (await import('/app/timbres/tone-mk300.js')).buildSpecMk,
  },
};
export const pedalIds = Object.keys(PEDALS);
const KEY = 'pedal.current';
export function currentPedal() { try { return PEDALS[localStorage.getItem(KEY)] ? localStorage.getItem(KEY) : 'pm'; } catch { return 'pm'; } }
export function setCurrentPedal(id) { try { localStorage.setItem(KEY, id); } catch { /* ok */ } }
/** A pedaleira conectada agora (qualquer uma), para quem só precisa do áudio USB. */
export function connectedPedal() { return pedalIds.map((id) => PEDALS[id]).find((p) => p.session.device()) || null; }
/** Regex que acha a entrada de áudio de qualquer pedaleira conhecida. */
export const ANY_PEDAL_AUDIO = new RegExp(pedalIds.map((id) => PEDALS[id].audio.source).join('|'), 'i');
