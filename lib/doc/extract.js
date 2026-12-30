// Dados de uma foto para os campos de um modelo: OCR (Tesseract.js, no navegador) e o casamento
// do texto lido com os campos — pelos rótulos ("Nome: …") e por formatos conhecidos (CPF, data,
// telefone, e-mail, CEP, valores). Sempre só sugestões: a pessoa revisa antes de aplicar.

const TJS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist';
export const OCR_PATHS = {
  lib: `${TJS}/tesseract.esm.min.js`,
  workerPath: `${TJS}/worker.min.js`,
  corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
  langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/por@1.0.0/4.0.0_best_int',
};

let worker = null;
/** Lê o texto de uma imagem (Blob, File ou URL). Devolve { text, lines: [{ text, conf }] }. */
export async function ocr(image, { onProgress = () => {} } = {}) {
  if (!worker) {
    const T = (await import(/* @vite-ignore */ OCR_PATHS.lib)).default;
    worker = await T.createWorker('por', 1, {
      workerPath: OCR_PATHS.workerPath, corePath: OCR_PATHS.corePath, langPath: OCR_PATHS.langPath,
      logger: (m) => { if (m.status) onProgress(m.status, m.progress || 0); },
    });
  }
  const { data } = await worker.recognize(await prepImage(image));
  const lines = (data.lines || []).map((l) => ({ text: l.text.replace(/\s+/g, ' ').trim(), conf: l.confidence })).filter((l) => l.text);
  return { text: data.text || '', lines: lines.length ? lines : (data.text || '').split('\n').map((t) => ({ text: t.trim(), conf: 0 })).filter((l) => l.text) };
}
export async function stopOcr() { if (worker) { await worker.terminate(); worker = null; } }

/** Reduz fotos muito grandes (o OCR fica mais rápido e não piora). */
async function prepImage(image) {
  if (typeof image === 'string' || typeof createImageBitmap !== 'function') return image;
  const bmp = await createImageBitmap(image);
  const max = 2400, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.convertToBlob({ type: 'image/png' });
}

// ---------------------------------------------------------------- casamento com os campos
export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function bigrams(s) { const t = ` ${s} `, out = []; for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2)); return out; }
/** Semelhança de Dice entre dois textos (0..1), sem acentos nem pontuação. */
export function similar(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b), m = new Map();
  for (const x of A) m.set(x, (m.get(x) || 0) + 1);
  let hit = 0;
  for (const x of B) { const c = m.get(x); if (c) { hit++; m.set(x, c - 1); } }
  return (2 * hit) / (A.length + B.length);
}

export const PATTERNS = [
  { id: 'cpf', words: ['cpf'], re: /\b\d{3}\.?\d{3}\.?\d{3}[-.\s]?\d{2}\b/ },
  { id: 'cnpj', words: ['cnpj'], re: /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/ },
  { id: 'email', words: ['email', 'e mail', 'correio'], re: /[\w.+-]+@[\w-]+\.[\w.-]+/ },
  { id: 'data', words: ['data', 'nascimento', 'emissao', 'vencimento', 'validade', 'dia'], re: /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/ },
  { id: 'cep', words: ['cep'], re: /\b\d{5}-?\d{3}\b/ },
  { id: 'telefone', words: ['telefone', 'celular', 'fone', 'whatsapp', 'contato', 'tel'], re: /(?:\+?55\s?)?\(?\b\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/ },
  { id: 'valor', words: ['valor', 'total', 'preco', 'quantia', 'subtotal', 'r'], re: /R\$\s?\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\b\d{1,3}(?:\.\d{3})*,\d{2}\b/ },
];
const patternOf = (field) => {
  const n = norm(`${field.label} ${field.key}`);
  return PATTERNS.find((p) => p.words.some((w) => new RegExp(`\\b${w}\\b`).test(n))) || null;
};

/** Pares rótulo → valor do texto lido ("Nome: Maria", ou "Nome" numa linha e "Maria" na seguinte). */
export function pairs(lines) {
  const out = [];
  lines.forEach((l, i) => {
    const m = /^([^:]{1,40}):\s*(.+)$/.exec(l.text);
    if (m) out.push({ label: m[1].trim(), value: m[2].trim(), line: i });
    else if (/:\s*$/.test(l.text) && lines[i + 1]) out.push({ label: l.text.replace(/:\s*$/, '').trim(), value: lines[i + 1].text, line: i + 1 });
    else if (lines[i + 1] && l.text.length <= 30 && !/\d/.test(l.text)) out.push({ label: l.text, value: lines[i + 1].text, line: i + 1, weak: true });
  });
  return out;
}

/**
 * Sugere valores para os campos de texto (não mexe nos rótulos do modelo).
 * Devolve [{ key, value, from: 'rótulo' | 'formato', line }] e as linhas que sobraram.
 */
export function matchFields(fields, lines) {
  const targets = fields.filter((f) => f.kind === 'text' && f.role !== 'label');
  const P = pairs(lines), usedLines = new Set(), out = [];
  const name = (f) => f.label.replace(/^Rótulo:\s*/, '');
  // 1) pelos rótulos: a melhor combinação primeiro
  const cands = [];
  for (const f of targets) for (const p of P) {
    const s = Math.max(similar(name(f), p.label), similar(f.key, p.label)) - (p.weak ? 0.15 : 0);
    if (s >= 0.62) cands.push({ f, p, s });
  }
  cands.sort((a, b) => b.s - a.s);
  const done = new Set();
  for (const c of cands) {
    if (done.has(c.f.key) || usedLines.has(c.p.line)) continue;
    done.add(c.f.key); usedLines.add(c.p.line);
    out.push({ key: c.f.key, value: c.p.value, from: 'rótulo', line: c.p.line });
  }
  // 2) pelo formato (CPF, data, telefone…) nos campos que ainda não têm valor
  for (const f of targets) {
    if (done.has(f.key)) continue;
    const pt = patternOf(f);
    if (!pt) continue;
    const i = lines.findIndex((l, k) => !usedLines.has(k) && pt.re.test(l.text));
    if (i < 0) continue;
    usedLines.add(i); done.add(f.key);
    out.push({ key: f.key, value: lines[i].text.match(pt.re)[0], from: 'formato', line: i });
  }
  return { suggestions: out, rest: lines.map((l, i) => ({ ...l, i })).filter((l) => !usedLines.has(l.i)) };
}
