// Ferramenta: lista de músicas a partir de uma mensagem (links do YouTube ou nomes) ou de um arquivo
// (PDF, DOCX, TXT — inclusive coletâneas com várias letras). Acha as cifras (uma a uma ou todas em
// abas, na ordem da lista) e salva a lista no Cifras, com as letras do arquivo se quiser.
import { parseMessage, parseDocument } from '/lib/music/songlist.js';
import { ccUrl, ccLinks, openTabs } from '/lib/music/ccsearch.js';
import { fetchMeta, splitTitle } from '/lib/youtube/links.js';
import { $, esc, toast, uid } from '/lib/core/ui.js';

const st = { text: '', items: [], source: '', next: 0 };

export default {
  title: 'Lista de músicas',
  async render(el) {
    const C = await import('/app/cifras/store.js');
    el.innerHTML = `<h1 class="h2">Lista de músicas</h1>
      <p class="text-body-secondary">Cole a mensagem do grupo (com links do YouTube ou só os nomes das músicas) ou envie um arquivo — PDF, Word (.docx) ou texto, inclusive coletâneas com várias letras. A ordem é mantida. Depois, ache as cifras de todas de uma vez.</p>
      <section class="card mb-4"><div class="card-body">
        <label class="form-label fw-bold" for="ls-text">Mensagem</label>
        <textarea class="form-control mb-2" id="ls-text" rows="7" placeholder="Ex.: Bom dia, pessoal! Repertório de domingo:
1. Ressuscita-me - Aline Barros (Tom: G)
2. Lugar Secreto – Gabriela Rocha
3. https://youtu.be/…">${esc(st.text)}</textarea>
        <div class="d-flex flex-wrap gap-2 align-items-center">
          <button class="btn btn-primary" type="button" data-a="find"><i class="bi bi-search"></i> Encontrar músicas</button>
          <span class="text-body-secondary small">ou</span>
          <label class="btn btn-outline-primary mb-0"><i class="bi bi-file-earmark-text"></i> Ler de um arquivo<input type="file" id="ls-file" hidden></label>
          <span class="small text-body-secondary" id="ls-msg" aria-live="polite"></span>
        </div>
        <div id="ls-pl"></div>
      </div></section>
      <section id="ls-res"></section>`;
    const { ACCEPT } = await import('/lib/music/docread.js');
    $('#ls-file').accept = ACCEPT;
    const msg = (t) => { const m = $('#ls-msg'); if (m) m.textContent = t; };

    function draw() {
      const box = $('#ls-res');
      if (!box) return;
      const n = st.items.length;
      if (!n) { box.innerHTML = st.source ? '<div class="alert alert-secondary">Não achei músicas nesse texto. Uma por linha (“Música - Artista”) funciona bem.</div>' : ''; return; }
      const withLyrics = st.items.filter((x) => x.lyrics).length;
      box.innerHTML = `
        <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
          <h2 class="h5 mb-0 me-auto">${n} ${n === 1 ? 'música' : 'músicas'}${st.source ? ` <span class="small text-body-secondary fw-normal">· ${esc(st.source)}</span>` : ''}</h2>
          <button class="btn btn-primary btn-sm" type="button" data-a="tabs"><i class="bi bi-window-stack"></i> Buscar todas as cifras (${n} abas)</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="swap" title="Para listas escritas como “Artista - Música”">Trocar música ↔ artista</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="copy"><i class="bi bi-clipboard"></i> Copiar lista</button>
        </div>
        <div class="alert alert-warning small py-2" id="ls-blocked" hidden></div>
        <div class="list-group mb-3">${st.items.map((it, i) => `
          <div class="list-group-item d-flex gap-2 align-items-start" data-i="${i}">
            <span class="num pt-1 text-body-secondary" style="width:1.6rem">${i + 1}</span>
            ${it.id ? `<img class="d-none d-sm-block rounded" style="width:80px;aspect-ratio:16/9;object-fit:cover" alt="" loading="lazy" src="https://i.ytimg.com/vi/${it.id}/mqdefault.jpg">` : ''}
            <div class="flex-grow-1 row g-2">
              <div class="col-sm-6"><input class="form-control form-control-sm" data-f="title" placeholder="Música" aria-label="Música" value="${esc(it.title)}"></div>
              <div class="col-sm-6"><input class="form-control form-control-sm" data-f="artist" placeholder="Artista" aria-label="Artista" value="${esc(it.artist)}"></div>
              <div class="col-12 small text-body-secondary d-flex flex-wrap gap-2 align-items-center">
                ${it.key ? `<span class="badge text-bg-primary">Tom ${esc(it.key)}</span>` : ''}
                ${it.lyrics ? `<details class="d-inline"><summary>letra (${it.lyrics.split('\n').filter(Boolean).length} linhas)</summary><pre class="small mb-0 mt-1" style="white-space:pre-wrap">${esc(it.lyrics)}</pre></details>` : ''}
                <span class="status">${esc(it.status || '')}</span>
              </div>
            </div>
            <div class="d-flex flex-wrap gap-1 justify-content-end" style="max-width:12rem">
              <a class="btn btn-sm btn-outline-secondary" href="${esc(ccUrl(it.artist, it.title))}" target="_blank" rel="noopener" data-cc title="Buscar a cifra"><i class="bi bi-search"></i> Cifra</a>
              <a class="btn btn-sm btn-outline-secondary" href="${esc(it.id ? `https://youtu.be/${it.id}` : ccLinks(it.artist, it.title).youtube)}" target="_blank" rel="noopener" data-yt title="${it.id ? 'Abrir o vídeo' : 'Procurar no YouTube'}"><i class="bi bi-youtube"></i></a>
              <button class="btn btn-sm btn-outline-secondary" type="button" data-a="up" aria-label="Subir"${i ? '' : ' disabled'}><i class="bi bi-arrow-up"></i></button>
              <button class="btn btn-sm btn-outline-secondary" type="button" data-a="down" aria-label="Descer"${i < n - 1 ? '' : ' disabled'}><i class="bi bi-arrow-down"></i></button>
              <button class="btn btn-sm btn-link text-body" type="button" data-a="drop" aria-label="Remover"><i class="bi bi-x-lg"></i></button>
            </div>
          </div>`).join('')}</div>
        <div class="card"><div class="card-body row g-2 align-items-end">
          <div class="col-sm-5"><label class="form-label small mb-0" for="ls-dest">Salvar no Cifras em</label><select class="form-select" id="ls-dest"><option value="">Nova lista</option>${C.db.lists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>
          <div class="col-sm-4" id="ls-name-wrap"><label class="form-label small mb-0" for="ls-name">Nome da lista</label><input class="form-control" id="ls-name" value="Repertório ${new Date().toLocaleDateString('pt-BR')}"></div>
          <div class="col-sm-3"><button class="btn btn-primary w-100" type="button" data-a="save">Salvar ${n} ${n === 1 ? 'música' : 'músicas'}</button></div>
          ${withLyrics ? `<div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="ls-lyr" checked><label class="form-check-label small" for="ls-lyr">Criar as cifras com as letras do arquivo (${withLyrics}) — depois é só pôr os acordes</label></div></div>` : ''}
        </div></div>`;
      $('#ls-dest').onchange = (e) => { $('#ls-name-wrap').hidden = !!e.target.value; };
    }
    const row = (it) => $(`#ls-res [data-i="${st.items.indexOf(it)}"]`);
    const refreshLinks = (it) => {
      const r = row(it); if (!r) return;
      r.querySelector('[data-cc]').href = ccUrl(it.artist, it.title);
      if (!it.id) r.querySelector('[data-yt]').href = ccLinks(it.artist, it.title).youtube;
    };

    async function fillFromYouTube() {
      // título dos vídeos e vídeos das playlists
      const P = await import('/lib/youtube/player.js');
      for (const pl of st.items.filter((x) => x.type === 'playlist')) {
        pl.status = 'Lendo a playlist…'; draw();
        try {
          const ids = await P.playlistVideoIds(pl.list, $('#ls-pl') || document.body);
          const have = new Set(st.items.map((x) => x.id).filter(Boolean));
          const vids = ids.filter((id) => !have.has(id)).map((id) => ({ uid: uid(), type: 'video', id, title: '', artist: '', key: '', status: 'Da playlist' }));
          st.items.splice(st.items.indexOf(pl), 1, ...vids);
        } catch { pl.status = 'Não consegui ler esta playlist (privada ou mix automático).'; }
        draw();
      }
      const queue = st.items.filter((x) => x.type === 'video' && (!x.title || !x.artist));
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let it = queue.shift(); it; it = queue.shift()) {
          const meta = await fetchMeta(it.id);
          if (meta) { const sp = splitTitle(meta.title, meta.author); it.title ||= sp.title; it.artist ||= sp.artist; it.status = `YouTube: “${meta.title}”`; }
          else it.status = 'Não li o título do vídeo; preencha à mão.';
          const r = row(it);
          if (r) { r.querySelector('[data-f="title"]').value = it.title; r.querySelector('[data-f="artist"]').value = it.artist; r.querySelector('.status').textContent = it.status; refreshLinks(it); }
        }
      }));
    }

    el.oninput = (e) => {
      if (e.target.id === 'ls-text') st.text = e.target.value;
      const r = e.target.closest('[data-i]');
      if (r && e.target.dataset.f) { const it = st.items[r.dataset.i]; it[e.target.dataset.f] = e.target.value; refreshLinks(it); }
    };
    el.onchange = async (e) => {
      if (e.target.id !== 'ls-file' || !e.target.files[0]) return;
      const f = e.target.files[0];
      msg(`Lendo “${f.name}”…`);
      try {
        const { readSongFile } = await import('/lib/music/docread.js');
        const songs = parseDocument(await readSongFile(f));
        st.items = songs.map((s) => ({ uid: uid(), type: 'text', ...s, status: '' }));
        st.source = `do arquivo ${f.name}`; st.next = 0;
        msg(songs.length ? `${songs.length} músicas em “${f.name}”. Confira os nomes.` : `Não achei músicas em “${f.name}”.`);
        draw();
      } catch (err) { msg('Não consegui ler o arquivo: ' + err.message); }
      e.target.value = '';
    };
    el.onclick = async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      const i = Number(e.target.closest('[data-i]')?.dataset.i);
      if (a === 'find') {
        st.text = $('#ls-text').value;
        st.items = parseMessage(st.text).map((x) => ({ uid: uid(), ...x, status: '' }));
        st.source = 'da mensagem'; st.next = 0;
        msg('');
        draw();
        if (st.items.some((x) => x.type !== 'text')) fillFromYouTube();
      }
      if (a === 'drop') { st.items.splice(i, 1); draw(); }
      if (a === 'up' || a === 'down') { const j = a === 'up' ? i - 1 : i + 1; [st.items[i], st.items[j]] = [st.items[j], st.items[i]]; draw(); }
      if (a === 'swap') { st.items.forEach((it) => { [it.title, it.artist] = [it.artist || it.title, it.artist ? it.title : '']; }); draw(); }
      if (a === 'copy') {
        const txt = st.items.map((it, k) => `${k + 1}. ${it.title}${it.artist ? ' - ' + it.artist : ''}${it.key ? ` (Tom: ${it.key})` : ''}`).join('\n');
        try { await navigator.clipboard.writeText(txt); toast('Lista copiada.', 'success'); } catch { toast('O navegador bloqueou a cópia.'); }
      }
      if (a === 'tabs' || a === 'next') {
        const all = st.items.map((it) => ccUrl(it.artist, it.title));
        const box = $('#ls-blocked');
        if (a === 'next') {
          window.open(all[st.next], '_blank');
          st.next++;
        } else {
          st.next = 0;
          const r = openTabs(all);
          st.next = r.opened;
          if (!r.blocked) { box.hidden = true; toast(`${r.opened} buscas abertas, na ordem da lista.`, 'success'); return; }
        }
        if (st.next >= all.length) { box.hidden = true; toast('Todas as buscas foram abertas.', 'success'); return; }
        box.hidden = false;
        box.innerHTML = `O navegador abriu ${st.next} de ${all.length} abas e bloqueou o resto (ele só deixa abrir uma aba por clique). Para abrir todas de uma vez, permita pop-ups para este site — no ícone de pop-up bloqueado na barra de endereço — e clique de novo em “Buscar todas”. Ou continue <button class="btn btn-sm btn-warning ms-1" type="button" data-a="next">Abrir a próxima (${st.next + 1} de ${all.length}): ${esc(st.items[st.next].title)}</button>`;
      }
      if (a === 'save') {
        const dest = $('#ls-dest').value;
        const list = dest ? C.getList(dest) : C.newList($('#ls-name').value.trim() || 'Nova lista');
        const target = C.itemsOf(list);
        const useLyrics = $('#ls-lyr')?.checked;
        const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
        for (const it of st.items) {
          let song = Object.values(C.db.songs).find((s) => (it.id && s.ytId === it.id) || (norm(s.title) === norm(it.title) && norm(s.artist) === norm(it.artist)));
          if (!song) song = C.newSong({ title: it.title || 'Sem título', artist: it.artist || '', ytId: it.id || '', key: it.key || '', content: useLyrics && it.lyrics ? it.lyrics + '\n' : '' });
          if (!target.some((x) => x.songId === song.id)) target.push({ songId: song.id, shift: 0 });
        }
        C.touch(list); C.S.notify();
        toast(`Lista salva no Cifras: “${list.name}”.`, 'success');
        location.hash = `#/cifras/lista/${list.id}`;
      }
    };
    draw();
  },
};
