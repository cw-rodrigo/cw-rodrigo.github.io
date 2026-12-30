// Modelos HTML para preencher: acha os campos (marcações {{campo}} e data-campo, ou todo texto),
// aplica os valores e monta o documento final. Funções puras sobre um Document (DOMParser).
//
// Campo: { key, label, kind: 'text' | 'image', role?: 'label' | 'value', original, multiline }
// Valores: { [key]: texto | dataURL (imagem) }

const PH = /\{\{\s*([^{}]+?)\s*\}\}/g;
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'HEAD', 'svg', 'SVG']);
export const MARK = 'data-tf';      // span de texto editável
export const IMARK = 'data-tf-img'; // imagem editável

const human = (k) => { const s = String(k).replace(/[_\-.]+/g, ' ').replace(/([a-zà-ú])([A-Z])/g, '$1 $2').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** Tira scripts e eventos (o modelo é só aparência; nada dele roda na página). */
export function sanitize(doc) {
  doc.querySelectorAll('script, iframe, object, embed, base').forEach((e) => e.remove());
  doc.querySelectorAll('meta[http-equiv]').forEach((e) => e.remove());
  for (const el of doc.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name)) el.removeAttribute(a.name);
      else if (/^(href|src|action|formaction|xlink:href)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  }
  return doc;
}

function textNodes(doc) {
  const out = [], w = doc.createTreeWalker(doc.body || doc.documentElement, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    let p = n.parentNode, skip = false;
    while (p && p.nodeType === 1) { if (SKIP.has(p.nodeName) || p.namespaceURI === 'http://www.w3.org/2000/svg') { skip = true; break; } p = p.parentNode; }
    if (!skip) out.push(n);
  }
  return out;
}
const wrap = (doc, node, key) => { const s = doc.createElement('span'); s.setAttribute(MARK, key); node.parentNode.insertBefore(s, node); s.appendChild(node); return s; };

/**
 * Prepara o modelo: marca cada campo com data-tf / data-tf-img e devolve { doc, fields, mode }.
 * mode 'marcado' (há {{…}} ou data-campo) ou 'auto' (todo texto e toda imagem viram campos).
 */
export function prepare(html) {
  const doc = sanitize(new DOMParser().parseFromString(html, 'text/html'));
  const fields = new Map();
  const add = (f) => { if (!fields.has(f.key)) fields.set(f.key, f); return fields.get(f.key); };
  const marked = PH.test(doc.body?.innerHTML || '') || !!doc.querySelector('[data-campo]');
  PH.lastIndex = 0;
  if (marked) {
    // data-campo="chave" (texto do elemento, ou a imagem)
    for (const el of doc.querySelectorAll('[data-campo]')) {
      const key = el.getAttribute('data-campo').trim();
      if (!key) continue;
      const label = el.getAttribute('data-rotulo') || human(key);
      if (el.tagName === 'IMG') { el.setAttribute(IMARK, key); add({ key, label, kind: 'image', original: el.getAttribute('src') || '' }); continue; }
      const original = el.textContent;
      el.textContent = '';
      const s = doc.createElement('span');
      s.setAttribute(MARK, key); s.textContent = original;
      el.appendChild(s);
      add({ key, label, kind: 'text', original: clean(original), multiline: /\n/.test(original.trim()) || original.length > 80 });
    }
    // {{chave}} no texto
    for (const n of textNodes(doc)) {
      if (n.parentNode?.hasAttribute?.(MARK)) continue;
      const t = n.nodeValue;
      if (!PH.test(t)) { PH.lastIndex = 0; continue; }
      PH.lastIndex = 0;
      const frag = doc.createDocumentFragment();
      let last = 0, m;
      while ((m = PH.exec(t))) {
        if (m.index > last) frag.appendChild(doc.createTextNode(t.slice(last, m.index)));
        const [key, def = ''] = m[1].split('|').map((x) => x.trim()); // {{nome|valor padrão}}
        const s = doc.createElement('span');
        s.setAttribute(MARK, key); s.textContent = def;
        frag.appendChild(s);
        add({ key, label: human(key), kind: 'text', original: def });
        last = m.index + m[0].length;
      }
      if (last < t.length) frag.appendChild(doc.createTextNode(t.slice(last)));
      n.parentNode.replaceChild(frag, n);
    }
    // {{chave}} em src de imagem
    for (const img of doc.querySelectorAll('img[src*="{{"]')) {
      const m = /\{\{\s*([^{}|]+?)\s*(?:\|[^}]*)?\}\}/.exec(img.getAttribute('src'));
      if (!m) continue;
      img.setAttribute(IMARK, m[1]); img.removeAttribute('src');
      add({ key: m[1], label: human(m[1]), kind: 'image', original: '' });
    }
    return { doc, fields: [...fields.values()], mode: 'marcado' };
  }
  // automático: cada texto vira um campo; "Rótulo: valor" num texto só vira dois campos
  let k = 0, lastLabel = null;
  for (const n of textNodes(doc)) {
    const t = n.nodeValue;
    if (!t.trim()) continue;
    const m = /^(\s*)([^:\n]{1,40}?:\s*)(\S[\s\S]*)$/.exec(t);
    if (m && !/^\s*(https?|mailto|tel)\s*:/i.test(m[2]) && !/^\d{1,2}:$/.test(m[2].trim())) {
      const lab = n.splitText(m[1].length);
      const val = lab.splitText(m[2].length);
      const kl = 't' + ++k, kv = 't' + ++k;
      wrap(doc, lab, kl); wrap(doc, val, kv);
      const name = clean(m[2]).replace(/:$/, '');
      add({ key: kl, label: 'Rótulo: ' + name, kind: 'text', role: 'label', original: clean(m[2]) });
      add({ key: kv, label: name, kind: 'text', role: 'value', original: clean(m[3]), multiline: /\n/.test(m[3].trim()) || m[3].length > 80 });
      lastLabel = null;
      continue;
    }
    const key = 't' + ++k, text = clean(t);
    wrap(doc, n, key);
    const isLabel = /:\s*$/.test(text) && text.length <= 40;
    add({ key, label: isLabel ? 'Rótulo: ' + text.replace(/:\s*$/, '') : lastLabel ? lastLabel : text.length > 40 ? text.slice(0, 38) + '…' : text, kind: 'text', role: isLabel ? 'label' : lastLabel ? 'value' : undefined, original: text, multiline: text.length > 80 });
    lastLabel = isLabel ? text.replace(/:\s*$/, '') : null;
  }
  doc.querySelectorAll('img').forEach((img, i) => {
    const key = 'img' + (i + 1);
    img.setAttribute(IMARK, key);
    add({ key, label: img.getAttribute('alt') ? 'Imagem: ' + img.getAttribute('alt') : `Imagem ${i + 1}`, kind: 'image', original: img.getAttribute('src') || '' });
  });
  return { doc, fields: [...fields.values()], mode: 'auto' };
}

/** Aplica os valores nas marcas (campos sem valor ficam com o texto original do modelo). */
export function fill(doc, fields, values) {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  for (const s of doc.querySelectorAll(`[${MARK}]`)) {
    const f = byKey.get(s.getAttribute(MARK));
    const v = values[s.getAttribute(MARK)];
    if (s.dataset.tfOrig == null) s.dataset.tfOrig = s.textContent; // o texto do modelo, para voltar
    const text = v != null ? String(v) : s.dataset.tfOrig;
    if (s.textContent !== text) s.textContent = text;
    if (f?.multiline || /\n/.test(text)) s.style.whiteSpace = 'pre-wrap';
  }
  for (const img of doc.querySelectorAll(`[${IMARK}]`)) {
    const v = values[img.getAttribute(IMARK)];
    if (img.dataset.tfOrig == null) img.dataset.tfOrig = img.getAttribute('src') || '';
    const src = v || img.dataset.tfOrig;
    if (src) img.setAttribute('src', src); else img.removeAttribute('src');
  }
  return doc;
}

/** HTML final, sem as marcas de edição. */
export function finalHtml(doc) {
  const d = doc.cloneNode(true);
  d.getElementById('__tf-style')?.remove();
  for (const s of d.querySelectorAll(`[${MARK}]`)) {
    s.removeAttribute(MARK); s.removeAttribute('contenteditable'); s.removeAttribute('data-tf-orig'); s.removeAttribute('spellcheck');
    if (!s.getAttribute('style')) s.replaceWith(...s.childNodes); // volta a ser só texto
  }
  for (const i of d.querySelectorAll(`[${IMARK}]`)) { i.removeAttribute(IMARK); i.removeAttribute('data-tf-orig'); }
  return '<!DOCTYPE html>\n' + d.documentElement.outerHTML;
}

/** Páginas do documento: elementos .page, .pagina ou [data-pagina]; senão, o corpo inteiro. */
export function pages(doc) {
  const list = [...doc.querySelectorAll('.page, .pagina, [data-pagina]')].filter((e) => !e.parentElement.closest('.page, .pagina, [data-pagina]'));
  return list.length ? list : [doc.body];
}

/**
 * Junta ao HTML os arquivos que vieram com ele (imagens, CSS, fontes): troca as referências
 * relativas ("logo.png", "./img/logo.png", url(fonte.woff2)) pelo conteúdo embutido.
 * assets: { "img/logo.png": "data:…" }. CSS vira <style> no lugar do <link>.
 */
export function inlineAssets(html, assets, css = {}) {
  let out = html;
  for (const [name, text] of Object.entries(css)) {
    const base = name.split('/').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`<link[^>]+href=["'](?:\\.\\/)?(?:[^"']*\\/)?${base}["'][^>]*>`, 'gi'), `<style>${text}</style>`);
  }
  for (const [name, url] of Object.entries(assets)) {
    const base = name.split('/').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(["'(])(?:\\.\\/)?(?:[^"'()\\s]*\\/)?${base}(["')])`, 'g'), (m, a, b) => `${a}${url}${b}`);
  }
  return out;
}
