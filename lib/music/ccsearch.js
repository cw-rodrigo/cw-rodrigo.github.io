// Busca de cifras no Cifra Club (e no YouTube) e "abrir todas as buscas em abas, na ordem da lista".
export const ANDROID = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
export function ccLinks(artist, title) {
  const q = [title, artist].filter(Boolean).join(' ');
  return {
    search: `https://www.cifraclub.com.br/?q=${encodeURIComponent(q)}`,
    google: `https://www.google.com/search?q=${encodeURIComponent(`${q} cifra site:cifraclub.com.br`)}`,
    youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  };
}
/** No Android o app do Cifra Club captura os links do site e abre só a tela inicial; lá a busca vai pelo Google. */
export const ccUrl = (artist, title) => { const c = ccLinks(artist, title); return ANDROID ? c.google : c.search; };

/**
 * Abre várias abas, na ordem (cada aba nova vai logo depois da anterior). Os navegadores deixam abrir
 * só uma aba por clique até a pessoa permitir pop-ups para o site: devolve quantas abriram e quantas
 * foram bloqueadas, para a tela oferecer "permitir pop-ups" ou "abrir uma por uma".
 */
export function openTabs(urls) {
  let opened = 0;
  for (const u of urls) {
    const w = window.open(u, '_blank');
    if (!w) break;
    try { w.opener = null; } catch { /* outra origem */ }
    opened++;
  }
  return { opened, blocked: urls.length - opened };
}
