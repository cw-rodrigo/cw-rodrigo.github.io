// Modelos HTML para preencher: acha os campos (marcações {{campo}} e data-campo, ou todo texto),
// aplica os valores e monta o documento final. Funções puras sobre um Document (DOMParser).
//
// Campo: { key, label, kind: 'text' | 'image', role?: 'label' | 'value', original, multiline }
// Valores: { [key]: texto | dataURL (imagem) }

const PH = /\{\{\s*([^{}]+?)\s*\}\}/g;
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'HEAD', 'svg', 'SVG']);
export const MARK = 'data-tf';      // span de texto editável
export const IMARK = 'data-tf-img'; // imagem editável

const human = (k) => { const s = String(k).replace(/[_\-.]+/g, ' ').replace(/([a-zà-ú])([A-Z])/g, '$1 $2').replace(/([a-zà-ú])(\d)/gi, '$1 $2').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** Tira scripts e eventos (o modelo é só aparência; nada dele roda na página). */
export function sanitize(doc) {
  doc.querySelectorAll('script, iframe, object, embed, base').forEach((e) => e.remove());
  doc.querySelectorAll('meta[http-equiv]').forEach((e) => e.remove());
  // folhas de estilo de outros sites (ex.: Google Fonts) com CORS, para a exportação conseguir embutir as fontes
  doc.querySelectorAll('link[rel~=stylesheet][href^="http"]').forEach((l) => l.setAttribute('crossorigin', 'anonymous'));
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
export function prepare(html, lists = null) {
  const doc = sanitize(new DOMParser().parseFromString(html, 'text/html'));
  const L = expandLists(doc, lists);
  sanitize(doc);
  const fields = new Map();
  const itemLabel = new Map();
  for (const l of L.lists) l.items.forEach((it, i) => itemLabel.set(it.id, `${i + 1}. ${l.components[it.comp]?.label || it.comp}`));
  const labelOf = (key) => { const d = key.indexOf('.'); return d > 0 && itemLabel.has(key.slice(0, d)) ? `${itemLabel.get(key.slice(0, d))} · ${human(key.slice(d + 1))}` : human(key); };
  const add = (f) => { const d = f.key.indexOf('.'); if (d > 0 && itemLabel.has(f.key.slice(0, d))) { f.item = f.key.slice(0, d); if (f.label === human(f.key)) f.label = labelOf(f.key); } if (!fields.has(f.key)) fields.set(f.key, f); return fields.get(f.key); };
  const marked = L.lists.length > 0 || PH.test(doc.body?.innerHTML || '') || !!doc.querySelector('[data-campo]');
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
    return { doc, fields: [...fields.values()], mode: 'marcado', lists: L.lists, defaults: L.defaults };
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
  return { doc, fields: [...fields.values()], mode: 'auto', lists: L.lists, defaults: L.defaults };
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
  markEmpty(doc);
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

/** [data-opcional] sem texto ganha data-vazio (o modelo esconde com CSS; na edição aparece apagado). */
export function markEmpty(root) {
  for (const el of root.querySelectorAll('[data-opcional]')) {
    if (el.textContent.trim()) el.removeAttribute('data-vazio'); else el.setAttribute('data-vazio', '');
  }
}

// ---------------------------------------------------------------- seções (listas de componentes)
// No modelo:
//   <div data-lista="escala" data-estilos="Normal=|Destaque vermelho=destaque">
//     <template data-componente="quarta" data-rotulo="Quarta (1 ministro)"> <div class="linha">…{{data}}…{{nome}}…</div> </template>
//     <div data-componente="quarta">…{{data|02/12}}…{{nome|IVERALDO}}…</div>   ← itens iniciais (valores padrão)
//   </div>
// Cada item vira { id, comp, style } e os campos dele ficam como "<id>.<campo>".
// Trocar o componente de um item mantém os valores dos campos de mesmo nome.

const itemId = (n) => 'i' + n;
/** Lê as listas do modelo: componentes, estilos e os itens iniciais (com os valores de cada um). */
export function readLists(doc) {
  const out = [];
  for (const el of doc.querySelectorAll('[data-lista]')) {
    const name = el.getAttribute('data-lista');
    const components = {};
    for (const t of el.querySelectorAll(':scope > template[data-componente]')) components[t.getAttribute('data-componente')] = { label: t.getAttribute('data-rotulo') || human(t.getAttribute('data-componente')), html: t.innerHTML.trim() };
    const styles = (el.getAttribute('data-estilos') || '').split('|').filter(Boolean).map((x) => { const [label, cls = ''] = x.split('='); return { label: label.trim(), cls: cls.trim() }; });
    const items = [];
    for (const c of el.querySelectorAll(':scope > [data-componente]:not(template)')) {
      const comp = c.getAttribute('data-componente');
      if (!components[comp]) { const x = c.cloneNode(true); x.removeAttribute('data-componente'); components[comp] = { label: human(comp), html: x.outerHTML }; }
      const style = styles.find((st) => st.cls && c.classList.contains(st.cls))?.cls || '';
      const values = {};
      c.innerHTML.replace(PH, (m, inner) => { const [k, def = ''] = inner.split('|').map((x) => x.trim()); values[k] = def; return m; });
      items.push({ comp, style, values });
    }
    out.push({ name, label: el.getAttribute('data-rotulo') || human(name), components, styles, items });
  }
  return out;
}

/** Itens iniciais do modelo no formato salvo: { lists: { nome: [{ id, comp, style }] }, values }. */
export function initialLists(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const lists = {}, values = {};
  let n = 0;
  for (const l of readLists(doc)) {
    lists[l.name] = l.items.map((it) => {
      const id = itemId(++n);
      for (const [k, v] of Object.entries(it.values)) values[`${id}.${k}`] = v;
      return { id, comp: it.comp, style: it.style };
    });
  }
  return { lists, values };
}
export const nextItemId = (lists) => itemId(1 + Math.max(0, ...Object.values(lists || {}).flat().map((it) => Number(it.id.slice(1)) || 0)));

/** Monta cada lista com os itens salvos (ou os do modelo) e devolve a descrição delas. */
function expandLists(doc, saved) {
  const read = readLists(doc);
  const defaults = {};
  const lists = [];
  let n = 0;
  for (const l of read) {
    const el = doc.querySelector(`[data-lista="${CSS.escape(l.name)}"]`);
    let items = saved?.[l.name];
    if (!items) items = l.items.map((it) => { const id = itemId(++n); for (const [k, v] of Object.entries(it.values)) defaults[`${id}.${k}`] = v; return { id, comp: it.comp, style: it.style }; });
    [...el.children].forEach((c) => { if (c.tagName !== 'TEMPLATE') c.remove(); });
    for (const it of items) {
      const comp = l.components[it.comp] || Object.values(l.components)[0];
      if (!comp) continue;
      const t = doc.createElement('template');
      t.innerHTML = comp.html.replace(PH, (m, inner) => `{{${it.id}.${inner.trim()}}}`);
      const root = t.content.firstElementChild;
      if (!root) continue;
      root.setAttribute('data-item', it.id);
      root.setAttribute('data-comp', it.comp);
      if (it.style) root.classList.add(...it.style.split(/\s+/));
      el.appendChild(t.content);
    }
    lists.push({ ...l, items });
  }
  return { lists, defaults };
}
