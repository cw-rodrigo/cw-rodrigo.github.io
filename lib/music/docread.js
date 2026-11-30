// Lê documentos com listas ou letras de músicas (PDF, DOCX, TXT) e devolve linhas com dicas de
// formatação (tamanho da fonte, linha em branco antes, página) para songlist.parseDocument.
// PDF: pdf.js (Mozilla, Apache-2.0, em /lib/vendor/pdfjs). DOCX: lido direto (é um .zip com XML).
import { linesFromText } from './songlist.js';

export const ACCEPT = '.pdf,.txt,.text,.md,.cho,.chopro,.docx,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function readSongFile(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return readPdf(await file.arrayBuffer());
  if (name.endsWith('.docx')) return readDocx(await file.arrayBuffer());
  return linesFromText(await file.text());
}

async function readPdf(buf) {
  const pdfjs = await import('/lib/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/lib/vendor/pdfjs/pdf.worker.min.mjs';
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    // junta os pedaços de texto que estão na mesma altura numa linha
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || it.height || 10;
      let r = rows.find((q) => Math.abs(q.y - y) < Math.max(2, h * 0.45));
      if (!r) { r = { y, parts: [], size: 0 }; rows.push(r); }
      r.parts.push({ x, s: it.str, w: it.width || 0 });
      r.size = Math.max(r.size, h);
    }
    rows.sort((a, b) => b.y - a.y);
    const gaps = rows.slice(1).map((r, i) => rows[i].y - r.y).filter((g) => g > 0).sort((a, b) => a - b);
    const lineGap = gaps.length ? gaps[Math.floor(gaps.length * 0.3)] : 14;
    rows.forEach((r, i) => {
      r.parts.sort((a, b) => a.x - b.x);
      let text = '', end = null;
      for (const pt of r.parts) { if (end != null && pt.x - end > r.size * 0.15 && !text.endsWith(' ')) text += ' '; text += pt.s; end = pt.x + pt.w; }
      const t = text.replace(/\s{2,}/g, ' ').trim();
      if (!t) return;
      const gap = i ? rows[i - 1].y - r.y : Infinity;
      out.push({ text: t, size: r.size, page: p - 1, blankBefore: i === 0 || gap > lineGap * 1.55 });
    });
  }
  return out;
}

/** DOCX: descompacta word/document.xml e lê parágrafos, com o tamanho da fonte e os estilos de título. */
async function readDocx(buf) {
  const xml = await unzipEntry(new Uint8Array(buf), 'word/document.xml');
  if (!xml) throw new Error('não achei o texto deste .docx');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const out = [];
  let blank = true, page = 0;
  for (const p of doc.getElementsByTagNameNS(W, 'p')) {
    if (p.getElementsByTagNameNS(W, 'br').length && [...p.getElementsByTagNameNS(W, 'br')].some((b) => b.getAttributeNS(W, 'type') === 'page')) { page++; blank = true; }
    const text = [...p.getElementsByTagNameNS(W, 't')].map((t) => t.textContent).join('').trim();
    if (!text) { blank = true; continue; }
    const style = p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || '';
    const szs = [...p.getElementsByTagNameNS(W, 'sz')].map((s) => Number(s.getAttributeNS(W, 'val')) / 2).filter(Boolean);
    let size = szs.length ? Math.max(...szs) : 11;
    if (/^(title|t[ií]tulo)$/i.test(style)) size = Math.max(size, 22); // título do documento
    else if (/heading|t[ií]tulo|title/i.test(style)) size = Math.max(size, 16);
    out.push({ text, size, page, blankBefore: blank });
    blank = false;
  }
  return out;
}

/** Lê um arquivo de dentro de um .zip (formato do DOCX) com o descompactador do navegador. */
async function unzipEntry(u8, wanted) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const n = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
    const nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true);
    const local = dv.getUint32(off + 42, true);
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nlen));
    if (name === wanted) {
      const lnlen = dv.getUint16(local + 26, true), lxlen = dv.getUint16(local + 28, true);
      const data = u8.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
      if (method === 0) return dec.decode(data);
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([data]).stream().pipeThrough(ds);
      return await new Response(stream).text();
    }
    off += 46 + nlen + xlen + clen;
  }
  return null;
}
