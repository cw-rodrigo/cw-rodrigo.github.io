// Lista de ferramentas.
const TOOLS = [
  ['editor', 'bi-pencil-square', 'Editor de cifra', 'Escreva ou cole uma cifra, transponha, exporte (texto, ChordPro, PDF) e puxe a letra do banco de letras ou da IA. Salva no Cifras se quiser.'],
  ['lista', 'bi-list-ol', 'Lista de músicas', 'Monta a lista de uma mensagem (links ou nomes) ou de um arquivo (PDF, TXT, coletânea de letras), acha as cifras e abre todas as buscas em abas, na ordem.'],
  ['tab', 'bi-grid-3x3', 'Editor de tablatura', 'Tablatura de guitarra: escreva, ouça, transcreva uma intro ou solo do áudio e refine ouvindo você tocar (Pocket Master ou MK-300).'],
  ['modelo', 'bi-file-earmark-richtext', 'Preencher modelo (HTML → JPG)', 'Abra um modelo em HTML, edite todos os textos como num PDF, preencha com os dados de uma foto (OCR ou pelo Claude) e exporte em JPG, PNG ou PDF.'],
  ['cosmos', 'bi-stars', 'Música do cosmos (experimental)', 'Melodias, arpejos e timbres feitos de números: Fibonacci, π, números primos, órbitas dos planetas, pulsares, a luz do hidrogênio… cada valor com a sua explicação.'],
  ['tom', 'bi-mic', 'Descobrir o tom', 'Pelo microfone (toque ou cante) ou analisando um vídeo do YouTube ou arquivo de áudio.'],
  ['acordes', 'bi-file-earmark-music', 'Acordes de um áudio', 'Gera um rascunho de cifra com acordes e letra (banco LRCLIB ou IA) a partir de um vídeo, arquivo ou do microfone. Dá para levar direto para o Cifras.'],
  ['separar', 'bi-layers', 'Separador de faixas (estilo Moises)', 'Separa voz, bateria, baixo e instrumentos com IA no seu aparelho. Player para estudar: velocidade e tom independentes, repetir trecho, acordes acompanhando, mixer e exportação.'],
  ['comparar', 'bi-graph-up', 'Comparar áudios', 'Compara dois áudios (vídeo, arquivo ou gravação): curva de frequências, distorção, compressão, reverb e andamento.'],
  ['captura', 'bi-bounding-box-circles', 'Captura de elemento', 'Print de só uma parte de qualquer site, como o Inspecionar do DevTools: passe o mouse para destacar e clique para capturar. Favorito ou extensão para Chrome/Edge.'],
  ['#/agentes', 'bi-robot', 'Agentes de IA (MCP)', 'Deixe assistentes como Claude, ChatGPT ou Cursor gerenciarem suas cifras, repertórios, timbres, projetos da DAW e modelos de documento pelo protocolo MCP.'],
  ['pedaleira', 'bi-usb-symbol', 'Pedaleira (Pocket Master e MK-300)', 'Conecta a Sonicake Pocket Master (USB ou Bluetooth) ou a M-VAVE MK-300 (USB): troca de preset, edição de todos os blocos, salvar, importar/exportar, ouvir pelo computador e cópias de segurança.'],
];
export default {
  title: 'Ferramentas',
  render(el) {
    el.innerHTML = `<h1 class="h2">Ferramentas</h1>
      <p class="text-body-secondary">Cada recurso do Cifras e do Timbres também pode ser usado sozinho. Tudo roda no seu navegador.</p>
      <div class="list-group">${TOOLS.map(([id, icon, t, d]) => `<a class="list-group-item list-group-item-action d-flex gap-3 py-3" href="${id.startsWith('#') ? id : '#/ferramentas/' + id}">
        <i class="bi ${icon} fs-4 text-primary"></i><div><strong>${t}</strong><div class="small text-body-secondary">${d}</div></div></a>`).join('')}</div>`;
  },
};
