// Ferramenta: preencher modelos HTML (como um PDF editável) e exportar em JPG/PNG.
// Os campos vêm das marcações {{campo}} / data-campo do modelo ou, sem elas, de todo texto.
// Dá para editar no próprio documento, pela lista de campos, ou ler os dados de uma foto (OCR).
import { prepare, fill, finalHtml, pages, inlineAssets, MARK, IMARK } from '/lib/doc/template.js';
import { ocr, matchFields } from '/lib/doc/extract.js';
import { listModels, getModel, saveModel, deleteModel, onModels, uid } from './modelo-store.js';
import { setLive } from '/lib/agent/live.js';
import { $, esc, toast, download, slug, confirmBox, busyButton, progressHtml, setProgress } from '/lib/core/ui.js';

const H2I = '/lib/vendor/html-to-image/html-to-image.js';
const EDIT_CSS = `[${MARK}]{outline:1px dashed rgba(13,110,253,.45);outline-offset:1px;border-radius:2px;cursor:text}
[${MARK}]:empty::before{content:'\\2003'}
[${MARK}]:hover,[${MARK}].tf-on{outline:2px solid #0d6efd;background:rgba(13,110,253,.08)}
[${MARK}]:focus{outline:2px solid #0d6efd;background:rgba(13,110,253,.12)}
img[${IMARK}]{outline:1px dashed rgba(13,110,253,.45);cursor:pointer}
img[${IMARK}]:hover{outline:2px solid #0d6efd}`;
const st = { m: null, fields: [], doc: null, save: 0, scale: 1, fit: true, ocr: null };

export default {
  title: 'Preencher modelo',
  render(el, { q = {} } = {}) {
    el.innerHTML = `
      <style>
        .tf-stage{background:var(--bs-tertiary-bg);border-radius:.5rem;padding:16px;overflow:auto;max-height:80vh}
        .tf-page{background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.35);transform-origin:0 0}
        .tf-page iframe{border:0;display:block;background:#fff}
        .tf-fields{max-height:80vh;overflow:auto}
        .tf-fields .tf-row.on{background:var(--bs-primary-bg-subtle);border-radius:.375rem}
        .tf-fields .tf-lab{font-size:.78rem;color:var(--bs-secondary-color)}
        .tf-fields .tf-row.label-row input{font-size:.8rem;color:var(--bs-secondary-color)}
      </style>
      <h1 class="h2 mb-1">Preencher modelo (HTML)</h1>
      <p class="text-body-secondary">Abra um modelo em HTML, edite os textos direto no documento ou pela lista, leia os dados de uma foto e exporte em JPG. Os modelos ficam salvos neste aparelho.</p>
      <section class="card mb-3"><div class="card-body">
        <div class="row g-2 align-items-end">
          <div class="col-sm-5 col-lg-4"><label class="form-label small mb-0" for="tf-pick">Seus modelos</label><select class="form-select form-select-sm" id="tf-pick"></select></div>
          <div class="col-sm-7 col-lg-4"><label class="form-label small mb-0" for="tf-name">Nome</label><input class="form-control form-control-sm" id="tf-name"></div>
          <div class="col-lg-4 d-flex flex-wrap gap-2">
            <label class="btn btn-primary btn-sm mb-0"><i class="bi bi-filetype-html"></i> Abrir HTML<input type="file" id="tf-file" accept=".html,.htm,text/html,image/*,.css,.woff,.woff2,.ttf,.otf" multiple hidden></label>
            <button class="btn btn-outline-secondary btn-sm" type="button" data-a="paste"><i class="bi bi-clipboard"></i> Colar</button>
            <button class="btn btn-outline-secondary btn-sm" type="button" data-a="dup" title="Duplicar (para preencher outra vez mantendo este)"><i class="bi bi-copy"></i></button>
            <button class="btn btn-link btn-sm text-body" type="button" data-a="del" aria-label="Apagar modelo"><i class="bi bi-trash"></i></button>
          </div>
        </div>
        <p class="small text-body-secondary mt-2 mb-0">Imagens, CSS e fontes que o HTML usa: selecione junto com ele (no mesmo “Abrir”). Marque os campos com <code>{{nome}}</code> ou <code>data-campo="nome"</code>; sem marcações, todo texto vira campo.</p>
        <div id="tf-pastebox" class="mt-2" hidden><textarea class="form-control form-control-sm font-monospace" id="tf-paste" rows="6" placeholder="&lt;!DOCTYPE html&gt;…"></textarea><button class="btn btn-primary btn-sm mt-2" type="button" data-a="readpaste">Usar este HTML</button></div>
      </div></section>
      <div id="tf-main"></div>`;
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('input', onInput);
    const off = onModels(async (id) => { if (st.m && id === st.m.id && !document.hasFocus()) { const m = await getModel(id); if (m) open(m); } else fillPick(); });
    const offLive = setLive('modelos', { async reload(id) { const m = await getModel(id); if (m && st.m?.id === id) open(m); fillPick(); }, current: () => st.m?.id || null, flush: () => { if (st.save && st.m) { clearTimeout(st.save); st.save = 0; return saveModel(st.m); } } });
    const onResize = () => fitPage();
    addEventListener('resize', onResize);
    (async () => {
      const list = await listModels();
      const m = (q.id && list.find((x) => x.id === q.id)) || list[0];
      if (m) open(m); else { fillPick(); drawEmpty(); }
    })();
    return () => { off(); offLive(); removeEventListener('resize', onResize); flush(); };
  },
};

function drawEmpty() {
  $('#tf-main').innerHTML = `<div class="text-center text-body-secondary py-5 border rounded"><i class="bi bi-file-earmark-richtext fs-1"></i><p class="mt-2 mb-3">Abra um modelo HTML para começar.</p>
    <button class="btn btn-outline-primary btn-sm" type="button" data-a="sample">Experimentar com um modelo de exemplo</button></div>`;
}

async function fillPick() {
  const sel = $('#tf-pick');
  if (!sel) return;
  const list = await listModels();
  sel.innerHTML = list.length ? list.map((m) => `<option value="${m.id}"${m.id === st.m?.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('') : '<option value="">Nenhum modelo ainda</option>';
  $('#tf-name').value = st.m?.name || '';
  $('#tf-name').disabled = !st.m;
}

// ---------------------------------------------------------------- abrir e salvar
function open(m) {
  st.m = m;
  const { doc, fields, mode } = prepare(m.html);
  st.fields = fields; st.mode = mode;
  fill(doc, fields, m.values || {});
  st.doc = doc;
  drawMain();
  fillPick();
}
function queueSave() { clearTimeout(st.save); st.save = setTimeout(flush, 500); }
function flush() { if (st.save && st.m) { clearTimeout(st.save); st.save = 0; saveModel(st.m); } }

const readAs = (file, how) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r[how](file); });
async function importFiles(files) {
  const html = files.find((f) => /\.html?$/i.test(f.name) || f.type === 'text/html');
  if (!html) { toast('Escolha o arquivo .html do modelo (as imagens e o CSS podem vir junto).', 'warning'); return; }
  const assets = {}, css = {};
  for (const f of files) {
    if (f === html) continue;
    if (/\.css$/i.test(f.name)) css[f.name] = await readAs(f, 'readAsText');
    else assets[f.name] = await readAs(f, 'readAsDataURL');
  }
  let text = await readAs(html, 'readAsText');
  text = inlineAssets(text, assets, css);
  await createModel(html.name.replace(/\.html?$/i, ''), text);
  const missing = [...new DOMParser().parseFromString(text, 'text/html').querySelectorAll('img[src], link[rel=stylesheet][href]')]
    .map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((u) => u && !/^(data:|https?:|\/\/|blob:|\{\{)/i.test(u));
  if (missing.length) toast(`O modelo usa arquivos que não vieram junto: ${[...new Set(missing)].slice(0, 4).join(', ')}. Abra de novo selecionando o HTML e esses arquivos.`, 'warning');
}
async function createModel(name, html) {
  flush();
  const m = await saveModel({ id: uid(), name: name || 'Modelo', html, values: {} });
  open(m);
  const n = st.fields.filter((f) => f.kind === 'text').length, imgs = st.fields.length - n;
  toast(`${n} campo${n === 1 ? '' : 's'} de texto${imgs ? ` e ${imgs} imagem${imgs === 1 ? '' : 'ns'}` : ''} (${st.mode === 'marcado' ? 'pelas marcações do modelo' : 'todo texto do modelo'}).`, 'success');
}

// ---------------------------------------------------------------- tela principal
function fieldRow(f) {
  const v = st.m.values?.[f.key];
  if (f.kind === 'image') {
    return `<div class="tf-row p-2" data-k="${esc(f.key)}"><div class="tf-lab">${esc(f.label)}</div>
      <div class="d-flex gap-2 align-items-center"><label class="btn btn-outline-secondary btn-sm mb-0"><i class="bi bi-image"></i> Trocar<input type="file" accept="image/*" hidden data-img="${esc(f.key)}"></label>
      ${v ? `<button class="btn btn-link btn-sm p-0" type="button" data-a="imgreset" data-k="${esc(f.key)}">voltar à original</button>` : ''}</div></div>`;
  }
  const val = v ?? f.original;
  const ctl = f.multiline || /\n/.test(val)
    ? `<textarea class="form-control form-control-sm" rows="3" data-f="${esc(f.key)}" id="tf-f-${esc(f.key)}">${esc(val)}</textarea>`
    : `<input class="form-control form-control-sm" data-f="${esc(f.key)}" id="tf-f-${esc(f.key)}" value="${esc(val)}">`;
  return `<div class="tf-row p-2${f.role === 'label' ? ' label-row' : ''}" data-k="${esc(f.key)}"><label class="tf-lab d-block" for="tf-f-${esc(f.key)}">${esc(f.label)}</label>${ctl}</div>`;
}
function drawMain() {
  const labels = st.fields.filter((f) => f.role === 'label').length;
  $('#tf-main').innerHTML = `
    <div class="row g-3">
      <div class="col-lg-4 order-2 order-lg-1"><div class="card"><div class="card-body p-2">
        <div class="d-flex gap-2 align-items-center p-2">
          <input class="form-control form-control-sm" id="tf-filter" placeholder="Filtrar campos…" aria-label="Filtrar campos">
          ${labels ? `<div class="form-check form-switch mb-0 small text-nowrap"><input class="form-check-input" type="checkbox" id="tf-showlab"><label class="form-check-label" for="tf-showlab">Rótulos</label></div>` : ''}
        </div>
        <div class="tf-fields" id="tf-fields">${st.fields.map(fieldRow).join('') || '<p class="small text-body-secondary p-2">Este modelo não tem textos.</p>'}</div>
        <div class="p-2 border-top"><button class="btn btn-link btn-sm p-0 text-body" type="button" data-a="reset"><i class="bi bi-arrow-counterclockwise"></i> Voltar tudo ao texto do modelo</button></div>
      </div></div></div>
      <div class="col-lg-8 order-1 order-lg-2">
        <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
          <label class="btn btn-outline-primary btn-sm mb-0"><i class="bi bi-camera"></i> Ler dados de uma foto<input type="file" id="tf-photo" accept="image/*" capture="environment" hidden></label>
          <div class="btn-group btn-group-sm" role="group" aria-label="Exportar">
            <button class="btn btn-success" type="button" data-a="jpg"><i class="bi bi-filetype-jpg"></i> Baixar JPG</button>
            <button class="btn btn-success dropdown-toggle dropdown-toggle-split" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Mais formatos"></button>
            <ul class="dropdown-menu dropdown-menu-end">
              <li><button class="dropdown-item" type="button" data-a="png"><i class="bi bi-filetype-png"></i> PNG</button></li>
              <li><button class="dropdown-item" type="button" data-a="html"><i class="bi bi-filetype-html"></i> HTML preenchido</button></li>
              <li><button class="dropdown-item" type="button" data-a="print"><i class="bi bi-printer"></i> Imprimir / salvar em PDF</button></li>
            </ul>
          </div>
          <div class="d-flex align-items-center gap-1 small"><label for="tf-scale">Qualidade</label><select class="form-select form-select-sm" id="tf-scale" style="width:auto"><option value="1">1×</option><option value="2" selected>2× (nítido)</option><option value="3">3× (impressão)</option></select></div>
          <button class="btn btn-outline-secondary btn-sm ms-auto" type="button" data-a="zoom" id="tf-zoom" title="Tamanho real / caber na tela"><i class="bi bi-zoom-in"></i></button>
        </div>
        <div id="tf-ocr"></div>
        <div class="tf-stage" id="tf-stage"><div class="tf-page" id="tf-pagebox"><iframe id="tf-frame" title="Documento" scrolling="no"></iframe></div></div>
        <p class="small text-body-secondary mt-2 mb-0">Clique num texto do documento para editar ali mesmo; clique numa imagem para trocar. ${st.mode === 'auto' ? 'Este modelo não tem marcações, então todo texto virou campo.' : 'Campos pelas marcações do modelo.'}</p>
      </div>
    </div>`;
  showLabels(false);
  renderFrame();
}
function showLabels(on) { document.querySelectorAll('#tf-fields .label-row').forEach((r) => { r.hidden = !on; }); }

function renderFrame() {
  const fr = $('#tf-frame');
  const d = st.doc.cloneNode(true);
  const style = d.createElement('style');
  style.id = '__tf-style'; style.textContent = EDIT_CSS;
  (d.head || d.documentElement).appendChild(style);
  d.querySelectorAll(`[${MARK}]`).forEach((s) => { s.setAttribute('contenteditable', 'plaintext-only'); s.setAttribute('spellcheck', 'false'); });
  fr.onload = () => wireFrame(fr);
  fr.srcdoc = '<!DOCTYPE html>\n' + d.documentElement.outerHTML;
}
function wireFrame(fr) {
  const doc = fr.contentDocument;
  if (!doc) return;
  doc.addEventListener('input', (e) => {
    const s = e.target.closest?.(`[${MARK}]`);
    if (!s) return;
    const k = s.getAttribute(MARK), v = s.textContent;
    setValue(k, v, { from: s });
  });
  doc.addEventListener('focusin', (e) => {
    const s = e.target.closest?.(`[${MARK}]`);
    if (s) highlight(s.getAttribute(MARK), true);
  });
  doc.addEventListener('click', (e) => {
    const img = e.target.closest?.(`img[${IMARK}]`);
    if (!img) return;
    e.preventDefault();
    const inp = document.querySelector(`input[data-img="${CSS.escape(img.getAttribute(IMARK))}"]`);
    inp?.click();
  });
  doc.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { const s = e.target.closest?.(`[${MARK}]`); const f = s && st.fields.find((x) => x.key === s.getAttribute(MARK)); if (f && !f.multiline) e.preventDefault(); } });
  doc.querySelectorAll('a[href]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
  // espera imagens e fontes para medir
  Promise.all([...doc.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))).concat(doc.fonts?.ready || [])).then(fitPage);
  fitPage();
}
function docSize() {
  const doc = $('#tf-frame')?.contentDocument;
  if (!doc?.documentElement) return { w: 800, h: 600 };
  const e = doc.documentElement, b = doc.body;
  return { w: Math.max(e.scrollWidth, b?.scrollWidth || 0), h: Math.max(e.scrollHeight, b?.scrollHeight || 0) };
}
function fitPage() {
  const fr = $('#tf-frame'), box = $('#tf-pagebox'), stage = $('#tf-stage');
  if (!fr || !box) return;
  // largura de uma folha A4 (794 px); um modelo com largura fixa maior fica com a dele
  fr.style.width = '794px'; fr.style.height = '10px';
  const { w } = docSize();
  fr.style.width = w + 'px';
  const { h } = docSize();
  fr.style.height = h + 'px';
  const avail = stage.clientWidth - 32;
  st.scale = st.fit ? Math.min(1, avail / w) : 1;
  box.style.width = w + 'px'; box.style.height = h + 'px';
  box.style.transform = `scale(${st.scale})`;
  box.style.marginBottom = `${-(1 - st.scale) * h}px`;
  box.style.marginRight = st.fit ? `${-(1 - st.scale) * w}px` : '';
}

function setValue(k, v, { from = null, form = true } = {}) {
  st.m.values = st.m.values || {};
  const f = st.fields.find((x) => x.key === k);
  if (f && f.kind === 'text' && v === f.original) delete st.m.values[k]; else st.m.values[k] = v;
  // o mesmo campo pode aparecer em vários lugares
  const doc = $('#tf-frame')?.contentDocument;
  doc?.querySelectorAll(`[${MARK}="${CSS.escape(k)}"]`).forEach((s) => { if (s !== from && s.textContent !== v) s.textContent = v; if (/\n/.test(v)) s.style.whiteSpace = 'pre-wrap'; });
  st.doc.querySelectorAll(`[${MARK}="${CSS.escape(k)}"]`).forEach((s) => { s.textContent = v; });
  if (form) { const inp = document.querySelector(`[data-f="${CSS.escape(k)}"]`); if (inp && inp !== document.activeElement && inp.value !== v) inp.value = v; }
  queueSave();
  clearTimeout(st.fitT); st.fitT = setTimeout(fitPage, 200);
}
function setImage(k, url) {
  st.m.values = st.m.values || {};
  if (url) st.m.values[k] = url; else delete st.m.values[k];
  fill(st.doc, st.fields, st.m.values);
  const doc = $('#tf-frame')?.contentDocument;
  doc?.querySelectorAll(`[${IMARK}="${CSS.escape(k)}"]`).forEach((i) => { const src = url || st.doc.querySelector(`[${IMARK}="${CSS.escape(k)}"]`)?.getAttribute('src'); if (src) i.setAttribute('src', src); });
  queueSave();
  const row = document.querySelector(`.tf-row[data-k="${CSS.escape(k)}"]`);
  const f = st.fields.find((x) => x.key === k);
  if (row && f) row.outerHTML = fieldRow(f);
  setTimeout(fitPage, 300);
}
function highlight(k, scroll) {
  document.querySelectorAll('#tf-fields .tf-row.on').forEach((r) => r.classList.remove('on'));
  const row = document.querySelector(`.tf-row[data-k="${CSS.escape(k)}"]`);
  if (row) { row.hidden = false; row.classList.add('on'); if (scroll) row.scrollIntoView({ block: 'nearest' }); }
}

// ---------------------------------------------------------------- eventos
async function onClick(e) {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  if (a === 'paste') { $('#tf-pastebox').hidden = !$('#tf-pastebox').hidden; $('#tf-paste').focus(); }
  if (a === 'readpaste') {
    const html = $('#tf-paste').value.trim();
    if (!/<[a-z!]/i.test(html)) { toast('Isso não parece HTML.', 'warning'); return; }
    await createModel((/<title>([^<]*)<\/title>/i.exec(html)?.[1] || 'Modelo colado').trim(), html);
    $('#tf-pastebox').hidden = true; $('#tf-paste').value = '';
  }
  if (a === 'sample') { const html = await (await fetch('/app/tools/modelo-exemplo.html')).text(); await createModel('Exemplo: recibo', html); }
  if (!st.m) return;
  if (a === 'dup') { flush(); const m = await saveModel({ ...structuredClone(st.m), id: uid(), name: st.m.name + ' (cópia)' }); open(m); toast('Cópia criada.', 'success'); }
  if (a === 'del') {
    if (!(await confirmBox(`Apagar o modelo "${st.m.name}" deste aparelho?`, { ok: 'Apagar', danger: true }))) return;
    clearTimeout(st.save); st.save = 0;
    await deleteModel(st.m.id);
    st.m = null;
    const list = await listModels();
    if (list[0]) open(list[0]); else { fillPick(); drawEmpty(); }
  }
  if (a === 'reset') {
    if (!(await confirmBox('Voltar todos os campos ao texto e às imagens do modelo?', { ok: 'Voltar' }))) return;
    st.m.values = {}; open(st.m); queueSave();
  }
  if (a === 'imgreset') setImage(b.dataset.k, null);
  if (a === 'zoom') { st.fit = !st.fit; b.innerHTML = st.fit ? '<i class="bi bi-zoom-in"></i>' : '<i class="bi bi-zoom-out"></i>'; fitPage(); }
  if (a === 'jpg' || a === 'png') exportImage(a, b);
  if (a === 'html') download(`${slug(st.m.name)}.html`, finalHtml(st.doc), 'text/html');
  if (a === 'print') { const w = $('#tf-frame').contentWindow; const s = w.document.getElementById('__tf-style'); s?.remove(); w.focus(); w.print(); if (s) w.document.head.appendChild(s); }
  if (a === 'ocr-apply') applyOcr();
  if (a === 'ocr-close') { st.ocr = null; $('#tf-ocr').innerHTML = ''; }
}
async function onChange(e) {
  const t = e.target;
  if (t.id === 'tf-file') { const files = [...t.files]; t.value = ''; if (files.length) importFiles(files).catch((err) => toast(err.message, 'danger')); }
  if (t.id === 'tf-pick' && t.value && t.value !== st.m?.id) { flush(); const m = await getModel(t.value); if (m) open(m); }
  if (t.id === 'tf-name' && st.m) { st.m.name = t.value.trim() || 'Modelo'; await saveModel(st.m); fillPick(); }
  if (t.id === 'tf-showlab') showLabels(t.checked);
  if (t.dataset.img) { const f = t.files[0]; t.value = ''; if (f) setImage(t.dataset.img, await readAs(f, 'readAsDataURL')); }
  if (t.id === 'tf-photo') { const f = t.files[0]; t.value = ''; if (f) readPhoto(f); }
}
function onInput(e) {
  const t = e.target;
  if (t.dataset.f && st.m) { setValue(t.dataset.f, t.value, { form: false }); highlight(t.dataset.f, false); }
  if (t.id === 'tf-filter') {
    const q = t.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const showLab = $('#tf-showlab')?.checked;
    document.querySelectorAll('#tf-fields .tf-row').forEach((r) => {
      const f = st.fields.find((x) => x.key === r.dataset.k);
      const hay = `${f.label} ${st.m.values?.[f.key] ?? f.original}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      r.hidden = (q && !hay.includes(q)) || (!q && f.role === 'label' && !showLab);
    });
  }
}

// ---------------------------------------------------------------- exportar
async function exportImage(kind, btn) {
  flush();
  const fr = $('#tf-frame'), win = fr.contentWindow, doc = fr.contentDocument;
  busyButton(btn, true, 'Gerando…');
  const style = doc.getElementById('__tf-style');
  try {
    if (!win.htmlToImage) await new Promise((res, rej) => { const s = doc.createElement('script'); s.src = H2I; s.onload = res; s.onerror = () => rej(new Error('não consegui carregar o gerador de imagem')); doc.head.appendChild(s); });
    style?.remove();
    doc.activeElement?.blur?.();
    const ratio = Number($('#tf-scale').value) || 2;
    const list = pages(doc);
    const bg = getComputedStyle(doc.body).backgroundColor;
    for (let i = 0; i < list.length; i++) {
      const el = list[i];
      const opts = { pixelRatio: ratio, quality: 0.93, backgroundColor: bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff', cacheBust: false };
      if (el === doc.body) { const { w, h } = docSize(); Object.assign(opts, { width: w, height: h, style: { margin: getComputedStyle(doc.body).margin } }); }
      const url = kind === 'png' ? await win.htmlToImage.toPng(el, opts) : await win.htmlToImage.toJpeg(el, opts);
      const blob = await (await fetch(url)).blob();
      download(`${slug(st.m.name) || 'documento'}${list.length > 1 ? '-' + (i + 1) : ''}.${kind === 'png' ? 'png' : 'jpg'}`, blob);
    }
    if (list.length > 1) toast(`${list.length} páginas exportadas.`, 'success');
  } catch (err) { toast('Não consegui exportar: ' + (err?.message || err), 'danger'); }
  if (style) doc.head.appendChild(style);
  busyButton(btn, false);
}

// ---------------------------------------------------------------- foto → campos
async function readPhoto(file) {
  const box = $('#tf-ocr');
  const thumb = URL.createObjectURL(file);
  box.innerHTML = `<div class="card mb-2"><div class="card-body"><div class="d-flex gap-3 align-items-start">
    <img src="${thumb}" alt="Foto enviada" style="max-width:96px;max-height:120px;border-radius:.375rem">
    <div class="flex-grow-1"><p class="small mb-1" id="tf-omsg">Lendo o texto da foto… (na primeira vez baixa uns 15 MB)</p>${progressHtml('tf-obar')}</div></div></div></div>`;
  try {
    const r = await ocr(file, { onProgress: (s, p) => {
      const msg = { 'loading tesseract core': 'Carregando o leitor…', 'loading language traineddata': 'Baixando o português…', 'initializing api': 'Preparando…', 'recognizing text': 'Lendo o texto da foto…' }[s];
      if (msg && $('#tf-omsg')) { $('#tf-omsg').textContent = msg; setProgress($('#tf-obar'), p); }
    } });
    showOcr(r, thumb);
  } catch (err) {
    box.innerHTML = `<div class="alert alert-warning">Não consegui ler a foto: ${esc(err.message || String(err))}. Dá para mandar a foto para o Claude conectado ao site (<a href="#/agentes">Agentes de IA</a>) e pedir para ele preencher este modelo.</div>`;
  }
}
function showOcr(r, thumb) {
  const { suggestions, rest } = matchFields(st.fields, r.lines);
  st.ocr = { r, suggestions };
  const targets = st.fields.filter((f) => f.kind === 'text' && f.role !== 'label');
  const sug = new Map(suggestions.map((s) => [s.key, s]));
  const opts = r.lines.map((l) => `<option value="${esc(l.text)}"></option>`).join('');
  $('#tf-ocr').innerHTML = `<div class="card mb-2"><div class="card-body">
    <div class="d-flex gap-3 align-items-start mb-2"><img src="${thumb}" alt="Foto enviada" style="max-width:96px;max-height:120px;border-radius:.375rem">
      <div><h2 class="h6 mb-1">Dados da foto</h2><p class="small text-body-secondary mb-0">${suggestions.length} de ${targets.length} campos encontrados. Confira, corrija e aplique — tudo continua editável depois. Para escolher outra linha lida, clique no campo e veja as sugestões.</p></div></div>
    <datalist id="tf-lines">${opts}</datalist>
    <div class="table-responsive" style="max-height:45vh"><table class="table table-sm align-middle small mb-2"><thead><tr><th></th><th>Campo</th><th>Valor</th><th></th></tr></thead><tbody>
      ${targets.map((f) => { const s = sug.get(f.key); return `<tr><td><input class="form-check-input" type="checkbox" data-ok="${esc(f.key)}"${s ? ' checked' : ''} aria-label="Aplicar ${esc(f.label)}"></td><td>${esc(f.label)}</td><td><input class="form-control form-control-sm" list="tf-lines" data-ov="${esc(f.key)}" value="${esc(s?.value || '')}" placeholder="${esc(st.m.values?.[f.key] ?? f.original)}"></td><td>${s ? `<span class="badge text-bg-${s.from === 'rótulo' ? 'success' : 'info'}">${s.from}</span>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="d-flex flex-wrap gap-2"><button class="btn btn-primary btn-sm" type="button" data-a="ocr-apply">Aplicar os marcados</button><button class="btn btn-outline-secondary btn-sm" type="button" data-a="ocr-close">Fechar</button></div>
    <details class="mt-2"><summary class="small">Texto lido (${r.lines.length} linhas${rest.length ? `, ${rest.length} sem campo` : ''})</summary><pre class="small mt-2 mb-0" style="white-space:pre-wrap">${esc(r.lines.map((l) => l.text).join('\n'))}</pre></details>
  </div></div>`;
  $('#tf-ocr').oninput = (e) => { const k = e.target.dataset.ov; if (k) { const c = document.querySelector(`[data-ok="${CSS.escape(k)}"]`); if (c) c.checked = !!e.target.value.trim(); } };
}
function applyOcr() {
  let n = 0;
  document.querySelectorAll('#tf-ocr [data-ok]').forEach((c) => {
    if (!c.checked) return;
    const v = document.querySelector(`[data-ov="${CSS.escape(c.dataset.ok)}"]`)?.value.trim();
    if (!v) return;
    setValue(c.dataset.ok, v); n++;
  });
  st.ocr = null;
  $('#tf-ocr').innerHTML = '';
  toast(`${n} campo${n === 1 ? '' : 's'} preenchido${n === 1 ? '' : 's'} pela foto.`, 'success');
}
