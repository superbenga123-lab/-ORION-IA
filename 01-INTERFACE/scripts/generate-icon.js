'use strict';

// Gerador do ícone oficial ORION IA
// Baseado na descrição visual detalhada fornecida:
// - Quadrado com cantos arredondados
// - Fundo verde-turquesa #28CC94
// - 3 losangos concêntricos centralizados:
//   1. Losango grande: contorno branco espesso (apenas borda)
//   2. Losango médio: contorno branco (apenas borda)
//   3. Losango pequeno: preenchido com verde #28CC94
// - Tudo girado 45 graus, símbolo ocupa ~45% da área

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Cores da referência
const BG_R = 40,  BG_G = 204, BG_B = 148;  // #28CC94 verde-turquesa
const FG_R = 255, FG_G = 255, FG_B = 255; // #FFFFFF branco

// Resoluções do ICO
const SIZES = [16, 32, 48, 64, 128, 256];

// Raio dos cantos arredondados (fração do tamanho)
const CORNER_RADIUS_RATIO = 0.24;

// Proporção do símbolo (ocupa ~45% da área do ícone)
// Como é um losango (diamante), a "área" visual é medida pela distância
// do centro até a ponta do losango externo
const OUTER_DIAMOND_RADIUS_RATIO = 0.30;  // ponta do losango externo
const MID_DIAMOND_RADIUS_RATIO = 0.19;    // ponta do losango médio
const INNER_DIAMOND_RADIUS_RATIO = 0.09;  // ponta do losango pequeno (preenchido)

// Espessura dos contornos brancos (fração do tamanho)
const STROKE_RATIO = 0.045;

// Distância entre losangos (espaçamento proporcional)
const GAP_RATIO = 0.02;

/**
 * Desenha um quadrado com cantos arredondados no canvas RGBA.
 */
function drawRoundedSquare(pixels, w, h, r, g, b, a) {
  const stride = w * 4;
  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) * CORNER_RADIUS_RATIO;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * stride) + (x * 4);
      let inside = true;

      const corners = [
        { x: radius, y: radius },
        { x: w - radius, y: radius },
        { x: radius, y: h - radius },
        { x: w - radius, y: h - radius }
      ];

      for (const c of corners) {
        const dx = Math.abs(x - c.x);
        const dy = Math.abs(y - c.y);
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < radius && dx > radius && dy > radius) {
          inside = false;
          break;
        }
      }

      if (inside) {
        pixels[idx] = r;
        pixels[idx + 1] = g;
        pixels[idx + 2] = b;
        pixels[idx + 3] = a;
      }
    }
  }
}

/**
 * Testa se um ponto (x,y) está dentro de um losango centrado.
 * Losango: |dx| + |dy| <= r (onde r é a distância centro-ponta)
 */
function inDiamond(x, y, cx, cy, r) {
  return (Math.abs(x - cx) + Math.abs(y - cy)) <= r;
}

/**
 * Testa se um ponto está na borda (contorno) de um losango.
 * Borda = região entre r - stroke e r
 */
function inDiamondBorder(x, y, cx, cy, r, stroke) {
  const d = Math.abs(x - cx) + Math.abs(y - cy);
  const innerEdge = Math.max(0, r - stroke);
  return d >= innerEdge && d <= r;
}

/**
 * Cria um PNG em memória com o ícone ORION IA.
 */
function createIconPng(size) {
  const w = size;
  const h = size;
  const stride = w * 4;
  const pixels = Buffer.alloc(stride * h, 0); // transparente por padrão
  const cx = w / 2;
  const cy = h / 2;

  // 1) Fundo: quadrado com cantos arredondados em verde-turquesa
  drawRoundedSquare(pixels, w, h, BG_R, BG_G, BG_B, 255);

  // 2) Símbolo: três losangos concêntricos
  const outerR = Math.min(w, h) * OUTER_DIAMOND_RADIUS_RATIO;
  const midR = Math.min(w, h) * MID_DIAMOND_RADIUS_RATIO;
  const innerR = Math.min(w, h) * INNER_DIAMOND_RADIUS_RATIO;
  const stroke = Math.max(1, Math.min(w, h) * STROKE_RATIO);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * stride) + (x * 4);
      // Só desenha sobre o fundo (não sobre transparência externa)
      if (pixels[idx + 3] === 0) continue;

      let drawWhite = false;

      // Losango grande: apenas a borda branca espessa
      if (inDiamondBorder(x, y, cx, cy, outerR, stroke)) {
        drawWhite = true;
      }
      // Losango médio: apenas a borda branca
      if (inDiamondBorder(x, y, cx, cy, midR, stroke)) {
        drawWhite = true;
      }
      // Losango pequeno: preenchido com verde-turquesa (mesma cor do fundo)
      // Isso cria o efeito de "buraco" verde no centro dos losangos brancos
      if (inDiamond(x, y, cx, cy, innerR)) {
        // Preenche com a mesma cor do fundo - sobrescreve qualquer branco
        pixels[idx] = BG_R;
        pixels[idx + 1] = BG_G;
        pixels[idx + 2] = BG_B;
        pixels[idx + 3] = 255;
        drawWhite = false;
      }

      if (drawWhite) {
        pixels[idx] = FG_R;
        pixels[idx + 1] = FG_G;
        pixels[idx + 2] = FG_B;
        pixels[idx + 3] = 255;
      }
    }
  }

  return encodePng(pixels, w, h);
}

/**
 * Codifica pixels RGBA em PNG.
 */
function encodePng(pixels, w, h) {
  const chunks = [];

  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcInput = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(crcInput) >>> 0, 0);
    chunks.push(len, Buffer.from(type, 'ascii'), data, crc);
  }

  const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  ihdr[10] = 0;  // compression
  ihdr[11] = 0;  // filter
  ihdr[12] = 0;  // interlace
  chunk('IHDR', ihdr);

  // Aplica filtro None (0) a cada linha e comprime
  const filtered = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    filtered[y * (w * 4 + 1)] = 0;
    pixels.copy(filtered, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const compressed = zlib.deflateSync(filtered, { level: 9 });
  chunk('IDAT', compressed);

  chunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ...chunks]);
}

/**
 * CRC32.
 */
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[i] = c;
}
function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xFF];
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/**
 * Cria arquivo ICO multiresolução com imagens PNG embutidas.
 */
function createIco(buffersBySize) {
  const count = buffersBySize.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);      // Reserved
  header.writeUInt16LE(1, 2);      // Type: 1 = icon
  header.writeUInt16LE(count, 4);  // Count

  const entries = [];
  let offset = 6 + count * 16;

  for (const { size, data } of buffersBySize) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;   // width
    entry[1] = size >= 256 ? 0 : size;   // height
    entry[2] = 0;                        // color count
    entry[3] = 0;                        // reserved
    entry.writeUInt16LE(1, 4);           // color planes
    entry.writeUInt16LE(32, 6);          // bits per pixel
    entry.writeUInt32LE(data.length, 8); // size of image data
    entry.writeUInt32LE(offset, 12);     // offset of image data
    entries.push(entry);
    offset += data.length;
  }

  const parts = [header, ...entries];
  for (const { data } of buffersBySize) parts.push(data);
  return Buffer.concat(parts);
}

/**
 * Gera o SVG como matriz vetorial principal.
 */
function generateSvg(size) {
  const cx = size / 2;
  const cy = size / 2;
  const radius = Math.min(size, size) * CORNER_RADIUS_RATIO;
  const outerR = Math.min(size, size) * OUTER_DIAMOND_RADIUS_RATIO;
  const midR = Math.min(size, size) * MID_DIAMOND_RADIUS_RATIO;
  const innerR = Math.min(size, size) * INNER_DIAMOND_RADIUS_RATIO;
  const stroke = Math.max(1, Math.min(size, size) * STROKE_RATIO);

  // Path do quadrado com cantos arredondados
  // Usamos um retângulo com rx/ry para cantos arredondados
  const bgPath = `
    <rect x="0" y="0" width="${size}" height="${size}" 
          rx="${radius}" ry="${radius}" 
          fill="rgb(${BG_R},${BG_G},${BG_B})" />
  `;

  // Losango grande: apenas contorno branco
  // Um losango centrado com pontas em (cx, cy-R), (cx+R, cy), (cx, cy+R), (cx-R, cy)
  const diamondPath = (r) => {
    return `M ${cx},${cy - r} L ${cx + r},${cy} L ${cx},${cy + r} L ${cx - r},${cy} Z`;
  };

  // Para criar apenas a borda de um losango, desenhamos o losango externo
  // e subtraímos o interno. Usamos stroke com fill="none".
  const outerDiamond = `
    <path d="${diamondPath(outerR)}" 
          fill="none" 
          stroke="rgb(${FG_R},${FG_G},${FG_B})" 
          stroke-width="${stroke}" 
          stroke-linejoin="round" />
  `;

  const midDiamond = `
    <path d="${diamondPath(midR)}" 
          fill="none" 
          stroke="rgb(${FG_R},${FG_G},${FG_B})" 
          stroke-width="${stroke}" 
          stroke-linejoin="round" />
  `;

  // Losango pequeno: preenchido com verde-turquesa (mesmo do fundo)
  const innerDiamond = `
    <path d="${diamondPath(innerR)}" 
          fill="rgb(${BG_R},${BG_G},${BG_B})" />
  `;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <style>
      <![CDATA[
        .bg { fill: rgb(${BG_R},${BG_G},${BG_B}); }
        .stroke-white { fill: none; stroke: rgb(${FG_R},${FG_G},${FG_B}); stroke-width: ${stroke}; stroke-linejoin: round; }
        .fill-bg { fill: rgb(${BG_R},${BG_G},${BG_B}); }
      ]]>
    </style>
  </defs>
  ${bgPath}
  ${outerDiamond}
  ${midDiamond}
  ${innerDiamond}
</svg>`;
}

// ---- Execução ----
const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

// Gera SVG matriz (usando o maior tamanho como referência vetorial)
const svgSize = 256;
const svgContent = generateSvg(svgSize);
const svgPath = path.join(assetsDir, 'orion.svg');
fs.writeFileSync(svgPath, svgContent);
console.log(`SVG salvo: ${svgPath} (${svgContent.length} bytes)`);

// Gera PNGs e ICO
const buffersBySize = [];
for (const size of SIZES) {
  const png = createIconPng(size);
  buffersBySize.push({ size, data: png });
  const pngPath = path.join(assetsDir, `orion-${size}.png`);
  fs.writeFileSync(pngPath, png);
  console.log(`PNG ${size}x${size} salvo: ${pngPath} (${png.length} bytes)`);
}

const ico = createIco(buffersBySize);
const icoPath = path.join(assetsDir, 'orion.ico');
fs.writeFileSync(icoPath, ico);
console.log(`\nICO salvo: ${icoPath} (${ico.length} bytes)`);
console.log('Resoluções incluídas:', SIZES.join(', '));

// Copia o ícone para o local dos atalhos
const shortcutIconPath = path.join('D:\\ORION IA', '04-IDENTIDADE-VISUAL', 'ORION-ATALHO-ICON.ico');
fs.copyFileSync(icoPath, shortcutIconPath);
console.log(`\nÍcone de atalho copiado: ${shortcutIconPath}`);

console.log('\n=== CONCLUÍDO ===');
console.log('O ícone foi gerado com as especificações:');
console.log('  - Fundo: #28CC94 (verde-turquesa)');
console.log('  - Quadrado com cantos arredondados');
console.log('  - 3 losangos concêntricos (branco-branco-verde)');
console.log('  - Sem textos ou efeitos decorativos');
console.log('\nAgora regenere o instalador com: npm run dist (em 01-INTERFACE)');
