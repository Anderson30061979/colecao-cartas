// Identificação por foto, feita no próprio aparelho: a imagem não é enviada a lugar nenhum.
// Lê o nome (alto) e o número (rodapé) e compara as cores com as imagens do catálogo.
import { loadCatalog, imageUrl, numberKey, plain } from './catalog.js';

const DIR = new URL('vendor/ocr/', import.meta.url).href;
let reader = null;

function loadReader() {
  reader ??= (async () => {
    if (!self.Tesseract) {
      await new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = DIR + 'tesseract.min.js';
        s.onload = ok;
        s.onerror = () => fail(new Error('Não foi possível carregar o leitor de fotos.'));
        document.head.append(s);
      });
    }
    return self.Tesseract.createWorker('por', 1, {
      workerPath: DIR + 'worker.min.js', corePath: DIR + 'tesseract-core-simd-lstm.wasm.js', langPath: DIR, workerBlobURL: false
    });
  })().catch(e => { reader = null; throw e; });
  return reader;
}

// Recorta uma faixa da carta (frações de 0 a 1), em cinza, com contraste esticado.
function strip(photo, x, y, w, h, width) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round(width * (h * photo.height) / (w * photo.width));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, x * photo.width, y * photo.height, w * photo.width, h * photo.height, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = v; hist[v]++; }
  const cut = d.length / 4 * 0.02;
  let lo = 0, hi = 255;
  for (let n = 0; lo < 255 && (n += hist[lo]) < cut; lo++);
  for (let n = 0; hi > 0 && (n += hist[hi]) < cut; hi--);
  const k = 255 / Math.max(hi - lo, 1);
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (d[i] - lo) * k));
  g.putImageData(img, 0, 0);
  return c;
}

export function readNumbers(text) {
  const out = [];
  const digits = s => s.replace(/[oO]/g, '0').replace(/[lI|]/g, '1');
  for (const m of text.matchAll(/([A-Z]{0,3}[\doOlI|]{1,3})\s?[\/\\]\s?([A-Z]{0,3}[\doOlI|]{2,3})/g)) {
    out.push({ number: numberKey(digits(m[1])), total: Number(digits(m[2]).replace(/\D/g, '')) });
  }
  // promocionais japonesas: "101/M-P" no lugar do total
  for (const m of text.matchAll(/([\doOlI|]{3})\s?[\/\\]\s?(M\W{0,2}P)(?![a-z])/gi)) out.push({ number: numberKey(digits(m[1])), total: 'mp' });
  return out;
}

function pairs(s) {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) { const p = s.slice(i, i + 2); out.set(p, (out.get(p) ?? 0) + 1); }
  return out;
}
// Quanto do nome aparece no texto lido, tolerando letras trocadas (0 a 1).
function nameScore(name, words) {
  const n = name.split(' ').length;
  const target = pairs(name);
  const size = Math.max(name.length - 1, 1);
  let best = 0;
  for (let i = 0; i + n <= words.length; i++) {
    const got = words.slice(i, i + n).join(' ');
    if (Math.abs(got.length - name.length) > 3) continue;
    let hit = 0;
    for (const [p, q] of pairs(got)) hit += Math.min(q, target.get(p) ?? 0);
    best = Math.max(best, 2 * hit / (size + Math.max(got.length - 1, 1)));
  }
  return best;
}

const GX = 12, GY = 16;
// Assinatura de cores: miniatura normalizada, para comparar foto e catálogo apesar da luz.
function signature(source, w, h, m = 0) {
  const c = document.createElement('canvas');
  c.width = GX; c.height = GY;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  // reduz em etapas para fazer média de verdade
  const half = document.createElement('canvas');
  half.width = GX * 8; half.height = GY * 8;
  const hg = half.getContext('2d');
  hg.imageSmoothingQuality = 'high';
  hg.drawImage(source, w * m, h * m, w * (1 - 2 * m), h * (1 - 2 * m), 0, 0, half.width, half.height);
  g.drawImage(half, 0, 0, GX, GY);
  const d = g.getImageData(0, 0, GX, GY).data;
  const out = [];
  for (let ch = 0; ch < 3; ch++) {
    const v = [];
    for (let i = ch; i < d.length; i += 4) v.push(d[i]);
    const mean = v.reduce((a, b) => a + b) / v.length;
    const dev = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0)) || 1;
    out.push(...v.map(x => (x - mean) / dev));
  }
  return out;
}
const likeness = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0) / 3;

function loadImage(src) {
  return new Promise(ok => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    const t = setTimeout(() => ok(null), 6000);
    i.onload = () => { clearTimeout(t); ok(i); };
    i.onerror = () => { clearTimeout(t); ok(null); };
    i.src = src;
  });
}

// Realça letra escura sobre fundo colorido: canal mais claro dividido pela luz de fundo de cada região.
// Funciona com foto torta, reflexo de plástico e brilho holográfico. Sem ctx.filter, que o iPhone não tem.
function inkBand(photo, y, h, width) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round(width * (h * photo.height) / photo.width);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, 0, y * photo.height, photo.width, h * photo.height, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(d[i], d[i + 1], d[i + 2]);
  g.putImageData(img, 0, 0);
  const small = document.createElement('canvas'); // média local: reduz muito e amplia de volta
  small.width = 60;
  small.height = Math.max(4, Math.round(60 * c.height / c.width));
  const sg = small.getContext('2d');
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(c, 0, 0, small.width, small.height);
  const light = document.createElement('canvas');
  light.width = c.width; light.height = c.height;
  const lg = light.getContext('2d', { willReadFrequently: true });
  lg.imageSmoothingQuality = 'high';
  lg.drawImage(small, 0, 0, c.width, c.height);
  const l = lg.getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (d[i] / (l[i] + 8) - 0.45) * 330));
  g.putImageData(img, 0, 0);
  return c;
}

const toWords = text => plain(text).replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter(w => w.length > 1);

// Pontua o catálogo pelo que foi lido. No texto da foto larga, mais ruidoso, a exigência é maior.
function rank(cards, setId, seen) {
  const names = new Map();
  const out = [];
  const nameOf = n => {
    if (!names.has(n)) {
      let v = nameScore(n, seen.words);
      if (v <= 0.55) v = 0;
      if (n.length >= 5) {
        const w = nameScore(n, seen.wideWords);
        if (w >= 0.8) v = Math.max(v, w);
        // o texto do rodapé costuma citar o próprio Pokémon
        if (n.length >= 6 && !v) { const t = nameScore(n, seen.lowWords); if (t >= 0.65) v = 0.8 * t; }
        if (n.length >= 6 && seen.joined.includes(n.replace(/ /g, ''))) v = Math.max(v, 1);
      }
      names.set(n, v);
    }
    return names.get(n);
  };
  for (const c of cards) {
    const name = Math.max(...c.names.map(nameOf));
    const id = numberKey(c.localId);
    let number = 0;
    for (const r of seen.numbers) if (r.number === id) number = Math.max(number, r.total === c.official || r.total === c.setId.replace(/\W/g, '').toLowerCase() ? 3 : 1);
    // promocionais não têm "/total": o número solto só vale junto com o nome ou com a coleção escolhida
    if (!c.official && (name || setId) && seen.loose.has(id)) number = 3;
    const score = number + 2.5 * name;
    if (score > 0 || setId) out.push({ card: c, base: score, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, setId ? 400 : 60); // com a coleção informada, compara todas as imagens dela
}

const thumbs = new Map();
async function compareImages(list, mine) {
  await Promise.all(list.map(async s => {
    const src = imageUrl(s.card.image);
    if (src && !thumbs.has(src)) {
      const img = await loadImage(src);
      thumbs.set(src, img && signature(img, img.naturalWidth, img.naturalHeight));
    }
    const theirs = src && thumbs.get(src);
    // sem imagem no catálogo não dá para comparar: recebe um valor intermediário, para não sumir da lista
    s.score = s.base + 3 * (theirs ? Math.max(0, ...mine.map(x => likeness(x, theirs))) : 0.55) - 0.001 * s.card.age; // no empate, a mais nova
  }));
  return list.sort((a, b) => b.score - a.score);
}

const cut = (photo, x, y, w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  c.getContext('2d').drawImage(photo, x, y, w, h, 0, 0, c.width, c.height);
  return c;
};

// photo: canvas. frame: onde a carta deveria estar, em frações da foto; em volta pode sobrar fundo.
// Devolve candidatas, da mais provável para a menos.
export async function identify(photo, lang, { setId = '', limit = 6, frame = { x: 0, y: 0, w: 1, h: 1 } } = {}) {
  const [worker, catalog] = await Promise.all([loadReader(), loadCatalog(lang)]);
  const cards = catalog.sets.find(s => s.id === setId)?.cards ?? catalog.cards;
  const read = async (canvas, mode = '11') => {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    return (await worker.recognize(canvas)).data.text;
  };
  const card = cut(photo, frame.x * photo.width, frame.y * photo.height, frame.w * photo.width, frame.h * photo.height);
  const top = await read(strip(card, 0.1, 0.01, 0.75, 0.13, 1500));
  const left = await read(strip(card, 0, 0.87, 0.5, 0.13, 1500));
  const right = await read(strip(card, 0.5, 0.87, 0.5, 0.13, 1500));
  const seen = { words: toWords(top), wideWords: [], lowWords: [], joined: '', numbers: readNumbers(left + '\n' + right), loose: new Set() };
  const loose = text => { for (const m of text.matchAll(/(?<![\d/])\d{3}(?!\d|\/\d)/g)) seen.loose.add(numberKey(m[0])); };
  loose(left);
  const whole = m => signature(card, card.width, card.height, m);
  let list = await compareImages(rank(cards, setId, seen), [whole(0), whole(0.03)]);

  let wide = '';
  if (!(list[0]?.base >= 2 && list[0].score >= 5)) { // leitura fraca: olha faixas largas da foto inteira
    const high = await read(inkBand(photo, 0, 0.26, 1400)) + '\n' + await read(inkBand(photo, 0, 0.26, 2000));
    const low = await read(inkBand(photo, 0.72, 0.28, 1400));
    wide = high + '\n' + low;
    seen.wideWords = toWords(high);
    seen.joined = seen.wideWords.join('');
    seen.lowWords = toWords(low);
    seen.numbers.push(...readNumbers(low));
    loose(low);
    const mine = [whole(0), whole(0.03)]; // a carta pode estar menor ou deslocada
    for (const k of [0.8, 0.9]) for (const dx of [0, 0.5, 1]) for (const dy of [0, 0.5, 1]) {
      const w = card.width * k, h = card.height * k;
      mine.push(signature(cut(card, (card.width - w) * dx, (card.height - h) * dy, w, h), w, h));
    }
    list = await compareImages(rank(cards, setId, seen), mine);
  }
  const best = list.slice(0, limit);
  return { cards: best.map(s => s.card), scores: best.map(s => s.score), read: { top, left, right, wide, numbers: seen.numbers } };
}

// Idioma do texto impresso: 'pt', 'en' ou null quando não dá para saber (japonês inclusive).
const HINTS = {
  pt: /\b(fraqueza|resist[eê]ncia|recuo|evolui|dano|deste|seu|sua|oponente|durante|baralho|carta|cartas|voc[eê]|est[aá]gio|b[aá]sico|cada|ilustra[cç][aã]o|m[aã]o|jogue|moeda|cause)\b/g,
  en: /\b(weakness|resistance|retreat|evolves|damage|this|your|opponent|during|deck|card|cards|you|stage|basic|each|illus|hand|flip|coin|does|the|from|with)\b/g
};
export function languageOf(text) {
  const t = text.toLowerCase();
  const n = k => new Set(t.match(HINTS[k]) ?? []).size;
  const pt = n('pt'), en = n('en');
  return pt >= en + 2 ? 'pt' : en >= pt + 2 ? 'en' : null;
}
export async function printedLanguage(photo, frame = { x: 0, y: 0, w: 1, h: 1 }) {
  const worker = await loadReader();
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  const { x, y, w, h } = { x: frame.x * photo.width, y: frame.y * photo.height, w: frame.w * photo.width, h: frame.h * photo.height };
  const lower = strip(cut(photo, x, y, w, h), 0, 0.5, 1, 0.47, 1400);
  return languageOf((await worker.recognize(lower)).data.text);
}
