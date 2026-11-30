// Ferramenta: editor de cifra avulso. Escreve ou cola a cifra, transpõe, exporta (.txt, .cho, PDF),
// busca a letra no banco LRCLIB e, se ela não existir, transcreve a letra do áudio com IA (Whisper).
// Pode abrir uma cifra do Cifras e salvar de volta, ou criar uma nova lá.
import * as M from '/lib/music/theory.js';
import { renderSheet } from '/lib/music/sheet.js';
import { audioSource } from '/lib/widgets/source.js';
import { $, esc, toast, download, slug, modal, progressHtml, setProgress } from '/lib/core/ui.js';

const DRAFT = 'editor.rascunho';
const blank = () => ({ songId: '', title: '', artist: '', key: '', bpm: 80, content: '', shift: 0 });
let doc = (() => { try { return { ...blank(), ...JSON.parse(localStorage.getItem(DRAFT) || 'null') }; } catch { return blank(); } })();
const saveDraft = () => { try { localStorage.setItem(DRAFT, JSON.stringify(doc)); } catch { /* sem espaço */ } };

const keyOf = () => M.normalizeKey(doc.key) || M.guessKey(doc.content) || '';
const shownKey = () => { const k = keyOf(); return k ? (doc.shift ? M.transposeKey(k, doc.shift) : k) : ''; };
const shownContent = () => (doc.shift ? M.transposeChordPro(doc.content, doc.shift, shownKey() || undefined) : doc.content);
const fileBase = () => slug(`${doc.title || 'cifra'}${doc.artist ? ' - ' + doc.artist : ''}`) || 'cifra';
function chordPro() {
  const k = shownKey();
  const head = [`{title: ${doc.title || 'Sem título'}}`, doc.artist && `{artist: ${doc.artist}}`, k && `{key: ${k}}`, doc.bpm && `{tempo: ${doc.bpm}}`].filter(Boolean).join('\n');
  return head + '\n\n' + shownContent().replace(/^\s*\{\s*(title|t|artist|subtitle|st|key|tempo)\s*:.*\}\s*$/gim, '').trim() + '\n';
}
const plainText = () => `${doc.title || 'Sem título'}${doc.artist ? ' — ' + doc.artist : ''}\n${shownKey() ? 'Tom: ' + shownKey() + '\n' : ''}\n${M.chordProToText(shownContent())}\n`;

export default {
  title: 'Editor de cifra',
  async render(el) {
    const C = await import('/app/cifras/store.js');
    const songs = Object.values(C.db.songs).sort((a, b) => a.title.localeCompare(b.title, 'pt'));
    el.innerHTML = `<h1 class="h2">Editor de cifra</h1>
      <p class="text-body-secondary">Cole uma cifra (do Cifra Club ou de onde quiser — o formato “acordes em cima da letra” é convertido sozinho) ou escreva com os acordes entre colchetes. Transponha, exporte, e puxe a letra do banco de letras ou da IA. O rascunho fica guardado neste aparelho.</p>
      <div class="row g-4">
        <section class="col-lg-6">
          <div class="row g-2 mb-2">
            <div class="col-sm-6"><label class="form-label small mb-0" for="ed-title">Música</label><input class="form-control" id="ed-title" data-f="title" value="${esc(doc.title)}"></div>
            <div class="col-sm-6"><label class="form-label small mb-0" for="ed-artist">Artista</label><input class="form-control" id="ed-artist" data-f="artist" value="${esc(doc.artist)}"></div>
            <div class="col-6 col-sm-4"><label class="form-label small mb-0" for="ed-key">Tom original</label>
              <select class="form-select" id="ed-key" data-f="key"><option value="">automático</option>${M.KEYS.map((k) => `<option${k === M.normalizeKey(doc.key) ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
            <div class="col-6 col-sm-3"><label class="form-label small mb-0" for="ed-bpm">BPM</label><input class="form-control" type="number" id="ed-bpm" data-f="bpm" min="30" max="260" value="${esc(doc.bpm)}"></div>
            <div class="col-sm-5"><label class="form-label small mb-0" for="ed-open">Abrir do Cifras</label>
              <select class="form-select" id="ed-open"><option value="">—</option>${songs.map((s) => `<option value="${s.id}"${s.id === doc.songId ? ' selected' : ''}>${esc(s.title)}${s.artist ? ' — ' + esc(s.artist) : ''}</option>`).join('')}</select></div>
          </div>
          <label class="form-label fw-bold mb-1" for="ed-content">Cifra</label>
          <textarea class="form-control code" id="ed-content" data-f="content" rows="18" spellcheck="false" placeholder="[G]Quando eu digo que dei[D/F#]xei de te amar">${esc(doc.content)}</textarea>
          <div class="d-flex flex-wrap gap-2 my-2">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-a="convert">Converter “acordes em cima da letra”</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-a="guess">Descobrir o tom</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-a="new"><i class="bi bi-file-earmark"></i> Começar outra</button>
          </div>
          <div class="card mb-2"><div class="card-body py-2">
            <div class="small fw-bold mb-1">Letra</div>
            <div class="d-flex flex-wrap gap-2">
              <button type="button" class="btn btn-sm btn-outline-primary" data-a="lyrics"><i class="bi bi-search"></i> Buscar no banco de letras</button>
              <button type="button" class="btn btn-sm btn-outline-primary" data-a="ai"><i class="bi bi-stars"></i> Transcrever do áudio com IA</button>
              <button type="button" class="btn btn-sm btn-outline-primary" data-a="chords"><i class="bi bi-music-note-beamed"></i> Gerar acordes e letra pelo áudio</button>
            </div>
            <div class="small text-body-secondary mt-1" id="ly-msg" aria-live="polite">Busca pelo nome da música e do artista no LRCLIB (banco aberto de letras). Se não existir lá, transcreva do áudio.</div>
          </div></div>
          <details class="small"><summary class="text-primary">Como escrever a cifra</summary>
            <p class="mt-2">Acordes entre colchetes, logo antes da sílaba: <code>[Am]Tudo [F]bem</code>. Seções: <code>{c: Refrão}</code>. Tablaturas entre <code>{sot}</code> e <code>{eot}</code>.</p></details>
        </section>
        <section class="col-lg-6" aria-label="Pré-visualização">
          <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
            <div class="btn-group btn-group-sm" role="group" aria-label="Transpor">
              <button class="btn btn-outline-secondary" type="button" data-a="down" aria-label="Meio tom abaixo">−½</button>
              <span class="btn btn-outline-secondary disabled" id="ed-tom"></span>
              <button class="btn btn-outline-secondary" type="button" data-a="up" aria-label="Meio tom acima">+½</button>
            </div>
            <select class="form-select form-select-sm w-auto" id="ed-to" aria-label="Transpor para o tom"></select>
            <button class="btn btn-sm btn-outline-secondary" type="button" data-a="apply" title="Reescreve a cifra no tom mostrado">Fixar neste tom</button>
            <div class="dropdown ms-auto">
              <button class="btn btn-sm btn-primary dropdown-toggle" type="button" data-bs-toggle="dropdown"><i class="bi bi-download"></i> Exportar</button>
              <ul class="dropdown-menu dropdown-menu-end">
                <li><button class="dropdown-item" type="button" data-a="txt">Texto (.txt)</button></li>
                <li><button class="dropdown-item" type="button" data-a="cho">ChordPro (.cho)</button></li>
                <li><button class="dropdown-item" type="button" data-a="print">Imprimir / PDF</button></li>
                <li><button class="dropdown-item" type="button" data-a="copy">Copiar texto</button></li>
                <li><hr class="dropdown-divider"></li>
                <li><button class="dropdown-item" type="button" data-a="save"><i class="bi bi-music-note-list"></i> <span id="save-label"></span></button></li>
              </ul></div>
          </div>
          <div class="editor-preview"><div class="sheet" id="pv"></div></div>
        </section>
      </div>`;
    const ta = $('#ed-content');
    const tomBox = $('#ed-tom'), toSel = $('#ed-to');
    function refresh() {
      const k = keyOf();
      tomBox.textContent = k ? `${shownKey()}${doc.shift ? ` (${doc.shift > 0 ? '+' : ''}${doc.shift})` : ''}` : (doc.shift ? `${doc.shift > 0 ? '+' : ''}${doc.shift}` : 'tom');
      const minor = k.endsWith('m');
      toSel.innerHTML = `<option value="">Transpor para…</option>${M.KEYS.filter((x) => !k || x.endsWith('m') === minor).map((x) => `<option${x === shownKey() ? ' selected' : ''}>${x}</option>`).join('')}`;
      $('#pv').innerHTML = (doc.title ? `<h2 class="h4 mb-0">${esc(doc.title)}</h2><p class="text-body-secondary">${esc(doc.artist)}${shownKey() ? ` — Tom: ${esc(shownKey())}` : ''}</p>` : '') + renderSheet(shownContent());
      $('#save-label').textContent = doc.songId && C.getSong(doc.songId) ? 'Salvar no Cifras (atualiza a cifra)' : 'Salvar no Cifras (nova cifra)';
      saveDraft();
    }
    refresh();

    el.addEventListener('input', (e) => {
      const f = e.target.dataset.f;
      if (!f) return;
      doc[f] = f === 'bpm' ? Number(e.target.value) || 80 : e.target.value;
      refresh();
    });
    el.addEventListener('change', (e) => {
      if (e.target.id === 'ed-key') { doc.key = e.target.value; refresh(); }
      if (e.target.id === 'ed-to' && e.target.value) {
        const k = keyOf();
        if (!k) { toast('Defina o tom original (ou deixe a cifra com acordes para ele ser descoberto).'); return; }
        doc.shift = ((M.semitonesBetween(k, e.target.value) % 12) + 18) % 12 - 6;
        refresh();
      }
      if (e.target.id === 'ed-open' && e.target.value) {
        const s = C.getSong(e.target.value);
        if (!s) return;
        doc = { songId: s.id, title: s.title, artist: s.artist || '', key: M.normalizeKey(s.key) || '', bpm: s.bpm || 80, content: s.content || '', shift: 0 };
        ['title', 'artist', 'bpm'].forEach((f) => { el.querySelector(`[data-f="${f}"]`).value = doc[f]; });
        $('#ed-key').value = doc.key; ta.value = doc.content;
        refresh();
        toast(`“${s.title}” aberta. Ao salvar, a cifra do Cifras é atualizada.`);
      }
    });
    ta.addEventListener('paste', (e) => {
      const txt = e.clipboardData?.getData('text/plain');
      if (!txt || !M.looksLikeChordsOverLyrics(txt)) return;
      e.preventDefault();
      ta.setRangeText(M.chordsOverLyricsToChordPro(txt), ta.selectionStart, ta.selectionEnd, 'end');
      doc.content = ta.value; refresh();
      toast('Cifra convertida para o formato com acordes entre colchetes.');
    });

    el.onclick = async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      if (a === 'up' || a === 'down') { doc.shift = Math.max(-11, Math.min(11, doc.shift + (a === 'up' ? 1 : -1))); refresh(); }
      if (a === 'apply') {
        if (!doc.shift) return;
        const k = shownKey();
        doc.content = shownContent(); doc.key = k || doc.key; doc.shift = 0;
        ta.value = doc.content; $('#ed-key').value = M.normalizeKey(doc.key) || '';
        refresh(); toast(`Cifra reescrita em ${k || 'novo tom'}.`);
      }
      if (a === 'convert') { doc.content = M.chordsOverLyricsToChordPro(ta.value); ta.value = doc.content; refresh(); }
      if (a === 'guess') { const g = M.guessKey(ta.value); if (g) { doc.key = g; $('#ed-key').value = g; refresh(); toast(`Tom pelos acordes: ${g}.`); } else toast('Não encontrei acordes para descobrir o tom.'); }
      if (a === 'new') { doc = blank(); el.querySelectorAll('[data-f]').forEach((i) => { i.value = doc[i.dataset.f] ?? ''; }); $('#ed-open').value = ''; refresh(); }
      if (a === 'txt') download(fileBase() + '.txt', plainText());
      if (a === 'cho') download(fileBase() + '.cho', chordPro());
      if (a === 'copy') { try { await navigator.clipboard.writeText(plainText()); toast('Cifra copiada.', 'success'); } catch { toast('O navegador bloqueou a cópia.'); } }
      if (a === 'print') {
        $('#print').innerHTML = `<section class="song"><h1>${esc(doc.title || 'Sem título')}</h1><p>${esc(doc.artist)}${shownKey() ? ` — Tom: ${esc(shownKey())}` : ''}</p><div class="sheet">${renderSheet(shownContent())}</div></section>`;
        window.print();
      }
      if (a === 'save') {
        const data = { title: doc.title.trim() || 'Sem título', artist: doc.artist.trim(), key: shownKey(), bpm: doc.bpm, content: shownContent() };
        let s = doc.songId && C.getSong(doc.songId);
        if (s) Object.assign(s, data, { updatedAt: Date.now() });
        else { s = C.newSong(data); doc.songId = s.id; }
        doc.content = data.content; doc.key = data.key; doc.shift = 0; ta.value = doc.content;
        C.S.notify();
        refresh();
        toast('Salva no Cifras.', 'success');
      }
      if (a === 'lyrics') searchLyrics();
      if (a === 'ai') transcribeLyrics();
      if (a === 'chords') {
        const { openChordGenerator } = await import('/lib/widgets/chords.js');
        openChordGenerator({
          mode: 'file', song: { id: 'editor', title: doc.title, artist: doc.artist, ytId: '' }, bpm: doc.bpm, hasContent: !!doc.content.trim(),
          onApply: ({ text, key, bpm, append }) => {
            doc.content = append ? doc.content.replace(/\s*$/, '\n\n') + text : text;
            if (!append || !doc.key) doc.key = key;
            doc.bpm = bpm; ta.value = doc.content; $('#ed-key').value = M.normalizeKey(doc.key) || ''; el.querySelector('[data-f="bpm"]').value = bpm;
            refresh(); toast('Rascunho inserido. Revise.');
          },
        });
      }
    };

    const lyMsg = (t) => { $('#ly-msg').textContent = t; };
    function insertLyrics(plain, source) {
      const LYP = plain.trim();
      doc.content = doc.content.trim() ? doc.content.replace(/\s*$/, '\n\n') + `{comment: Letra (${source}) — encaixe os acordes}\n` + LYP + '\n' : LYP + '\n';
      ta.value = doc.content; refresh();
    }
    async function searchLyrics() {
      if (!doc.title.trim()) { toast('Escreva o nome da música (e do artista) para buscar a letra.'); $('#ed-title').focus(); return; }
      lyMsg('Procurando no LRCLIB…');
      try {
        const { findLyrics } = await import('/lib/music/lyrics.js');
        const r = await findLyrics({ title: doc.title, artist: doc.artist });
        const plain = r?.plain || (r?.lines || []).map((l) => l.text).join('\n');
        if (!plain) { lyMsg('Não achei essa letra no banco. Use “Transcrever do áudio com IA”.'); return; }
        insertLyrics(plain, 'LRCLIB');
        lyMsg(`Letra de “${r.track}” — ${r.artist} inserida no fim da cifra.`);
      } catch (err) { lyMsg('Não consegui buscar: ' + err.message); }
    }
    function transcribeLyrics() {
      const m = modal({ title: 'Transcrever a letra com IA', size: 'lg', body: `
        <p class="small text-body-secondary">A IA (Whisper, de código aberto) ouve o áudio e escreve a letra, no seu aparelho. Funciona melhor com a voz bem audível; se precisar, separe a voz antes no Separador de faixas.</p>
        <div class="row g-2 mb-3"><div class="col-sm-6"><label class="form-label small mb-0" for="tw-model">Modelo</label><select class="form-select form-select-sm" id="tw-model"></select></div>
          <div class="col-sm-6"><label class="form-label small mb-0" for="tw-lang">Idioma</label><select class="form-select form-select-sm" id="tw-lang"><option value="portuguese">Português</option><option value="english">Inglês</option><option value="spanish">Espanhol</option></select></div></div>
        <div id="tw-src"></div>
        <div id="tw-work" hidden class="mt-3"><p class="small mb-2" id="tw-msg"></p>${progressHtml('tw-bar')}</div>` });
      import('/lib/ai/whisper.js').then((W) => { const s = m.body.querySelector('#tw-model'); s.innerHTML = W.MODELS.map((x, i) => `<option value="${i}">${esc(x.label)}</option>`).join(''); });
      audioSource(m.body.querySelector('#tw-src'), {
        range: 'optional', modes: ['youtube', 'file', 'mic'], action: 'Transcrever a letra',
        onAudio: async (audio) => {
          const work = m.body.querySelector('#tw-work'), msg = m.body.querySelector('#tw-msg');
          work.hidden = false; msg.textContent = 'Preparando o áudio…'; setProgress(m.body.querySelector('#tw-bar'), 0);
          try {
            const W = await import('/lib/ai/whisper.js'), LY = await import('/lib/music/lyrics.js');
            const { mono } = await import('/lib/audio/io.js');
            const a16 = await W.to16k(mono(audio.channels), audio.sampleRate);
            const chunks = await W.transcribe(a16, { model: W.MODELS[Number(m.body.querySelector('#tw-model').value) || 0].id, language: m.body.querySelector('#tw-lang').value, onStatus: (t) => { msg.textContent = t; } });
            const lines = LY.whisperToLines(chunks);
            if (!lines.length) { msg.textContent = 'A IA não reconheceu letra nesse áudio.'; return; }
            insertLyrics(lines.map((l) => l.text).join('\n'), 'transcrita por IA');
            lyMsg('Letra transcrita pela IA inserida no fim da cifra. Confira as palavras.');
            m.close();
          } catch (err) { msg.textContent = 'Não foi possível transcrever: ' + err.message; }
        },
      });
    }
  },
};
