// Ferramenta Pedaleira → MK-300: presets, edição dos blocos ao vivo, gravar com cópia de segurança,
// áudio USB (para ouvir e para o ajuste fino) e cópias de segurança.
import * as MK from '/lib/mvave/session.js';
import { MODULES, LABELS, modelByName, specFromImage } from '/lib/mvave/mk300.js';
import * as P from '/lib/mvave/protocol.js';
import { blockEditor, applyEdit } from '/lib/pocketmaster/editor.js';
import { $, esc, toast, download, slug, confirmBox, busyButton } from '/lib/core/ui.js';

const USB_AUDIO = ['Ligado (normal)', 'Desligado', 'Reamp (o som do computador passa pelos efeitos)', 'Só o sinal seco'];
let root = null, editor = null, shown = null, timer = 0;

export function render(el, monitorCard) {
  root = el;
  el.innerHTML = `<div class="mb-3"><h1 class="h2 mb-1">M-VAVE MK-300</h1><p class="text-body-secondary mb-0">Editor da MK-300 pelo USB (Web MIDI). Projeto não oficial, com o protocolo descoberto pelo projeto aberto <a href="https://github.com/jpfaria/mvave" target="_blank" rel="noopener">mvave</a>.</p></div>
    ${monitorCard}
    <div id="mk-main"></div>
    <section class="mt-4"><h2 class="h5">Cópias de segurança</h2><p class="small text-body-secondary">Antes de gravar por cima de um preset (aqui ou no Timbres), a imagem completa do que estava lá fica guardada — e vai para a sua conta, se você tiver entrado.</p><div id="mk-backups"></div></section>`;
  const off1 = MK.onDevice((type) => {
    if (!root?.isConnected) return;
    if (type === 'connect' || type === 'disconnect') draw();
    if (type === 'names') fillPresetNames();
    if (type === 'preset') { clearTimeout(timer); timer = setTimeout(refresh, 300); }
  });
  const off2 = MK.backupStore.onRemote(() => drawBackups());
  draw();
  drawBackups();
  return () => { off1(); off2?.(); root = null; };
}

const presetOptions = (d) => Array.from({ length: MK.SLOTS }, (_, i) => `<option value="${i}"${i === d.current ? ' selected' : ''}>${MK.slotLabel(i)} · ${esc(d.names[i] || '…')}</option>`).join('');
function fillPresetNames() {
  const d = MK.device();
  if (!d) return;
  for (const id of ['mk-preset', 'mk-slot']) {
    const sel = $('#' + id);
    if (!sel) continue;
    const v = sel.value;
    sel.innerHTML = presetOptions(d);
    sel.value = v;
  }
}

async function draw() {
  const box = $('#mk-main');
  if (!box) return;
  const d = MK.device();
  if (!d) {
    shown = null;
    box.innerHTML = `<div class="card"><div class="card-body"><p>Conecte a MK-300:</p>${MK.connectButtonsHtml()}</div></div>`;
    box.onclick = async (e) => {
      const b = e.target.closest('[data-connect]');
      if (!b) return;
      busyButton(b, true, 'Conectando…');
      try { await MK.connect(); } catch (err) { toast(MK.connectError(err), 'danger'); draw(); }
    };
    box.oninput = box.onchange = null;
    return;
  }
  box.innerHTML = '<p class="text-body-secondary"><span class="spinner-border spinner-border-sm"></span> Lendo o preset em edição…</p>';
  let usb = 0;
  try { shown = await d.readState(); usb = (await d.read(0, P.STATUS_SIZE, P.SPACE_STATUS))[0x3d]; } catch (err) { box.innerHTML = `<div class="alert alert-warning">${esc(err.message)}</div>`; return; }
  box.innerHTML = `
    <div class="card mb-3"><div class="card-body">
      <div class="row g-2 align-items-end">
        <div class="col-md-5"><label class="form-label small mb-0" for="mk-preset">Preset</label><select class="form-select" id="mk-preset">${presetOptions(d)}</select></div>
        <div class="col-md-3"><label class="form-label small mb-0 d-flex justify-content-between" for="mk-vol"><span>Volume do preset</span><output id="mk-vol-out">${shown.preset_volume}</output></label><input class="form-range" type="range" id="mk-vol" min="0" max="100" value="${shown.preset_volume}"></div>
        <div class="col-md-4 d-flex flex-wrap gap-2 justify-content-md-end">
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="reload" title="Descartar as mudanças e recarregar o preset salvo"><i class="bi bi-arrow-counterclockwise"></i> Desfazer</button>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-a="export"><i class="bi bi-download"></i> Exportar</button>
          <label class="btn btn-outline-secondary btn-sm mb-0"><i class="bi bi-upload"></i> Importar<input type="file" accept="application/json,.json" id="mk-import" hidden></label>
        </div>
      </div>
      <div class="row g-2 align-items-end mt-1">
        <div class="col-md-5"><label class="form-label small mb-0" for="mk-usb">Áudio USB</label><select class="form-select form-select-sm" id="mk-usb">${USB_AUDIO.map((t, i) => `<option value="${i}"${i === usb ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        <p class="col-md-7 small text-body-secondary mb-0">Para ouvir a pedaleira no computador, gravar na DAW ou usar o ajuste fino do Timbres, deixe em “Ligado”.</p>
      </div>
      <p class="small text-body-secondary mt-2 mb-0">Conectada pelo <i class="bi bi-usb-symbol"></i> USB (${esc(d.name)}) · <button class="btn btn-link btn-sm p-0 align-baseline" type="button" data-a="disconnect">desconectar</button>. As mudanças vão na hora para o preset em edição; para manter, salve abaixo.</p>
    </div></div>
    <div id="mk-editor" class="mb-3"></div>
    <div class="card"><div class="card-body">
      <h2 class="h6">Salvar</h2>
      <div class="row g-2 align-items-end">
        <div class="col-sm-5"><label class="form-label small mb-0" for="mk-slot">Preset</label><select class="form-select form-select-sm" id="mk-slot">${presetOptions(d)}</select></div>
        <div class="col-sm-4"><label class="form-label small mb-0" for="mk-name">Nome</label><input class="form-control form-control-sm" id="mk-name" maxlength="16" value="${esc(shown.name || '')}"></div>
        <div class="col-sm-3"><button class="btn btn-primary btn-sm w-100" type="button" data-a="save"><i class="bi bi-save"></i> Salvar</button></div>
      </div>
      <p class="small text-body-secondary mt-2 mb-0">O visor da MK-300 só mostra um nome novo depois de desligar e ligar a pedaleira (o preset já fica gravado com ele).</p>
    </div></div>`;
  editor = blockEditor($('#mk-editor'), {
    map: d.map, labels: LABELS, modules: MODULES, find: modelByName,
    onChange: async (ch) => {
      const prev = shown;
      shown = applyEdit(d.map, shown, ch, modelByName);
      try { await d.apply(shown, prev); } catch (err) { toast(err.message, 'danger'); }
      if (ch.type === 'model') editor.render(shown);
    },
  });
  editor.render(shown);
  box.oninput = async (e) => {
    if (e.target.id !== 'mk-vol') return;
    const prev = shown;
    shown = { ...shown, preset_volume: Number(e.target.value) };
    $('#mk-vol-out').textContent = e.target.value;
    try { await d.apply(shown, prev); } catch { /* ok */ }
  };
  box.onchange = async (e) => {
    if (e.target.id === 'mk-preset') { try { shown = await d.select(Number(e.target.value)); draw(); } catch (err) { toast(err.message, 'danger'); } }
    if (e.target.id === 'mk-usb') { try { await d.write(P.writeU8(0x3d, Number(e.target.value), P.SPACE_STATUS)); toast('Áudio USB alterado.', 'success'); } catch (err) { toast(err.message, 'danger'); } }
    if (e.target.id === 'mk-import') {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const j = JSON.parse(await file.text());
        if (!j.blocks || !Object.keys(j.blocks).some((k) => MODULES.includes(k))) throw new Error();
        await d.apply(j);
        shown = await d.readState();
        editor.render(shown);
        toast('Preset importado para a edição. Salve para manter.', 'success');
      } catch { toast('Esse arquivo não é um preset da MK-300.', 'danger'); }
    }
  };
  box.onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'disconnect') { MK.disconnect(); return; }
    if (b.dataset.a === 'reload') { try { shown = await d.select(d.current ?? 0); draw(); } catch (err) { toast(err.message, 'danger'); } }
    if (b.dataset.a === 'export') download(`mk300-${MK.slotLabel(d.current ?? 0)}-${slug(shown.name || 'preset')}.json`, { device: 'mk300', ...shown });
    if (b.dataset.a === 'save') {
      const slot = Number($('#mk-slot').value);
      const name = MK.cleanName($('#mk-name').value) || 'Preset';
      const old = d.names[slot] || '';
      if (!(await confirmBox(`Salvar "${name}" no ${MK.slotLabel(slot)}${old ? `, no lugar de "${old}"` : ''}? Uma cópia do que está lá fica guardada.`, { ok: 'Salvar' }))) return;
      busyButton(b, true, 'Gravando…');
      try { await MK.saveWithBackup(slot, name, shown); toast(`Salvo no ${MK.slotLabel(slot)}.`, 'success'); } catch (err) { toast(err.message, 'danger'); }
      draw(); drawBackups();
    }
  };
}

async function refresh() {
  const d = MK.device();
  if (!d || !root?.isConnected || !editor) return;
  try { shown = await d.readState(); } catch { return; }
  if ($('#mk-preset')) { $('#mk-preset').value = String(d.current); editor.render(shown); }
}

function drawBackups() {
  const box = $('#mk-backups');
  if (!box) return;
  const list = MK.backupStore.data.backups;
  if (!list.length) { box.innerHTML = '<p class="small text-body-secondary">Nenhuma cópia ainda.</p>'; return; }
  box.innerHTML = `<div class="list-group song-rows plain">${list.map((b) => `<div class="list-group-item"><span class="main"><strong>${MK.slotLabel(b.slot)} · ${esc(b.name)}</strong><small>guardada em ${new Date(b.date).toLocaleString('pt-BR')}</small></span>
    <span class="ctrls"><button class="btn btn-sm btn-outline-primary" type="button" data-b="restore" data-id="${b.id}"${MK.device() ? '' : ' disabled title="Conecte a pedaleira"'}>Restaurar</button>
    <button class="btn btn-sm btn-outline-secondary" type="button" data-b="dl" data-id="${b.id}" title="Baixar"><i class="bi bi-download"></i></button>
    <button class="btn btn-sm btn-link text-body" type="button" data-b="del" data-id="${b.id}" aria-label="Apagar cópia"><i class="bi bi-trash"></i></button></span></div>`).join('')}</div>`;
  box.onclick = async (e) => {
    const el = e.target.closest('[data-b]');
    if (!el) return;
    const b = list.find((x) => x.id === el.dataset.id);
    if (!b) return;
    if (el.dataset.b === 'dl') {
      const img = Array.from(atob(b.image), (c) => c.charCodeAt(0));
      const map = await MK.map();
      download(`mk300-${MK.slotLabel(b.slot)}-${slug(b.name)}.json`, { device: 'mk300', ...specFromImage(map, img), image: b.image });
    }
    if (el.dataset.b === 'del' && await confirmBox('Apagar esta cópia?', { ok: 'Apagar', danger: true })) { MK.removeBackup(b.id); drawBackups(); }
    if (el.dataset.b === 'restore' && await confirmBox(`Restaurar "${b.name}" no ${MK.slotLabel(b.slot)}? O que estiver lá agora será substituído.`, { ok: 'Restaurar' })) {
      busyButton(el, true);
      try { await MK.restoreBackup(b); toast(`${MK.slotLabel(b.slot)} restaurado.`, 'success'); } catch (err) { toast(err.message, 'danger'); }
      draw(); drawBackups();
    }
  };
}
