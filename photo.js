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

// photo: canvas com a carta ocupando quase todo o quadro. Devolve candidatas, da mais provável para a menos.
export async function identify(photo, lang, { setId = '', limit = 6 } = {}) {
  const [worker, { cards }] = await Promise.all([loadReader(), loadCatalog(lang)]);
  const read = async (canvas, mode) => {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    return (await worker.recognize(canvas)).data.text;
  };
  const top = await read(strip(photo, 0.1, 0.01, 0.75, 0.13, 1500), '11');
  const left = await read(strip(photo, 0, 0.87, 0.5, 0.13, 1500), '11');
  const right = await read(strip(photo, 0.5, 0.87, 0.5, 0.13, 1500), '11');
  const numbers = readNumbers(left + '\n' + right);
  const words = plain(top).replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter(w => w.length > 1);

  const names = new Map();
  const scored = [];
  for (const c of cards) {
    if (setId && c.setId !== setId) continue;
    let name = 0;
    for (const n of c.names) {
      if (!names.has(n)) names.set(n, nameScore(n, words));
      name = Math.max(name, names.get(n));
    }
    let number = 0;
    for (const r of numbers) {
      if (r.number === numberKey(c.localId)) number = Math.max(number, r.total === c.official ? 3 : 1);
    }
    const score = number + (name > 0.55 ? 2.5 * name : 0);
    if (score > 0 || setId) scored.push({ card: c, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const short = scored.slice(0, setId ? 400 : 60); // com a coleção informada, compara todas as imagens dela
  const mine = [0, 0.03].map(m => signature(photo, photo.width, photo.height, m));
  await Promise.all(short.map(async s => {
    const src = imageUrl(s.card.image);
    const img = src && await loadImage(src);
    if (!img) return;
    const theirs = signature(img, img.naturalWidth, img.naturalHeight);
    s.score += 3 * Math.max(0, ...mine.map(x => likeness(x, theirs)));
  }));
  short.sort((a, b) => b.score - a.score);
  return { cards: short.slice(0, limit).map(s => s.card), scores: short.slice(0, limit).map(s => s.score), read: { top, left, right, numbers } };
}
