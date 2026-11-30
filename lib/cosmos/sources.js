// Música das fórmulas: de onde vêm os números (matemática), as alturas (física e astronomia) e os ritmos.
// Tudo é calculado aqui a partir das definições e dos dados (nada de tabela de notas pronta), para que a
// explicação de cada som seja a conta de verdade. Funções puras: rodam no navegador e no Node.

// ---------------------------------------------------------------- dígitos (BigInt)
/** n dígitos decimais de π (fórmula de Machin: π/4 = 4·atan(1/5) − atan(1/239)). */
export function piDigits(n) {
  const scale = 10n ** BigInt(n + 10);
  const atanInv = (x) => { // atan(1/x) * scale
    let sum = 0n, term = scale / x, k = 1n, sign = 1n;
    const x2 = x * x;
    while (term) { sum += sign * (term / k); term /= x2; k += 2n; sign = -sign; }
    return sum;
  };
  const pi = 4n * (4n * atanInv(5n) - atanInv(239n));
  return [...pi.toString().slice(1, n + 1)].map(Number); // sem o "3"
}
/** n dígitos decimais de e (série de 1/k!). */
export function eDigits(n) {
  const scale = 10n ** BigInt(n + 10);
  let sum = 0n, term = scale, k = 1n;
  while (term) { sum += term; term /= k; k++; }
  return [...sum.toString().slice(1, n + 1)].map(Number);
}
/** n dígitos decimais de √2 (raiz inteira de 2·10^2n por Newton). */
export function sqrt2Digits(n) {
  const v = 2n * 10n ** BigInt(2 * (n + 5));
  let x = 2n * 10n ** BigInt(n + 5), y = (x + v / x) / 2n; // começa acima da raiz: Newton desce até ela
  while (y < x) { x = y; y = (x + v / x) / 2n; }
  return [...x.toString().slice(1, n + 1)].map(Number);
}

// ---------------------------------------------------------------- sequências
const fib = (n) => { const a = [1n, 1n]; while (a.length < n) a.push(a[a.length - 1] + a[a.length - 2]); return a.slice(0, n); };
function primes(n) {
  const out = [];
  for (let k = 2; out.length < n; k++) if (out.every((p) => p * p > k || k % p)) out.push(k);
  return out;
}
function collatz(start) { const out = [start]; let x = start; while (x !== 1 && out.length < 400) { x = x % 2 ? 3 * x + 1 : x / 2; out.push(x); } return out; }
function recaman(n) { const out = [0], seen = new Set([0]); for (let k = 1; k < n; k++) { const prev = out[k - 1]; const back = prev - k; const v = back > 0 && !seen.has(back) ? back : prev + k; out.push(v); seen.add(v); } return out; }
const thueMorse = (n) => Array.from({ length: n }, (_, k) => { let c = 0; for (let x = k; x; x >>= 1) c += x & 1; return c % 2; });
function logistic(n, r = 3.7, x0 = 0.5) { const out = []; let x = x0; for (let k = 0; k < n + 20; k++) { x = r * x * (1 - x); if (k >= 20) out.push(x); } return out; }
/** Período de Pisano: a sequência de Fibonacci mod m se repete a cada π(m) termos. */
export function pisano(m) { let a = 0, b = 1; for (let k = 1; k <= m * m * 6; k++) { [a, b] = [b, (a + b) % m]; if (a === 0 && b === 1) return k; } return null; }

/**
 * Fontes de números. values(n) -> números; kind 'int' (usa o resto da divisão pelo tamanho da escala)
 * ou 'unit' (0..1, escolhe a altura proporcionalmente). about = explicação.
 */
export const SOURCES = {
  fibonacci: {
    name: 'Fibonacci', kind: 'int', values: (n) => fib(n),
    about: (size) => `Cada número é a soma dos dois anteriores: 1, 1, 2, 3, 5, 8, 13, 21… A razão entre vizinhos tende à proporção áurea φ ≈ 1,618. Para virar nota, usa-se o resto da divisão pelo número de notas da escala (${size}): e aí aparece uma propriedade bonita — Fibonacci “módulo ${size}” se repete exatamente a cada ${pisano(size)} termos (o período de Pisano), por isso a melodia é estranha mas tem um ciclo.`,
  },
  pi: { name: 'Dígitos de π', kind: 'int', values: (n) => piDigits(n), about: (size) => `Os dígitos de π = 3,14159265358979… (calculados aqui pela fórmula de Machin, de 1706). Ninguém provou, mas tudo indica que cada dígito aparece com a mesma frequência e sem padrão (π seria um número “normal”): a melodia nunca se repete. Cada dígito, módulo ${size}, escolhe a nota.` },
  e: { name: 'Dígitos de e', kind: 'int', values: (n) => eDigits(n), about: (size) => `Os dígitos de e = 2,71828… — a base do crescimento contínuo (juros, decaimento radioativo, a curva das cordas penduradas), calculada aqui somando 1/k!. Cada dígito, módulo ${size}, escolhe a nota.` },
  sqrt2: { name: 'Dígitos de √2', kind: 'int', values: (n) => sqrt2Digits(n), about: (size) => `Os dígitos de √2 = 1,41421…, a diagonal de um quadrado de lado 1 — o primeiro número provado irracional (os pitagóricos, séc. V a.C.): os dígitos nunca entram em ciclo. Cada dígito, módulo ${size}, escolhe a nota.` },
  primes: { name: 'Números primos', kind: 'int', values: (n) => primes(n), about: (size) => `2, 3, 5, 7, 11, 13… os números que só se dividem por 1 e por eles mesmos. Módulo ${size}, quase todos caem nos restos que não dividem ${size} (um primo maior que ${size} nunca é múltiplo de ${size}): repare que certas notas quase nunca aparecem.` },
  collatz: { name: 'Collatz (começando em 27)', kind: 'unit', values: (n) => { const c = collatz(27); const lo = Math.log2(Math.min(...c)), hi = Math.log2(Math.max(...c)); return c.slice(0, n).map((v) => (Math.log2(v) - lo) / (hi - lo)); }, about: () => 'A conjectura de Collatz: se o número é par, divida por 2; se é ímpar, multiplique por 3 e some 1. Começando em 27, ele sobe até 9.232 e só chega a 1 depois de 111 passos. Ninguém conseguiu provar que todo número acaba em 1. A altura acompanha o tamanho do número (em escala logarítmica, como o ouvido percebe).' },
  logistic: { name: 'Caos: mapa logístico', kind: 'unit', values: (n) => logistic(n, 3.7), about: () => 'x → r·x·(1 − x), com r = 3,7: um modelo simples de população (Robert May, 1976) que, a partir de r ≈ 3,57, vira caos determinístico — nada de sorte, cada valor sai do anterior por uma conta exata, mas mudar a 10ª casa decimal do início muda tudo depois. A altura segue o valor de x.' },
  recaman: { name: 'Sequência de Recamán', kind: 'int', values: (n) => recaman(n), about: (size) => `Cada passo anda k casas: para trás se der num número positivo ainda não visitado, senão para frente (0, 1, 3, 6, 2, 7, 13, 20, 12…). Os saltos crescentes fazem uma melodia que vai e volta em arcos. Módulo ${size}, escolhe a nota.` },
  thue: { name: 'Thue–Morse', kind: 'int', values: (n) => { let w = 40; return thueMorse(n).map((b) => (w += b ? -1 : 2)); }, about: () => 'A sequência de Thue–Morse (0110100110010110…) conta se o número de “1” em binário é par ou ímpar. É a sequência mais “justa” possível — usada até para dividir turnos entre dois jogadores — e nunca repete três vezes o mesmo bloco seguido. Aqui cada 0 sobe duas notas e cada 1 desce uma: uma caminhada que nunca entra em ciclo.' },
};

// ---------------------------------------------------------------- alturas (física e astronomia)
const DAY = 86400;
const cosmicOctave = (periodSeconds, lo = 110) => { let f = 1 / periodSeconds, n = 0; while (f < lo) { f *= 2; n++; } return { f, octaves: n }; };
/** Período orbital sideral (dias) e excentricidade (dados da NASA, valores médios). */
export const PLANETS = [
  { id: 'mercurio', name: 'Mercúrio', days: 87.969, e: 0.2056 },
  { id: 'venus', name: 'Vênus', days: 224.701, e: 0.0068 },
  { id: 'terra', name: 'Terra', days: 365.256, e: 0.0167 },
  { id: 'marte', name: 'Marte', days: 686.98, e: 0.0934 },
  { id: 'jupiter', name: 'Júpiter', days: 4332.59, e: 0.0489 },
  { id: 'saturno', name: 'Saturno', days: 10759.22, e: 0.0565 },
  { id: 'urano', name: 'Urano', days: 30688.5, e: 0.0457 },
  { id: 'netuno', name: 'Netuno', days: 60182, e: 0.0113 },
].map((p) => ({ ...p, ...cosmicOctave(p.days * DAY), kepler: ((1 + p.e) / (1 - p.e)) ** 2 }));
export const MOON = { name: 'Lua (mês sinódico)', ...cosmicOctave(29.530589 * DAY) };
export const EARTH_DAY = { name: 'Dia solar', ...cosmicOctave(DAY) };
export const SCHUMANN = 7.83;
export const PULSARS = [
  { name: 'PSR B1937+21', hz: 1 / 0.0015578065, about: 'o primeiro pulsar de milissegundo achado (1982)' },
  { name: 'PSR J1748−2446ad', hz: 716.36, about: 'a estrela que gira mais rápido conhecida: 716 voltas por segundo' },
  { name: 'Caranguejo (PSR B0531+21)', hz: 1 / 0.0335, about: 'o que restou da supernova vista na China em 1054' },
  { name: 'Vela (PSR B0833−45)', hz: 1 / 0.08933, about: 'restos de uma supernova de ~11 mil anos atrás' },
];
const H21 = 1420405751.768; // linha de 21 cm do hidrogênio (Hz)
const RYDBERG_HZ = 3.2898419603e15; // R∞·c
const balmer = (n) => RYDBERG_HZ * (1 / 4 - 1 / (n * n)); // frequência da linha n → 2
const down = (f, lo = 110) => { let n = 0; while (f >= lo * 2) { f /= 2; n++; } return { f, octaves: n }; };

const ET = (semis) => semis.map((s) => 2 ** (s / 12));
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

/**
 * Escalas: notes() -> frequências (Hz) em ordem; about = de onde vêm.
 * Todas têm 2 oitavas (as dos astros são as próprias frequências e a oitava acima).
 */
export const SCALES = {
  planetas: {
    name: 'Planetas (oitava cósmica)',
    notes: () => { const b = PLANETS.map((p) => p.f).sort((a, c) => a - c); return [...b, ...b.map((f) => f * 2)]; },
    about: () => `Cada planeta dá uma volta no Sol num período fixo; 1/período é uma frequência baixíssima (a da Terra é 1 volta a cada 365,256 dias = 0,0000000317 Hz). Dobrando essa frequência várias vezes (subindo oitavas, como Hans Cousto propôs em 1978) ela vira som: ${PLANETS.map((p) => `${p.name} ${p.f.toFixed(2)} Hz (+${p.octaves} oitavas)`).join(', ')}. As notas da melodia são esses oito “tons” dos planetas.`,
  },
  balmer: {
    name: 'Hidrogênio (série de Balmer)',
    notes: () => { const base = down(balmer(3)).f; const r = [3, 4, 5, 6, 7, 8, 9, 10].map((n) => base * balmer(n) / balmer(3)); return [...r, ...r.map((f) => f * 2)]; },
    about: () => `As cores que o hidrogênio emite (vermelho Hα, azul-esverdeado Hβ, violeta Hγ, Hδ…) seguem a fórmula de Rydberg: frequência ∝ 1/4 − 1/n². Descendo ${down(balmer(3)).octaves} oitavas, a luz vermelha Hα (${(balmer(3) / 1e12).toFixed(1)} THz) vira ${down(balmer(3)).f.toFixed(1)} Hz. Como as frequências são frações simples, as razões entre as linhas são intervalos “de verdade”: Hδ/Hα = 8/5 (uma sexta menor exata) e Hγ/Hα = 1,512 (quase uma quinta).`,
  },
  hidrogenio21: {
    name: 'Hidrogênio 21 cm + harmônicos',
    notes: () => { const f = down(H21).f; return [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 15 / 8, 2, 9 / 4, 5 / 2].map((r) => f * r); },
    about: () => `A linha de 21 cm é a “virada” do spin do elétron no hidrogênio, a ${(H21 / 1e6).toFixed(6)} MHz: é o sinal mais comum do universo e a régua usada na placa das sondas Pioneer e no disco de ouro das Voyager para dizer “quanto mede um segundo” a quem achar. Descendo ${down(H21).octaves} oitavas: ${down(H21).f.toFixed(2)} Hz, a tônica de uma escala de razões simples (afinação justa).`,
  },
  pulsares: {
    name: 'Pulsares',
    notes: () => { const fold = (x) => { while (x < 110) x *= 2; while (x >= 220) x /= 2; return x; }; const b = PULSARS.map((p) => fold(p.hz)).sort((a, c) => a - c); return [...b, ...b.map((f) => f * 2), ...b.map((f) => f * 4)]; },
    about: () => `Pulsares são estrelas de nêutrons que giram e mandam um feixe a cada volta, como um farol. A frequência de rotação já é som (ou quase): ${PULSARS.map((p) => `${p.name}: ${p.hz.toFixed(2)} Hz, ${p.about}`).join('; ')}. As notas são essas rotações, levadas para a mesma faixa de oitavas.`,
  },
  harmonicos: {
    name: 'Série harmônica',
    notes: () => Array.from({ length: 16 }, (_, k) => 65.41 * (k + 1)),
    about: () => 'Uma corda (ou coluna de ar) vibra inteira, em 2 metades, 3 terços… ao mesmo tempo: as frequências 1×, 2×, 3×, 4×… da nota mais grave. É a física por trás do timbre de qualquer instrumento e da origem dos intervalos (oitava 2:1, quinta 3:2, terça 5:4). Os harmônicos 7, 11 e 13 soam “desafinados” para o piano: não existem na afinação de 12 notas.',
  },
  pentatonica: { name: 'Pentatônica maior', notes: () => [0, 2, 4, 7, 9, 12, 14, 16, 19, 21].map((s) => midiHz(57) * ET([s])[0]), about: () => 'A escala de 5 notas (Dó Ré Mi Sol Lá) que aparece em culturas do mundo todo, do blues à música chinesa: sem semitons, quase qualquer sequência soa bem.' },
  maior: { name: 'Maior', notes: () => [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23].map((s) => midiHz(57) * ET([s])[0]), about: () => 'A escala maior (afinação de 12 notas iguais, a do piano).' },
  menor: { name: 'Menor', notes: () => [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19, 20, 22].map((s) => midiHz(57) * ET([s])[0]), about: () => 'A escala menor natural (afinação de 12 notas iguais).' },
  aurea: {
    name: 'Escala áurea (φ)',
    notes: () => { const out = []; let f = 220; for (let k = 0; k < 12; k++) { out.push(f); f *= 1.6180339887; while (f > 440) f /= 2; } return out.sort((a, c) => a - c).flatMap((x) => [x, x * 2]).sort((a, c) => a - c); },
    about: () => 'Notas empilhadas pela proporção áurea φ = 1,618… (cada uma φ vezes a anterior, trazida de volta para a mesma oitava). Como φ é “o número mais irracional”, as notas nunca coincidem com as da afinação comum: um som deliberadamente fora do piano.',
  },
};

// ---------------------------------------------------------------- ritmos
/** Ritmo euclidiano: k batidas espalhadas o mais uniformemente possível em n pulsos (Bjorklund). */
export function euclid(k, n) {
  let a = Array.from({ length: k }, () => [1]), b = Array.from({ length: n - k }, () => [0]);
  while (b.length > 1) {
    const m = Math.min(a.length, b.length), joined = [];
    for (let i = 0; i < m; i++) joined.push([...a[i], ...b[i]]);
    const rest = a.length > m ? a.slice(m) : b.slice(m);
    a = joined; b = rest;
  }
  return [...a, ...b].flat();
}
/** Palavra de Fibonacci (0100101001001…): longo/curto em proporção áurea, quase periódica. */
export function fibWord(n) { let a = '0', b = '01'; while (b.length < n) [a, b] = [b, b + a]; return [...b.slice(0, n)].map(Number); }

/** Durações (em tempos) para n notas. */
export const RHYTHMS = {
  igual: { name: 'Constante', durs: (n) => Array(n).fill(0.5), about: () => 'Todas as notas com a mesma duração (colcheias).' },
  fibword: { name: 'Áureo (palavra de Fibonacci)', durs: (n) => fibWord(n).map((b) => (b ? 0.5 : 0.809)), about: () => 'Notas longas e curtas na ordem da palavra de Fibonacci (0100101001001…), com a longa φ vezes a curta. O padrão nunca se repete, mas é totalmente ordenado — o mesmo tipo de ordem dos quase-cristais (Nobel de Química de 2011) e dos ladrilhos de Penrose.' },
  tresillo: { name: 'Euclidiano 3 em 8 (tresillo)', durs: (n) => eucDurs(3, 8, n), about: () => 'Distribuir 3 batidas o mais igual possível em 8 pulsos — o mesmo algoritmo de Euclides (300 a.C.) para achar o máximo divisor comum — dá o tresillo cubano, base do baião, do reggaeton e do pop (Toussaint, 2005).' },
  cinquillo: { name: 'Euclidiano 5 em 8 (cinquillo)', durs: (n) => eucDurs(5, 8, n), about: () => '5 batidas espalhadas em 8 pulsos pelo algoritmo de Euclides: o cinquillo cubano, que também está no tango e na música do Oriente Médio.' },
  bossa: { name: 'Euclidiano 5 em 16 (bossa nova)', durs: (n) => eucDurs(5, 16, n, 0.25), about: () => '5 batidas espalhadas em 16 pulsos pelo algoritmo de Euclides: um dos padrões da bossa nova (Toussaint, 2005).' },
  primos: { name: 'Intervalos entre primos', durs: (n) => { const p = primes(n + 1); return p.slice(1).map((x, i) => Math.min(2, (x - p[i]) * 0.25)); }, about: () => 'A duração de cada nota é a distância entre dois primos seguidos (1, 2, 2, 4, 2, 4, 2, 4, 6…): quanto mais longe, mais longa a nota. Os primos ficam mais espaçados quanto maiores — em média ln(n), pelo Teorema dos Números Primos.' },
};
function eucDurs(k, n, count, pulse = 0.5) {
  const pat = euclid(k, n), on = pat.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
  const gaps = on.map((i, j) => ((on[(j + 1) % on.length] - i + n) % n || n) * pulse);
  return Array.from({ length: count }, (_, i) => gaps[i % gaps.length]);
}

/** Nome da nota mais próxima e o desvio em cents (para mostrar o que soa "fora do piano"). */
export function noteName(hz) {
  const m = 69 + 12 * Math.log2(hz / 440), r = Math.round(m), c = Math.round((m - r) * 100);
  const n = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'][((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
  return { midi: m, name: n, cents: c };
}
