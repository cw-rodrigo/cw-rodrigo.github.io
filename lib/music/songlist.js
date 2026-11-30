// Acha uma lista de músicas em texto solto: mensagens de grupo (links do YouTube, "1. Música - Artista",
// "• Música (Artista) – Tom: G"…) e documentos (PDF/TXT com várias letras, cada uma com o nome e o artista).
// Funções puras (rodam no navegador e no Node).
import { extractYouTubeItems } from '../youtube/links.js';

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
const BULLET = /^\s*(?:\(?\d{1,3}\s*[.)\-–—:ºª°]\s*|\d{1,3}\s+(?=\p{L})|[-•*·▪▫►▶➤➜→✓✔☑✅♪♫🎵🎶]+\s*)/u;
const NUMBERED = /^\s*\(?\d{1,3}\s*[.)\-–—:ºª°]?\s+\S/;
const KEY_IN = /[([{]?\s*(?:tom|tonalidade|key)\s*[:=-]?\s*([A-G](?:#|b)?m?)\s*[)\]}]?/i;
const NOT_ARTIST = /^(ao vivo|live|ac[uú]stic[oa]|vers[aã]o|remix|feat\.?.*|part\.?.*|cover|playback|instrumental|oficial|official.*|lyric.*|letra|clipe.*|\d{4}|\d+:\d+)$/i;
const CHATTY = /\b(bom dia|boa tarde|boa noite|pessoal|galera|gente|segue|seguem|abaixo|repert[oó]rio|ensaio|culto|missa|domingo|s[aá]bado|lembrando|obrigad|valeu|link|playlist)\b/i;
const SEPS = [' - ', ' – ', ' — ', ' | ', ' / ', ' -- '];

/** Limpa uma linha: numeração, marcadores, emojis, duração e o "Tom: X" (que vira key). */
export function cleanLine(line) {
  let s = String(line).replace(EMOJI, ' ');
  let key = '';
  const km = KEY_IN.exec(s);
  if (km) { key = km[1][0].toUpperCase() + km[1].slice(1); s = s.replace(km[0], ' '); }
  s = s.replace(BULLET, '').replace(/[([]\s*\d{1,2}:\d{2}\s*[)\]]/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–—:|.]+|[\s\-–—:|.,;]+$/g, '').trim();
  return { text: s, key };
}

/** "Música - Artista", "Música (Artista)", "Música por Artista" -> { title, artist }. */
export function splitSong(text) {
  for (const sep of SEPS) {
    const i = text.indexOf(sep);
    if (i > 0) return { title: text.slice(0, i).trim(), artist: text.slice(i + sep.length).trim() };
  }
  const p = /^(.*\S)\s*\(([^()]+)\)$/.exec(text);
  if (p && !NOT_ARTIST.test(p[2].trim())) return { title: p[1].trim(), artist: p[2].trim() };
  const by = /^(.*\S)\s+(?:por|by)\s+([\p{Lu}].*)$/u.exec(text);
  if (by && by[2].split(/\s+/).length <= 4) return { title: by[1].trim(), artist: by[2].trim() };
  return { title: text.trim(), artist: '' };
}

const words = (s) => s.split(/\s+/).filter(Boolean).length;
const looksSentence = (s) => /[?!]/.test(s) || /\b(que|para|porque|quando|vamos|vai|vou|tem|temos|é|são|estar|ser)\b/i.test(s) && words(s) > 5;

/**
 * Lista de uma mensagem. Mantém a ordem; aceita links do YouTube (vídeos e playlists) e linhas
 * com o nome da música. Devolve [{ type: 'video'|'playlist'|'text', title, artist, key, id?, list?, url?, context? }].
 */
export function parseMessage(text) {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  const plainCount = lines.filter((l) => l.trim() && !/https?:\/\//.test(l)).length;
  const seen = new Set();
  for (const raw of lines) {
    if (!raw.trim()) continue;
    if (/https?:\/\/|youtu\.?be/i.test(raw)) {
      for (const it of extractYouTubeItems(raw)) {
        const k = it.type === 'video' ? 'v' + it.id : 'p' + it.list;
        if (seen.has(k)) continue;
        seen.add(k);
        const { text: ctx, key } = cleanLine(it.context || '');
        const sp = ctx ? splitSong(ctx) : { title: '', artist: '' };
        out.push(it.type === 'playlist' ? { type: 'playlist', list: it.list, context: ctx, title: sp.title, artist: sp.artist, key } : { type: 'video', id: it.id, url: it.url, list: it.list || '', title: sp.title, artist: sp.artist, key, context: ctx });
      }
      continue;
    }
    const numbered = NUMBERED.test(raw) || BULLET.test(raw);
    const { text: t, key } = cleanLine(raw);
    if (!t || t.length > 90 || /:\s*$/.test(raw.trim())) continue;
    const hasSep = SEPS.some((s) => t.includes(s)) || /\([^()]+\)$/.test(t);
    // conversa da mensagem ("Bom dia, pessoal! Segue o repertório:") não é música
    if (!numbered && (CHATTY.test(t) || looksSentence(t))) continue;
    if (!numbered && !hasSep && (words(t) > 7 || plainCount < 2)) continue;
    out.push({ type: 'text', ...splitSong(t), key });
  }
  return out;
}

// ---------------------------------------------------------------- documentos (várias letras)
const NOISE = /^(\d{1,4}|p[aá]g(ina)?\.?\s*\d+(\s*(de|\/)\s*\d+)?|\d+\s*\/\s*\d+|www\..*|.*\.(com|br)(\/.*)?|cifra.*|intro\s*:.*|(compositor|autor|composi[cç][aã]o|letra e m[uú]sica)\s*:.*)$/i;
const ARTIST_LINE = /^(artista|int[eé]rprete|cantor[a]?|banda|grupo|minist[eé]rio|autor[a]?|by)\s*[:\-–]\s*(.+)$/i;
const isCaps = (s) => { const l = s.replace(/[^\p{L}]/gu, ''); return l.length >= 3 && l === l.toUpperCase() && l !== l.toLowerCase(); };
const shortLine = (s) => s.length <= 70 && words(s) <= 10;
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os', 'em', 'no', 'na', 'nos', 'nas', 'pra', 'para', 'com', 'por', 'um', 'uma', 'of', 'the', 'and']);
const titleCase = (s) => (isCaps(s) ? s.toLowerCase().replace(/(^|[\s(])(\p{L}+)/gu, (m, a, w, i) => a + (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1))) : s);

/**
 * Texto de um documento -> linhas com dicas de formatação.
 * Do PDF vêm { text, size, page, gap } (gap = espaço antes, em alturas de linha); do TXT, só o texto.
 */
export function linesFromText(text) {
  const out = [];
  let blank = true, page = 0;
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (raw.includes('\f')) { page++; blank = true; }
    const t = raw.replace(/\f/g, '').trim();
    if (!t) { blank = true; continue; }
    out.push({ text: t, blankBefore: blank, page, size: 0 });
    blank = false;
  }
  return out;
}

/**
 * Acha as músicas de um documento com várias letras: o título (e o artista) de cada uma e a letra.
 * Tenta, nessa ordem, o sinal de formatação mais forte que aparecer pelo menos duas vezes: fonte maior,
 * títulos numerados, títulos em MAIÚSCULAS, uma música por página, "Música - Artista" entre linhas
 * em branco. Devolve [{ title, artist, key, lyrics }].
 */
export function parseDocument(lines) {
  const L = lines.filter((l) => !NOISE.test(l.text.trim()));
  if (!L.length) return [];
  // tamanho do texto corrido = o tamanho de fonte mais comum
  const count = new Map();
  for (const l of L) if (l.size) { const k = Math.round(l.size * 2) / 2; count.set(k, (count.get(k) || 0) + 1); }
  const body = count.size ? [...count].sort((a, b) => b[1] - a[1])[0][0] : 0;
  const next = (i) => L[i + 1];
  const followedByText = (i) => { const n = next(i); return !!n && n.page === L[i].page && !(n.blankBefore && i + 2 < L.length && L[i + 2].blankBefore && shortLine(n.text) && false); };
  const fams = {
    big: (l) => body && l.size >= body * 1.18 && shortLine(l.text),
    numbered: (l) => NUMBERED.test(l.text) && shortLine(l.text) && l.blankBefore,
    caps: (l) => isCaps(l.text) && shortLine(l.text) && l.blankBefore && !/^(refr[aã]o|coro|ponte|intro|solo|verso|final|bis|ref)\b/i.test(l.text),
    page: (l, i) => i === 0 || L[i - 1].page !== l.page,
    sep: (l) => l.blankBefore && shortLine(l.text) && SEPS.some((s) => l.text.includes(s)),
  };
  let heads = null;
  for (const [name, fn] of Object.entries(fams)) {
    const idx = L.map((l, i) => (fn(l, i) && followedByText(i) ? i : -1)).filter((i) => i >= 0);
    // duas linhas grandes seguidas: ou é "título do documento" + título da música, ou título + artista
    const set = new Set(idx);
    const docTitle = (i) => {
      const a = L[i], t = L[i + 1], after = L[i + 2];
      if (a.size > t.size * 1.05) return true; // o de cima é maior: título do documento
      if (after && ARTIST_LINE.test(after.text)) return true; // "Artista: ..." logo depois do segundo
      return !!(after && body && after.size >= body * 1.05 && after.size < t.size && shortLine(after.text)); // artista em fonte média depois
    };
    const merged = name !== 'big' ? idx : idx.filter((i) => {
      if (set.has(i + 1) && docTitle(i)) return false; // título do documento: some
      if (set.has(i - 1) && !docTitle(i - 1)) return false; // segunda linha de um par título + artista
      return true;
    });
    if (merged.length >= 2 && !(name === 'page' && new Set(L.map((l) => l.page)).size < 2)) { heads = { name, idx: merged }; break; }
  }
  // sem fonte maior, os títulos podem vir misturados (uns em MAIÚSCULAS, outros "Música - Artista", outros numerados)
  if (heads && heads.name !== 'big') {
    const extra = ['numbered', 'caps', 'sep'].filter((n) => n !== heads.name);
    const all = new Set(heads.idx);
    L.forEach((l, i) => { if (extra.some((n) => fams[n](l, i)) && followedByText(i) && !all.has(i - 1)) all.add(i); });
    heads.idx = [...all].sort((a, b) => a - b);
  }
  if (!heads) {
    // sem estrutura de documento: talvez seja só uma lista de nomes
    return parseMessage(L.map((l) => l.text).join('\n')).filter((x) => x.type === 'text').map((x) => ({ title: x.title, artist: x.artist, key: x.key, lyrics: '' }));
  }
  const songs = [];
  heads.idx.forEach((h, k) => {
    const end = k + 1 < heads.idx.length ? heads.idx[k + 1] : L.length;
    const { text: ht, key: hk } = cleanLine(L[h].text);
    let { title, artist } = splitSong(ht);
    let key = hk, i = h + 1;
    // artista na linha de baixo: "Artista: Fulano", linha grande seguida, ou linha curta antes de uma linha em branco
    const n = L[i];
    if (n && i < end) {
      const am = ARTIST_LINE.exec(n.text);
      if (am) { artist ||= am[2].trim(); i++; }
      else if (!artist && heads.name === 'big' && body && n.size >= body * 1.05 && shortLine(n.text)) { artist = n.text; i++; }
      else if (!artist && shortLine(n.text) && words(n.text) <= 5 && L[i + 1] && (L[i + 1].blankBefore || /^\s*(tom|tonalidade)\s*[:=]/i.test(L[i + 1].text)) && !/[,.;!?]$/.test(n.text)) { artist = n.text; i++; }
    }
    const lyr = [];
    for (; i < end; i++) {
      const t = L[i].text;
      const km = /^\s*(tom|tonalidade)\s*[:=]\s*([A-G](?:#|b)?m?)/i.exec(t);
      if (km) { key ||= km[2]; continue; }
      lyr.push((L[i].blankBefore && lyr.length ? '\n' : '') + t);
    }
    title = titleCase(title.replace(BULLET, '').trim());
    if (title) songs.push({ title, artist: titleCase(artist.replace(/^[-–—:\s]+/, '').trim()), key, lyrics: lyr.join('\n').trim() });
  });
  // o título do documento ("Coletânea de louvores") vira uma "música" sem letra: sai quando as outras têm letra
  const withLyrics = songs.filter((x) => x.lyrics).length;
  return withLyrics >= 2 ? songs.filter((x) => x.lyrics) : songs;
}
