// Vários workers de velocidade/tom em paralelo (um por núcleo, até 4).
let pool = null, seq = 0;
const jobs = new Map();
function workers() {
  if (pool) return pool;
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  pool = Array.from({ length: n }, () => {
    const w = new Worker(new URL('./stretch-worker.js', import.meta.url), { type: 'module' });
    w.busy = 0;
    w.onmessage = (e) => {
      const j = jobs.get(e.data.id);
      if (!j) return;
      if ('progress' in e.data) { j.onProgress(e.data.progress); return; }
      jobs.delete(e.data.id); w.busy--;
      if (e.data.error) j.reject(new Error(e.data.error)); else j.resolve(e.data.y);
    };
    return w;
  });
  return pool;
}
/** Processa uma faixa (Float32Array) num worker livre. */
export function stretchTrack(x, speed, semis, onProgress = () => {}) {
  const ws = workers();
  const w = ws.reduce((a, b) => (b.busy < a.busy ? b : a));
  const id = ++seq;
  w.busy++;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject, onProgress });
    const copy = new Float32Array(x); // o original continua na página
    w.postMessage({ id, x: copy, speed, semis }, [copy.buffer]);
  });
}
/** Várias faixas de uma vez; onProgress(0..1) do conjunto. */
export async function stretchAll(tracks, speed, semis, onProgress = () => {}) {
  const prog = tracks.map(() => 0);
  const report = () => onProgress(prog.reduce((a, b) => a + b, 0) / tracks.length);
  return Promise.all(tracks.map((x, i) => stretchTrack(x, speed, semis, (p) => { prog[i] = p; report(); }).then((y) => { prog[i] = 1; report(); return y; })));
}
