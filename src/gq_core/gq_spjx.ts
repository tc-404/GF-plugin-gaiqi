// gq_spjx: 视频解析。解析用 kakake 内置脚本，输出照双生插件，图集可切 PDF 文件
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqTz } from '../gq_util/gq_tz.ts';
import { gqJson } from '../gq_util/gq_json.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqMenuId } from '../gq_util/gq_menuid.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';
import { yzStore } from '../gq_yz/yz_store.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqSend } from './gq_send.ts';
import { fitSize, probeImageSize, type Size } from './gq_imgsize.ts';
import { buildPdfAny } from './gq_pdf.ts';
import { detectPlatform, parseMedia } from './kakake-parse.mjs';

type SpjxCfg = { on: boolean; platforms: Record<string, boolean>; pdf: boolean; audio: boolean; bigVideo: 'link' | 'file' };

const VIDEO_SOFT = 30 * 1024 * 1024;  // 视频软限制：超过按 bigVideo 配置处理
const VIDEO_HARD = 200 * 1024 * 1024; // 硬限制：无论如何只发链接
const DIRECT_LIMIT = 5 * 1024 * 1024; // 二进制直传上限：超过必须分片
const MD5_10M = 10002432;             // md5_10m 取文件前 10002432 字节
const DEFAULT_BLOCK = 5 * 1024 * 1024; // 服务端没下发 block_size 时的兜底
// 官方 upload_config.concurrency 默认 1，且分片必须按 index 顺序 PUT+finish；
// 并发会让服务端报「前序分片未完成」(HTTP 500)，所以这里严格串行。实测 22MB/3 片串行可成功。

const mb = (n: number): string => (n / 1048576).toFixed(1) + 'MB';
// 宿主的 HTTP 错误 message 里带整段 HTML 和请求 URL，直接转发到群里会刷屏，压成一句人话
const cleanReason = (why: string): string => {
  const s = String(why || '').replace(/\s+/g, ' ').trim();
  const m = s.match(/HTTP\s+(\d{3})/i);
  if (m) {
    const code = m[1];
    if (code === '413') return 'HTTP 413 请求体过大，网关拒收';
    if (code === '400') return 'HTTP 400 平台拒绝上传';
    if (code === '403') return 'HTTP 403 无上传权限';
    return `HTTP ${code} 上传失败`;
  }
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
};
// 失败兜底消息里的时间统一按北京时间展示，不跟宿主进程时区走
const nowText = (): string => gqTz.time(new Date());

// 下载前先 HEAD 探一下大小，超限就不必把整段视频拉进内存。
// CDN 可能不支持 HEAD / 不给 Content-Length，拿不到就返回 0，照原流程 GET，不误伤。
const probeRemoteSize = async (url: string, headers: Record<string, string>): Promise<number> => {
  try {
    const res = await fetch(url, { method: 'HEAD', headers, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return 0;
    const len = Number(res.headers?.get?.('content-length'));
    return Number.isFinite(len) && len > 0 ? len : 0;
  } catch { return 0; }
};

// 快手 CDN 这条链路实测大约 200KB/s，26MB 用固定 60 秒必被掐掉。
// 总预算按 64KB/s 估算（下限 60 秒、上限 25 分钟）；未知大小给 8 分钟。
// 另加 45 秒空闲超时：完全没有新数据才算卡住，并重试一次。总预算用尽不再重试。
const DL_FLOOR_BPS = 64 * 1024;
const DL_MIN_MS = 60_000;
const DL_MAX_MS = 25 * 60 * 1000;
const DL_UNKNOWN_MS = 8 * 60 * 1000;
const DL_IDLE_MS = 45_000;

const downloadBudget = (bytes: number): number => {
  if (!bytes || bytes <= 0) return DL_UNKNOWN_MS;
  const need = Math.ceil((bytes / DL_FLOOR_BPS) * 1000) + 15_000;
  return Math.min(DL_MAX_MS, Math.max(DL_MIN_MS, need));
};

const readBody = async (res: any, bump: () => void): Promise<Buffer> => {
  const reader = res.body?.getReader?.();
  if (!reader) {
    bump();
    return Buffer.from(await res.arrayBuffer());
  }
  const chunks: Buffer[] = [];
  let got = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    const n = step.value?.byteLength || 0;
    if (!n) continue;
    got += n;
    if (got > VIDEO_HARD) {
      try { await reader.cancel(); } catch { /* 超限不必读完 */ }
      throw new Error(`超过 ${mb(VIDEO_HARD)} 硬限制`);
    }
    chunks.push(Buffer.from(step.value));
    bump();
  }
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
};

// 把平台 CDN 的媒体拉成本地 Buffer。HTTP 错误不重试；连接中途没数据才重试一次。
const downloadMedia = async (url: string, headers: Record<string, string>, hinted: number): Promise<Buffer> => {
  let last: any;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    let why: '' | 'IDLE' | 'BUDGET' = '';
    const arm = (ms: number, code: 'IDLE' | 'BUDGET') => setTimeout(() => {
      if (ctrl.signal.aborted) return;
      why = code;
      ctrl.abort();
    }, ms);
    let idle = arm(DL_IDLE_MS, 'IDLE');
    const total = arm(downloadBudget(hinted), 'BUDGET');
    const bump = () => {
      clearTimeout(idle);
      idle = arm(DL_IDLE_MS, 'IDLE');
    };
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      bump();
      if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
      const buf = await readBody(res, bump);
      if (!buf.length) throw new Error('下载为空');
      return buf;
    } catch (e: any) {
      if (ctrl.signal.aborted) {
        last = new Error(why === 'IDLE' ? '下载停滞，连接无数据' : '下载超时');
        last.code = why || 'BUDGET';
      } else {
        last = e;
      }
      const msg = String(last?.message || last);
      const retry = attempt === 0 && (last?.code === 'IDLE' || /ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|network/i.test(msg));
      if (!retry) throw last;
    } finally {
      clearTimeout(idle);
      clearTimeout(total);
    }
  }
  throw last;
};

type PlatformDef = { key: string; label: string; cmd: string; domestic: boolean };
const PLATFORMS: PlatformDef[] = [
  { key: 'blbl', label: 'B站', cmd: 'B站', domestic: true },
  { key: 'dy', label: '抖音', cmd: '抖音', domestic: true },
  { key: 'xhs', label: '小红书', cmd: '小红书', domestic: true },
  { key: 'ks', label: '快手', cmd: '快手', domestic: true },
  { key: 'toutiao', label: '今日头条', cmd: '今日头条', domestic: true },
  { key: 'tt', label: 'TikTok', cmd: 'TikTok', domestic: false },
  { key: 'x', label: 'X', cmd: 'X', domestic: false },
  { key: 'tg', label: 'Telegram', cmd: 'Telegram', domestic: false },
];
// 每个平台一句特征链接，用来探测当前打包进来的解析器是否真的支持它。
// 旧版咔咔珂解析脚本没有头条分支，detect 会返回 null，菜单就不该显示、链接也不该处理。
const CAP_PROBE: Record<string, string> = {
  blbl: 'https://www.bilibili.com/video/BV1234567890',
  dy: 'https://v.douyin.com/abc',
  xhs: 'https://www.xiaohongshu.com/explore/abc',
  ks: 'https://v.kuaishou.com/abc',
  toutiao: 'https://www.toutiao.com/video/123456789012345/',
  tt: 'https://www.tiktok.com/@i/video/123456',
  x: 'https://x.com/i/status/123456',
  tg: 'https://t.me/channel/123',
};
const supported = (key: string): boolean => {
  const probe = CAP_PROBE[key];
  if (!probe) return false;
  try { return gqSpjx.detect(probe) === key; } catch { return false; }
};
// 注意：这里不能用 supported()——gqSpjx 在文件后面才定义，模块加载时调用会踩 TDZ。
// 门控只在 handle/menu/config 这些运行时入口做。
const LABELS: Record<string, string> = Object.fromEntries(PLATFORMS.map((p) => [p.key, p.label]));
const DOMESTIC = ['blbl', 'dy', 'xhs', 'ks', 'toutiao'];
// 海外平台的封面/图集都在境外 CDN，QQ 侧拉不到会裂图；报告里只留文字，不贴内联图片
const OVERSEAS = PLATFORMS.filter((p) => !p.domestic).map((p) => p.key);
const isOverseas = (p: unknown): boolean => OVERSEAS.includes(String(p ?? ''));
const LINE = '══════════════';

// 菜单按平台名字长短排，短的在前；同长度保持原顺序
const shortFirst = (list: PlatformDef[]): PlatformDef[] => list.slice().sort((a, b) => a.label.length - b.label.length);
const mark = (on: boolean): string => (on ? '🟢' : '🔴');

// 记住每个群最后一条菜单的消息 id（落盘），开关变更时撤回它，原地发新菜单
const MENU_MOD = 'spjx';

const defCfg = (): SpjxCfg => ({
  on: false,
  pdf: false,
  audio: false,
  bigVideo: 'link',
  platforms: Object.fromEntries(PLATFORMS.filter((p) => supported(p.key)).map((p) => [p.key, DOMESTIC.includes(p.key)])),
});

// 兼容旧版单群配置时用的占位群 id
const DEFAULT_GID = '__default__';

const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'spjx.json') : '';
};

// 最高管理员名单来自插件配置页（ctx.configPath/config.json 的 superAdmins），
// 权限判断统一走 gqPerm，不再在这里另起一套
const fixCfg = (v: any): SpjxCfg => {
  const d = defCfg();
  const o = v && typeof v === 'object' ? v : {};
  return {
    on: o.on === true,
    pdf: o.pdf === true,
    audio: o.audio === true,
    bigVideo: o.bigVideo === 'file' ? 'file' : 'link',
    platforms: Object.fromEntries(PLATFORMS.filter((p) => supported(p.key)).map((p) => [p.key, o.platforms?.[p.key] === undefined ? d.platforms[p.key] : o.platforms[p.key] === true])),
  };
};

// 标题等用户可控文本进 markdown 前统一转义：反引号 / 星号 / 下划线等都会破坏版式
const escapeMd = (v: unknown): string => String(v ?? '')
  .replace(/\r\n/g, '\n').replace(/\n/g, ' ')
  .replace(/([\\`*_[\]~#>])/g, '\\$1').trim();

const duration = (sec: unknown): string => {
  const s = Number(sec);
  if (!Number.isFinite(s) || s <= 0) return '';
  const n = Math.round(s), h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), r = n % 60;
  const mm = String(m).padStart(2, '0'), ss = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

const num = (v: unknown): string => (v == null ? '0' : String(v));

// QQ 视频 file_type=2 只认 mp4；webm/mov/mkv 等按视频传会报 850019「富媒体文件格式不支持」。
// 按文件头探测真实格式：是 mp4 才走 file_type=2，否则按 file_type=4 文件发，文件名用真实后缀。
const sniffVideo = (buf: Buffer): { ext: string; isMp4: boolean } => {
  const s = buf.subarray(0, 16).toString('latin1');
  // mp4: 字节 4-7 = 'ftyp'
  if (buf.length > 12 && s.slice(4, 8) === 'ftyp') return { ext: 'mp4', isMp4: true };
  // webm/mkv: EBML 头 0x1A45DFA3
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { ext: 'webm', isMp4: false };
  // QuickTime mov
  if (buf.length > 12 && s.slice(4, 8) === 'moov') return { ext: 'mov', isMp4: false };
  return { ext: 'mp4', isMp4: false }; // 识别不了也别当视频传，按文件发更稳
};

function infoLines(r: any): string[] {
  const p = String(r?.platform || 'dy');
  const author = String(r?.author ?? '').trim();
  const desc = String(r?.description ?? '').trim();
  const s = r?.stats || {};
  const music = r?.music && typeof r.music === 'object'
    ? [String(r.music.name ?? '').trim(), String(r.music.artist ?? '').trim()].filter(Boolean).join(' — ')
    : '';
  if (p === 'blbl') {
    return [
      `简介:${desc}`, `作者:${author}`, LINE,
      `时长:${duration(r?.duration)}`, `大小:${String(r?.sizeText ?? '').trim()}`, `发布:${String(r?.publishTime ?? '').trim()}`, LINE,
      `播放:${num(s.views)}`, `弹幕:${num(s.danmaku)}`, `评论:${num(s.comments)}`, `分享:${num(s.shares)}`,
      `点赞:${num(s.likes)}`, `收藏:${num(s.favorites)}`, `投币:${num(s.coins)}`,
    ];
  }
  if (p === 'xhs') return [`作者:${author}`, `描述:${desc}`];
  if (p === 'toutiao') {
    const out = [`作者:${author}`];
    if (r?.publishTime) out.push(`发布:${r.publishTime}`);
    const d = duration(r?.duration);
    if (d) out.push(`时长:${d}`);
    if (s.views != null) out.push(`播放:${num(s.views)}`);
    if (s.likes != null) out.push(`点赞:${num(s.likes)}`);
    if (s.comments != null) out.push(`评论:${num(s.comments)}`);
    if (s.shares != null) out.push(`分享:${num(s.shares)}`);
    if (s.favorites != null) out.push(`收藏:${num(s.favorites)}`);
    return out;
  }
  if (p === 'ks') {
    const out = [`作者:${author}`];
    if (r?.publishTime) out.push(`发布:${r.publishTime}`);
    out.push(`点赞:${num(s.likes)}`);
    if (music) out.push(`音乐:${music}`);
    if (Array.isArray(r?.images) && r.images.length) out.push(`张数:${r.images.length}`);
    return out;
  }
  const out = [`作者:${author}`];
  if (music) out.push(`音乐:${music}`);
  if (r?.type === 'video' && r?.duration != null) {
    const d = duration(r.duration);
    if (d) out.push(`时长:${d}`);
  }
  return out;
}

// 官方群消息里的 @ 标记位置不固定，句首句尾都出现过，必须全局剥
function cleanText(content: unknown): string {
  return String(content ?? '')
    .replace(/<@[^>]*>/g, '')
    .replace(/<qqbot-at-user[^>]*>/gi, '')
    .replace(/^(?:@\S+\s*)+/, '')
    .trim();
}

const ln = (label: string, cmd: string): string => gqTx.link(label, 'spjx' + cmd);

const MAX_LINKS = 10;
const TRIM_TAIL = /[.,;:!?，。；：！？、)\]】》」』]+$/;

// 一个任务一行摘要：分配 / 开始 / 完成 / 输出，失败合并成一行，不按链接刷屏
let taskSeq = 0;
const logInfo = (ctx: any, msg: string): void => { ctx?.logger?.info?.(`[spjx] ${msg}`); };
const logError = (ctx: any, msg: string): void => { ctx?.logger?.error?.(`[spjx] ${msg}`); };

// 最终输出（视频下载/分片上传、PDF、音频）挂后台队列：
// 宿主对 plugin_onmessage 有 30 秒超时（超时后放弃等待继续派发，同群后续消息被串行卡住），
// 40MB+ 视频下载 + 上传常要 30~60 秒，不能等它们结束才让 onmessage 返回。
const bgJobs = new Set<Promise<void>>();
const trackJob = (job: Promise<void>): void => {
  bgJobs.add(job);
  void job.finally(() => { bgJobs.delete(job); });
};

// B站同一内容常以不同形态出现在文本里：带 share_source/vd_source 的长链、短链，以及内嵌的裸 BV/av/ep 号。
// 不归一化的话同一条视频会被抽成多个 token、解析多遍、报告多条、视频发多次。
const BILI_HOST_RE = /(?:^|\.)(?:bilibili\.com|bilibili\.cn|bilibili\.cc|bilibili\.net|bilibili\.tv|biliintl\.com|acg\.tv)$/i;
const biliContentKey = (token: string): string => {
  const s = String(token || '').trim();
  const bare = s.match(/^(?:BV[0-9A-Za-z]{10}|av\d{1,12}|(?:ep|ss)\d{1,10})$/i);
  if (bare) {
    const raw = bare[0];
    const kind = /^bv/i.test(raw) ? 'bv' : /^av/i.test(raw) ? 'av' : 'pgc';
    return 'blbl:' + kind + ':' + raw;
  }
  let u: URL;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s); } catch { return ''; }
  if (!/(?:^|\.)bilibili\.com$/i.test(u.hostname.toLowerCase())) return '';
  const p = u.pathname;
  const bv = p.match(/\/video\/(BV[0-9A-Za-z]{10})(?:\/|$)/i);
  if (bv) return 'blbl:bv:' + bv[1];
  const av = p.match(/\/video\/av(\d{1,12})(?:\/|$)/i);
  if (av) return 'blbl:av:' + av[1];
  const pgc = p.match(/\/bangumi\/play\/((?:ep|ss)\d{1,10})(?:\/|$)/i);
  if (pgc) return 'blbl:pgc:' + pgc[1];
  return '';
};

// 归一化链接做去重 key：B站先归到内容 ID（同一视频不同分享参数/裸号算同一条），
// 其余去协议头/域名前缀/尾部斜杠，统一小写。
// 同一条 t.me 链接会被通用正则抽成 https://t.me/x、tg 专用正则抽成 t.me/x，
// 精确去重挡不住，会解析两次、报告显示两条、发两遍文件。
const linkKey = (s: string): string => {
  const bili = biliContentKey(s);
  if (bili) return bili;
  return String(s || '')
    .replace(/^https?:\/\//i, '')
    .replace(/^(?:www\.|m\.)/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
};

// B站短链（b23.tv 等）先在插件侧展开一次：解析器自带的短链跳转偶发失败时会把原因吞掉，
// 只剩一句「未找到 BV 号」；这里用普通浏览器头手动跟随跳转，拿到 bilibili.com 内容页链接后
// 直接交给解析器。只跟 B站/短链白名单域名（防开放跳转 SSRF），失败返回空串走原流程兜底。
const BILI_SHORT_HOSTS = ['b23.tv', 'bili2233.cn', 'bili22.cn', 'bili23.cn', 'bili33.cn'];
const hostOf = (u: string): string => {
  try { return new URL(u).hostname.toLowerCase(); } catch { return ''; }
};
const isBiliShort = (u: string): boolean => BILI_SHORT_HOSTS.includes(hostOf(u));
const isBiliTarget = (u: string): boolean => {
  const h = hostOf(u);
  return !!h && (BILI_SHORT_HOSTS.includes(h) || BILI_HOST_RE.test(h));
};
async function expandBiliShort(url: string): Promise<string> {
  let cur = url;
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (!isBiliTarget(cur)) return '';
      const res = await fetch(cur, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
      });
      try {
        const body = (res as any)?.body;
        if (body && typeof body.cancel === 'function') void body.cancel().catch?.(() => {});
      } catch { /* 取消响应体失败不影响结果 */ }
      const loc = String((res as any)?.headers?.get?.('location') || '');
      if (!loc) return '';
      const next = new URL(loc, cur).toString();
      if (!isBiliTarget(next)) return '';
      if (!BILI_SHORT_HOSTS.includes(hostOf(next))) return next;
      cur = next;
    }
  } catch { /* 短链展开失败就交回解析器自己处理 */ }
  return '';
}

// tg 帖子无正文时解析器 title 为空，文件名会变成「未命名」。
// 用「作者+帖号」兜底：作者取解析结果，帖号从 t.me/<频道>/<数字> 末尾取。
const tgPostId = (token: string): string => {
  const m = String(token || '').match(/(?:t\.me|telegram\.me|telegram\.dog)\/[^/?#]+\/(\d+)/i);
  return m ? m[1]! : '';
};
const resourceName = (r: any, ext: string, suffix = ''): string => {
  const clean = (s: string): string => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const title = clean(plainText(r?.title));
  let name: string;
  if (String(r?.platform || '') === 'tg') {
    const author = clean(plainText(r?.author));
    const postId = clean(String(r?.__postId ?? tgPostId(String(r?.__token ?? ''))));
    name = [author, postId].filter(Boolean).join('-') || title;
  } else {
    name = title;
  }
  return (name || '未命名') + (suffix ? '-' + clean(suffix) : '') + '.' + ext;
};

/** 抽出消息里所有能识别的链接/ID；归一化去重，同平台不同链接都保留 */
function extractLinks(text: string): { links: string[]; truncated: boolean } {
  const s = String(text || '');
  const found: string[] = [];
  const urlSpans: [number, number][] = [];
  for (const m of s.matchAll(/https?:\/\/[^\s<>()\[\]{}「」【】]+/gi)) {
    const at = m.index ?? 0;
    urlSpans.push([at, at + m[0].length]);
    found.push(m[0]);
  }
  // 裸 BV/av/ep/ss 号：已经包在某个 URL 里的不再单独抽出来。
  // 之前一条 `bilibili.com/video/BVxxx` 会同时抽成「完整 URL」和「BV 号」两份，
  // 两条都识别成 B站各自解析，导致一次链接出两个解析结果、发两遍视频。
  for (const m of s.matchAll(/\b(?:BV[0-9A-Za-z]{10}|av\d{1,12}|(?:ep|ss)\d{1,10})\b/gi)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    if (urlSpans.some(([a, b]) => at >= a && end <= b)) continue;
    found.push(m[0]);
  }
  for (const m of s.matchAll(/(?:www\.|m\.)?(?:t\.me|telegram\.me|telegram\.dog)\/[^\s<>()]+/gi)) found.push(m[0]);
  for (const m of s.matchAll(/(?:(?:xhslink|xhsurl)\.(?:com|cn)|xhs\.com)\/[^\s<>()]+/gi)) found.push(m[0]);
  const seen = new Set<string>();
  const out: string[] = [];
  let truncated = false;
  for (const raw of found) {
    const token = raw.replace(TRIM_TAIL, '').trim();
    if (!token) continue;
    const p = gqSpjx.detect(token);
    if (!p || !supported(p)) continue;
    const key = linkKey(token);
    if (seen.has(key)) continue;
    // 只有确实出现第 11 条有效链接才算截断；正好 10 条不算
    if (out.length >= MAX_LINKS) { truncated = true; break; }
    seen.add(key);
    out.push(token);
  }
  return { links: out, truncated };
}

// 描述里的 #话题# 在手机端会刷屏，压成一行纯文本
const plainText = (v: unknown): string => String(v ?? '')
  .replace(/#[^#\r\n]{1,40}#/g, ' ')
  .replace(/\[[^\]\r\n]{0,20}\]/g, '')
  .replace(/[\\`*_<>]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

/** 解析报告里的一条数据：作者 + 简介 + 作品数据，塞进一行行内代码 */
function compactLine(r: any): string {
  const author = plainText(r?.author);
  const desc = plainText(r?.description);
  const s = r?.stats || {};
  const bits: string[] = [];
  if (desc) bits.push('简介:' + desc.slice(0, 40));
  const d = duration(r?.duration);
  if (d) bits.push('时长' + d);
  if (r?.sizeText) bits.push('大小' + plainText(r.sizeText));
  const statLabels: [string, string][] = [
    ['views', '播放'], ['likes', '点赞'], ['comments', '评论'], ['danmaku', '弹幕'],
    ['shares', '分享'], ['favorites', '收藏'], ['coins', '投币'],
  ];
  for (const [k, label] of statLabels) if (s[k] != null) bits.push(label + num(s[k]));
  if (Array.isArray(r?.images) && r.images.length) bits.push(`图${r.images.length}张`);
  return `${author ? '作者:' + author + ' · ' : ''}${bits.slice(0, 6).join(' · ')}`;
}

// 是否走 PDF 输出：只跟配置和图片数有关，报告发出前就能同步判定。
// 不能等 tryPdf 的 pdfDone——报告在解析齐了就发，那时后台合成往往还没结束。
const planPdf = (r: any, cfg: SpjxCfg): boolean => {
  if (!cfg?.pdf) return false;
  const imgs = Array.isArray(r?.images) ? r.images.filter((u: unknown) => /^https?:\/\//i.test(String(u || ''))) : [];
  return imgs.length >= 2;
};

// PDF 文件名：普通平台用标题，tg 用「作者+帖号」（无正文帖 title 为空）
const pdfName = (r: any): string => resourceName(r, 'pdf');

export const gqSpjx = {
  // 测试可替换；生产直接用 kakake 内置解析器
  parser: parseMedia as (text: string) => Promise<any>,

  // 后台输出还有几件在跑（测试/排障用）
  pendingOutputs(): number { return bgJobs.size; },
  // 等当前全部后台输出收尾（测试用；生产不调用）
  async waitIdle(): Promise<void> {
    while (bgJobs.size) await Promise.allSettled([...bgJobs]);
  },

  file,
  detect: detectPlatform as (text: string) => string | null,

  // 每个群一套开关：spjx.json 存 { [群id]: SpjxCfg }，互不影响
  allCfg(ctx: any): Record<string, SpjxCfg> {
    const f = file(ctx);
    const v = gqJson.read<any>(f, () => ({}));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    // 兼容旧版单群配置：只有 on/platforms 等配置字段时当成默认群的旧配置
    if ('on' in v || 'platforms' in v) return { [DEFAULT_GID]: fixCfg(v) };
    const out: Record<string, SpjxCfg> = {};
    for (const [gid, cfg] of Object.entries(v)) out[gid] = fixCfg(cfg);
    return out;
  },

  getCfg(ctx: any, gid: string): SpjxCfg {
    return gqSpjx.allCfg(ctx)[String(gid || DEFAULT_GID)] || defCfg();
  },

  editCfg(ctx: any, gid: string, fn: (c: SpjxCfg) => string): string {
    const f = file(ctx);
    const all = gqSpjx.allCfg(ctx);
    const key = String(gid || DEFAULT_GID);
    const c = all[key] || defCfg();
    const msg =     fn(c);
    all[key] = c;
    if (f) gqJson.write(f, all);
    return msg;
  },

  menu(ctx: any, gid: string): string {
    const c = gqSpjx.getCfg(ctx, gid);
    const out: string[] = [
      gqUi.h2(`视频解析 · ${c.on ? '运行中' : '已关闭'}`),
      '',
      '> 点击圆点即可在输入框显示对应指令',
      '', gqUi.hr, '',
      gqUi.label('总开关', ln(mark(c.on), c.on ? '开关关' : '开关开')),
      '', gqUi.hr, '',
      gqUi.b('国内平台'),
    ];
    const toggle = (on: boolean, cmd: string): string => ln(mark(on), cmd + (on ? '关' : '开'));
    for (const p of shortFirst(PLATFORMS.filter((x) => x.domestic && supported(x.key)))) {
      out.push(`**${p.label}** ${toggle(c.platforms[p.key], p.cmd)}`);
    }
    out.push('', gqUi.b('海外平台'));
    for (const p of shortFirst(PLATFORMS.filter((x) => !x.domestic && supported(x.key)))) {
      out.push(`**${p.label}** ${toggle(c.platforms[p.key], p.cmd)}`);
    }
    out.push('', gqUi.hr, '', gqUi.label('图集输出', ln('MD', '输出MD'), ln('PDF', '输出PDF'), `当前 ${gqUi.b(c.pdf ? 'PDF' : 'MD')}`));
    out.push(gqUi.label('音频发送', ln(mark(c.audio), c.audio ? '音频关' : '音频开'), `当前 ${gqUi.b(c.audio ? '开' : '关')}`));
    out.push(gqUi.label('大视频', ln('发链接', '大视频链接'), ln('走文件', '大视频文件'), `当前 ${gqUi.b(c.bigVideo === 'file' ? '走文件' : '发链接')}`));
    return gqUi.join(out);
  },

  async showMenu(ctx: any, gid: string): Promise<void> {
    const old = gqMenuId.get(ctx, MENU_MOD, gid);
    const res = await gqSend.md(ctx, gid, gqSpjx.menu(ctx, gid));
    const id = gqSend.id(res);
    if (!id) return;
    gqMenuId.set(ctx, MENU_MOD, gid, id);
    // 新菜单发出去再撤旧的：发失败时旧菜单还在，重启后也能把上一次的撤掉
    if (old && old !== id) await gqSend.recall(ctx, gid, old);
  },

  // 配置变更后撤回上一条菜单，原地发新的，避免群里堆一叠旧状态
  async refreshMenu(ctx: any, gid: string): Promise<void> {
    await gqSpjx.showMenu(ctx, gid);
  },

  imageLine(url: string, size: Size | null, alt: string, max = 640): string {
    const s = fitSize(size, max);
    return `![${alt}#${s.w}px #${s.h}px](${url})`;
  },

  // 图集/实况网格：固定正方形 px×px，每 perRow 张用空格连写在同一行（QQ markdown 行内图片并排显示）
  imageGrid(urls: string[], alt: string, px = 90, perRow = 5): string[] {
    const rows: string[] = [];
    for (let i = 0; i < urls.length; i += perRow) {
      rows.push(urls.slice(i, i + perRow).map((u) => `![${alt}#${px}px #${px}px](${u})`).join(' '));
    }
    return rows;
  },

  // 图片 >=2 且开了 PDF 输出时拼 PDF 发文件；失败返回 false，补发 MD 图集兜底
  async tryPdf(ctx: any, gid: string, r: any): Promise<boolean> {
    const imgs = Array.isArray(r?.images) ? r.images.filter((u: unknown) => /^https?:\/\//i.test(String(u || ''))) : [];
    if (imgs.length < 2) return false;
    const name = pdfName(r);
    try {
      const bufs = await Promise.all(imgs.map(async (u: string) => {
        const res = await fetch(u, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`下载图片失败 HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      }));
      // 全 JPEG 走直通引擎（零开销）；含 PNG/WebP/GIF 时纯 Node 解码后 FlateDecode 合成
      const pdf = await buildPdfAny(bufs, plainText(r?.title).slice(0, 60) || '图集');
      ctx?.logger?.info?.(`[spjx] PDF 图集合成成功 · ${imgs.length} 张 · ${mb(pdf.length)} · 文件=${name}`);
      const info = await gqSpjx.upload(ctx, gid, pdf, 4, name);
      await gqSend.post(ctx, gid, { msg_type: 7, media: { file_info: info } });
      return true;
    } catch (e: any) {
      ctx?.logger?.warn?.('[spjx] PDF 图集输出失败，补发图片：' + String(e?.message || e));
      // 报告已按 PDF 模式隐去图片，这里补一条网格，避免合成失败时图全丢
      try {
        const title = escapeMd(r?.title) || '图集';
        await gqSend.md(ctx, gid, gqUi.join([
          `## ${title}`, `**图集 ${imgs.length} 张** · PDF 合成失败，改发图片`, '',
          ...gqSpjx.imageGrid(imgs, '图', 90, 5),
        ]));
      } catch { /* 兜底也失败就认了 */ }
      return false;
    }
  },

  // pdfMode：这批图会打包成文件，报告只留文字元数据，不重复贴封面/图集资源
  // 海外平台的图片同样不进报告（境外 CDN 在 QQ 侧会裂图），只留文字元数据
  async buildMd(ctx: any, r: any, pdfMode = false): Promise<string> {
    const out: string[] = [`## ${escapeMd(r?.title) || '解析结果'}`, ''];
    // tg 图片走 telesco.pe，QQ 侧能拉到；其余海外平台的封面/图集在 QQ 侧会裂，不贴。
    // 单张 tg 图集没有 PDF 也没有视频，必须在报告里贴图，否则没有任何最终结果。
    const noImage = pdfMode || (isOverseas(r?.platform) && r?.platform !== 'tg');
    const cover = noImage ? '' : String(r?.cover ?? '').trim();
    const gallery = (Array.isArray(r?.images) ? r.images : []).map((u: unknown) => String(u ?? '').trim()).filter((u: string) => /^https?:\/\//i.test(u));
    const live = (Array.isArray(r?.liveItems) ? r.liveItems : []).map((it: any) => String(it?.image ?? '').trim()).filter((u: string) => /^https?:\/\//i.test(u));
    // 只有封面按比例大图展示，需要探测原始尺寸；图集/实况是固定 90px 方形网格，无需探测。
    // 单图集时 cover 就是那张图，已被图集网格贴出，不再重复贴封面大图。
    const coverInGallery = !!cover && gallery.some((u) => u === cover);
    const coverSize = /^https?:\/\//i.test(cover) && !coverInGallery ? await probeImageSize(cover) : null;
    if (/^https?:\/\//i.test(cover) && !coverInGallery) out.push(gqSpjx.imageLine(cover, coverSize, '封面'), '');

    for (const line of infoLines(r)) if (line.trim()) out.push(gqUi.quote(escapeMd(line)));
    out.push('');

    if (gallery.length) {
      if (pdfMode) out.push(`**图集 ${gallery.length} 张** · 以 PDF 文件发送`, '');
      else if (noImage) out.push(`**图集 ${gallery.length} 张**`, '');
      else {
        out.push(`**图集 ${gallery.length} 张**`, '');
        out.push(...gqSpjx.imageGrid(gallery, '图', 90, 5), '');
      }
    }
    if (live.length) {
      out.push(`**实况 ${live.length} 张**`, '');
      if (!noImage) out.push(...gqSpjx.imageGrid(live, '实况', 90, 5), '');
    }
    if (/^https?:\/\//i.test(String(r?.videoUrl ?? ''))) out.push('---', '_视频发送中，请稍等…_');
    return gqUi.join(out);
  },

  // 统一上传：≤5MB 二进制直传（一次请求）；>5MB 走官方分片（prepare→顺序PUT→finish→合并）
  // 不走 URL 直传：QQ 服务器抓 B站/抖音 CDN 必撞防盗链(40093007)/超时(40034003)
  async upload(ctx: any, gid: string, buf: Buffer, fileType: number, fileName: string): Promise<string> {
    const path = `/v2/groups/${gid}/files`;
    if (buf.length <= DIRECT_LIMIT) {
      const up: any = await ctx.actions.call(path, {
        file_type: fileType, file_name: fileName, file_data: buf.toString('base64'), srv_send_msg: false,
      });
      const info = String(up?.file_info || up?.data?.file_info || '');
      if (!info) throw new Error('上传未返回 file_info');
      return info;
    }
    const h = (b: Buffer): string => createHash('md5').update(b).digest('hex');
    const prep: any = await ctx.actions.call(`/v2/groups/${gid}/upload_prepare`, {
      file_type: fileType, file_size: String(buf.length), file_name: fileName,
      md5: h(buf), sha1: createHash('sha1').update(buf).digest('hex'),
      md5_10m: h(buf.subarray(0, MD5_10M)),
    });
    const uploadId = String(prep?.upload_id || prep?.data?.upload_id || '');
    const parts = (prep?.parts || prep?.data?.parts || []) as any[];
    const bs = Number(prep?.block_size || prep?.data?.block_size || DEFAULT_BLOCK);
    if (!uploadId || !parts.length) throw new Error('预上传未返回 upload_id 或分片列表');
    // 官方 upload_config.concurrency 默认 1，分片必须严格按 index 顺序 PUT + finish。
    // 并发会让服务端报「前序分片未完成」(HTTP 500)。实测 22MB/3 片串行、合并、发送全通。
    // 按服务端返回顺序切片：presigned_url 与数组位置一一对应，part_index 回传服务端原值（实测从 1 开始）。
    let offset = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const idx = part.index;
      const partSize = Number(part.block_size) || bs; // 末片用服务端下发的实际大小，更准
      const chunk = buf.subarray(offset, Math.min(offset + partSize, buf.length));
      offset += chunk.length;
      const url = String(part.presigned_url || part.presignedUrl || '');
      if (!url) throw new Error(`分片 ${idx} 缺预签名 URL`);
      // 单片失败重试 3 次（间隔 1s）：COS PUT 与 finish 都幂等，重试安全
      let lastErr = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(url, { method: 'PUT', body: chunk, signal: AbortSignal.timeout(60000) });
          if (!res.ok) throw new Error(`分片 ${idx} PUT 失败 HTTP ${res.status}`);
          await ctx.actions.call(`/v2/groups/${gid}/upload_part_finish`, {
            upload_id: uploadId, part_index: idx, block_size: String(chunk.length), md5: h(chunk),
          });
          lastErr = '';
          break;
        } catch (e: any) {
          lastErr = String(e?.message || e);
          if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
        }
      }
      if (lastErr) throw new Error(`分片 ${idx} 上传失败：${lastErr}`);
    }
    const up: any = await ctx.actions.call(path, {
      file_type: fileType, file_name: fileName, upload_id: uploadId, srv_send_msg: false,
    });
    const info = String(up?.file_info || up?.data?.file_info || '');
    if (!info) throw new Error('合并分片未返回 file_info');
    return info;
  },

  // 平台 CDN 直链常带防盗链：B站要 Referer，TikTok 要 Cookie。按平台补齐再下载
  downloadHeaders(platform: string, r: any): Record<string, string> {
    const h: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
    };
    if (platform === 'blbl') h.Referer = 'https://www.bilibili.com/';
    else if (platform === 'dy') h.Referer = 'https://www.douyin.com/';
    else if (platform === 'xhs') h.Referer = 'https://www.xiaohongshu.com/';
    else if (platform === 'ks') h.Referer = 'https://www.kuaishou.com/';
    else if (platform === 'toutiao') h.Referer = 'https://www.toutiao.com/';
    const cookie = String(r?.cookie ?? '').trim();
    if (cookie) h.Cookie = cookie;
    return h;
  },

  // 本地下载视频再以二进制直传：绕开 QQ 服务器抓 URL 撞防盗链/超时（40093007 / 40034003）
  async sendVideo(ctx: any, gid: string, r: any, cfg: SpjxCfg): Promise<void> {
    const url = String(r?.videoUrl ?? '').trim();
    if (!/^https?:\/\//i.test(url)) return;
    const platform = String(r?.platform ?? '');
    const title = plainText(r?.title) || '未命名';
    let size = 0;
    // 失败/超限统一走这条：标题 + 时间 + 大小 + 原因 + 原链接，方便对日志
    const fallback = async (why: string): Promise<void> => {
      const detail = `[${title} · ${nowText()} · ${size ? mb(size) : '大小未知'} · ${cleanReason(why)}]`;
      // 日志保留原始错误（去掉 HTML 标签、截 300 字），群里只发压过的一句
      const raw = String(why).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      ctx?.logger?.warn?.('[spjx] 视频改发原链接 ' + detail + ' 平台=' + platform + ' 链接=' + gqTx.short(url) + ' 原因=' + raw);
      try { await gqSend.md(ctx, gid, `视频发送失败 ${detail}\n原链接：${url}`); } catch { /* 兜底也失败就认了 */ }
    };
    try {
      const headers = gqSpjx.downloadHeaders(platform, r);
      // 先用 HEAD 探测大小：超限直接发链接，不再把整段视频读进内存
      const hinted = await probeRemoteSize(url, headers);
      if (hinted) {
        size = hinted;
        if (hinted > VIDEO_HARD) return void await fallback(`超过 ${mb(VIDEO_HARD)} 硬限制`);
        if (hinted > VIDEO_SOFT && cfg.bigVideo === 'link') return void await fallback(`超过 ${mb(VIDEO_SOFT)}，当前设为发链接`);
      }
      const buf = await downloadMedia(url, headers, hinted);
      size = buf.length;
      if (!size) throw new Error('下载为空');
      // 超过硬限制或软限制内按配置选 link，都不上传
      if (size > VIDEO_HARD) return void await fallback(`超过 ${mb(VIDEO_HARD)} 硬限制`);
      if (size > VIDEO_SOFT && cfg.bigVideo === 'link') return void await fallback(`超过 ${mb(VIDEO_SOFT)}，当前设为发链接`);
      // QQ 视频只认 mp4：探测真实格式，非 mp4（webm/mov 等）按文件 file_type=4 发。
      // 30MB 内且是 mp4 走视频(file_type=2)；超软限制或非 mp4 按文件发。
      const fmt = sniffVideo(buf);
      const asFile = size > VIDEO_SOFT || !fmt.isMp4;
      const fileName = asFile ? resourceName(r, fmt.ext) : 'video.mp4';
      const info = await gqSpjx.upload(ctx, gid, buf, asFile ? 4 : 2, fileName);
      await gqSend.post(ctx, gid, { msg_type: 7, media: { file_info: info } });
    } catch (e: any) {
      await fallback(String(e?.message || e));
    }
  },

  // 背景音乐（r.music.url）：下载后以文件发出；失败只给链接，不谎报成功
  async sendAudio(ctx: any, gid: string, r: any, cfg: SpjxCfg): Promise<void> {
    if (!cfg.audio) return;
    const m = r?.music;
    const url = String(m?.url ?? '').trim();
    if (!/^https?:\/\//i.test(url)) return;
    const clean = (s: string): string => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const song = clean(plainText(m?.name)) || '背景音乐';
    const ext = (url.match(/\.(m4a|mp3|aac|wav|ogg|flac)(?:\?|$)/i) || ['', 'mp3'])[1].toLowerCase();
    const fileName = resourceName(r, ext, song);
    const fallback = async (why: string): Promise<void> => {
      const raw = String(why).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      ctx?.logger?.warn?.(`[spjx] 音频改发链接 · ${song} · ${cleanReason(why)} · 链接=${gqTx.short(url)} · 原因=${raw}`);
      try { await gqSend.md(ctx, gid, `音频发送失败 ${cleanReason(why)}\n曲名：${song}\n原链接：${url}`); } catch { /* 兜底也失败就认了 */ }
    };
    try {
      const buf = await downloadMedia(url, gqSpjx.downloadHeaders(String(r?.platform || ''), r), 0);
      if (!buf.length) throw new Error('下载为空');
      if (buf.length > VIDEO_HARD) return void await fallback(`超过 ${mb(VIDEO_HARD)} 硬限制`);
      const info = await gqSpjx.upload(ctx, gid, buf, 4, fileName);
      await gqSend.post(ctx, gid, { msg_type: 7, media: { file_info: info } });
      ctx?.logger?.info?.(`[spjx] 音频已发送 · ${song} · ${mb(buf.length)} · 文件=${fileName}`);
    } catch (e: any) {
      await fallback(String(e?.message || e));
    }
  },

  // 最终结果（PDF 文件 / 音频 / 视频）谁解析完谁就发，不等别的平台
  async sendOutputs(ctx: any, gid: string, item: any, cfg: SpjxCfg): Promise<void> {
    if (!item?.r?.ok) return;
    // 把原链接带进结果，供 tg 命名用「作者+帖号」（解析器 title 可能为空）
    if (item.token && item.r) { item.r.__token = item.token; item.r.__postId = tgPostId(item.token); }
    item.pdfPlanned = planPdf(item.r, cfg);
    if (item.pdfPlanned) item.pdfDone = await gqSpjx.tryPdf(ctx, gid, item.r);
    await gqSpjx.sendVideo(ctx, gid, item.r, cfg);
    await gqSpjx.sendAudio(ctx, gid, item.r, cfg);
  },

  // 解析报告是另一回事：全部平台解析完后合并成一条发
  async sendReport(ctx: any, gid: string, items: any[], cfg: SpjxCfg): Promise<void> {
    if (!items.length) return;
    if (items.length === 1 && items[0]?.r?.ok) {
      const r = items[0].r;
      // 报告在解析齐了就发，那时后台 PDF 往往还没合成完，不能等 pdfDone
      const md = await gqSpjx.buildMd(ctx, r, planPdf(r, cfg));
      // Markdown 发送失败时的纯文本兜底，这里要自己带上标题（infoLines 已去掉重复的标题行）
      const plain = `${LABELS[r.platform] || '解析'}｜${String(r?.title ?? '').trim()}｜${infoLines(r).join(' / ')}`.slice(0, 1500);
      try { await gqSend.md(ctx, gid, md); } catch { await gqSend.md(ctx, gid, plain); }
      return;
    }

    const out: string[] = [gqUi.h2(`解析报告 · ${items.length} 条`), ''];
    let i = 0;
    for (const it of items) {
      i += 1;
      const label = LABELS[it.platform] || it.platform || '解析';
      if (!it?.r?.ok || !it.r?.platform) {
        const why = String(it?.r?.message || it?.error || '未知错误');
        out.push(`${i}. ✕ ${label} 视频解析失败：${gqTx.md(why)}`, '');
        continue;
      }
      const r = it.r;
      const cover = /^https?:\/\//i.test(String(r?.cover ?? '')) && !isOverseas(r?.platform) ? String(r.cover) : '';
      // 多链接只给一个字大小的缩略图，不占版面；海外平台封面会裂，不带
      const thumb = cover ? `![#20px #20px](${cover}) ` : '';
      const title = plainText(r.title) || '未命名';
      const mark = it.pdfPlanned ? ' · 图集已打包 PDF' : '';
      out.push(`${i}. ${thumb}**${escapeMd(title)}** · \`${label}\`${mark}`);
      const data = compactLine(r);
      if (data) out.push('`' + data.replace(/`/g, '') + '`');
      out.push('');
    }
    try {
      await gqSend.md(ctx, gid, gqUi.join(out));
    } catch {
      await gqSend.md(ctx, gid, out.filter((l) => !l.startsWith('![')).join(' / ').slice(0, 1500));
    }
  },

  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    const t = String(ev?.t ?? '');
    // 本插件走群消息通道；C2C 的 openid 不能当群 id 打群接口，直接不接
    if (t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') return false;
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return false;
    gqMem.put(gid, gqTx.s(ev?.id));
    const text = cleanText(ev?.content);
    if (!text) return false;

    if (/^spjx/i.test(text.replace(/^\//, ''))) {
      const cmd = text.replace(/^\//, '').slice(4).replace(/^[\s:：]*/, '').trim();
      const compact = cmd.replace(/\s+/g, '');
      const reply = (s: string): Promise<void> => gqSend.md(ctx, gid, s);
      const canRead = gqPerm.canRead(ctx, ev);
      const canManage = gqPerm.canManage(ctx, ev);
      if (!compact || /^菜单$/i.test(compact)) {
        if (!canRead) return true;
        await gqSpjx.showMenu(ctx, gid);
        return true;
      }
      // 以下全是改开关/参数的写指令：普通成员可看菜单，不能改
      if (!canManage) return true;
      if (compact === '开关开' || compact === '开关关') {
        gqSpjx.editCfg(ctx, gid, (c) => { c.on = compact === '开关开'; return ''; });
        await gqSpjx.refreshMenu(ctx, gid);
        return true;
      }
      if (compact === '输出MD' || compact === '输出PDF') {
        gqSpjx.editCfg(ctx, gid, (c) => { c.pdf = compact === '输出PDF'; return ''; });
        await gqSpjx.refreshMenu(ctx, gid);
        return true;
      }
      if (compact === '音频开' || compact === '音频关') {
        gqSpjx.editCfg(ctx, gid, (c) => { c.audio = compact === '音频开'; return ''; });
        await gqSpjx.refreshMenu(ctx, gid);
        return true;
      }
      if (compact === '大视频链接' || compact === '大视频文件') {
        gqSpjx.editCfg(ctx, gid, (c) => { c.bigVideo = compact === '大视频文件' ? 'file' : 'link'; return ''; });
        await gqSpjx.refreshMenu(ctx, gid);
        return true;
      }
      for (const p of PLATFORMS) {
        if (!supported(p.key)) continue; // 解析器不支持的平台，连指令都不认
        if (compact === p.cmd + '开' || compact === p.cmd + '关') {
          // 国内平台：群管/群主即可；海外平台：必须是最高管理员名单里的用户
          if (!p.domestic && !gqPerm.isSuperAdmin(ctx, ev)) {
            await reply('✕ 海外平台开关仅最高管理员可设置');
            return true;
          }
          gqSpjx.editCfg(ctx, gid, (c) => { c.platforms[p.key] = compact === p.cmd + '开'; return ''; });
          await gqSpjx.refreshMenu(ctx, gid);
          return true;
        }
      }
      await reply('✕ 没有这个指令 · 发 spjx 看菜单');
      return true;
    }

    // 群聊 @ 与接收所有消息两种事件都接，裸链接直接匹配，不需要 @ 也不需要指令前缀
    if (ev?.author?.bot === true) return false;
    const cfg = gqSpjx.getCfg(ctx, gid);
    if (!cfg.on) return false;
    // 黑名单成员的内容一律不解析（黑白名单生效时）
    if (hmdStore.effective(ctx, gid, ev?.author?.member_openid) === 'black') return false;
    // 待验成员不能使用视频解析：链接不处理，消息留给 yzEvt.msg 当答题判
    if (yzStore.getSession(ctx, gid, gqTx.s(ev?.author?.member_openid))) return false;
    const { links, truncated } = extractLinks(text);
    const groups = new Map<string, string[]>();
    for (const token of links) {
      const p = gqSpjx.detect(token);
      if (!p || !supported(p) || !cfg.platforms[p]) continue;
      const list = groups.get(p) || [];
      list.push(token);
      groups.set(p, list);
    }
    if (!groups.size) return false;

    const task = `#${++taskSeq}`;
    const valid = [...groups.values()].reduce((n, list) => n + list.length, 0);
    const brief = [...groups.entries()].map(([p, list]) => `${LABELS[p] || p}×${list.length}`).join(' ');
    logInfo(ctx, `任务${task} 已分配 · 群=${gqTx.short(gid)} · 提取=${links.length}${truncated ? `(上限${MAX_LINKS})` : ''} · 有效=${valid} · ${brief}`);

    const collected: any[] = [];
    const tasks = [...groups.entries()].map(async ([platform, tokens]) => {
      const label = `${LABELS[platform] || platform}×${tokens.length}`;
      logInfo(ctx, `任务${task} ${label} 开始解析`);
      const errs: string[] = [];
      const parsed = await Promise.all(tokens.map(async (token) => {
        try {
          // B站短链先本地展开再解析：解析器自带短链跳转偶发失败时会把原因吞成「未找到 BV 号」
          const target = isBiliShort(token) ? ((await expandBiliShort(token)) || token) : token;
          if (target !== token) logInfo(ctx, `任务${task} 短链已展开 · ${gqTx.short(token)} → ${gqTx.short(target)}`);
          const r = await gqSpjx.parser(target);
          if (!r?.ok) errs.push(`${gqTx.short(token)}=${String(r?.message || '未知错误')}`);
          return { token, r };
        } catch (e: any) {
          const why = String(e?.message || e);
          errs.push(`${gqTx.short(token)}=${why}`);
          return { token, r: { ok: false, platform, message: why }, error: why };
        }
      }));
      logInfo(ctx, `任务${task} ${label} 解析完成 成功=${tokens.length - errs.length} 失败=${errs.length}`);
      if (errs.length) {
        const head = errs.slice(0, 3).join(' / ');
        logError(ctx, `任务${task} 平台=${platform} 解析失败${errs.length}条：${head}${errs.length > 3 ? ` 等${errs.length}条` : ''}`);
      }
      // 解析一出结果就入报告队列，不等视频/PDF 这些最终输出
      for (const it of parsed) collected.push({ ...it, platform, order: links.indexOf(it.token), pdfPlanned: planPdf(it.r, cfg) });
      // 最终结果（视频/PDF）挂后台各发各的，谁先完成谁先发，不阻塞报告
      for (const it of parsed) {
        trackJob(
          gqSpjx.sendOutputs(ctx, gid, it, cfg).catch((e: any) => {
            logError(ctx, `任务${task} 平台=${platform} 结果输出失败：${String(e?.message || e)}`);
          }),
        );
      }
    });
    await Promise.allSettled(tasks);
    collected.sort((a, b) => a.order - b.order);
    logInfo(ctx, `任务${task} 输出报告 · ${collected.length} 条`);
    try {
      await gqSpjx.sendReport(ctx, gid, collected, cfg);
    } catch (e: any) {
      logError(ctx, `任务${task} 报告输出失败：${String(e?.stack || e?.message || e)}`);
    }
    // 最终输出（视频/PDF/音频）已在后台继续跑（trackJob），这里不等：
    // 等的话大视频下载 + 分片上传会超过宿主 30 秒超时，还会把同群后续消息的派发卡住。
    return true;
  },
};
