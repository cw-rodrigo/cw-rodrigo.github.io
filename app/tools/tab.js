// Ferramenta: editor de tablatura de guitarra. Escreve e toca a tab; transcreve uma intro, riff ou
// solo de um áudio (com a guitarra isolada pela IA, se quiser); e ajusta a tab ouvindo você tocar
// pela pedaleira (Pocket Master ou MK-300 pelo USB) ou pelo microfone.
import { STEPS, MAX_FRET, TUNINGS, newTab, stringNames, midiOf, barsNeeded, sortNotes, fillDurations, toText, parseText, toEvents, notePt, fingerLine } from '/lib/music/tab.js';
import { transcribe, segment, pitchTrack, toMono22, yin } from '/lib/music/transcribe.js';
import { refineTab, refineSummary } from '/lib/music/tabrefine.js';
import { syncedStore, mergeArrays, mergeTombs } from '/lib/core/sync.js';
import { audioSource } from '/lib/widgets/source.js';
import { Synth } from '/lib/synth/synth.js';
import { presetParams } from '/lib/synth/render.js';
import { resumeAudio } from '/lib/audio/context.js';
import { Recorder, getInput, listInputs } from '/lib/audio/io.js';
import { guessPedalInput } from '/app/timbres/refine.js';
import { $, esc, toast, download, slug, confirmBox, progressHtml, setProgress } from '/lib/core/ui.js';

export const tabStore = syncedStore('tabs', 'tabs.v1', { tabs: [], deleted: {} }, (a, b) => {
  const deleted = mergeTombs(a.deleted, b.deleted);
  return { ...a, deleted, tabs: mergeArrays(a.tabs, b.tabs, deleted, (x) => x.updated || 0) };
});

const FLAGS = { changed: 'corrigida', new: 'nova', moved: 'ritmo ajustado', missed: 'não tocada', ok: 'certa' };
const st = {
  tab: null, sel: { s: 0, str: 5 }, range: [1, 4], undo: [], typed: '', typedAt: 0,
  synth: null, playing: null, raf: 0, cursor: -1, live: null, src: null,
};

export default {
  title: 'Editor de tablatura',
  render(el, { q = {} } = {}) {
    const list = tabStore.data.tabs;
    st.tab = (q.id && list.find((t) => t.id === q.id)) || st.tab || (list[0] ? structuredClone(list[0]) : newTab({ name: 'Minha tab' }));
    el.innerHTML = `
      <style>
        .tabg{font-family:var(--bs-font-monospace);font-size:.8rem;display:flex;flex-wrap:wrap;gap:1.5rem 0;outline:none}
        .tabg .bar{display:grid;grid-template-columns:1.1em repeat(${STEPS},1.55em);position:relative}
        .tabg .sn{grid-column:1;height:1.45em;line-height:1.45em;color:var(--bs-secondary-color);font-size:.7rem;border-right:2px solid var(--bs-secondary-color)}
        .tabg .bar:last-child{border-right:2px solid var(--bs-secondary-color)}
        .tabg .bn{position:absolute;top:-1.4em;left:1.3em;font-size:.7rem;color:var(--bs-secondary-color)}
        .tabg .bar.inr{background:var(--bs-primary-bg-subtle)}
        .tabg .c{height:1.45em;display:flex;align-items:center;justify-content:center;cursor:pointer;white-space:nowrap;background:linear-gradient(var(--bs-secondary-color),var(--bs-secondary-color)) center/100% 1px no-repeat}
        .tabg .c span{background:var(--bs-body-bg);padding:0 1px;line-height:1.1;border-radius:3px}
        .tabg .bar.inr .c span{background:var(--bs-primary-bg-subtle)}
        .tabg .c.beat{box-shadow:inset 1px 0 0 var(--bs-border-color)}
        .tabg .c.sel{outline:2px solid var(--bs-primary);outline-offset:-2px;border-radius:3px}
        .tabg .c.now{background-color:var(--bs-warning-bg-subtle)}
        .tabg .f-changed span{background:var(--bs-warning)!important;color:#000}
        .tabg .f-new span{background:var(--bs-success)!important;color:#fff}
        .tabg .f-moved span{background:var(--bs-info)!important;color:#000}
        .tabg .f-missed span{text-decoration:line-through;color:var(--bs-danger)}
        .tabg .hit span{background:var(--bs-success)!important;color:#fff}
        .tab-live{font-size:2rem;font-weight:600;min-width:5ch}
      </style>
      <h1 class="h2 mb-1">Editor de tablatura</h1>
      <p class="text-body-secondary">Escreva, ouça, transcreva uma intro ou solo de um áudio e ajuste a tab tocando junto — pela pedaleira (Pocket Master ou MK-300 no USB) ou pelo microfone.</p>
      <section class="card mb-3"><div class="card-body">
        <div class="row g-2 align-items-end">
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="tb-pick">Suas tabs</label><select class="form-select form-select-sm" id="tb-pick"></select></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="tb-name">Nome</label><input class="form-control form-control-sm" id="tb-name"></div>
          <div class="col-sm-6 col-lg-2"><label class="form-label small mb-0" for="tb-artist">Artista</label><input class="form-control form-control-sm" id="tb-artist"></div>
          <div class="col-6 col-lg-2"><label class="form-label small mb-0" for="tb-tuning">Afinação</label><select class="form-select form-select-sm" id="tb-tuning"></select></div>
          <div class="col-6 col-lg-2"><label class="form-label small mb-0" for="tb-bpm">Andamento (bpm)</label><input class="form-control form-control-sm" id="tb-bpm" type="number" min="30" max="260"></div>
        </div>
        <div class="d-flex flex-wrap gap-2 mt-2">
          <button class="btn btn-primary btn-sm" type="button" data-a="save"><i class="bi bi-save"></i> Salvar</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="new"><i class="bi bi-plus-lg"></i> Nova</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="txt"><i class="bi bi-download"></i> Baixar (.txt)</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="copy"><i class="bi bi-clipboard"></i> Copiar texto</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="paste"><i class="bi bi-text-paragraph"></i> Colar tab em texto</button>
          <button class="btn btn-link btn-sm text-body ms-auto" type="button" data-a="del"><i class="bi bi-trash"></i> Apagar</button>
        </div>
        <div id="tb-pastebox" class="mt-2" hidden><textarea class="form-control form-control-sm font-monospace" id="tb-paste" rows="7" placeholder="e|-----0---3---|&#10;B|---1---------|&#10;…"></textarea><button class="btn btn-primary btn-sm mt-2" type="button" data-a="readpaste">Ler tab</button></div>
      </div></section>

      <section class="card mb-3"><div class="card-body">
        <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
          <button class="btn btn-success btn-sm" type="button" data-a="play" id="tb-play"><i class="bi bi-play-fill"></i> Ouvir</button>
          <div class="d-flex align-items-center gap-1 small"><label for="tb-from">Trecho: compassos</label><input class="form-control form-control-sm" style="width:4.2em" id="tb-from" type="number" min="1"><span>a</span><input class="form-control form-control-sm" style="width:4.2em" id="tb-to" type="number" min="1"></div>
          <div class="d-flex align-items-center gap-1 small"><label for="tb-speed">Velocidade</label><select class="form-select form-select-sm" id="tb-speed" style="width:auto">${[1, 0.9, 0.8, 0.7, 0.6, 0.5].map((v) => `<option value="${v}">${Math.round(v * 100)}%</option>`).join('')}</select></div>
          <div class="form-check form-switch small mb-0"><input class="form-check-input" type="checkbox" id="tb-loop"><label class="form-check-label" for="tb-loop">Repetir</label></div>
        </div>
        <div class="btn-toolbar gap-1 mb-2" role="toolbar" aria-label="Técnicas">
          ${[['h', 'Ligado (hammer-on)'], ['p', 'Ligado (pull-off)'], ['b', 'Bend'], ['/', 'Slide subindo'], ['\\', 'Slide descendo']].map(([k, t]) => `<button class="btn btn-outline-secondary btn-sm font-monospace" type="button" data-tech="${esc(k)}" title="${t} (tecla ${esc(k)})">${esc(k)}</button>`).join('')}
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="clear" title="Apagar a nota (Delete)"><i class="bi bi-eraser"></i></button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="left" title="Tudo uma semicolcheia antes"><i class="bi bi-chevron-double-left"></i></button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="right" title="Tudo uma semicolcheia depois"><i class="bi bi-chevron-double-right"></i></button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="refinger" title="Refazer a digitação do trecho (cordas e casas mais confortáveis)"><i class="bi bi-hand-index"></i> Digitação</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="addbar"><i class="bi bi-plus"></i> Compasso</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="undo" title="Desfazer (Ctrl+Z)"><i class="bi bi-arrow-counterclockwise"></i></button>
        </div>
        <div class="overflow-x-auto pt-3"><div class="tabg" id="tb-grid" tabindex="0" aria-label="Tablatura: clique numa linha e digite a casa"></div></div>
        <p class="small text-body-secondary mb-0 mt-2" id="tb-info">Clique numa corda e digite o número da casa. Setas andam; Delete apaga; h, p, b, / e \\ marcam a técnica.</p>
      </div></section>

      <div class="row g-3">
        <section class="col-lg-6"><div class="card h-100"><div class="card-body">
          <h2 class="h5"><i class="bi bi-magic"></i> Transcrever de um áudio</h2>
          <p class="small text-body-secondary">Escolha o vídeo ou arquivo e marque só o trecho da intro, riff ou solo. Funciona melhor com uma nota por vez; acordes viram só a nota mais forte.</p>
          <div id="tb-src"></div>
          <div id="tb-work" class="mt-2" hidden aria-live="polite"><p class="small mb-1" id="tb-wmsg"></p>${progressHtml('tb-wbar')}</div>
          <div class="row g-2 mt-1">
            <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="tb-sep" checked><label class="form-check-label small" for="tb-sep">Isolar a guitarra com IA antes (tira voz, bateria e baixo; leva alguns minutos)</label></div></div>
            <div class="col-6"><label class="form-label small mb-0" for="tb-tbpm">Andamento</label><input class="form-control form-control-sm" id="tb-tbpm" type="number" placeholder="automático"></div>
            <div class="col-6"><label class="form-label small mb-0" for="tb-at">Colocar no compasso</label><input class="form-control form-control-sm" id="tb-at" type="number" min="1" value="1"></div>
          </div>
        </div></div></section>
        <section class="col-lg-6"><div class="card h-100"><div class="card-body">
          <h2 class="h5"><i class="bi bi-ear"></i> Tocar junto e ajustar</h2>
          <p class="small text-body-secondary">Toque o trecho escolhido acima (depois de 1 compasso de contagem). A página ouve o que você tocou e corrige a tab: notas erradas, ritmo, bends, notas a mais ou a menos. Pela pedaleira no USB o som chega limpo e o resultado é melhor.</p>
          <div class="row g-2 align-items-end">
            <div class="col-sm-8"><label class="form-label small mb-0" for="tb-in">Entrada</label><select class="form-select form-select-sm" id="tb-in"><option value="">Microfone padrão</option></select></div>
            <div class="col-sm-4"><button class="btn btn-outline-secondary btn-sm w-100" type="button" data-a="inputs"><i class="bi bi-usb-symbol"></i> Achar pedaleira</button></div>
            <div class="col-12 d-flex flex-wrap gap-3 small">
              <div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="tb-click" checked><label class="form-check-label" for="tb-click">Metrônomo</label></div>
              <div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="tb-guide"><label class="form-check-label" for="tb-guide">Tocar a tab junto (baixinho)</label></div>
              <div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="tb-again" checked><label class="form-check-label" for="tb-again">Continuar ajustando a cada volta</label></div>
              <div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="tb-rmmiss"><label class="form-check-label" for="tb-rmmiss">Tirar as notas que não toquei</label></div>
            </div>
          </div>
          <div class="d-flex align-items-center gap-3 mt-3">
            <button class="btn btn-danger" type="button" data-a="listen" id="tb-listen"><i class="bi bi-record-circle"></i> Tocar e ajustar</button>
            <div><div class="tab-live" id="tb-note" aria-live="off">–</div><div class="small text-body-secondary" id="tb-hear">&nbsp;</div></div>
          </div>
          <div class="progress mt-2" style="height:5px" aria-label="Volume da entrada"><div class="progress-bar bg-success" id="tb-lvl" style="width:0%"></div></div>
          <div id="tb-result" class="mt-2 small" aria-live="polite"></div>
        </div></div></section>
      </div>`;
    st.src = audioSource($('#tb-src'), {
      range: 'required', defaultRange: [0, 20], hint: 'Marque só o trecho da intro, riff ou solo (até uns 40 segundos).', action: 'Transcrever',
      onAudio: (a) => doTranscribe(a),
    });
    fillHeader();
    drawGrid();
    fillInputs(false);
    const grid = $('#tb-grid');
    grid.addEventListener('click', (e) => {
      const c = e.target.closest('.c');
      if (!c) return;
      st.sel = { s: Number(c.dataset.s), str: Number(c.dataset.str) }; st.typed = '';
      drawGrid(); grid.focus({ preventScroll: true });
    });
    grid.addEventListener('keydown', onKey);
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    const off = tabStore.onRemote(() => fillHeader());
    return () => { stopPlay(); stopListen(); off(); };
  },
};

// ---------------------------------------------------------------- cabeçalho e grade
function fillHeader() {
  const t = st.tab, list = tabStore.data.tabs;
  $('#tb-pick').innerHTML = (list.some((x) => x.id === t.id) ? '' : `<option value="${t.id}" selected>${esc(t.name)} (não salva)</option>`) + list.map((x) => `<option value="${x.id}"${x.id === t.id ? ' selected' : ''}>${esc(x.name)}${x.artist ? ' — ' + esc(x.artist) : ''}</option>`).join('');
  $('#tb-name').value = t.name; $('#tb-artist').value = t.artist || ''; $('#tb-bpm').value = t.bpm;
  const cur = Object.entries(TUNINGS).find(([, v]) => v.notes.join() === t.tuning.join());
  $('#tb-tuning').innerHTML = Object.entries(TUNINGS).map(([k, v]) => `<option value="${k}"${cur?.[0] === k ? ' selected' : ''}>${esc(v.name)}</option>`).join('') + (cur ? '' : `<option selected value="">${esc(stringNames(t.tuning).join(' '))}</option>`);
  const bars = barsNeeded(t);
  st.range = [Math.min(st.range[0], bars), Math.min(Math.max(st.range[1], st.range[0]), bars)];
  $('#tb-from').value = st.range[0]; $('#tb-to').value = st.range[1];
  $('#tb-from').max = $('#tb-to').max = bars;
}

const tok = (n) => (['h', 'p', '/', '\\'].includes(n.tech) ? n.tech : '') + n.fret + (n.tech === 'b' ? 'b' + (n.fret + (n.bend || 2)) : '');
function drawGrid() {
  const t = st.tab, bars = barsNeeded(t), names = stringNames(t.tuning);
  const at = new Map(t.notes.map((n) => [n.s * 8 + n.str, n]));
  const [a, b] = st.range;
  let html = '';
  for (let bar = 0; bar < bars; bar++) {
    html += `<div class="bar${bar + 1 >= a && bar + 1 <= b ? ' inr' : ''}"><span class="bn">${bar + 1}</span>${[5, 4, 3, 2, 1, 0].map((s) => `<span class="sn" style="grid-row:${6 - s}">${names[s]}</span>`).join('')}`;
    for (const str of [5, 4, 3, 2, 1, 0]) {
      for (let k = 0; k < STEPS; k++) {
        const s = bar * STEPS + k, n = at.get(s * 8 + str);
        const cls = ['c', k % 4 === 0 && k ? 'beat' : '', st.sel.s === s && st.sel.str === str ? 'sel' : '', n?.flag && n.flag !== 'ok' ? 'f-' + n.flag : '', st.cursor === s ? 'now' : ''].filter(Boolean).join(' ');
        html += `<div class="${cls}" data-s="${s}" data-str="${str}" style="grid-row:${6 - str};grid-column:${k + 2}"${n ? ` title="${esc(notePt(midiOf(t, n)))}${n.flag ? ' · ' + (FLAGS[n.flag] || '') + (n.was ? ` (era ${n.was})` : '') : ''}"` : ''}>${n ? `<span>${esc(tok(n))}</span>` : ''}</div>`;
      }
    }
    html += '</div>';
  }
  $('#tb-grid').innerHTML = html;
  const sel = t.notes.find((n) => n.s === st.sel.s && n.str === st.sel.str);
  $('#tb-info').textContent = sel ? `Compasso ${Math.floor(sel.s / STEPS) + 1}, tempo ${Math.floor((sel.s % STEPS) / 4) + 1}: ${notePt(midiOf(t, sel))} na ${6 - sel.str}ª corda, casa ${sel.fret}${sel.flag && sel.flag !== 'ok' ? ` — ${FLAGS[sel.flag]}${sel.was ? ` (era ${sel.was})` : ''}` : ''}` : 'Clique numa corda e digite o número da casa. Setas andam; Delete apaga; h, p, b, / e \\ marcam a técnica.';
}

function edit(fn, redraw = true) {
  st.undo.push(structuredClone(st.tab));
  if (st.undo.length > 60) st.undo.shift();
  fn(st.tab);
  st.tab.updated = Date.now();
  if (redraw) { fillHeader(); drawGrid(); }
}
const noteAt = (s, str) => st.tab.notes.find((n) => n.s === s && n.str === str);

function setFret(fret) {
  edit((t) => {
    const n = noteAt(st.sel.s, st.sel.str);
    if (n) { n.fret = fret; delete n.flag; return; }
    t.notes.push({ s: st.sel.s, d: 2, str: st.sel.str, fret });
    sortNotes(t.notes);
    fillDurations(t.notes);
  });
}

function onKey(e) {
  if (e.target.closest('input,textarea,select')) return;
  const k = e.key, sel = st.sel, total = barsNeeded(st.tab) * STEPS;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (/^\d$/.test(k)) {
    e.preventDefault();
    const now = performance.now();
    const v = st.typed && now - st.typedAt < 900 && Number(st.typed + k) <= MAX_FRET + 2 ? Number(st.typed + k) : Number(k);
    st.typed = String(v); st.typedAt = now;
    setFret(v);
    return;
  }
  st.typed = '';
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], Tab: [e.shiftKey ? -1 : 1, 0] };
  if (moves[k]) {
    e.preventDefault();
    const [ds, dstr] = moves[k];
    st.sel = { s: Math.max(0, Math.min(total + STEPS - 1, sel.s + ds)), str: Math.max(0, Math.min(5, sel.str + dstr)) };
    if (st.sel.s >= total) edit((t) => { t.bars = barsNeeded(t) + 1; }, false);
    drawGrid();
    $('#tb-grid .sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); clearSel(); return; }
  if (['h', 'p', 'b', '/', '\\'].includes(k)) { e.preventDefault(); setTech(k); }
  if (k === ' ') { e.preventDefault(); togglePlay(); }
}
function clearSel() {
  if (!noteAt(st.sel.s, st.sel.str)) return;
  edit((t) => { t.notes = t.notes.filter((n) => !(n.s === st.sel.s && n.str === st.sel.str)); });
}
function setTech(k) {
  const n = noteAt(st.sel.s, st.sel.str);
  if (!n) { toast('Selecione uma nota primeiro.', 'warning'); return; }
  edit(() => {
    const m = noteAt(st.sel.s, st.sel.str);
    if (m.tech === k) { delete m.tech; delete m.bend; } else { m.tech = k; if (k === 'b') m.bend = m.bend || 2; else delete m.bend; }
  });
}
function undo() { if (!st.undo.length) return; st.tab = st.undo.pop(); fillHeader(); drawGrid(); }

// ---------------------------------------------------------------- ações
async function onClick(e) {
  const tb = e.target.closest('[data-tech]');
  if (tb) { setTech(tb.dataset.tech); return; }
  const b = e.target.closest('[data-a]');
  if (!b || !b.closest('.card') || b.closest('#tb-src')) return;
  const a = b.dataset.a, t = st.tab;
  if (a === 'save') saveTab(true);
  if (a === 'new') { stopPlay(); st.tab = newTab({ name: 'Nova tab', bpm: t.bpm }); st.undo = []; st.range = [1, 4]; st.sel = { s: 0, str: 5 }; fillHeader(); drawGrid(); }
  if (a === 'del') {
    if (!(await confirmBox(`Apagar a tab "${t.name}"?`, { ok: 'Apagar', danger: true }))) return;
    tabStore.data.tabs = tabStore.data.tabs.filter((x) => x.id !== t.id); tabStore.data.deleted[t.id] = Date.now(); tabStore.save();
    st.tab = tabStore.data.tabs[0] ? structuredClone(tabStore.data.tabs[0]) : newTab({ name: 'Minha tab' }); st.undo = [];
    fillHeader(); drawGrid();
  }
  if (a === 'txt') download(`${slug(t.name || 'tab')}.txt`, toText(t));
  if (a === 'copy') { try { await navigator.clipboard.writeText(toText(t)); toast('Tab copiada.', 'success'); } catch { toast('Não consegui copiar.', 'danger'); } }
  if (a === 'paste') { $('#tb-pastebox').hidden = !$('#tb-pastebox').hidden; $('#tb-paste').focus(); }
  if (a === 'readpaste') {
    const r = parseText($('#tb-paste').value);
    if (!r) { toast('Não achei uma tab nesse texto (6 linhas como "e|---0---3---|").', 'warning'); return; }
    edit((x) => { x.notes = r.notes; x.bars = r.bars; if (r.tuning) x.tuning = r.tuning; });
    st.range = [1, Math.min(4, r.bars)];
    fillHeader(); drawGrid();
    $('#tb-pastebox').hidden = true;
    toast(`${r.notes.length} notas lidas.`, 'success');
  }
  if (a === 'clear') clearSel();
  if (a === 'left' || a === 'right') {
    const d = a === 'left' ? -1 : 1;
    if (d < 0 && t.notes.some((n) => n.s === 0)) { toast('A primeira nota já está no começo.', 'warning'); return; }
    edit((x) => { x.notes.forEach((n) => { n.s += d; }); });
  }
  if (a === 'refinger') {
    const [from, to] = rangeSteps();
    const line = t.notes.filter((n) => n.s >= from && n.s < to);
    const starts = new Set(line.map((n) => n.s));
    if (starts.size !== line.length) { toast('A digitação automática é para frases de uma nota por vez; este trecho tem acordes.', 'warning'); return; }
    const f = fingerLine(line.map((n) => ({ midi: midiOf(t, n), s: n.s })), t.tuning);
    edit(() => { line.forEach((n, i) => { if (f[i]) { n.str = f[i].str; n.fret = f[i].fret; } }); });
  }
  if (a === 'addbar') edit((x) => { x.bars = barsNeeded(x) + 1; });
  if (a === 'undo') undo();
  if (a === 'play') togglePlay();
  if (a === 'inputs') fillInputs(true);
  if (a === 'listen') { if (st.live) stopListen(); else startListen(); }
  if (a === 'undo-refine') undo();
}
function onChange(e) {
  const id = e.target.id, t = st.tab;
  if (id === 'tb-pick') { const x = tabStore.data.tabs.find((y) => y.id === e.target.value); if (x) { stopPlay(); st.tab = structuredClone(x); st.undo = []; fillHeader(); drawGrid(); } }
  if (id === 'tb-name') { t.name = e.target.value.trim() || 'Sem nome'; fillHeader(); }
  if (id === 'tb-artist') t.artist = e.target.value.trim();
  if (id === 'tb-bpm') t.bpm = Math.max(30, Math.min(260, Number(e.target.value) || 90));
  if (id === 'tb-tuning' && TUNINGS[e.target.value]) edit((x) => { x.tuning = [...TUNINGS[e.target.value].notes]; });
  if (id === 'tb-from' || id === 'tb-to') {
    const bars = barsNeeded(t);
    let a = Math.max(1, Math.min(bars, Number($('#tb-from').value) || 1)), b = Math.max(1, Math.min(bars, Number($('#tb-to').value) || a));
    if (b < a) [a, b] = id === 'tb-from' ? [a, a] : [b, b];
    st.range = [a, b]; $('#tb-from').value = a; $('#tb-to').value = b;
    drawGrid();
  }
}
const rangeSteps = () => [(st.range[0] - 1) * STEPS, st.range[1] * STEPS];

function saveTab(say) {
  const t = structuredClone(st.tab);
  t.notes.forEach((n) => { delete n.flag; delete n.was; });
  t.updated = Date.now();
  const list = tabStore.data.tabs, i = list.findIndex((x) => x.id === t.id);
  if (i >= 0) list[i] = t; else list.unshift(t);
  tabStore.save();
  st.tab.notes.forEach((n) => { delete n.flag; delete n.was; });
  fillHeader(); drawGrid();
  if (say) toast('Tab salva.', 'success');
}

// ---------------------------------------------------------------- ouvir
async function guitar(ctx) {
  const s = await Synth.create(ctx, { engine: 'physical', params: { ...presetParams('physical', 'Guitarra de aço'), bendRange: 2 }, fx: { reverbMix: 0.15 } });
  s.connect(ctx.destination);
  return s;
}
async function togglePlay() { if (st.playing) stopPlay(); else play(); }
async function play() {
  stopPlay();
  const ctx = await resumeAudio(), t = st.tab, [from, to] = rangeSteps();
  const speed = Number($('#tb-speed').value) || 1, stp = 60 / (t.bpm * speed) / 4;
  st.synth = await guitar(ctx);
  const loop = $('#tb-loop').checked, len = (to - from) * stp;
  const t0 = ctx.currentTime + 0.12;
  st.playing = { t0, len, loop, from, to, stp, scheduled: 0 };
  const sched = () => { // agenda uma volta de cada vez
    const p = st.playing;
    st.synth.events(toEvents(t, { from, to, t0: p.t0 + p.scheduled * len, speed }));
    p.scheduled++;
  };
  sched();
  $('#tb-play').innerHTML = '<i class="bi bi-stop-fill"></i> Parar';
  const tick = () => {
    const p = st.playing;
    if (!p) return;
    const el = ctx.currentTime - p.t0;
    if (!p.loop && el > len + 0.3) { stopPlay(); return; }
    if (p.loop && el > (p.scheduled - 1) * len + len * 0.5) sched();
    const s = from + Math.floor(((el % len) + len) % len / stp);
    if (s !== st.cursor) { st.cursor = el < 0 ? -1 : s; markCursor(); }
    st.raf = requestAnimationFrame(tick);
  };
  tick();
}
function markCursor() {
  document.querySelectorAll('#tb-grid .c.now').forEach((c) => c.classList.remove('now'));
  if (st.cursor >= 0) document.querySelectorAll(`#tb-grid .c[data-s="${st.cursor}"]`).forEach((c) => c.classList.add('now'));
}
function stopPlay() {
  cancelAnimationFrame(st.raf);
  st.playing = null; st.cursor = -1;
  if (st.synth) { st.synth.destroy(); st.synth = null; }
  const b = $('#tb-play');
  if (b) b.innerHTML = '<i class="bi bi-play-fill"></i> Ouvir';
  markCursor();
}

// ---------------------------------------------------------------- transcrever
function work(msg, frac = null) {
  const w = $('#tb-work');
  if (!w) return;
  w.hidden = msg == null;
  st.src?.busy(msg != null);
  if (msg == null) return;
  $('#tb-wmsg').textContent = msg;
  setProgress($('#tb-wbar'), frac ?? 0);
}
async function doTranscribe(audio) {
  const t = st.tab, at = Math.max(0, (Number($('#tb-at').value) || 1) - 1) * STEPS;
  try {
    let channels = audio.channels, sr = audio.sampleRate;
    if ($('#tb-sep').checked) {
      const { separate } = await import('/lib/ai/separate.js');
      const stems = await separate(channels, sr, (m, f) => work(m, f), { stems: ['other'] });
      channels = [stems.other]; sr = 44100;
    }
    work('Ouvindo as notas…', 0);
    const bpmIn = Number($('#tb-tbpm').value) || null;
    const r = await transcribe(channels, sr, { bpm: bpmIn || null, tuning: t.tuning, at, onProgress: (f) => work('Ouvindo as notas…', f) });
    work(null);
    if (!r.notes.length) { toast('Não achei notas nesse trecho. Tente outro trecho, ou sem isolar a guitarra.', 'warning'); return; }
    edit((x) => {
      const end = Math.max(...r.notes.map((n) => n.s + n.d));
      x.notes = x.notes.filter((n) => n.s < at || n.s >= end); // o trecho transcrito substitui o que havia ali
      x.notes.push(...r.notes.map((n) => ({ ...n, flag: 'new' })));
      sortNotes(x.notes);
      if (!bpmIn && !x.notes.some((n) => n.flag !== 'new')) x.bpm = r.bpm;
      x.bars = Math.max(x.bars, barsNeeded(x));
    });
    const last = Math.ceil(Math.max(...r.notes.map((n) => n.s + 1)) / STEPS);
    st.range = [Math.floor(at / STEPS) + 1, last];
    fillHeader(); drawGrid();
    toast(`${r.notes.length} notas transcritas (${r.bpm} bpm). Ouça e corrija o que precisar — ou toque junto para a página ajustar.`, 'success');
  } catch (err) {
    work(null);
    toast('Não consegui transcrever: ' + err.message, 'danger');
  }
}

// ---------------------------------------------------------------- tocar junto e ajustar
async function fillInputs(ask) {
  try {
    let list = await listInputs();
    if (ask && !list.some((d) => d.label)) { const s = await getInput(); s.getTracks().forEach((x) => x.stop()); list = await listInputs(); }
    const ped = guessPedalInput(list);
    const sel = $('#tb-in');
    if (!sel) return;
    sel.innerHTML = '<option value="">Microfone padrão</option>' + list.filter((d) => d.deviceId && d.deviceId !== 'default').map((d) => `<option value="${esc(d.deviceId)}"${ped && d.deviceId === ped.deviceId ? ' selected' : ''}>${esc(d.label || 'Entrada de áudio')}</option>`).join('');
    if (ask) toast(ped ? `Pedaleira encontrada: ${ped.label}.` : 'Não achei a pedaleira. Ligue-a no USB (na MK-300, deixe o USB Audio ligado) e tente de novo.', ped ? 'success' : 'warning');
  } catch (err) { if (ask) toast('Sem acesso às entradas de áudio: ' + err.message, 'danger'); }
}

async function startListen() {
  stopPlay();
  const t = st.tab, [from, to] = rangeSteps();
  if (from >= to) return;
  const speed = Number($('#tb-speed').value) || 1, stp = 60 / (t.bpm * speed) / 4, beat = stp * 4;
  let stream;
  try { stream = await getInput($('#tb-in').value || null); } catch (err) { toast('Não consegui abrir a entrada: ' + err.message, 'danger'); return; }
  const ctx = await resumeAudio();
  const live = (st.live = { stream, passes: 0, stop: false });
  // afinador ao vivo
  const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
  an.fftSize = 4096; src.connect(an);
  const buf = new Float32Array(an.fftSize), sr = ctx.sampleRate, tauMax = Math.ceil(sr / 70), d = new Float32Array(tauMax + 1);
  live.src = src;
  live.timer = setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let e = 0; for (let i = 0; i < 2048; i++) e += buf[i] * buf[i];
    const rms = Math.sqrt(e / 2048);
    if ($('#tb-lvl')) $('#tb-lvl').style.width = Math.min(100, rms * 400) + '%';
    const p = rms > 0.004 ? yin(buf, 0, 2048, Math.floor(sr / 1400), tauMax, d, sr) : null;
    const m = p && p.conf > 0.75 ? Math.round(69 + 12 * Math.log2(p.hz / 440)) : null;
    live.heard = m;
    if ($('#tb-note')) $('#tb-note').textContent = m != null ? notePt(m) : '–';
    // a nota esperada agora está certa?
    if (live.secStart != null && m != null) {
      const s = from + Math.floor((ctx.currentTime - live.secStart) / stp);
      const n = t.notes.filter((x) => x.s <= s && x.s >= s - 2 && x.s >= from).pop();
      if (n && midiOf(t, n) === m) document.querySelector(`#tb-grid .c[data-s="${n.s}"][data-str="${n.str}"]`)?.classList.add('hit');
    }
  }, 40);
  $('#tb-listen').innerHTML = '<i class="bi bi-stop-fill"></i> Parar';
  $('#tb-result').innerHTML = '';
  try {
    do {
      await onePass({ ctx, stream, from, to, stp, beat, speed, live });
      live.passes++;
    } while (!live.stop && $('#tb-again')?.checked);
  } catch (err) { toast(err.message, 'danger'); }
  stopListen();
}

async function onePass({ ctx, stream, from, to, stp, beat, speed, live }) {
  const t = st.tab;
  const rec = new Recorder();
  await rec.start(stream.clone(), { getTime: () => ctx.currentTime });
  const count = ctx.currentTime + 0.25;
  const secStart = count + beat * 4, len = (to - from) * stp;
  live.secStart = secStart;
  // contagem + metrônomo e (se quiser) a tab baixinho
  const clicks = [];
  const nBeats = 4 + Math.ceil(len / beat);
  {
    for (let k = 0; k < nBeats; k++) {
      if (k >= 4 && !$('#tb-click').checked) break; // a contagem sempre; o resto só com o metrônomo ligado
      const o = ctx.createOscillator(), g = ctx.createGain(), at = count + k * beat;
      o.frequency.value = k % 4 === 0 ? 1500 : 1000;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(k < 4 ? 0.5 : 0.25, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
      o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.06);
      clicks.push(o);
    }
  }
  let guide = null;
  if ($('#tb-guide').checked) {
    guide = await guitar(ctx);
    guide.setFx({ reverbMix: 0.05 });
    guide.output.gain.value = 0.35;
    guide.events(toEvents(t, { from, to, t0: secStart, speed }));
  }
  if ($('#tb-hear')) $('#tb-hear').textContent = live.passes ? `Volta ${live.passes + 1}: prepare…` : 'Prepare: 1 compasso de contagem…';
  document.querySelectorAll('#tb-grid .hit').forEach((c) => c.classList.remove('hit'));
  // cursor
  const end = secStart + len + stp * 2;
  await new Promise((resolve) => {
    const tick = () => {
      if (live.stop || ctx.currentTime > end) { resolve(); return; }
      const el = ctx.currentTime - secStart;
      if (el < 0) { const left = Math.ceil(-el / beat); if ($('#tb-hear')) $('#tb-hear').textContent = `Começa em ${left}…`; }
      else if ($('#tb-hear')) $('#tb-hear').textContent = 'Tocando — a página está ouvindo';
      const s = el < 0 ? -1 : from + Math.floor(el / stp);
      if (s !== st.cursor) { st.cursor = s < to ? s : -1; markCursor(); }
      live.raf = requestAnimationFrame(tick);
    };
    tick();
  });
  clicks.forEach((o) => { try { o.stop(); } catch { /* ok */ } });
  guide?.destroy();
  rec.stop();
  st.cursor = -1; markCursor();
  if (live.stop && ctx.currentTime < secStart + len * 0.5) return; // parou cedo: não ajusta
  const r = rec.result();
  // do tempo da gravação ao tempo do trecho
  const zero = (() => { const a = r.toMusicTime(0); return secStart - a; })();
  const track = await pitchTrack(toMono22(r.channels, r.sampleRate));
  const played = segment(track).map((n) => ({ ...n, t: n.t - zero }));
  if (!played.length) { $('#tb-result').innerHTML = '<div class="text-warning">Não ouvi nada nessa volta. Confira a entrada e o volume.</div>'; return; }
  const res = refineTab(t, played, { from, to, speed, removeMissed: $('#tb-rmmiss').checked });
  st.undo.push(structuredClone(st.tab));
  st.tab = res.tab;
  fillHeader(); drawGrid();
  $('#tb-result').innerHTML = `<div><strong>Volta ${live.passes + 1}:</strong> ${esc(refineSummary(res.stats))}. <span class="badge text-bg-warning">corrigida</span> <span class="badge text-bg-success">nova</span> <span class="badge text-bg-info">ritmo</span> <span class="text-danger text-decoration-line-through">não tocada</span>
    <button class="btn btn-link btn-sm p-0 align-baseline ms-1" type="button" data-a="undo-refine">desfazer</button></div>`;
}

function stopListen() {
  const live = st.live;
  if (!live) return;
  live.stop = true;
  clearInterval(live.timer);
  cancelAnimationFrame(live.raf);
  try { live.src?.disconnect(); } catch { /* ok */ }
  live.stream.getTracks().forEach((x) => x.stop());
  st.live = null;
  const b = $('#tb-listen');
  if (b) b.innerHTML = '<i class="bi bi-record-circle"></i> Tocar e ajustar';
  if ($('#tb-hear')) $('#tb-hear').innerHTML = '&nbsp;';
  if ($('#tb-note')) $('#tb-note').textContent = '–';
}

