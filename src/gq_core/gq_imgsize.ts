// 图片原始宽高探测：只读文件头，不下载整图（照双生 sssx-spjx 的 image-size.ts）
const READ_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 8000;

export type Size = { w: number; h: number };

const cache = new Map<string, Size | null>();

const be32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const be16 = (b: Uint8Array, o: number): number => ((b[o] << 8) | b[o + 1]) & 0xffff;
const le16 = (b: Uint8Array, o: number): number => (b[o + 1] << 8) | b[o];

function parsePng(b: Uint8Array): Size | null {
  if (b.length < 24 || be32(b, 0) !== 0x89504e47 || be32(b, 12) !== 0x49484452) return null;
  const w = be32(b, 16), h = be32(b, 20);
  return w > 0 && h > 0 ? { w, h } : null;
}

function parseGif(b: Uint8Array): Size | null {
  if (b.length < 10 || String.fromCharCode(b[0], b[1], b[2]) !== 'GIF') return null;
  const w = le16(b, 6), h = le16(b, 8);
  return w > 0 && h > 0 ? { w, h } : null;
}

function parseJpeg(b: Uint8Array): Size | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) { o++; continue; }
    const marker = b[o + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const h = be16(b, o + 5), w = be16(b, o + 7);
      return w > 0 && h > 0 ? { w, h } : null;
    }
    const len = be16(b, o + 2);
    if (len < 2) return null;
    o += 2 + len;
  }
  return null;
}

function parseWebp(b: Uint8Array): Size | null {
  if (b.length < 30 || be32(b, 0) !== 0x52494646 || be32(b, 8) !== 0x57454250) return null;
  const fmt = String.fromCharCode(b[12], b[13], b[14], b[15]);
  if (fmt === 'VP8 ') {
    const o = 26;
    const w = b[o] | ((b[o + 1] & 0x3f) << 8), h = b[o + 2] | ((b[o + 3] & 0x3f) << 8);
    return w > 0 && h > 0 ? { w, h } : null;
  }
  if (fmt === 'VP8L') {
    const o = 21;
    const bits = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
    const w = (bits & 0x3fff) + 1, h = ((bits >> 14) & 0x3fff) + 1;
    return w > 1 && h > 1 ? { w, h } : null;
  }
  if (fmt === 'VP8X') {
    const o = 24;
    const w = (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + 1;
    const h = (b[o + 3] | (b[o + 4] << 8) | (b[o + 5] << 16)) + 1;
    return w > 1 && h > 1 ? { w, h } : null;
  }
  return null;
}

const sniff = (b: Uint8Array): Size | null => parsePng(b) ?? parseGif(b) ?? parseJpeg(b) ?? parseWebp(b);

/** 探测图片原始尺寸；读不出来返回 null。只拉头部字节，不下载整图。 */
export async function probeImageSize(url: string): Promise<Size | null> {
  const key = String(url ?? '').trim();
  if (!/^https?:\/\//i.test(key)) return null;
  if (cache.has(key)) return cache.get(key) ?? null;
  let result: Size | null = null;
  try {
    const res = await fetch(key, {
      headers: { Range: `bytes=0-${READ_BYTES - 1}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.ok || res.status === 206) {
      const reader = res.body?.getReader();
      if (reader) {
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          chunks.push(value);
          total += value.length;
          if (total >= READ_BYTES) break;
        }
        try { await reader.cancel(); } catch { /* 头已经读到 */ }
        const merged = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.length; }
        result = sniff(merged);
      }
    }
  } catch { result = null; }
  cache.set(key, result);
  if (cache.size > 500) {
    for (const k of cache.keys()) { cache.delete(k); if (cache.size <= 200) break; }
  }
  return result;
}

const MIN_EDGE = 120;

/** 等比缩放：长边不超过 max，只缩不放；过小图按同比例放大到看得清。 */
export function fitSize(size: Size | null, max = 640): Size {
  if (!size || size.w <= 0 || size.h <= 0) return { w: 640, h: 360 };
  const scale = Math.min(1, max / size.w, max / size.h);
  let w = Math.max(1, Math.round(size.w * scale));
  let h = Math.max(1, Math.round(size.h * scale));
  const min = Math.min(w, h);
  if (min < MIN_EDGE) { const up = MIN_EDGE / min; w = Math.round(w * up); h = Math.round(h * up); }
  return { w: Math.max(1, w), h: Math.max(1, h) };
}
