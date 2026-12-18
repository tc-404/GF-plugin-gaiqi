// preview: 把重写前/后的消息渲染成 QQ 群聊风格，落一个 preview.html 供肉眼验收
// 跑法：node --experimental-strip-types tests/preview.ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeHarness, JOIN_LIST } from './fake.ts';
import { gqSpjx } from '../src/gq_core/gq_spjx.ts';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const h = makeHarness();
const { CMD, run } = h;
await h.init();

const AVA = (uid: string) => `https://q.qlogo.cn/qqapp/102000000/${uid}/640`;
const U1 = JOIN_LIST[0].member_openid;
const U2 = JOIN_LIST[1].member_openid;

// ---- 重写前的原文，按旧源码逐字还原（链接用 {{指令}} 占位）----
const OLD = {
  menu: `## rqsh · 入群审核

> 状态 **关** · 模式 **字数** · 字数 **0** · 处理 **拒绝**

### 开关 [开]({{rqsh开关开}}) · [关]({{rqsh开关关}})

### 模式 [答案]({{rqsh模式答案}}) · [字数]({{rqsh模式字数}})

### 不符处理 [拒绝]({{rqsh处理拒绝}}) · [拒绝并拉黑]({{rqsh处理拉黑}}) · [人工]({{rqsh处理人工}})

> 字数模式：0 = 有申请即同意

### 字数 [改字数]({{rqsh字数}})

### 其他 [规则]({{rqsh列表}}) · [待审]({{rqsh待审}}) · [每日]({{rqsh每日}}) · [过滤+]({{rqsh过滤}}) · [过滤-]({{rqsh删过滤}}) · [过滤清]({{rqsh清过滤}}) · [说明书]({{rqsh说明书}})`,
  wait: `## rqsh · 待审 · 第 1 页
> ![#24px #24px](${AVA(U1)}) 小明
> \`${U1}\`
> 时间：2025-12-04 17:20
> 答案：想学点东西
> [同意]({{bca33862}}) · [拒绝]({{548e20d5}})
***
> ![#24px #24px](${AVA(U2)}) 阿强
> \`${U2}\`
> 时间：2025-12-04 17:21
> 答案：朋友推荐
> [同意]({{aa55d0b7}}) · [拒绝]({{437900d6}})
***
[上一页]({{rqsh待审上一页}}) · [下一页]({{rqsh待审下一页}}) · [返回菜单]({{rqsh}})`,
  param: `## rqsh · 参数不足
> 你发送：\`rqsh字数abc\`
> 请补数字；0 表示有申请即同意
> 正确示例：\`rqsh字数10\`
[返回菜单]({{rqsh}})`,
  card: `## 入群申请

![#450px #450px](${AVA(U1)})

**申请人** 小明 \`${U1}\`

> **问** 为什么想进群

> **答** 想学点东西

***

> 审核：人工处理

> 时间：2025-12-04 17:20

[同意]({{bca33862}}) · [拒绝]({{548e20d5}})`,
  ask: `## rqyz · 入群验证
> 小周 \`U_NEW1\`
> 模式 **随机算式** · 扩展 **蓝字交互**
> 题目：\`9443+7406-6509+8579=?\`
> 剩余 **5** 次
> 点蓝字填入输入框后发送
***
[2819]({{a1}}) · [2846]({{a2}}) · [2833]({{a3}}) · [2851]({{a4}})
[2825]({{a5}}) · [2807]({{a6}}) · [2864]({{a7}}) · [2841]({{a8}})
[2794]({{a9}}) · [2858]({{a10}}) · [2836]({{a11}}) · [2812]({{a12}})`,
  doc: '## rqsh · 说明书\n\n```text\nrqsh 入群审核说明书\n====================\n\n一、通用规则\n1. 仅群主 / 群管理员可呼唤，普通成员发任何 rqsh 指令都不会被响应。\n2. 指令不区分大小写，rqsh / RQSH / /rqsh 都行。\n3. 蓝字点击后只会填入输入框，需要再点发送；群聊不会自动发送。\n\n二、开关\nrqsh开关开    开启审核；关闭时既不审批也不输出任何消息\nrqsh开关关    关闭审核\n默认：关\n```',
  rules: `## rqsh · 当前规则
> 审核 **关** · 模式 **字数** · 不符处理 **拒绝**
### 生效判定：字数 改字数
> 字数下限 **0**
> 有申请即同意，不校验答案
### 精准答案（0 项，未生效） 新增 · 清空
### 模糊答案（0 项，未生效） 新增 · 清空
### 每日上限 改每日
> 不限次数
### 过滤词（0 项） 新增 · 清空
[返回菜单]({{rqsh}})`,
  yzRules: `## rqyz · 当前规则
> 状态 **关** · 模式 **随机数字** · 扩展 **蓝字交互**
### 生效判定 > 尝试 **5** 次 · 限时 **300** 秒 · 全体禁言免验 **开**
### 处罚 > 失败 **踢出** · 超时 **踢出** · 禁言 **60** 分钟
### 当前待验 > 0 人
### 扩展说明 > 只发题目，用户直接输入答案
[返回菜单]({{rqyz}})`,
};

// ---- 重写后：真跑一遍，拿真实输出 ----
await run(CMD('rqsh开关开'));
await run(CMD('rqsh字数8'));
await run(CMD('rqsh处理人工'));
const NEW: Record<string, string> = {
  menu: await run(CMD('rqsh')),
  rules: await run(CMD('rqsh规则')),
  param: await run(CMD('rqsh字数abc')),
  ack: await run(CMD('rqsh字数12')),
  wait: await run(CMD('rqsh待审')),
  jylb: await run(CMD('jylb')),
  spjx: await run(CMD('spjx')),
  card: await run({
    t: 'GROUP_JOIN_REQUEST', id: 'E900', group_openid: 'G1', member_openid: U1, join_request_id: 'JR9',
    apply_at: 1764840000, verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: '为什么想进群', answer: '想学点东西' }] },
  }),
  doc: await run(CMD('rqsh功能介绍')),
};
// 图集 90px 方形网格示例：封面留空避免网络探测，12 张图应排成 5+5+2 三行
NEW.gallery = await gqSpjx.buildMd({}, {
  title: '周末出游 · 图集', author: '小明', description: '一排五个，90px 方形缩略图', stats: {},
  cover: '', videoUrl: null, type: 'image',
  images: Array.from({ length: 12 }, (_, i) => `https://img.example.com/p${i + 1}.jpg`),
}, false);
// PDF 模式：报告只留文字元数据，封面与图集资源都不贴，文件另发
NEW.galleryPdf = await gqSpjx.buildMd({}, {
  title: '周末出游 · 图集', author: '小明', description: '图集已转为 PDF 文件，这里不重复贴资源', stats: {},
  cover: 'https://img.example.com/cover.jpg', videoUrl: null, type: 'image',
  images: Array.from({ length: 12 }, (_, i) => `https://img.example.com/p${i + 1}.jpg`),
}, true);
// 海外平台：封面/图集/实况都是境外 CDN，QQ 侧拉不到会裂图；报告只留文字元数据
NEW.overseas = await gqSpjx.buildMd({}, {
  title: 'Autumn in Tokyo', author: 'traveler', description: '', stats: { views: 12345, likes: 678 },
  platform: 'tt', cover: 'https://p16-common-sign.tiktokcdn.com/cover.jpg', videoUrl: null, type: 'image',
  images: ['https://p16-common-sign.tiktokcdn.com/a.jpg', 'https://p16-common-sign.tiktokcdn.com/b.jpg'],
  liveItems: [{ image: 'https://p16-common-sign.tiktokcdn.com/live.jpg' }],
}, false);
// tg 单图集：telesco.pe 图片 QQ 侧能拉到，报告里贴图（无 PDF 无视频时的最终结果）
NEW.tgSingle = await gqSpjx.buildMd({}, {
  title: '', author: 'NapLuma', description: '', stats: {},
  platform: 'tg', cover: 'https://cdn5.telesco.pe/file/o0PT.jpg', videoUrl: null, type: 'image',
  images: ['https://cdn5.telesco.pe/file/o0PT.jpg'],
}, false);

await run(CMD('rqsh模式答案'));
await run(CMD('rqsh精准答案想学点东西'));
await run(CMD('rqsh精准答案求带'));
await run(CMD('rqsh模糊答案群规'));
NEW.rulesAns = await run(CMD('rqsh规则'));
await run(CMD('rqyz开关开'));
await run(CMD('rqyz模式随机算式'));
await run(CMD('rqyz扩展蓝字交互'));
NEW.ask = await run({ t: 'GROUP_MEMBER_ADD', id: 'E910', group_openid: 'G1', member_openid: 'U_NEW1', username: '小周' });
NEW.askWrong = await run(CMD('2819', 'U_NEW1', 'member'));
NEW.yzMenu = await run(CMD('rqyz'));
NEW.yzRules = await run(CMD('rqyz规则'));
NEW.yzWait = await run(CMD('rqyz待验'));

await run(CMD('rqyz扩展禁言按钮'));
NEW.askBtn = await run({ t: 'GROUP_MEMBER_ADD', id: 'E920', group_openid: 'G1', member_openid: 'U_NEW2', username: '小吴' });

await run(CMD('rqyz模式随机数字'));
await run(CMD('rqyz扩展初始模式'));
const PUID = 'D4E5F60718293A4B5C6D7E8F90A1B2C3';
const passAsk = await run({ t: 'GROUP_MEMBER_ADD', id: 'E940', group_openid: 'G1', member_openid: PUID, username: '小郑' });
const passAns = (passAsk.split('\n').find((l) => l.startsWith('# ')) || '').slice(2).trim();
NEW.pass = await run(CMD(passAns, PUID, 'member'));

h.close();

// ---------------- 渲染 ----------------
const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const inline = (s: string): string => {
  const keep: string[] = [];
  let t = s.replace(/\\([\\`*_[\]~#>+\-=|])/g, (_m, c) => {
    keep.push(c);
    return `\u0001${keep.length - 1}\u0001`;
  });
  t = esc(t);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_m, alt, url) => {
    const m = String(alt).match(/#(\d+)px\s+#(\d+)px/);
    const w = m ? m[1] : '160';
    const h = m ? m[2] : '160';
    const inlineCls = Number(w) <= 48 ? ' class="ava"' : '';
    return `<img src="${url}" width="${w}" height="${h}" alt=""${inlineCls} loading="lazy">`;
  });
  t = t.replace(/\[([^\]]*)\]\(([^)]*)\)/g, '<a href="#" onclick="return false">$1</a>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  t = t.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  t = t.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  t = t.replace(/\u0001(\d+)\u0001/g, (_m, i) => esc(keep[Number(i)] || ''));
  return t;
};

const render = (md: string): string => {
  const out: string[] = [];
  const lines = md.split('\n');
  let i = 0;
  const cls = (l: string, c: string) => `<div class="${c}">${inline(l)}</div>`;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { out.push('<div class="gap"></div>'); i += 1; continue; }
    if (l.trim() === '***') { out.push('<hr>'); i += 1; continue; }
    if (l.trim().startsWith('```')) {
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) { buf.push(lines[i]); i += 1; }
      i += 1;
      out.push(`<pre class="code">${esc(buf.join('\n'))}</pre>`);
      continue;
    }
    if (l.startsWith('## ')) { out.push(`<h2>${inline(l.slice(3))}</h2>`); i += 1; continue; }
    if (l.startsWith('# ')) { out.push(`<h1>${inline(l.slice(2))}</h1>`); i += 1; continue; }
    if (l.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) { buf.push(lines[i].replace(/^>\s?/, '')); i += 1; }
      out.push(`<blockquote>${buf.map((x) => inline(x)).join('<br>')}</blockquote>`);
      continue;
    }
    if (/^-\s/.test(l)) {
      const buf: string[] = [];
      while (i < lines.length && /^-\s/.test(lines[i])) { buf.push(`<li>${inline(lines[i].slice(2))}</li>`); i += 1; }
      out.push(`<ul>${buf.join('')}</ul>`);
      continue;
    }
    if (/^\d+\.\s/.test(l)) {
      const buf: string[] = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) { buf.push(`<li>${inline(lines[i].replace(/^\d+\.\s/, ''))}</li>`); i += 1; }
      out.push(`<ol>${buf.join('')}</ol>`);
      continue;
    }
    if (/^!\[[^\]]*\]\([^)]*\)$/.test(l.trim())) { out.push(`<p>${inline(l.trim())}</p>`); i += 1; continue; }
    out.push(cls(l, 'p'));
    i += 1;
  }
  return out.join('\n');
};

const rawShow = (s: string): string =>
  esc(s.replace(/mqqapi:\/\/aio\/inlinecmd\?command=([^&]+)&enter=false&reply=false/g, (_m, c) => '→ ' + decodeURIComponent(c)));

type Case = { title: string; hint: string; old?: string; now: string; wide?: boolean };
const cases: Case[] = [
  { title: '主菜单', hint: 'rqsh', old: OLD.menu, now: NEW.menu },
  { title: '配置回执', hint: 'rqsh字数12', now: NEW.ack },
  { title: '参数缺失', hint: 'rqsh字数abc', old: OLD.param, now: NEW.param },
  { title: '当前规则 · 字数模式', hint: 'rqsh规则', old: OLD.rules, now: NEW.rules },
  { title: '当前规则 · 答案模式', hint: 'rqsh规则（有答案库时）', now: NEW.rulesAns },
  { title: '待审列表', hint: 'rqsh待审', old: OLD.wait, now: NEW.wait, wide: true },
  { title: '禁言查询', hint: 'jylb', now: NEW.jylb, wide: true },
  { title: '视频解析菜单', hint: 'spjx', now: NEW.spjx, wide: true },
  { title: '图集输出 · 90px 方形网格', hint: '图集 12 张 → 一行 5 个，共 3 行', now: NEW.gallery, wide: true },
  { title: '图集输出 · PDF 模式报告', hint: '资源不进报告，只留文字 + 以 PDF 文件发送', now: NEW.galleryPdf, wide: true },
  { title: '海外平台 · 纯文字报告', hint: 'TikTok/X/Telegram 封面图集会裂，只留文字元数据', now: NEW.overseas, wide: true },
  { title: 'Telegram 视频 · 按文件发', hint: 'webm 按文件发避免 850019，文件名用作者+帖号', now: '## 解析结果\n\n> 作者:NapLuma\n\n---\n_视频以文件发出 · NapLuma-41391.webm_' },
  { title: 'Telegram 单图集 · 报告贴图', hint: '单张图无 PDF 无视频，报告里贴图作为最终结果', now: NEW.tgSingle, wide: true },
  { title: '人工处理卡片', hint: '入群申请 · 人工档', old: OLD.card, now: NEW.card },
  { title: '验证题 · 蓝字交互', hint: '新成员进群', old: OLD.ask, now: NEW.ask },
  { title: '答错一次', hint: '答案不改，位置重排', now: NEW.askWrong },
  { title: '验证题 · 禁言按钮', hint: '选项归键盘', now: NEW.askBtn },
  { title: '验证规则', hint: 'rqyz规则', old: OLD.yzRules, now: NEW.yzRules },
  { title: '验证菜单 / 待验', hint: 'rqyz · rqyz待验', now: [NEW.yzMenu, NEW.yzWait].join('\n\n***\n\n') },
  { title: '验证通过通报', hint: '头像 + 完整 openid + 文案同一行', now: NEW.pass },
  { title: '功能介绍', hint: 'rqsh功能介绍（旧名 说明书 仍可用）', old: OLD.doc, now: NEW.doc, wide: true },
];

const card = (c: Case, i: number) => `
<section class="case" id="case-${i}">
  <div class="head"><h3>${esc(c.title)}</h3><code>${esc(c.hint)}</code></div>
  <div class="pair">
    ${c.old ? `<figure class="bubble old"><figcaption>重写前</figcaption><div class="body">${render(c.old)}</div></figure>` : ''}
    <figure class="bubble new"><figcaption>重写后</figcaption><div class="body">${render(c.now)}</div></figure>
  </div>
  <details><summary>重写后的原文</summary><pre>${rawShow(c.now)}</pre></details>
</section>`;

const only = process.env.ONLY ? Number(process.env.ONLY) : -1;
const shown = only >= 0 ? cases.filter((_, i) => i === only) : cases;
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>钙妻 · 消息排版对照</title>
<style>
  :root {
    --bg: #f2f3f5; --card: #ffffff; --ink: #1f2329; --muted: #8a8f99;
    --line: #e6e8eb; --brand: #1a7bd4; --quote: #6b7280;
    --old: #f7f7f8; --new: #ffffff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 40px 32px 64px; background: var(--bg); color: var(--ink);
    font: 15px/1.7 "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  }
  header { max-width: 1180px; margin: 0 auto 34px; }
  header h1 { font-size: 26px; margin: 0 0 8px; letter-spacing: .02em; }
  header p { margin: 0; color: var(--muted); font-size: 14px; }
  header .tags { margin-top: 14px; display: flex; gap: 8px; flex-wrap: wrap; }
  header .tags span {
    background: #fff; border: 1px solid var(--line); border-radius: 999px;
    padding: 4px 12px; font-size: 12px; color: #4b5563;
  }
  .case { max-width: 1180px; margin: 0 auto 30px; }
  .head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; }
  .head h3 { font-size: 16px; margin: 0; font-weight: 600; }
  .head code { font-size: 12px; color: var(--muted); background: #e9ebee; padding: 2px 8px; border-radius: 6px; }
  .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
  .bubble { margin: 0; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px 16px; }
  .bubble.old { background: var(--old); }
  figcaption { font-size: 11px; letter-spacing: .08em; color: var(--muted); margin-bottom: 10px; text-transform: uppercase; }
  .bubble.old figcaption { color: #b04a4a; }
  .bubble.new figcaption { color: #1a7a4a; }
  .body h1 { font-size: 21px; margin: 6px 0; line-height: 1.35; }
  .body h2 { font-size: 17px; margin: 6px 0 4px; line-height: 1.4; }
  .body .p { margin: 2px 0; }
  .body p { margin: 2px 0; }
  .body a { color: var(--brand); text-decoration: none; }
  .body blockquote {
    margin: 3px 0; padding: 1px 0 1px 10px; border-left: 3px solid #dcdfe3;
    color: var(--quote);
  }
  .body ul, .body ol { margin: 4px 0; padding-left: 22px; }
  .body li { margin: 1px 0; }
  .body hr { border: 0; border-top: 1px solid var(--line); margin: 12px 0; }
  .body code {
    font-family: "SF Mono", Consolas, "Cascadia Mono", monospace; font-size: 12.5px;
    background: #eef0f3; border-radius: 4px; padding: 1px 5px;
  }
  .body .gap { height: 9px; }
  .body .code {
    margin: 8px 0; padding: 10px 12px; background: #f4f5f7; border: 1px solid #e6e8eb;
    border-radius: 8px; overflow-x: auto; white-space: pre;
    font: 12px/1.85 "SF Mono", Consolas, "Cascadia Mono", "Microsoft YaHei", monospace;
    color: #2b3038;
  }
  .body img { display: block; margin: 4px 0 6px; border-radius: 8px; background: #eceef1; object-fit: cover; }
  .body img.ava { display: inline-block; vertical-align: middle; margin: 0 6px 0 0; border-radius: 50%; }
  .body b { font-weight: 600; }
  details { margin-top: 10px; }
  summary { cursor: pointer; font-size: 12px; color: var(--muted); }
  pre {
    margin: 8px 0 0; padding: 12px 14px; background: #1f2329; color: #e6e8eb;
    border-radius: 8px; overflow-x: auto; font-size: 12px; line-height: 1.6;
    font-family: "SF Mono", Consolas, monospace; white-space: pre-wrap; word-break: break-all;
  }
  footer { max-width: 1180px; margin: 40px auto 0; color: var(--muted); font-size: 12.5px; border-top: 1px solid var(--line); padding-top: 16px; }
</style>
</head>
<body>
<header>
  <h1>钙妻 · 消息排版对照</h1>
  <p>左边是重写前源码的真实输出，右边是当前源码跑出来的。渲染器按 QQ 群 markdown 支持的语法近似还原（标题、加粗、引用、列表、代码块、分割线、蓝字链接、带尺寸图片）。</p>
  <div class="tags">
    <span>${h.all.length} 条消息样本</span>
    <span>${shown.length} 组对照</span>
    <span>QQ 官方机器人 markdown</span>
    <span>页脚链接点击即撤回本屏并回到菜单</span>
  </div>
</header>
<main>${shown.map((c) => card(c, cases.indexOf(c))).join('\n')}</main>
<footer>
  生成方式：node --experimental-strip-types tests/preview.ts · 输出取自主插件的真实发送路径（假宿主拦截 ctx.actions.call）
</footer>
</body>
</html>`;

const out = path.join(root, only >= 0 ? 'preview-case.html' : 'preview.html');
fs.writeFileSync(out, html, 'utf8');
console.log('written: ' + out + ' (' + Math.round(html.length / 1024) + ' KB)');
