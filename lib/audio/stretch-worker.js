// Worker: muda velocidade e tom de uma faixa (stretch.js) sem travar a página.
import { speedAndPitch } from './stretch.js';

self.onmessage = (e) => {
  const { id, x, speed, semis } = e.data;
  try {
    const y = speedAndPitch(x, speed, semis, { onProgress: (p) => self.postMessage({ id, progress: p }) });
    self.postMessage({ id, y }, [y.buffer]);
  } catch (err) { self.postMessage({ id, error: err.message || String(err) }); }
};
