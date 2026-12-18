// 图片拼 PDF：纯 Node 实现，零外部依赖
// - JPEG 走 /DCTDecode 直通（零转码）
// - PNG/WebP/GIF 解码成 RGB 后走 /FlateDecode（zlib 压缩原始像素）
import zlib from 'node:zlib';
import { PNG } from 'pngjs';
import { GifReader } from 'omggif';
import webpDecode, { init as webpInit } from '@jsquash/webp/decode.js';
import { WEBP_WASM_B64 } from './gq_webp_wasm.ts';

const A4 = { width: 595.28, height: 841.89 };
const fmt = (n: number): string => (Math.round(n * 100) / 100).toString();

export function isJpeg(buf: Buffer): boolean {
  return buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8;
}

function readJpegInfo(buf: Buffer): { width: number; height: number; components: number } | null {
  if (!isJpeg(buf)) return null;
  let i = 2;
  while (i < buf.length - 3) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) { i += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) break;
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      const components = buf[i + 9];
      if (!width || !height) return null;
      return { width, height, components };
    }
    i += 2 + len;
  }
  return null;
}

function colorSpace(components: number): { cs: string; decode: string } {
  if (components === 1) return { cs: '/DeviceGray', decode: '' };
  if (components === 4) return { cs: '/DeviceCMYK', decode: ' /Decode [1 0 1 0 1 0 1 0]' };
  return { cs: '/DeviceRGB', decode: '' };
}

function fitRect(img: { width: number; height: number }): { w: number; h: number; x: number; y: number } {
  const scale = Math.min(A4.width / img.width, A4.height / img.height);
  const w = img.width * scale, h = img.height * scale;
  return { w, h, x: (A4.width - w) / 2, y: (A4.height - h) / 2 };
}

/** 把一组 JPEG Buffer 拼成 PDF Buffer。非 JPEG 会抛错，由调用方回退 MD。 */
export function buildPdf(images: Buffer[], title = ''): Buffer {
  const prepared = images.map((buf) => {
    const info = readJpegInfo(buf);
    if (!info) throw new Error('含有非 JPEG 图片，无法用直通引擎拼 PDF');
    return { buf, info };
  });
  const n = prepared.length;
  if (!n) throw new Error('没有可用图片');

  const chunks: Buffer[] = [];
  let pos = 0;
  const offsets = new Map<number, number>();
  const put = (data: Buffer | string): void => {
    const b = Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
    chunks.push(b);
    pos += b.length;
  };
  const begin = (id: number): void => { offsets.set(id, pos); };

  put('%PDF-1.4\n');
  put(Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const kids: string[] = [];
  for (let i = 0; i < n; i++) kids.push(`${5 + i * 3} 0 R`);

  begin(1);
  put('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  put(`2 0 obj\n<< /Type /Pages /Count ${n} /Kids [${kids.join(' ')}] >>\nendobj\n`);

  for (let i = 0; i < n; i++) {
    const { buf, info } = prepared[i];
    const imgId = 3 + i * 3, cntId = 4 + i * 3, pageId = 5 + i * 3;
    const { cs, decode } = colorSpace(info.components);
    const r = fitRect(info);
    const content = `q\n${fmt(r.w)} 0 0 ${fmt(r.h)} ${fmt(r.x)} ${fmt(r.y)} cm\n/Im0 Do\nQ\n`;

    begin(imgId);
    put(`${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height}`
      + ` /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode${decode} /Length ${buf.length} >>\nstream\n`);
    put(buf);
    put('\nendstream\nendobj\n');

    begin(cntId);
    put(`${cntId} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

    begin(pageId);
    put(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}]`
      + ` /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${cntId} 0 R >>\nendobj\n`);
  }

  const total = 2 + n * 3;
  let infoId = 0;
  if (title) {
    infoId = total + 1;
    const hex = Buffer.from(title, 'utf16le').swap16().toString('hex');
    begin(infoId);
    put(`${infoId} 0 obj\n<< /Title <FEFF${hex}> /Producer (kakake-spjx) >>\nendobj\n`);
  }
  const objCount = infoId || total;
  const xrefStart = pos;
  let xref = `xref\n0 ${objCount + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= objCount; id++) {
    xref += `${String(offsets.get(id) ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  put(xref);
  put(`trailer\n<< /Size ${objCount + 1} /Root 1 0 R${infoId ? ` /Info ${infoId} 0 R` : ''} >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

// ===== 纯 Node 图片解码 =====
type RgbImage = { width: number; height: number; rgb: Buffer };

let webpReady: Promise<void> | null = null;
async function ensureWebp(): Promise<void> {
  if (!webpReady) {
    // wasm 以 base64 常量内联进 bundle，解码出二进制后交给 emscripten 模块
    const bin = Uint8Array.from(Buffer.from(WEBP_WASM_B64, 'base64')).buffer;
    webpReady = webpInit({ wasmBinary: bin });
  }
  return webpReady;
}

/** 把 RGBA 像素合成到白底，返回紧凑 RGB（忽略透明通道，图集场景最合适） */
function rgbaToRgb(rgba: Uint8Array | Uint8ClampedArray): Buffer {
  const n = rgba.length / 4;
  const out = Buffer.allocUnsafe(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = rgba[j + 3] / 255;
    out[i * 3] = Math.round(rgba[j] * a + 255 * (1 - a));
    out[i * 3 + 1] = Math.round(rgba[j + 1] * a + 255 * (1 - a));
    out[i * 3 + 2] = Math.round(rgba[j + 2] * a + 255 * (1 - a));
  }
  return out;
}

/** 按文件头识别格式并解码为 RGB（只处理非 JPEG，JPEG 走 DCTDecode 直通） */
async function decodeToRgb(buf: Buffer): Promise<RgbImage> {
  // PNG
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const png = PNG.sync.read(buf);
    return { width: png.width, height: png.height, rgb: rgbaToRgb(png.data) };
  }
  // WebP: RIFF....WEBP
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    await ensureWebp();
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const img = await webpDecode(ab);
    return { width: img.width, height: img.height, rgb: rgbaToRgb(img.data as Uint8ClampedArray) };
  }
  // GIF
  if (buf.length > 6 && buf.toString('ascii', 0, 3) === 'GIF') {
    const reader = new GifReader(buf);
    const rgba = new Uint8Array(reader.width * reader.height * 4);
    reader.decodeAndBlitFrameRGBA(0, rgba); // 动图只取第一帧
    return { width: reader.width, height: reader.height, rgb: rgbaToRgb(rgba) };
  }
  throw new Error('不支持的图片格式（无法纯 Node 解码）');
}

// 每页独立编码：JPEG 走 DCTDecode 直通，其余解码成 RGB 走 FlateDecode
type PdfPage = { kind: 'jpeg'; buf: Buffer; width: number; height: number; components: number } | { kind: 'rgb'; rgb: Buffer; width: number; height: number };

/** 混合编码引擎拼 PDF：每页按自己的 Filter 嵌入，互不干扰 */
function buildPdfPages(pages: PdfPage[], title = ''): Buffer {
  const n = pages.length;
  if (!n) throw new Error('没有可用图片');
  const chunks: Buffer[] = [];
  let pos = 0;
  const offsets = new Map<number, number>();
  const put = (data: Buffer | string): void => {
    const b = Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
    chunks.push(b); pos += b.length;
  };
  const begin = (id: number): void => { offsets.set(id, pos); };

  put('%PDF-1.4\n');
  put(Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const kids: string[] = [];
  for (let i = 0; i < n; i++) kids.push(`${5 + i * 3} 0 R`);

  begin(1); put('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2); put(`2 0 obj\n<< /Type /Pages /Count ${n} /Kids [${kids.join(' ')}] >>\nendobj\n`);

  for (let i = 0; i < n; i++) {
    const p = pages[i];
    const stream = p.kind === 'jpeg' ? p.buf : zlib.deflateSync(p.rgb, { level: 6 });
    const filter = p.kind === 'jpeg' ? '/DCTDecode' : '/FlateDecode';
    const { cs, decode } = p.kind === 'jpeg' ? colorSpace(p.components) : { cs: '/DeviceRGB', decode: '' };
    const imgId = 3 + i * 3, cntId = 4 + i * 3, pageId = 5 + i * 3;
    const r = fitRect({ width: p.width, height: p.height });
    const content = `q\n${fmt(r.w)} 0 0 ${fmt(r.h)} ${fmt(r.x)} ${fmt(r.y)} cm\n/Im0 Do\nQ\n`;

    begin(imgId);
    put(`${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height}`
      + ` /ColorSpace ${cs} /BitsPerComponent 8 /Filter ${filter}${decode} /Length ${stream.length} >>\nstream\n`);
    put(stream);
    put('\nendstream\nendobj\n');

    begin(cntId);
    put(`${cntId} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
    begin(pageId);
    put(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}]`
      + ` /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${cntId} 0 R >>\nendobj\n`);
  }

  const total = 2 + n * 3;
  let infoId = 0;
  if (title) {
    infoId = total + 1;
    const hex = Buffer.from(title, 'utf16le').swap16().toString('hex');
    begin(infoId);
    put(`${infoId} 0 obj\n<< /Title <FEFF${hex}> /Producer (kakake-spjx) >>\nendobj\n`);
  }
  const objCount = infoId || total;
  const xrefStart = pos;
  let xref = `xref\n0 ${objCount + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= objCount; id++) {
    xref += `${String(offsets.get(id) ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  put(xref);
  put(`trailer\n<< /Size ${objCount + 1} /Root 1 0 R${infoId ? ` /Info ${infoId} 0 R` : ''} >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

/**
 * 任意格式图片拼 PDF（纯 Node，零外部依赖）：
 * - 全是 JPEG → /DCTDecode 直通（最快）
 * - 含 PNG/WebP/GIF → 逐张解码，JPEG 页直通、其余走 /FlateDecode
 * 返回 PDF Buffer；失败抛错由调用方回退 MD。
 */
export async function buildPdfAny(images: Buffer[], title = ''): Promise<Buffer> {
  if (!images.length) throw new Error('没有可用图片');
  if (images.every(isJpeg)) return buildPdf(images, title);

  const pages: PdfPage[] = await Promise.all(images.map(async (buf): Promise<PdfPage> => {
    if (isJpeg(buf)) {
      const info = readJpegInfo(buf);
      if (!info) throw new Error('JPEG 尺寸解析失败');
      return { kind: 'jpeg', buf, width: info.width, height: info.height, components: info.components };
    }
    const rgb = await decodeToRgb(buf);
    return { kind: 'rgb', rgb: rgb.rgb, width: rgb.width, height: rgb.height };
  }));
  return buildPdfPages(pages, title);
}
