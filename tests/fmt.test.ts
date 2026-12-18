// fmt.test: 用假宿主跑通全部输出路径，把「消息长什么样」变成可证伪的断言
// 跑法：node --experimental-strip-types tests/fmt.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHarness } from './fake.ts';
import { yzStore } from '../src/gq_yz/yz_store.ts';
import { gqPending } from '../src/gq_util/gq_pending.ts';
import { gqStore } from '../src/gq_util/gq_store.ts';
import { yzSession } from '../src/gq_yz/yz_session.ts';
import { yzApi } from '../src/gq_yz/yz_api.ts';
import { gqSpjx } from '../src/gq_core/gq_spjx.ts';
import { gqSpam } from '../src/gq_core/gq_spam.ts';
import { gqForbid } from '../src/gq_core/gq_forbid.ts';
import { gqWjgl } from '../src/gq_core/gq_wjgl.ts';
import { gqNotify } from '../src/gq_core/gq_notify.ts';
import { hmdKick, hmdRole } from '../src/gq_hbmd/hmd_kick.ts';
import { hmdStore } from '../src/gq_hbmd/hmd_store.ts';
import { buildPdfAny } from '../src/gq_core/gq_pdf.ts';
import { plugin_cleanup, plugin_onmessage } from '../src/gq_entry.ts';
import { gqWebui } from '../src/gq_webui.ts';
import { gqJson } from '../src/gq_util/gq_json.ts';
import { gqTz } from '../src/gq_util/gq_tz.ts';
import { gqTx } from '../src/gq_util/gq_tx.ts';

const h = makeHarness();
const { sent, all, calls, CMD, run } = h;

const lines = (s: string) => s.split('\n');
const bodyLines = (s: string) => lines(s).filter((l) => l.trim() !== '').length;
const count = (s: string, re: RegExp) => (s.match(re) || []).length;

let failures = 0;
const test = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn();
    console.log('  ok   ' + name);
  } catch (e: any) {
    failures += 1;
    console.log('  FAIL ' + name + '\n       ' + String(e?.message || e).split('\n').join('\n       '));
  }
};

await h.init();
// 默认把 ADMIN1 设为最高管理员，让既有的海外平台开关用例照常工作；
// 权限专项用例会临时改成别的名单
h.setSuperAdmins('ADMIN1, ROOT2; SU3');

await test('help 主菜单：群管类 / 工具类分区，视频解析入口就位', async () => {
  const s = await run(CMD('help'));
  assert.equal(s, '**群管类**\n[入群验证](mqqapi://aio/inlinecmd?command=rqyz&enter=false&reply=false) | [入群审核](mqqapi://aio/inlinecmd?command=rqsh&enter=false&reply=false) | [禁言查询](mqqapi://aio/inlinecmd?command=jylb&enter=false&reply=false)\n[刷屏检测](mqqapi://aio/inlinecmd?command=spjc&enter=false&reply=false) | [禁发管理](mqqapi://aio/inlinecmd?command=jf&enter=false&reply=false) | [黑白名单](mqqapi://aio/inlinecmd?command=hbmd&enter=false&reply=false)\n[违禁管理](mqqapi://aio/inlinecmd?command=wjgl&enter=false&reply=false)\n***\n**工具类**\n[视频解析](mqqapi://aio/inlinecmd?command=spjx&enter=false&reply=false)\n***\n**其他类**\n[进退通知](mqqapi://aio/inlinecmd?command=group_jt&enter=false&reply=false) | [获取我的信息](mqqapi://aio/inlinecmd?command=%E8%8E%B7%E5%8F%96%E6%88%91%E7%9A%84%E4%BF%A1%E6%81%AF&enter=false&reply=false)');
  assert.equal(await run(CMD('/Help')), s, '大小写和斜杠前缀也要认');
  // 普通成员也能看主菜单（只读）；待验/黑名单不行见下面的权限分层用例
  const memberMenu = await run(CMD('help', 'U_MEMBER', 'member'));
  assert.ok(memberMenu.includes('**群管类**') && memberMenu.includes('**工具类**'), '普通成员也应能看主菜单：' + memberMenu.slice(0, 60));
});

await test('权限分层：普通成员只看菜单/功能介绍，写操作与规则/列表仅群主/管理员/最高管理员', async () => {
  const U = 'ORD_READ_1';

  // 普通成员只保留主菜单 + 各模块菜单 / 功能介绍
  const readCases: [string, string][] = [
    ['help', '**群管类**'],
    ['rqsh', '**模式**'],
    ['rqsh功能介绍', 'rqsh · 入群审核功能介绍'],
    ['rqyz', '**题目**'],
    ['rqyz功能介绍', 'rqyz · 入群验证功能介绍'],
    ['spjc', '**总开关**'],
    ['jf', '**总开关**'],
    ['jf功能介绍', '禁发管理 · 功能介绍'],
    ['wjgl', '**开关**'],
    ['wjgl功能介绍', '违禁管理 · 功能介绍'],
    ['hbmd', '**全局开关**'],
    ['hbmd功能介绍', 'hbmd · 黑白名单功能介绍'],
    ['group_jt', '**进群通知**'],
    ['group_jt功能介绍', '进退通知 · 功能介绍'],
    ['spjx', '**总开关**'],
    ['jylb', '禁言'],
  ];
  for (const [cmd, needle] of readCases) {
    const out = await run(CMD(cmd, U, 'member'));
    assert.ok(out.includes(needle), `普通成员发 ${cmd} 应能看到只读内容：` + out.slice(0, 80));
  }

  // 规则/列表/待审/待验/名单列表/词库：普通成员发了也不该收到响应
  const restrictedReads = [
    'rqsh规则', 'rqsh列表', 'rqsh待审', 'rqsh待审上一页', 'rqsh待审下一页',
    'rqyz规则', 'rqyz待验',
    '黑名单列表', '本群白名单列表', '查黑白 U1',
    'wjgl列表', 'wjgl词库', 'wjgl违禁词',
  ];
  for (const cmd of restrictedReads) {
    const before = sent.length;
    await run(CMD(cmd, U, 'member'));
    assert.equal(sent.length, before, `普通成员发 ${cmd} 不该有响应`);
  }
  // 管理员照旧能看规则 / 待审 / 待验 / 名单列表
  assert.ok((await run(CMD('rqsh规则'))).includes('当前规则'), '管理员看不到 rqsh 规则');
  assert.ok((await run(CMD('rqyz规则'))).includes('当前规则'), '管理员看不到 rqyz 规则');
  assert.ok((await run(CMD('rqsh待审'))).includes('待审 · 第 1 页'), '管理员看不到待审');
  assert.ok((await run(CMD('rqyz待验'))).includes('待验证 · 0 人'), '管理员看不到待验');
  assert.ok((await run(CMD('黑名单列表'))).includes('名单未开启'), '管理员没走到名单列表分支');
  assert.ok((await run(CMD('wjgl列表'))).includes('违禁词'), '管理员看不到违禁词列表');

  // 带权限标记的菜单：普通成员显示无权，管理员照旧显示有权
  const hm = await run(CMD('hbmd', U, 'member'));
  assert.ok(hm.includes('（无权）') && !hm.includes('（有权）'), '普通成员看黑白名单菜单应显示无权：' + hm.slice(0, 160));
  const hmAdmin = await run(CMD('hbmd', 'ADMIN1', 'admin'));
  assert.ok(hmAdmin.includes('（有权）'), '管理员看黑白名单菜单应显示有权：' + hmAdmin.slice(0, 160));

  // 写操作：普通成员发出去静默（不响应），也不改任何配置
  const writes = ['rqsh开关开', 'rqyz开关开', 'spjc开关开', 'jf开关开', 'wjgl开关开', 'group_jt进群开', 'spjx开关开', 'hbmd开关开'];
  for (const cmd of writes) {
    const before = sent.length;
    await run(CMD(cmd, U, 'member'));
    assert.equal(sent.length, before, `普通成员发 ${cmd} 不该有响应`);
  }
  assert.equal(gqStore.get(h.ctx, 'G1').on, false, '普通成员改动了入群审核开关');
  assert.equal(yzStore.getCfg(h.ctx, 'G1').on, false, '普通成员改动了入群验证开关');
  assert.equal(gqSpam.getCfg(h.ctx, 'G1').on, false, '普通成员改动了刷屏检测开关');
  assert.equal(gqForbid.getCfg(h.ctx, 'G1').on, false, '普通成员改动了禁发管理开关');
  assert.equal(gqWjgl.getCfg(h.ctx, 'G1').on, false, '普通成员改动了违禁管理开关');
  assert.equal(gqNotify.getCfg(h.ctx, 'G1').join, false, '普通成员改动了进退通知开关');
  assert.equal(gqSpjx.getCfg(h.ctx, 'G1').on, false, '普通成员改动了视频解析开关');
  assert.equal(hmdStore.isGroupOn(h.ctx, 'G1'), false, '普通成员改动了黑白名单开关');

  // 待验成员：不能用只读指令（消息留在验证流程）
  await run(CMD('rqyz开关开'));
  const yzUid = 'ORD_YZ_1';
  await run({ t: 'GROUP_MEMBER_ADD', id: 'ORD_YZ_EV', group_openid: 'G1', member_openid: yzUid, username: '待验读' });
  assert.ok(yzStore.getSession(h.ctx, 'G1', yzUid), '没建起验证会话');
  const b1 = sent.length;
  await run(CMD('help', yzUid, 'member'));
  assert.equal(sent.length, b1, '待验成员不该收到菜单');
  await yzSession.abort(h.ctx, 'G1', yzUid, { recall: false });
  await run(CMD('rqyz开关关'));

  // 黑名单成员：不能用只读指令（发言即被踢处理，不返回菜单）
  await run(CMD('hbmd开关开'));
  await run(CMD('添加本群黑名单 ORD_BL_1'));
  const b2 = sent.length;
  await run(CMD('help', 'ORD_BL_1', 'member'));
  assert.ok(!sent.slice(b2).some((x) => x.content.includes('**群管类**')), '黑名单成员收到了菜单');
  await run(CMD('删除本群黑名单 ORD_BL_1'));
  await run(CMD('hbmd开关关'));
});

const rowOf = (menu: string, label: string): string => lines(menu).find((l) => l.startsWith(`**${label}** `)) || '';
const cmdOf = (row: string): string => decodeURIComponent((row.match(/command=([^&)]+)/) || ['', ''])[1]);

await test('spjx 菜单：总开关 + 8 平台 + 图集输出模式', async () => {
  const s = await run(CMD('spjx'));
  assert.ok(s.startsWith('## 视频解析 · 已关闭'), '标题不对：' + s.slice(0, 60));
  assert.ok(s.includes('**国内平台**') && s.includes('**海外平台**'), '平台没分组');
  for (const label of ['B站', '抖音', '快手', '小红书', '今日头条', 'TikTok', 'X', 'Telegram']) {
    assert.ok(s.includes(`**${label}**`), '缺平台 ' + label);
  }
  assert.ok(!s.includes('YouTube'), 'YouTube 节点没去掉');
  const at = (label: string): number => s.indexOf(`**${label}**`);
  assert.ok(at('B站') < at('抖音') && at('抖音') < at('快手') && at('快手') < at('小红书') && at('小红书') < at('今日头条'), '国内平台没按名字长短排：' + s);
  assert.ok(at('X') < at('TikTok') && at('TikTok') < at('Telegram'), '海外平台没按名字长短排：' + s);
  assert.ok(s.includes('> 点击圆点即可在输入框显示对应指令'), '缺点击提示：' + s);
  assert.ok(!s.includes('国内 4/4') && !s.includes('海外 0/4'), '顶部汇总还在');
  assert.ok(rowOf(s, '抖音').includes('[🟢](') && cmdOf(rowOf(s, '抖音')) === 'spjx抖音关', '开启的平台该显示绿点且点击填关闭指令');
  assert.ok(rowOf(s, 'X').includes('[🔴](') && cmdOf(rowOf(s, 'X')) === 'spjxX开', '关闭的平台该显示红点且点击填开启指令');
  assert.equal(cmdOf(rowOf(s, '总开关')), 'spjx开关开', '总开关关闭时点击应填开启指令');
  assert.equal(count(rowOf(s, '抖音'), /mqqapi:\/\/aio\/inlinecmd/g), 1, '平台只该留一个状态按钮');
  assert.ok(s.includes('当前 **MD**'), '默认不是 MD：' + s.slice(-120));
  assert.ok(rowOf(s, '大视频').includes('当前 **发链接**'), '大视频默认不是发链接：' + rowOf(s, '大视频'));
  assert.ok((await run(CMD('spjx开关开'))).includes('运行中') && rowOf(await run(CMD('spjx')), '总开关').includes('[🟢]('), '总开关没开启');
  assert.ok((await run(CMD('spjx输出PDF'))).includes('当前 **PDF**'), '输出模式没落库');
  assert.ok((await run(CMD('spjx大视频文件'))).includes('当前 **走文件**'), '大视频配置没落库');
  const menu2 = await run(CMD('spjx'));
  assert.ok(menu2.includes('运行中') && rowOf(menu2, '总开关').includes('[🟢](') && menu2.includes('当前 **PDF**') && rowOf(menu2, '大视频').includes('当前 **走文件**'), '开关没落库');
  await run(CMD('spjx输出MD'));
  await run(CMD('spjx大视频链接'));
});

await test('spjx 开关：改完撤回旧菜单，只留一份新状态', async () => {
  await run(CMD('spjx'));
  const oldId = sent[sent.length - 1].id;
  const beforeCalls = calls.length;
  const beforeSent = sent.length;
  const fresh = await run(CMD('spjxX开'));
  assert.ok(calls.slice(beforeCalls).some((c) => c.method === 'DELETE' && c.path === `/v2/groups/G1/messages/${oldId}`), '没撤回旧菜单');
  assert.equal(sent.length, beforeSent + 1, '改完只该发一条新菜单，不该再发确认回执');
  assert.ok(rowOf(fresh, 'X').includes('[🟢](') && cmdOf(rowOf(fresh, 'X')) === 'spjxX关', '新菜单没刷新状态');
  await run(CMD('spjxX关'));
});

await test('spjx 触发：裸链接不用 @ 也解析，失败给提示并记详细日志', async () => {
  await run(CMD('spjx开关开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP1', content: '<@4D8F> https://v.douyin.com/abc/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    mentions: [{ is_you: true, bot: true }],
  };
  const origParser = gqSpjx.parser;
  const origError = h.ctx.logger.error;
  let logged = '';
  h.ctx.logger.error = (...a: any[]) => { logged += a.join(' '); };
  gqSpjx.parser = async () => ({ ok: false, platform: 'dy', message: '接口超时' });
  try {
    const s = await run(ev);
    assert.ok(s.includes('视频解析失败') && s.includes('接口超时'), '没告诉用户失败：' + s);
    assert.ok(logged.includes('接口超时') && logged.includes('平台=dy'), '没记详细日志：' + logged);
    const bare = {
      t: 'GROUP_MESSAGE_CREATE', id: 'SP2', content: 'https://v.douyin.com/xyz/ 复制此链接',
      group_openid: 'G1', author: { member_openid: 'U1', member_role: 'member' },
    };
    assert.ok((await run(bare)).includes('视频解析失败'), '没 @ 的裸链接没触发');
    assert.ok((await run({ ...bare, id: 'SP3', t: 'GROUP_AT_MESSAGE_CREATE' })).includes('视频解析失败'), 'AT 事件没触发');
    const before = sent.length;
    await run({ ...bare, id: 'SP4', author: { member_openid: 'BOT', bot: true } });
    assert.equal(sent.length, before, '机器人自己的消息不该触发解析');
  } finally {
    gqSpjx.parser = origParser;
    h.ctx.logger.error = origError;
  }
});

await test('spjx 输出：双生风格信息文本，平台子开关能关掉解析', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjx抖音开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP3', content: '<@4D8F> https://v.douyin.com/xyz/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    mentions: [{ is_you: true, bot: true }],
  };
  const orig = gqSpjx.parser;
  let called = 0;
  gqSpjx.parser = async () => { called += 1; return { ok: true, platform: 'dy', title: '测试标题', author: '作者', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' }; };
  try {
    const s = await run(ev);
    assert.ok(s.includes('## 测试标题') && s.split('测试标题').length - 1 === 1 && s.includes('> 作者:作者'), '标题重复或输出格式不对：' + s);
    assert.equal(called, 1, '没调解析器');
    await run(CMD('spjx抖音关'));
    called = 0;
    await run({ ...ev, id: 'SP4' });
    assert.equal(called, 0, '平台子开关关了还在解析');
  } finally {
    gqSpjx.parser = orig;
    await run(CMD('spjx抖音开'));
  }
});

await test('spjx 图集：PDF 模式且图片>=2 才拼 PDF 文件，否则仍走 MD', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjx输出PDF'));
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10,
    0x00, 0x10, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01,
    0x03, 0x11, 0x01, 0xff, 0xd9,
  ]);
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  (globalThis as any).fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => jpeg });
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '图集标题', author: '', description: '', stats: {},
    cover: 'https://img/cover.jpg', videoUrl: null, images: ['https://img/a.jpg', 'https://img/b.jpg'], type: 'image',
  });
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP5', content: '<@4D8F> https://v.douyin.com/img/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    mentions: [{ is_you: true, bot: true }],
  };
  try {
    const before = calls.length;
    const beforeSent = sent.length;
    await run(ev);
    const pdfCalls = calls.slice(before).filter((c) => c.path.endsWith('/files') && c.body?.file_type === 4);
    assert.ok(pdfCalls.length, '没上传 PDF');
    assert.equal(pdfCalls[0].body.file_name, '图集标题.pdf', 'PDF 文件名该用解析标题，不是写死的图集.pdf');
    assert.ok(sent.slice(beforeSent).some((x) => x.body?.msg_type === 7), '没发富媒体文件消息');
    const report = sent.slice(beforeSent).find((x) => x.content.includes('## 图集标题'));
    assert.ok(report, '报告没发');
    assert.ok(!report.content.includes('!['), 'PDF 模式的报告不该贴封面/图集图片资源：' + report.content);
    assert.ok(report.content.includes('**图集 2 张** · 以 PDF 文件发送'), '缺 PDF 发送提示：' + report.content);

    gqSpjx.parser = async () => ({
      ok: true, platform: 'dy', title: '单图', author: '', description: '', stats: {},
      cover: '', videoUrl: null, images: ['https://img/a.jpg'], type: 'image',
    });
    const b2 = calls.length;
    const s2 = await run({ ...ev, id: 'SP6' });
    assert.ok(!calls.slice(b2).some((c) => c.path.endsWith('/files')), '一张图也去拼 PDF 了');
    assert.ok(s2.includes('**图集 1 张**'), '单图没走 MD 图集');
    assert.ok(s2.includes('![图#90px #90px](https://img/a.jpg)'), '图集图片不是 90px 方形：' + s2);

    // PDF 合成失败：报告已隐去图片，兜底必须补发网格，否则图全丢
    const okFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async () => ({ ok: false, status: 500 });
    gqSpjx.parser = async () => ({
      ok: true, platform: 'dy', title: '失败图集', author: '', description: '', stats: {},
      cover: '', videoUrl: null, images: ['https://img/a.jpg', 'https://img/b.jpg'], type: 'image',
    });
    const b3 = sent.length;
    await run({ ...ev, id: 'SP7' });
    const fallback = sent.slice(b3).find((x) => x.content.includes('PDF 合成失败，改发图片'));
    assert.ok(fallback && fallback.content.includes('![图#90px #90px]'), 'PDF 失败没补发图片：' + sent.slice(b3).map((x) => x.content).join(' | '));
    (globalThis as any).fetch = okFetch;

    // 12 张图：一行 5 个，共 3 行（5+5+2），全用 90px 方形
    await run(CMD('spjx输出MD'));
    gqSpjx.parser = async () => ({
      ok: true, platform: 'dy', title: '多图集', author: '', description: '', stats: {},
      cover: '', videoUrl: null,
      images: Array.from({ length: 12 }, (_, i) => `https://img/g${i}.jpg`), type: 'image',
    });
    const s3 = await run({ ...ev, id: 'SP6G' });
    const gridRows = lines(s3).filter((l) => l.includes('#90px #90px'));
    assert.equal(gridRows.length, 3, '12 张图应排成 3 行：' + gridRows.length);
    assert.equal(count(gridRows[0], /!\[图#90px #90px\]/g), 5, '第一行不是 5 张：' + gridRows[0]);
    assert.equal(count(gridRows[1], /!\[图#90px #90px\]/g), 5, '第二行不是 5 张：' + gridRows[1]);
    assert.equal(count(gridRows[2], /!\[图#90px #90px\]/g), 2, '第三行不是 2 张：' + gridRows[2]);
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    await run(CMD('spjx输出MD'));
  }
});

await test('spjx 音频：默认关，开启后按文件发送，失败给音频链接', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjx音频关'));
  const menu = await run(CMD('spjx'));
  assert.ok(menu.includes('**音频发送**') && menu.includes('当前 **关**'), '音频开关没落库：' + menu);
  assert.equal(cmdOf(rowOf(menu, '音频发送')), 'spjx音频开', '关闭时点击应填开启指令');
  assert.ok((await run(CMD('spjx音频开'))).includes('当前 **开**'), '音频开启没落库');

  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SPA1', content: 'https://v.douyin.com/audio/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
  };
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  (globalThis as any).fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from('fake-audio') });
  gqSpjx.parser = async () => ({
    ok: true, platform: 'ks', title: '配乐作品', author: '', description: '', stats: {},
    music: { name: '测试曲', artist: '', url: 'https://cdn.test/song.mp3' },
    images: [], cover: '', videoUrl: null, type: 'image',
  });
  try {
    const bc = calls.length;
    const bs = sent.length;
    await run(ev);
    const up = calls.slice(bc).find((c) => c.path.endsWith('/files') && c.body?.file_type === 4);
    assert.ok(up, '音频没上传');
    assert.equal(up.body.file_name, '配乐作品-测试曲.mp3', '音频文件名不对：' + up.body.file_name);
    assert.ok(sent.slice(bs).some((x) => x.body?.msg_type === 7), '没发富媒体文件消息');

    (globalThis as any).fetch = async () => ({ ok: false, status: 500 });
    const b2 = sent.length;
    await run({ ...ev, id: 'SPA2' });
    const fb = sent.slice(b2).find((x) => x.content.includes('音频发送失败'));
    assert.ok(fb && fb.content.includes('https://cdn.test/song.mp3'), '音频失败没给链接');
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    await run(CMD('spjx音频关'));
  }
});

await test('spjx PDF：纯 Node 全格式合成，JPEG 走 DCTDecode 直通、PNG/WebP/GIF 走 FlateDecode', async () => {
  // 真实有效的 8x8 图片，保证纯 Node 解码器能读
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDFoooryj74/9k=', 'base64');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8YWPDgA0wYRUdtBIA/xQBUEfB7b0AAAAASUVORK5CYII=', 'base64');
  const webp = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoIAAgAAUAmJaACdLoAA5gA/u1N3+LaR0KZD/7Sz/6Vj/0rH8KgAA==', 'base64');
  const gif = Buffer.from('R0lGODdhCAAIAIEAAMg8PAAAAAAAAAAAACwAAAAACAAIAAAIDwABCBxIsKDBgwgTKkwYEAA7', 'base64');

  // 全 JPEG：直通引擎
  const onlyJpeg = await buildPdfAny([jpeg, jpeg], '纯 JPEG');
  assert.ok(onlyJpeg.toString('latin1', 0, 8).startsWith('%PDF-1.'), '直通输出不是 PDF');
  assert.ok(onlyJpeg.toString('latin1').includes('/DCTDecode'), '直通 PDF 没有 DCTDecode 流');

  // 四种格式混合：纯 Node 解码，JPEG 页 DCTDecode 直通 + 其余页 FlateDecode
  const mixed = await buildPdfAny([jpeg, png, webp, gif], '混合图集');
  const s = mixed.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.'), '纯 Node 输出不是 PDF');
  assert.ok(/%%EOF\s*$/.test(s), 'PDF 结尾没有 EOF');
  assert.ok(Number(/\/Count\s+(\d+)/.exec(s)?.[1] ?? 0) >= 4, 'PDF 页数不足');
  assert.ok(s.includes('/DCTDecode'), '混合 PDF 缺 JPEG 直通页');
  assert.ok(s.includes('/FlateDecode'), '混合 PDF 缺 PNG/WebP/GIF 的 FlateDecode 页');

  // 每种非 JPEG 单独解码都能产合法 PDF（隔离验证，任一解码器坏掉都能定位）
  for (const [name, buf] of [['PNG', png], ['WebP', webp], ['GIF', gif]] as const) {
    const one = await buildPdfAny([buf], name);
    const t = one.toString('latin1');
    assert.ok(t.startsWith('%PDF-1.') && t.includes('/FlateDecode') && /%%EOF\s*$/.test(t), name + ' 单独解码产 PDF 失败');
  }
});

await test('spjx 多链接：同平台不同链接都解析，完全相同的只留一条', async () => {
  await run(CMD('spjx开关开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP7',
    content: '<@4D8F> https://v.douyin.com/aaa/ https://v.douyin.com/bbb/ https://v.douyin.com/aaa/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    mentions: [{ is_you: true, bot: true }],
  };
  const tokens: string[] = [];
  const orig = gqSpjx.parser;
  gqSpjx.parser = async (t: string) => {
    tokens.push(t);
    return { ok: true, platform: 'dy', title: '标题' + t.slice(-4, -1), author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  try {
    await run(ev);
    assert.equal(tokens.length, 2, '没做精确去重：' + tokens.join(','));
    const report = sent[sent.length - 1].content;
    assert.ok(report.includes('解析报告') && report.includes('标题aaa') && report.includes('标题bbb'), '报告没合并两条：' + report);
  } finally {
    gqSpjx.parser = orig;
  }
});

await test('spjx 去重：B 站链接内嵌的 BV 号不再拆成第二条，同一视频只解析一次', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjxB站开'));
  const orig = gqSpjx.parser;
  const parsed: string[] = [];
  gqSpjx.parser = async (t: string) => {
    parsed.push(t);
    return { ok: true, platform: 'blbl', title: '只该解析一次', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  try {
    const cases = [
      '【教你翻墙】 https://www.bilibili.com/video/BV1EpmUzBEVS/?share_source=copy_web&vd_source=deadbeef',
      'http://www.bilibili.com/video/BV19iC2zjEKZ',
      'BV1EpmUzBEVS https://www.bilibili.com/video/BV1EpmUzBEVS/?p=1',
    ];
    for (const text of cases) {
      parsed.length = 0;
      const before = sent.length;
      await run(CMD(text));
      assert.equal(parsed.length, 1, '同一视频解析了 ' + parsed.length + ' 次：' + parsed.join(' | '));
      const out = sent.slice(before).map((x) => x.content).join('\n');
      assert.ok(out.includes('只该解析一次'), '解析结果没发出来：' + out.slice(0, 120));
      assert.ok(!out.includes('解析报告 · 2 条'), '仍然发了双份报告：' + out.slice(0, 120));
    }
  } finally {
    gqSpjx.parser = orig;
  }
});

await test('spjx 短链：b23.tv 先在插件侧展开成完整链接，再交给解析器', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjxB站开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  const seen: string[] = [];
  let fetches = 0;
  globalThis.fetch = (async (_u: any, init: any) => {
    fetches += 1;
    assert.equal(init?.redirect, 'manual', '短链展开没用手动跟随');
    return {
      status: 302, ok: false,
      headers: { get: (k: string) => String(k).toLowerCase() === 'location' ? 'https://www.bilibili.com/video/BV1EpmUzBEVS?vd_source=abc' : null },
      body: { cancel: async () => {} },
    } as any;
  }) as any;
  gqSpjx.parser = async (t: string) => {
    seen.push(t);
    return { ok: true, platform: 'blbl', title: '短链视频', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  try {
    await run(CMD('【教你翻墙-哔哩哔哩】 https://b23.tv/1Nm6dF0'));
    assert.equal(fetches, 1, '短链展开请求次数不对：' + fetches);
    assert.equal(seen.length, 1, '解析次数不对：' + seen.length);
    assert.ok(/^https:\/\/www\.bilibili\.com\/video\/BV1EpmUzBEVS/.test(seen[0]), '解析器没拿到展开后的完整链接：' + seen[0]);

    // 展开失败（无跳转地址）→ 原样交回解析器，保留它自己的短链处理
    seen.length = 0;
    globalThis.fetch = (async () => ({ status: 200, ok: true, headers: { get: () => null }, body: { cancel: async () => {} } })) as any;
    await run(CMD('https://b23.tv/abc123'));
    assert.equal(seen.length, 1, '展开失败没回退解析器：' + seen.length);
    assert.equal(seen[0], 'https://b23.tv/abc123', '回退的 token 不对：' + seen[0]);
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 后台输出：plugin_onmessage 不等视频下载上传就返回（避免宿主 30 秒超时）', async () => {
  await run(CMD('spjx开关开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  globalThis.fetch = (async () => {
    await gate;
    return { ok: false, status: 403 } as any;
  }) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '后台输出', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/bg/', images: [], type: 'video',
  });
  try {
    const t0 = Date.now();
    await plugin_onmessage(h.ctx, { ...CMD('https://v.douyin.com/bg/'), id: 'EV_SP_BG' });
    assert.ok(Date.now() - t0 < 1000, 'onmessage 被后台输出拖住了 ' + (Date.now() - t0) + 'ms');
    assert.ok(gqSpjx.pendingOutputs() > 0, '最终输出没有挂后台');
    release();
    await gqSpjx.waitIdle();
    assert.equal(gqSpjx.pendingOutputs(), 0, '后台输出没收尾');
  } finally {
    release();
    await gqSpjx.waitIdle();
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 多平台：解析报告全部合并成一条', async () => {
  await run(CMD('spjx开关开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP8',
    content: '<@4D8F> https://v.douyin.com/slow/ BV1234567890',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    mentions: [{ is_you: true, bot: true }],
  };
  const orig = gqSpjx.parser;
  gqSpjx.parser = async (t: string) => {
    const dy = t.includes('douyin');
    if (dy) await new Promise((r) => setTimeout(r, 120));
    return { ok: true, platform: dy ? 'dy' : 'blbl', title: dy ? '抖音慢' : 'B站快', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  const before = sent.length;
  try {
    await run(ev);
    const fresh = sent.slice(before);
    assert.equal(fresh.length, 1, '报告分开发送了：' + fresh.map((x) => x.content.slice(0, 40)).join(' | '));
    assert.ok(fresh[0].content.includes('B站快') && fresh[0].content.includes('抖音慢'), '合并报告缺内容：' + fresh[0].content);
  } finally {
    gqSpjx.parser = orig;
  }
});

await test('spjx 报告：清掉话题标签、数据走行内代码、封面缩到 20px', async () => {
  await run(CMD('spjx开关开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP8B',
    content: 'https://v.douyin.com/a/ https://v.douyin.com/b/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
  };
  const orig = gqSpjx.parser;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '让你爱上我要多久', author: '不知名兔',
    description: '我已经爱上你已不能够 #cos\\[话题\\]# #王者荣耀\\[话题\\]# #瑶cos\\[话题\\]#',
    stats: { views: 12345, likes: 678 }, cover: 'https://img.example.com/c.jpg',
    videoUrl: null, images: [], type: 'video',
  });
  try {
    await run(ev);
    const report = sent[sent.length - 1].content;
    assert.ok(!report.includes('话题') && !report.includes('#cos'), '话题标签还在：' + report);
    assert.ok(report.includes('简介:我已经爱上你已不能够'), '简介没了：' + report);
    assert.ok(/`作者:不知名兔[^\n]*播放12345[^\n]*`/m.test(report), '作品数据没进行内代码：' + report);
    assert.ok(report.includes('![#20px #20px](https://img.example.com/c.jpg)'), '封面没缩到 20px：' + report);
    assert.ok(!report.includes('> '), '报告还在用引用块：' + report);
  } finally {
    gqSpjx.parser = orig;
  }
});

await test('spjx 海外平台：报告不贴封面/图集/实况，只留文字（境外 CDN 在 QQ 侧会裂）', async () => {
  const overseas = ['tt', 'x'];
  for (const platform of overseas) {
    const md = await gqSpjx.buildMd({}, {
      ok: true, platform, title: '海外标题', author: '作者', description: '简介文字', stats: { views: 123 },
      cover: 'https://p16.tiktokcdn.com/cover.jpg', videoUrl: null,
      images: ['https://p16.tiktokcdn.com/a.jpg', 'https://p16.tiktokcdn.com/b.jpg'],
      liveItems: [{ image: 'https://p16.tiktokcdn.com/live.jpg' }], type: 'image',
    });
    assert.ok(!md.includes('!['), `${platform} 报告还在贴图片：${md}`);
    assert.ok(md.includes('海外标题') && md.includes('作者'), `${platform} 文字元数据丢了：${md}`);
    assert.ok(md.includes('图集 2 张') && md.includes('实况 1 张'), `${platform} 张数提示丢了：${md}`);
  }
  // 国内平台封面/图集照常显示，不受影响
  const cn = await gqSpjx.buildMd({}, {
    ok: true, platform: 'dy', title: '国内标题', author: '', description: '', stats: {},
    cover: 'https://img.example.com/c.jpg', videoUrl: null,
    images: ['https://img.example.com/a.jpg'], liveItems: [], type: 'image',
  });
  assert.ok(cn.includes('![') && cn.includes('#90px #90px'), '国内平台图片被误删：' + cn);
});

await test('spjx 海外平台：多链接合并报告不带 20px 缩略图', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjxTelegram开'));
  await run(CMD('spjxX开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP-OV',
    content: 'https://t.me/napcatqq/41611 https://x.com/i/status/b',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
  };
  const orig = gqSpjx.parser;
  let n = 0;
  gqSpjx.parser = async () => {
    n += 1;
    return {
      ok: true, platform: n === 1 ? 'tg' : 'x', title: '海外' + n, author: '', description: '', stats: {},
      cover: 'https://cdn5.telesco.pe/file/x.jpg', videoUrl: null, images: [], type: 'video',
    };
  };
  try {
    await run(ev);
    const report = sent[sent.length - 1].content;
    assert.ok(report.includes('海外1') && report.includes('海外2'), '合并报告缺内容：' + report);
    assert.ok(!report.includes('!['), '海外多链接报告还带缩略图：' + report);
  } finally {
    gqSpjx.parser = orig;
    await run(CMD('spjxTelegram关'));
    await run(CMD('spjxX关'));
  }
});

await test('spjx tg 单张图集：报告里贴图（无 PDF 无视频时也有最终结果）', async () => {
  const md = await gqSpjx.buildMd({}, {
    ok: true, platform: 'tg', title: '', author: 'NapLuma', description: '', stats: {},
    cover: '', videoUrl: null, images: ['https://cdn5.telesco.pe/file/x.jpg'], type: 'image',
  }, false);
  assert.ok(md.includes('![图#90px #90px](https://cdn5.telesco.pe/file/x.jpg)'), 'tg 单图集报告没贴图：' + md);
  // 其他海外平台仍不贴图
  const mdX = await gqSpjx.buildMd({}, {
    ok: true, platform: 'x', title: '', author: '', description: '', stats: {},
    cover: '', videoUrl: null, images: ['https://pbs.twimg.com/x.jpg'], type: 'image',
  }, false);
  assert.ok(!mdX.includes('!['), 'X 平台不该贴图：' + mdX);
});

await test('spjx tg 命名：PDF/视频/音频用作者+帖号，不用「未命名」', async () => {
  const r: any = { platform: 'tg', title: '', author: 'NapLuma', __postId: '41611' };
  await run(CMD('spjx开关开'));
  await run(CMD('spjxTelegram开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('WEBMFAKE', 'latin1')]);
  globalThis.fetch = (async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array(webm).buffer })) as any;
  gqSpjx.parser = async () => ({ ...r, ok: true, description: '', stats: {}, cover: '', videoUrl: 'https://cdn5.telesco.pe/file/x.webm?token=1', images: [], type: 'video' });
  try {
    const before = calls.length;
    await run(CMD('https://t.me/napcatqq/41611'));
    const up = calls.slice(before).find((c) => c.path.endsWith('/files'));
    assert.equal(up?.body?.file_name, 'NapLuma-41611.webm', 'tg 视频该用作者+帖号：' + up?.body?.file_name);
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    await run(CMD('spjxTelegram关'));
  }
});

await test('spjx 链接去重：一条 t.me 链接只抽一次，不解析两遍发两遍', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjxTelegram开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  let parseN = 0;
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('WEBMFAKE', 'latin1')]);
  globalThis.fetch = (async () => ({
    ok: true, status: 200, arrayBuffer: async () => new Uint8Array(webm).buffer,
  })) as any;
  gqSpjx.parser = async () => {
    parseN += 1;
    return {
      ok: true, platform: 'tg', title: 'TG视频', author: '', description: '', stats: {},
      cover: '', videoUrl: 'https://cdn5.telesco.pe/file/x.webm?token=1', images: [], type: 'video',
    };
  };
  try {
    const before = calls.length, bSent = sent.length;
    await run(CMD('https://t.me/napcatqq/41391'));
    assert.equal(parseN, 1, `一条链接被解析了 ${parseN} 次`);
    const report = sent.slice(bSent).find((x) => x.content?.includes('解析报告'))?.content || '';
    assert.ok(!report.includes('2 条'), '报告还是两条：' + report);
    assert.equal(calls.slice(before).filter((c) => c.path.endsWith('/files')).length, 1, '文件传了两遍');
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    await run(CMD('spjxTelegram关'));
  }
});

await test('spjx 非 mp4 视频：webm 按 file_type=4 文件发，文件名带真实后缀', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjxTelegram开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('WEBMFAKE', 'latin1')]);
  globalThis.fetch = (async () => ({
    ok: true, status: 200, arrayBuffer: async () => new Uint8Array(webm).buffer,
  })) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'tg', title: '', author: 'NapLuma', description: '', stats: {},
    cover: '', videoUrl: 'https://cdn5.telesco.pe/file/x.webm?token=1', images: [], type: 'video',
  });
  try {
    const before = calls.length;
    await run(CMD('https://t.me/napcatqq/41391'));
    const up = calls.slice(before).find((c) => c.path.endsWith('/files'));
    assert.ok(up, '没上传');
    assert.equal(up.body?.file_type, 4, 'webm 不该按视频 file_type=2 传：' + JSON.stringify(up.body));
    assert.equal(up.body?.file_name, 'NapLuma-41391.webm', 'tg 该用作者+帖号命名：' + up.body?.file_name);
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 失败隔离：一条失败写进报告，不影响同批其他链接', async () => {
  await run(CMD('spjx开关开'));
  const ev = {
    t: 'GROUP_MESSAGE_CREATE', id: 'SP9',
    content: '<@4D8F> https://v.douyin.com/okay/ https://v.douyin.com/bad/',
    group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    mentions: [{ is_you: true, bot: true }],
  };
  const orig = gqSpjx.parser;
  const origError = h.ctx.logger.error;
  let logged = '';
  h.ctx.logger.error = (...a: any[]) => { logged += a.join(' '); };
  gqSpjx.parser = async (t: string) => {
    if (t.includes('bad')) throw new Error('接口炸了');
    return { ok: true, platform: 'dy', title: '成功标题', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  try {
    await run(ev);
    const report = sent[sent.length - 1].content;
    assert.ok(report.includes('成功标题') && report.includes('接口炸了'), '失败没写进报告：' + report);
    assert.ok(logged.includes('接口炸了'), '没记失败日志');
  } finally {
    gqSpjx.parser = orig;
    h.ctx.logger.error = origError;
  }
});

await test('spjx 日志：一任务一行进度，失败合并，超 10 条截断', async () => {
  await run(CMD('spjx开关开'));
  const origInfo = h.ctx.logger.info;
  const origError = h.ctx.logger.error;
  const origParser = gqSpjx.parser;
  let infos: string[] = [];
  let errors: string[] = [];
  h.ctx.logger.info = (...a: any[]) => { infos.push(a.join(' ')); };
  h.ctx.logger.error = (...a: any[]) => { errors.push(a.join(' ')); };
  gqSpjx.parser = async () => ({ ok: true, platform: 'dy', title: '日志标题', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' });
  try {
    const links = Array.from({ length: 12 }, (_, i) => `https://v.douyin.com/L${i}/`).join(' ');
    await run({
      t: 'GROUP_MESSAGE_CREATE', id: 'SPLOG1', content: links,
      group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    });
    assert.ok(infos.some((l) => l.includes('已分配') && l.includes('提取=10(上限10)') && l.includes('有效=10')), '缺分配摘要：' + infos.join(' | '));
    assert.ok(infos.some((l) => l.includes('开始解析')) && infos.some((l) => l.includes('解析完成')) && infos.some((l) => l.includes('输出报告')), '缺进度日志：' + infos.join(' | '));
    assert.ok(infos.length <= 6, '日志刷屏：' + infos.length + ' 条');

    infos = [];
    errors = [];
    gqSpjx.parser = async () => ({ ok: false, platform: 'dy', message: '接口全炸' });
    await run({
      t: 'GROUP_MESSAGE_CREATE', id: 'SPLOG2',
      content: 'https://v.douyin.com/a/ https://v.douyin.com/b/ https://v.douyin.com/c/',
      group_openid: 'G1', author: { member_openid: 'ADMIN1', member_role: 'admin' },
    });
    assert.equal(errors.length, 1, '失败日志没合并：' + errors.join(' | '));
    assert.ok(errors[0].includes('解析失败3条') && errors[0].includes('接口全炸'), '失败摘要不对：' + errors[0]);
  } finally {
    gqSpjx.parser = origParser;
    h.ctx.logger.info = origInfo;
    h.ctx.logger.error = origError;
  }
});

await test('jylb 禁言列表：头像+名字、引用式倒计时、分页与全部解禁', async () => {
  const s = await run(CMD('jylb'));
  assert.ok(s.startsWith('## 禁言查询 · 12 人'), '标题不对：' + s.slice(0, 60));
  assert.ok(s.includes('![#32px #32px]('), '缺头像');
  assert.ok(s.includes('禁言用户1'), '缺名字');
  assert.ok(/^> 禁言至 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} · 倒计时.+ · \[解禁\]/m.test(s), '第二行不是引用式：' + s);
  assert.equal((s.match(/\[解禁\]\(/g) || []).length, 6, '一页不是 6 个');
  assert.ok(s.includes('***'), '缺分界线');
  assert.ok(s.includes('第 1/2 页'), '缺页码：' + s.slice(-200));
  assert.ok(s.includes('jylb%E9%A1%B52'), '缺页码跳转');
  assert.ok(s.includes('[下一页]('), '缺分页');
  assert.ok(s.includes('[全部解禁]('), '缺全部解禁');
  assert.ok(!/`[0-9A-Za-z]{6}`/.test(s), '列表还在显示用户 id');
});

await test('jylb 下一页：只显示剩余的人', async () => {
  const s = await run(CMD('jylb下一页'));
  assert.ok(/禁言用户7(?!\d)/.test(s) && s.includes('禁言用户12'), '第二页缺人');
  assert.equal((s.match(/\[解禁\]\(/g) || []).length, 6, '第二页人数不对');
  assert.ok(s.includes('第 2/2 页'), '页码不对');
  assert.ok(s.includes('[上一页]('), '缺上一页');
  assert.ok(!s.includes('[下一页]('), '第二页不该还有下一页');
});

await test('jylb 指定页码：jylb页1 直接跳回第一页', async () => {
  const s = await run(CMD('jylb页1'));
  assert.ok(/禁言用户1(?!\d)/.test(s), '没跳回第一页');
  assert.ok(s.includes('第 1/2 页'), '页码不对');
});

await test('jylb 解禁：只解选中的人', async () => {
  const s = await run(CMD('jylb'));
  const m = s.match(/jylb%E8%A7%A3%E7%A6%81([0-9a-f]{8})/i);
  assert.ok(m, '没找到解禁口令');
  const out = await run(CMD('jylb解禁' + m[1]));
  assert.ok(out.includes('已解禁'), '解禁回执不对：' + out);
  const list = await run(CMD('jylb'));
  assert.ok(!/禁言用户1(?!\d)/.test(list), '解禁的人还在列表里');
  assert.ok(/禁言用户2(?!\d)/.test(list), '误伤了别人');
});

await test('jylb 全部解禁：解掉全部分页的人，不只是当前页', async () => {
  const s = await run(CMD('jylb'));
  const m = s.match(/jylb%E5%85%A8%E9%83%A8%E8%A7%A3%E7%A6%81([0-9a-f]{8})/i);
  assert.ok(m, '没找到全部解禁口令');
  const before = calls.length;
  const out = await run(CMD('jylb全部解禁' + m[1]));
  assert.ok(out.includes('已解禁 11'), '回执人数不对：' + out);
  const dels = calls.slice(before).filter((c) => c.path.includes('restrict_chat_setting') && c.body?.members?.[0]?.op === 'del');
  assert.ok(dels.length >= 11, '没有按全部人数解禁：' + dels.length);
  const list = await run(CMD('jylb'));
  assert.ok(list.includes('当前没有禁言成员'), '还有人没解掉：' + list);
});

await test('rqsh / rqyz 主菜单：当前状态与可选项一眼可见', async () => {
  const sh = await run(CMD('rqsh'));
  const yz = await run(CMD('rqyz'));
  assert.ok(sh.startsWith('## 入群审核 · '), 'rqsh 标题没带状态：' + sh.slice(0, 40));
  assert.ok(sh.includes('**开关**') && sh.includes('**模式**') && sh.includes('**不符处理**') && sh.includes('**过滤词**'), 'rqsh 菜单缺当前状态项：' + sh);
  assert.ok(sh.includes('**字数门槛**'), '字数模式没显示字数门槛：' + sh);
  assert.ok(!sh.includes('精准答案'), '字数模式还塞了答案库操作');
  assert.ok(yz.startsWith('## 入群验证 · '), 'rqyz 标题没带状态：' + yz.slice(0, 40));
  assert.ok(yz.includes('**开关**') && yz.includes('**题目**') && yz.includes('**交互**') && yz.includes('**失败处罚**') && yz.includes('**超时处罚**') && yz.includes('**全员禁言**'), 'rqyz 菜单缺当前状态项：' + yz);
  assert.ok(yz.includes('**机会**：**5 次**') && yz.includes('**题目**：**随机数字**'), 'rqyz 没把当前值摆出来：' + yz);
  assert.ok(!/\*\*机会\*\*[^\n]*\*\*限时\*\*/.test(yz) && !/\*\*禁言时长\*\*[^\n]*\*\*全员禁言\*\*/.test(yz), '机会/限时、禁言时长/全员禁言还在同一行：' + yz);
  assert.ok(/\*\*开关\*\* \[\S+\]\([^)]*\)（(开启|关闭)）/.test(yz) && /\*\*开关\*\* \[\S+\]\([^)]*\)（(开启|关闭)）/.test(sh), '开关不是颜色球+括号：' + sh + '\n' + yz);
  assert.ok(yz.includes('> 题目可选：') && yz.includes('> 失败处罚可选：'), '可选项没收进引用块：' + yz);
  const sp = await run(CMD('spjc'));
  assert.ok(!lines(sp).includes('false'), 'spjc 菜单出现了 false：' + sp);
});

await test('jylb 无人时只回一句专属文案，不套列表骨架', async () => {
  h.setMuteMembers([]);
  try {
    const s = await run(CMD('jylb'));
    assert.ok(s.includes('当前没有禁言成员'), '没人时文案不对：' + s);
    assert.ok(!s.includes('#') && !s.includes('***') && !s.includes('全部解禁'), '没人时还套了格式化骨架：' + s);
    assert.ok(lines(s).length <= 2, '没人时回复太长：' + s);
  } finally {
    h.setMuteMembers(Array.from({ length: 12 }, (_, i) => ({
      member_openid: 'MU' + (i + 1),
      username: '禁言用户' + (i + 1),
      mute_expire_at: new Date(Date.now() + (i + 1) * 3600000).toISOString(),
    })));
  }
});

await test('被动回复撞去重：先换 seq 重试，成功就不碰主动', async () => {
  const orig = h.ctx.actions.call;
  const attempts: any[] = [];
  h.ctx.actions.call = async (p: string, b: any) => {
    if (String(p).endsWith('/messages') && b?.msg_type === 2) {
      attempts.push(b);
      if (attempts.length === 1) throw new Error('消息被去重，请检查请求msgseq');
    }
    return orig(p, b);
  };
  try {
    const out = await run(CMD('rqsh规则'));
    assert.ok(out.includes('当前规则'), '重试后没拿到回复：' + out);
    assert.equal(attempts.length, 2, '没发起被动重试');
    assert.ok(attempts.every((b) => b.msg_id), '重试丢了被动 msg_id，退回主动了');
    assert.equal(attempts[1].msg_seq, attempts[0].msg_seq + 1, 'seq 没递增');
  } finally {
    h.ctx.actions.call = orig;
  }
});

await test('被动全失败：4 次被动后才降级主动', async () => {
  const orig = h.ctx.actions.call;
  const attempts: any[] = [];
  h.ctx.actions.call = async (p: string, b: any) => {
    if (String(p).endsWith('/messages') && b?.msg_type === 2) {
      attempts.push(b);
      if (b.msg_id) throw new Error('消息被去重，请检查请求msgseq');
    }
    return orig(p, b);
  };
  try {
    const out = await run(CMD('rqsh规则'));
    assert.ok(out.includes('当前规则'), '主动兜底没拿到回复：' + out);
    assert.equal(attempts.length, 5, '不是 4 次被动 + 1 次主动');
    assert.equal(attempts.filter((b) => b.msg_id).length, 4, '被动重试次数不对');
    assert.ok(!attempts[4].msg_id, '最后一次不是主动发送');
  } finally {
    h.ctx.actions.call = orig;
  }
});

await test('机器人身份：优先 bot_state，admin 不再走权限试探', async () => {
  const before = calls.length;
  assert.equal(await yzApi.isAdmin(h.ctx, 'G_BOTSTATE_ADMIN'), true);
  const hits = calls.slice(before);
  assert.ok(hits.some((c) => c.path.includes('/bot_state')), '没调 bot_state');
  assert.ok(!hits.some((c) => c.path.includes('join_request_list') || c.path.includes('restrict_chat_setting')), '还走了试探接口');
});

await test('机器人身份：bot_state 是 member 就直接否，不被试探翻案', async () => {
  h.setBotState({ member_role: 'member' });
  const before = calls.length;
  assert.equal(await yzApi.isAdmin(h.ctx, 'G_BOTSTATE_MEMBER'), false);
  assert.ok(!calls.slice(before).some((c) => c.path.includes('join_request_list')), 'member 还去试探');
  h.setBotState({ member_role: 'admin' });
});

await test('机器人身份：bot_state 报 11253 时回退试探接口', async () => {
  h.setBotStateError('11253 应用无接口访问权限');
  const before = calls.length;
  assert.equal(await yzApi.isAdmin(h.ctx, 'G_BOTSTATE_FALLBACK'), true);
  const hits = calls.slice(before);
  assert.ok(hits.some((c) => c.path.includes('/bot_state')), '没试 bot_state');
  assert.ok(hits.some((c) => c.path.includes('join_request_list')), '没回退试探');
  h.setBotStateError('');
});

await test('全员禁言放行：指令自称其义，旧「免验」别名仍可用', async () => {
  assert.ok((await run(CMD('rqyz全员禁言放行关'))).includes('照常验证'), '关的回执没说清');
  assert.ok((await run(CMD('rqyz规则'))).includes('**全员禁言** 照常验证'), '规则页没说清');
  assert.ok((await run(CMD('rqyz免验开'))).includes('直接放行'), '旧别名失效');
  assert.ok((await run(CMD('rqyz全员禁言放行开'))).includes('直接放行'), '新别名失效');
  const menu = await run(CMD('rqyz'));
  assert.ok(menu.includes('**全员禁言**') && menu.includes('照常验证'), '菜单没写清：' + menu);
  const at = (label: string) => menu.split('\n').findIndex((l) => l.startsWith('**' + label + '**'));
  const has = (label: string) => menu.split('\n').findIndex((l) => l.includes('**' + label + '**'));
  assert.ok(at('失败处罚') < at('超时处罚') && at('超时处罚') < has('全员禁言'), '处罚区顺序不对：' + menu);
  assert.ok(!menu.includes('**免验**'), '菜单还在用含糊的「免验」标签');
  assert.ok((await run(CMD('rqyz规则'))).includes('**全员禁言** 放行'), '规则页没切回放行');
});

await test('主菜单：不用 h3 / 代码块 / 把引用当排版', async () => {
  const s = await run(CMD('rqsh'));
  assert.ok(s.includes('## 入群审核'), '缺标题');
  assert.ok(!s.includes('###'), '出现了 QQ 不支持的 ###');
  assert.ok(!s.includes('```'), '出现了代码块');
  assert.ok(!/^#{1,2} .*[>#]/m.test(s), '标题里混进了 markdown 符号');
  // 只有「可选」蓝字收进引用块，其余正文不能整段套引用
  const qs = lines(s).filter((l) => l.startsWith('>'));
  assert.ok(qs.length >= 1 && qs.every((l) => l.includes('可选：')), '引用块只能放可选项：' + qs.join('\n'));
  assert.ok(lines(s).some((l) => !l.startsWith('>') && l.includes('**开关**')), '当前状态没留在正文');
  assert.ok(count(s, /mqqapi:\/\/aio\/inlinecmd/g) >= 12, '蓝字入口少于 12 个');
  for (const w of ['功能介绍', '规则', '待审']) assert.ok(s.includes(w), '菜单缺入口 ' + w);
});

await test('功能介绍：等宽两列对齐，旧别名仍可用', async () => {
  const s = await run(CMD('rqsh功能介绍'));
  assert.ok(s.startsWith('## 功能介绍'), '缺标题：' + s.split('\n')[0]);
  assert.equal(count(s, /```/g), 2, '代码块围栏不是一对');
  assert.ok(/^rqsh开关开 {2,}\S/m.test(s), '两列没对齐：' + s.split('\n').find((l) => l.startsWith('rqsh开关开')));
  assert.ok(s.includes('rqsh删精准答案<内容>'), '缺参数占位写法');
  assert.ok(!s.includes('###'), '出现 ###');
  const alias = await run(CMD('rqsh说明书'));
  assert.ok(alias.startsWith('## 功能介绍'), '旧别名「说明书」失效了');
  const yz = await run(CMD('rqyz功能介绍'));
  assert.ok(yz.startsWith('## 功能介绍') && /^rqyz次数5 {2,}\S/m.test(yz), '验证功能介绍不对');

  // 代码块在手机上不能靠横向滚动，每行都得压在一屏内
  const wide = (x: string) => [...x].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
  for (const page of [s, yz]) {
    for (const l of page.split('```')[1].split('\n')) {
      assert.ok(wide(l) <= 46, '功能区有超宽行（' + wide(l) + '）：' + l);
    }
  }
});

await test('参数缺失：三行讲清，不摆标题', async () => {
  const s = await run(CMD('rqsh字数abc'));
  assert.ok(s.startsWith('✕'), '缺错误标记');
  assert.ok(s.includes('rqsh字数10'), '缺正确示例');
  assert.ok(!s.includes('#'), '短提示不该上标题');
  assert.ok(lines(s).length <= 4, '提示太长：' + lines(s).length + ' 行');
});

await test('配置回执：一到两行，不回整张卡', async () => {
  const s = await run(CMD('rqsh开关开'));
  assert.ok(s.startsWith('✓'), '缺成功标记');
  assert.ok(!s.includes('#'), '回执不该有标题');
  assert.ok(lines(s).length <= 2, '回执过长：' + lines(s).length + ' 行');
  const menu = await run(CMD('rqsh'));
  assert.ok(menu.includes('运行中'), '开关没落库');
});

await test('待审列表：一人一块，带头像与两个动作', async () => {
  const s = await run(CMD('rqsh待审'));
  assert.ok(s.includes('小明'), '缺申请人昵称');
  assert.ok(s.includes('芝麻开门'), '缺答案');
  assert.ok(s.includes('q.qlogo.cn'), '缺头像');
  assert.ok(s.includes('[同意]') && s.includes('[拒绝]'), '缺动作蓝字');
  assert.ok(!s.includes('`A1B2C3D4E5F60718293A4B5C6D7E8F90`'), '整串 openid 被当正文贴出来了');
  assert.ok(!s.includes('<qqbot-at-everyone'), '昵称里的 at-all 标签没被清洗');
  assert.ok(!s.includes('<'), '尖括号没清，仍可能被当标签解析');
  assert.ok(!s.includes('**粗体**'), '昵称里的 markdown 没被转义');
  assert.ok(!s.includes('###'), '出现 ###');
});

await test('人工卡片：申请人 / 问答 / 时间 / 动作，各就各位', async () => {
  await run(CMD('rqsh字数8'));
  await run(CMD('rqsh处理人工'));
  const s = await run({
    t: 'GROUP_JOIN_REQUEST',
    id: 'E900',
    group_openid: 'G1',
    member_openid: 'A1B2C3D4E5F60718293A4B5C6D7E8F90',
    join_request_id: 'JR9',
    apply_at: 1764840000,
    verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: '为什么想进群', answer: '想学点东西' }] },
  });
  assert.ok(s.includes('## 入群申请'), '缺标题');
  assert.ok(s.includes('小明'), '缺昵称');
  assert.ok(s.includes('为什么想进群') && s.includes('想学点东西'), '缺问答');
  assert.ok(s.includes('[同意]') && s.includes('[拒绝]'), '缺动作');
  assert.ok(s.includes('2025-12-04'), '缺时间');
  assert.ok(!s.includes('###'), '出现 ###');
});

await test('验证题：题目最大，按钮不重复刷屏', async () => {
  await run(CMD('rqyz开关开'));
  await run(CMD('rqyz扩展初始模式'));
  const s = await run({
    t: 'GROUP_MEMBER_ADD',
    id: 'E910',
    group_openid: 'G1',
    member_openid: 'U_NEW1',
    username: '小周',
  });
  assert.ok(s.includes('## 入群验证'), '缺标题');
  assert.ok(s.includes('<qqbot-at-user id="U_NEW1" />'), '首个验证卡没 @ 人');
  assert.ok(s.includes('**不通过就踢出本群**'), '卡上没写清不验证的后果：' + s);
  assert.equal((s.match(/5 次/g) || []).length, 1, '「5 次」重复出现了：' + s);
  assert.ok(lines(s).find((l) => l.startsWith('# ')), '题目没有做成一级标题，视觉上根本不是重点');
  assert.ok(bodyLines(s) <= 8, '验证消息太长：' + bodyLines(s) + ' 行');
  assert.ok(!s.includes('###'), '出现 ###');
});

await test('答错：只保留题目和剩余次数，不重复啰嗦', async () => {
  const s = await run(CMD('0000', 'U_NEW1', 'member'));
  assert.ok(s.includes('✕'), '缺错误标记');
  assert.ok(s.includes('还剩'), '缺剩余次数');
  assert.equal((s.match(/4 次/g) || []).length, 1, '「4 次」重复出现了：' + s);
  assert.ok(s.includes('<qqbot-at-user id="U_NEW1" />'), '答错重发没 @ 人');
  assert.ok(lines(s).find((l) => l.startsWith('# ')), '答错后题目消失了');
  assert.ok(!s.includes('###'), '出现 ###');
});

await test('蓝字模式：直接发答案也算过，引导不再说「任意一个」', async () => {
  const uid = 'F8A90B1C2D3E4F5061728394A5B6C7D8';
  await run(CMD('rqyz扩展蓝字交互'));
  await run(CMD('rqyz次数5'));
  const ask = await run({ t: 'GROUP_MEMBER_ADD', id: 'E9001', group_openid: 'G1', member_openid: uid, username: '小何' });
  assert.ok(ask.includes('和题目一样'), '引导没写清该点哪个：' + ask);
  assert.ok(!ask.includes('任意一个'), '引导还在说「任意一个」');
  const ans = (ask.match(/^# (.+)$/m) || [])[1] || '';
  assert.ok(ans, '卡片里没有题目');
  const out = await run(CMD(ans, uid, 'member'));
  assert.ok(out.includes('验证通过'), '直接发正确答案却被判错：' + out);
  assert.equal(yzStore.getSession(h.ctx, 'G1', uid), null, '通过后会话没清掉');
});

await test('验证卡写明不通过的后果，两种处罚不同就分开说', async () => {
  await run(CMD('rqyz失败处罚禁言'));
  await run(CMD('rqyz超时处罚禁言'));
  await run(CMD('rqyz禁言分钟30'));
  await run(CMD('rqyz次数5'));
  await run(CMD('rqyz扩展初始模式'));
  const s = await run({ t: 'GROUP_MEMBER_ADD', id: 'E9002', group_openid: 'G1', member_openid: 'A90B1C2D3E4F5061728394A5B6C7D8E9', username: '小沈' });
  assert.ok(s.includes('**不通过就禁言 30 分钟**'), '没写清处罚：' + s);

  await run(CMD('rqyz超时处罚踢出'));
  const s2 = await run({ t: 'GROUP_MEMBER_ADD', id: 'E9003', group_openid: 'G1', member_openid: 'B90B1C2D3E4F5061728394A5B6C7D8E9A', username: '小韩' });
  assert.ok(s2.includes('**答错禁言 30 分钟 · 超时踢出本群**'), '两种处罚没分开说：' + s2);
});

await test('禁言按钮：按钮归键盘，正文不再抄一遍 12 个选项', async () => {
  await run(CMD('rqyz扩展禁言按钮'));
  const before = sent.length;
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E920', group_openid: 'G1', member_openid: 'U_NEW2', username: '小吴' });
  assert.ok(sent.length > before, '没发消息');
  const last = sent[sent.length - 1];
  assert.ok(last.body?.keyboard, '禁言按钮模式没带键盘');
  assert.ok(bodyLines(last.content) <= 7, '正文太长，选项和按钮重复了');
});

await test('待验列表：不再用昵称和截断短号', async () => {
  const s = await run(CMD('rqyz待验'));
  assert.ok(s.includes('## 待验证'), '缺标题');
  assert.ok(!s.includes('小周') && !s.includes('小吴'), '待验列表还在显示昵称');
  assert.ok(!/#[0-9A-Za-z]{6}(?!\w)/.test(s), '还在显示截断短号');
  assert.ok(!s.includes('###'), '出现 ###');
});

await test('规则页：标题带模式、判词说人话、明细一行一条', async () => {
  const s = await run(CMD('rqsh规则'));
  assert.ok(s.startsWith('## 当前规则 · 字数模式'), '标题没带模式：' + s.split('\n')[0]);
  assert.ok(/^> .+\n> /m.test(s), '缺少两行判词');
  assert.ok(!/^(审核|判定|状态) /m.test(s), '还在用「审核 开 · 模式 字数」那种一行塞多项的写法');
  assert.ok(s.includes('**字数门槛**'), '缺门槛一行');
  assert.ok(!/^\*\*[^\n]*\*\*[^\n]*\*\*[^\n]*\*\*/m.test(s), '一行里塞了多段加粗');
  const yz = await run(CMD('rqyz规则'));
  assert.ok(yz.startsWith('## 当前规则 · 随机数字'), '验证规则标题没带模式');
  assert.ok(!/^### .*>/m.test(yz), '标题里还混着 > 引用');
});

await test('回退页脚：口令唯一，点了撤回那一屏', async () => {
  const rule = await run(CMD('rqsh规则'));
  const m = rule.match(/rqsh%E5%9B%9E([0-9a-f]{8})/i);
  assert.ok(m, '规则页没有回退口令');
  const target = sent[sent.length - 1];
  const before = calls.length;
  const menu = await run(CMD('rqsh回' + m[1]));
  const del = calls.slice(before).find((c) => c.method === 'DELETE');
  assert.ok(del, '没有发出撤回请求');
  assert.ok(del.path.endsWith('/' + target.id), '撤回的不是刚才那一屏：' + del.path);
  assert.ok(menu.includes('## 入群审核'), '回退后没回到菜单');
});

await test('回退名字不重样，六个页面都有口令', async () => {
  const labels = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const s = await run(CMD('rqsh规则'));
    const mm = s.match(/\[([^\]]+)\]\(mqqapi:[^)]*rqsh%E5%9B%9E/);
    if (mm) labels.add(mm[1]);
  }
  assert.ok(labels.size >= 2, '六次都是同一个名字：' + [...labels].join('/'));

  const pages: [string, string][] = [
    ['rqsh', '规则'], ['rqsh', '说明书'], ['rqsh', '待审'],
    ['rqyz', '规则'], ['rqyz', '说明书'], ['rqyz', '待验'],
  ];
  for (const [prefix, cmd] of pages) {
    const s = await run(CMD(prefix + cmd));
    assert.ok(new RegExp(prefix + '%E5%9B%9E[0-9a-f]{8}').test(s), `${prefix}${cmd} 没有回退口令`);
  }
});

await test('验证通报：头像 + 完整 openid + 文案在同一行', async () => {
  await run(CMD('rqyz扩展初始模式'));
  const uid = 'D4E5F60718293A4B5C6D7E8F90A1B2C3';
  const ask = await run({ t: 'GROUP_MEMBER_ADD', id: 'E930', group_openid: 'G1', member_openid: uid, username: '小郑' });
  const ans = (lines(ask).find((l) => l.startsWith('# ')) || '').slice(2).trim();
  const out = await run(CMD(ans, uid, 'member'));
  const row = lines(out).find((l) => l.includes('验证通过'));
  assert.ok(row, '没有通过通报：' + out);
  assert.ok(!out.includes('<qqbot-at-user'), '通报保持原样，不该 @ 人');
  assert.ok(row.includes('![#32px #32px]('), '通报里没有头像');
  assert.ok(row.includes('`' + uid + '`'), '通报里不是完整 openid：' + row);
  assert.ok(row.indexOf('![') < row.indexOf('`'), '头像不在 id 前面');
});

await test('待验列表：头像 + 完整 id + 取消验证蓝字', async () => {
  const uid = 'E5F60718293A4B5C6D7E8F90A1B2C3D4';
  await run(CMD('rqyz开关开'));
  await run(CMD('rqyz模式随机数字'));
  await run(CMD('rqyz扩展初始模式'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E950', group_openid: 'G1', member_openid: uid, username: '小赵' });
  const s = await run(CMD('rqyz待验'));
  const row = lines(s).find((l) => l.includes(uid));
  assert.ok(row, '待验列表里没有这个人');
  assert.ok(row.includes('![#32px #32px]('), '缺头像：' + row);
  assert.ok(row.includes('`' + uid + '`'), '缺完整 id：' + row);
  assert.ok(row.includes('取消验证'), '缺取消验证蓝字');
});

await test('取消验证：删会话、撤题目、解除禁言', async () => {
  const uid = 'F60718293A4B5C6D7E8F90A1B2C3D4E5';
  await run(CMD('rqyz扩展禁言按钮'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E960', group_openid: 'G1', member_openid: uid, username: '小钱' });
  const list = await run(CMD('rqyz待验'));
  const row = lines(list).find((l) => l.includes(uid));
  const token = (row || '').match(/rqyz%E5%8F%96%E6%B6%88([0-9a-f]{8})/i);
  assert.ok(token, '取消链接没带口令：' + row);
  const before = calls.length;
  const out = await run(CMD('rqyz取消' + token[1]));
  assert.ok(out.includes('取消'), '缺确认回执');
  assert.equal(yzStore.getSession(h.ctx, 'G1', uid), null, '会话没删掉');
  const after = calls.slice(before);
  assert.ok(after.some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), '没撤回验证消息');
  assert.ok(after.some((c) => c.path.includes('restrict_chat_setting') && c.body?.members?.[0]?.op === 'del'), '没解除禁言');
});

await test('验证期间升为管理员：取消验证，不处罚', async () => {
  const uid = '0718293A4B5C6D7E8F90A1B2C3D4E5F6';
  await run(CMD('rqyz扩展初始模式'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E970', group_openid: 'G1', member_openid: uid, username: '小孙' });
  h.roles.set(uid, 'owner');
  const before = calls.length;
  await run(CMD('随便答', uid, 'owner'));
  h.roles.delete(uid);
  assert.equal(yzStore.getSession(h.ctx, 'G1', uid), null, '管理员的验证会话还在');
  const after = calls.slice(before);
  assert.ok(!after.some((c) => c.path.includes('batch_remove_members')), '把管理员踢了');
  assert.ok(!after.some((c) => c.path.includes('restrict_chat_setting') && c.body?.members?.[0]?.op === 'add'), '把管理员禁言了');
});

await test('失败与超时各走各的配置，通报收尾必须解禁', async () => {
  const uid = '18293A4B5C6D7E8F90A1B2C3D4E5F607';
  await run(CMD('rqyz扩展禁言按钮'));
  await run(CMD('rqyz失败处罚通报'));
  await run(CMD('rqyz超时处罚通报'));
  await run(CMD('rqyz次数1'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E980', group_openid: 'G1', member_openid: uid, username: '小李' });
  const before = calls.length;
  const out = await run(CMD('0000', uid, 'member'));
  assert.ok(out.includes('验证失败'), '文案不是失败：' + out);
  assert.ok(!out.includes('<qqbot-at-user'), '失败通报保持原样，不该 @ 人');
  const after = calls.slice(before);
  assert.ok(!after.some((c) => c.path.includes('batch_remove_members')), '通报档不该踢人');
  assert.ok(after.some((c) => c.path.includes('restrict_chat_setting') && c.body?.members?.[0]?.op === 'del'), '通报收尾没解禁');
});

await test('超时走超时配置，失败走失败配置', async () => {
  const uid = '293A4B5C6D7E8F90A1B2C3D4E5F6071829';
  await run(CMD('rqyz扩展初始模式'));
  await run(CMD('rqyz失败处罚通报'));
  await run(CMD('rqyz超时处罚踢出'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E985', group_openid: 'G1', member_openid: uid, username: '小何' });
  const before = calls.length;
  await yzSession.expire(h.ctx, 'G1', uid);
  const after = calls.slice(before);
  assert.ok(after.some((c) => c.path.includes('batch_remove_members')), '超时没走踢出配置');
  assert.ok(!after.some((c) => c.path.includes('restrict_chat_setting')), '超时不该禁言');
});

await test('插件重启：还在有效期内的验证继续计时，不撤回、不处罚', async () => {
  const uid = '8293A4B5C6D7E8F90A1B2C3D4E5F60718';
  await run(CMD('rqyz扩展禁言按钮'));
  await run(CMD('rqyz时长600'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E990', group_openid: 'G1', member_openid: uid, username: '小吴' });
  const old = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(old, '会话没建起来');
  const before = calls.length;
  await h.init();
  const now = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(now, '重启把还在有效期内的会话清掉了');
  assert.equal(now.msgId, old.msgId, '重启后题目消息 id 变了');
  const after = calls.slice(before);
  assert.ok(!after.some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), '重启撤回了消息');
  assert.ok(!after.some((c) => c.path.includes('restrict_chat_setting')), '重启动了禁言');
  assert.ok(!after.some((c) => c.path.includes('batch_remove_members')), '重启踢人了');
});

await test('过期会话堆到重启：只解禁，不处罚', async () => {
  const uid = '93A4B5C6D7E8F90A1B2C3D4E5F6071829';
  await run(CMD('rqyz扩展禁言按钮'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E995', group_openid: 'G1', member_openid: uid, username: '小冯' });
  const s = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(s, '会话没建起来');
  s.expireAt = Date.now() - 1000;
  yzStore.setSession(h.ctx, s);
  const before = calls.length;
  await h.init();
  assert.equal(yzStore.getSession(h.ctx, 'G1', uid), null, '过期会话没清掉');
  const after = calls.slice(before);
  assert.ok(after.some((c) => c.path.includes('restrict_chat_setting') && c.body?.members?.[0]?.op === 'del'), '没把禁言解回来');
  assert.ok(!after.some((c) => c.path.includes('batch_remove_members')), '重启后不该再处罚');
});

await test('过滤词：说明书里的「过滤词」写法也认', async () => {
  await run(CMD('rqsh清过滤'));
  const addLong = await run(CMD('rqsh过滤词广告'));
  assert.ok(addLong.includes('已加入过滤词：广告'), '「过滤词」写法没认：' + addLong);
  await run(CMD('rqsh过滤刷单'));
  assert.deepEqual(gqStore.get(h.ctx, 'G1').filters, ['广告', '刷单'], '两种写法落库不一致');
  const del = await run(CMD('rqsh删过滤词广告'));
  assert.ok(del.includes('已删掉过滤词：广告'), '「删过滤词」没认：' + del);
  assert.deepEqual(gqStore.get(h.ctx, 'G1').filters, ['刷单'], '删错了词');
  const clear = await run(CMD('rqsh清过滤词'));
  assert.ok(clear.includes('过滤词已清空'), '「清过滤词」没认：' + clear);
  assert.deepEqual(gqStore.get(h.ctx, 'G1').filters, [], '没清空');
});

await test('踢人没成功：通报必须说实话', async () => {
  const uid = 'A4B5C6D7E8F90A1B2C3D4E5F60718293A';
  await run(CMD('rqyz扩展初始模式'));
  await run(CMD('rqyz失败处罚踢出'));
  await run(CMD('rqyz次数1'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E996', group_openid: 'G1', member_openid: uid, username: '小陈' });
  const orig = h.ctx.actions.call;
  h.ctx.actions.call = async (p: string, b: any) => {
    if (String(p).includes('batch_remove_members')) throw new Error('40103011 机器人已经关闭操作权限');
    return orig(p, b);
  };
  try {
    const out = await run(CMD('0000', uid, 'member'));
    assert.ok(out.includes('验证失败'), '文案不是失败：' + out);
    assert.ok(!out.includes('已移出本群'), '踢人失败了还通报已移出：' + out);
    assert.ok(out.includes('移除群成员'), '没告诉管理员去开权限：' + out);
  } finally {
    h.ctx.actions.call = orig;
  }
});

await test('没收到过普通消息：蓝字/直答要提示权限依赖', async () => {
  const at = (text: string) => ({
    t: 'GROUP_AT_MESSAGE_CREATE',
    id: 'G2' + Math.random().toString(16).slice(2),
    content: text,
    group_openid: 'G2',
    author: { member_openid: 'ADMIN2', member_role: 'admin' },
  });
  await run(at('rqyz开关开'));
  const set = await run(at('rqyz扩展蓝字交互'));
  assert.ok(set.includes('接收所有消息'), '切到蓝字没提示权限：' + set);
  const menu = await run(at('rqyz菜单'));
  assert.ok(menu.includes('接收所有消息'), '菜单没提示权限：' + menu);
  await run({
    t: 'GROUP_MESSAGE_CREATE',
    id: 'G2M1',
    content: '随便说句话',
    group_openid: 'G2',
    author: { member_openid: 'U2', member_role: 'member' },
  });
  const menu2 = await run(at('rqyz菜单'));
  assert.ok(!menu2.includes('接收所有消息'), '收到过普通消息后还在提示：' + menu2);
});

await test('卸载：计时器全停，会话不删', async () => {
  const uid = 'B4C5D6E7F8A90B1C2D3E4F5061728394';
  await run(CMD('rqyz扩展初始模式'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E997', group_openid: 'G1', member_openid: uid, username: '小褚' });
  assert.ok(yzSession.count() > 0, '没有计时器在跑');
  await plugin_cleanup(h.ctx);
  assert.equal(yzSession.count(), 0, '卸载后计时器还在：' + yzSession.count());
  assert.ok(yzStore.getSession(h.ctx, 'G1', uid), '卸载不该动会话数据');
});

await test('过半提醒：到点自动发一条带 @ 的催办', async () => {
  const uid = 'D6E7F8A90B1C2D3E4F5061728394A5B6';
  await run(CMD('rqyz时长300'));
  await run(CMD('rqyz扩展初始模式'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E998', group_openid: 'G1', member_openid: uid, username: '小卫' });
  const s = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(s, '会话没建起来');
  const half = Number(s.nudgeAt) - Date.now();
  assert.ok(half > 140000 && half < 160000, '半程时间点不在总时长一半：' + half);

  // 把半程点挪到 60ms 后，重排定时器（等价于「时间到了」）
  s.nudgeAt = Date.now() + 60;
  yzStore.setSession(h.ctx, s);
  const before = sent.length;
  await h.init();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(sent.length, before + 1, '到点没发催办');
  const msg = sent[sent.length - 1].content;
  assert.ok(msg.includes(`<qqbot-at-user id="${uid}" />`), '催办没 @ 人：' + msg);
  assert.ok(msg.startsWith('<qqbot-at-user'), '催办第一行不是 @：' + msg.split('\n')[0]);
  assert.ok(msg.includes('# 验证还没完成'), '缺催办横幅：' + msg);
  assert.ok(msg.includes('前完成'), '缺截止时间：' + msg);
  assert.ok(/\*\*.+\*\*$/.test(msg), '催办没写后果：' + msg);
  assert.equal((msg.match(new RegExp(s.tries + ' 次', 'g')) || []).length, 1, '催办里次数重复了：' + msg);
  assert.ok(msg.includes('## ' + s.question), '催办没显示题目：' + msg);
  assert.ok(!msg.includes('```'), '催办里出现了代码块');
  const now = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(now?.nudged, 'nudged 没落库');
  assert.notEqual(now?.msgId, s.msgId, '催办后没换成新消息 id');
});

await test('催办只发一次，题目和选项照旧', async () => {
  const uid = 'E7F8A90B1C2D3E4F5061728394A5B6C7';
  await run(CMD('rqyz扩展蓝字交互'));
  await run({ t: 'GROUP_MEMBER_ADD', id: 'E999', group_openid: 'G1', member_openid: uid, username: '小蒋' });
  const s = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(s, '会话没建起来');
  await yzSession.nudge(h.ctx, 'G1', uid);
  const first = sent[sent.length - 1].content;
  assert.ok(first.includes(`<qqbot-at-user id="${uid}" />`), '催办没 @ 人');
  assert.equal((first.match(/rqyz%E7%AD%94/g) || []).length, 12, '催办里不是 12 个选项');
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/' + s.msgId)), '没撤回旧题目');
  const n = sent.length;
  await yzSession.nudge(h.ctx, 'G1', uid);
  assert.equal(sent.length, n, '催办发了两次');
});

await test('普通数字开头的群消息不再被当成人工 ID', async () => {
  const before = sent.length;
  await run(CMD('1044164606 (ㅤㅤㅤㅤㅤㅤ) 离开了本群～\n（已加入本群黑名单｜理由：主动退群）'));
  assert.equal(sent.length, before, '误判成 ID 并回了消息');
});

await test('过期的真 ID 仍会给提示，真实 ID 仍能审批', async () => {
  const p = gqPending.add('G1', 'UID', 'JID', false);
  for (const t of [p.yes, p.no]) {
    const it = gqPending.map.get(t);
    if (it) it.ts = Date.now() - 31 * 60 * 1000;
  }
  const expired = await run(CMD(p.yes));
  assert.ok(expired.includes('无效') || expired.includes('过期'), '过期 ID 没提示：' + expired);

  const live = gqPending.add('G1', 'VUID', 'VJID', false);
  const before = calls.length;
  const ack = await run(CMD(live.yes));
  assert.ok(ack.includes('已同意'), '真 ID 没审批：' + ack);
  assert.ok(calls.slice(before).some((c) => c.path.includes('approval_join_request')), '没调审批接口');
});

await test('退群清掉验证数据，再进群必须重新出题', async () => {
  const uid = '3A4B5C6D7E8F90A1B2C3D4E5F60718294';
  await run(CMD('rqyz开关开'));
  await run(CMD('rqyz模式随机数字'));
  await run(CMD('rqyz扩展初始模式'));
  const first = await run({ t: 'GROUP_MEMBER_ADD', id: 'E991', group_openid: 'G1', member_openid: uid, username: '小贾' });
  const old = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(old, '首个会话没建起来');
  assert.ok(first.includes('## 入群验证'));

  const before = calls.length;
  await run({ t: 'GROUP_MEMBER_REMOVE', id: 'E992', group_openid: 'G1', member_openid: uid });
  assert.equal(yzStore.getSession(h.ctx, 'G1', uid), null, '退群后会话还在');
  const after = calls.slice(before);
  assert.ok(!after.some((c) => c.path.includes('batch_remove_members')), '退群事件触发了踢人');
  assert.ok(!after.some((c) => c.path.includes('restrict_chat_setting')), '退群事件碰了禁言');

  const again = await run({ t: 'GROUP_MEMBER_ADD', id: 'E993', group_openid: 'G1', member_openid: uid, username: '小贾' });
  const fresh = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(fresh, '再进群没建会话');
  assert.notEqual(fresh.token, old.token, '再进群复用了旧口令');
  assert.ok(again.includes('## 入群验证'), '再进群没发新验证卡');
});

await test('spjx 视频：本地下载后二进制直传，B站带 Referer，不用 url 直传', async () => {
  await run(CMD('spjx开关开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  let reqHeaders: any = null;
  // 伪造一个带 ftyp 头的 mp4 响应，只关心头部与字节流
  const mp4Bytes = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42FAKEVIDEO', 'latin1')]);
  globalThis.fetch = (async (_u: any, init: any) => {
    reqHeaders = init?.headers || {};
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(mp4Bytes).buffer } as any;
  }) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'blbl', title: 'B站视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://cdn.bilivideo.com/x.mp4?sign=1', images: [], type: 'video',
  });
  try {
    const before = calls.length;
    await run(CMD('https://www.bilibili.com/video/BV1234567890'));
    const up = calls.slice(before).find((c) => c.path.endsWith('/files') && c.body?.file_type === 2);
    assert.ok(up, '没走二进制上传');
    assert.equal(up.body.file_data, mp4Bytes.toString('base64'), 'file_data 不是下载到的字节');
    assert.ok(!('url' in up.body), '还在用 url 直传');
    assert.equal(reqHeaders?.Referer, 'https://www.bilibili.com/', 'B站下载没带 Referer');
    assert.ok(sent.slice(-3).some((x) => x.body?.msg_type === 7), '没发 msg_type=7 富媒体');
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 大视频：默认发链接不上传，改为走文件用 file_type=4，超硬限制强制发链接', async () => {
  await run(CMD('spjx开关开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  let bytes = 1024;
  globalThis.fetch = (async () => ({
    ok: true, status: 200,
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  })) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '大视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/big/', images: [], type: 'video',
  });
  const mk = (n: number) => { bytes = n; };
  try {
    // 35MB + 默认发链接 → 不上传，发链接
    mk(35 * 1024 * 1024);
    let callBefore = calls.length;
    let sentBefore = sent.length;
    await run(CMD('https://v.douyin.com/big/'));
    assert.ok(!calls.slice(callBefore).some((c) => c.path.endsWith('/files')), '默认发链接却上传了');
    assert.ok(sent.slice(sentBefore).some((x) => x.content.includes('超过 30.0MB') && x.content.includes('大视频')), '发链接没说明理由/大小');

    // 改为走文件 → file_type=4
    await run(CMD('spjx大视频文件'));
    callBefore = calls.length;
    mk(35 * 1024 * 1024);
    await run(CMD('https://v.douyin.com/big/'));
    const up = calls.slice(callBefore).find((c) => c.path.endsWith('/files'));
    assert.ok(up && up.body?.file_type === 4, '走文件没用 file_type=4：' + JSON.stringify(up?.body?.file_type));

    // 超 200MB → 无论配置如何都发链接
    callBefore = calls.length;
    mk(201 * 1024 * 1024);
    await run(CMD('https://v.douyin.com/big/'));
    assert.ok(!calls.slice(callBefore).some((c) => c.path.endsWith('/files')), '超硬限制还上传了');

    await run(CMD('spjx大视频链接'));
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 大视频：下载前 HEAD 探测 Content-Length，超限直接发链接不占内存', async () => {
  await run(CMD('spjx开关开'));
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  let head = 0;
  let get = 0;
  globalThis.fetch = (async (_u: any, init: any) => {
    if (init?.method === 'HEAD') {
      head += 1;
      return {
        ok: true, status: 200,
        headers: { get: (k: string) => String(k).toLowerCase() === 'content-length' ? String(201 * 1024 * 1024) : null },
      } as any;
    }
    get += 1;
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(8).buffer } as any;
  }) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: 'HEAD大视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/headbig/', images: [], type: 'video',
  });
  try {
    const before = sent.length;
    await run(CMD('https://v.douyin.com/headbig/'));
    assert.equal(head, 1, '没做 HEAD 预检');
    assert.equal(get, 0, 'HEAD 已判超限就不该再 GET 整段视频');
    assert.ok(sent.slice(before).some((x) => x.content.includes('超过 200.0MB 硬限制') && x.content.includes('HEAD大视频')),
      '超限没直接发链接：' + sent.slice(before).map((x) => x.content).join(' '));
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 视频：下载失败时兜底发原链接，不谎报成功', async () => {
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  globalThis.fetch = (async () => ({ ok: false, status: 403 })) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '抖音视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/fallback/', images: [], type: 'video',
  });
  try {
    const before = sent.length;
    const callBefore = calls.length;
    await run(CMD('https://v.douyin.com/fallback/'));
    const tail = sent.slice(before).map((x) => x.content).join(' ');
    assert.ok(tail.includes('视频发送失败') && tail.includes('抖音视频') && tail.includes('大小未知') && tail.includes('https://v.douyin.com/fallback/'), '没兜底发原链接：' + tail);
    assert.ok(!calls.slice(callBefore).some((c) => c.path.endsWith('/files') && c.body?.file_type === 2), '下载失败还去上传了');
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 报告：解析齐就发，不等视频下载上传', async () => {
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  globalThis.fetch = (async () => {
    await new Promise((r) => setTimeout(r, 150));
    return { ok: false, status: 403 } as any;
  }) as any;
  gqSpjx.parser = async (t: string) => ({
    ok: true, platform: 'dy', title: '慢视频' + t.slice(-1), author: '', description: '', stats: {},
    cover: '', videoUrl: t, images: [], type: 'video',
  });
  try {
    const before = sent.length;
    await run(CMD('https://v.douyin.com/aaa/ https://v.douyin.com/bbb/'));
    const out = sent.slice(before).map((x) => x.content);
    const report = out.findIndex((s) => s.includes('解析报告'));
    const video = out.findIndex((s) => s.includes('视频发送失败'));
    assert.ok(report >= 0 && video > report, '报告没在视频输出之前发：' + JSON.stringify(out.map((s) => s.slice(0, 40))));
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
  }
});

await test('spjx 大文件：>5MB 走分片上传，带 md5/sha1，严格按 part_index 串行后合并', async () => {
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  h.setBlockSize(1024 * 1024);
  const size = 8 * 1024 * 1024; // 8 个 1MB 分片，验证并发与合并
  globalThis.fetch = (async (u: any, opt: any) => {
    if (opt?.method === 'PUT') return { ok: true, status: 200 } as any;
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(size).buffer } as any;
  }) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '分片视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/chunk/', images: [], type: 'video',
  });
  try {
    const before = calls.length;
    await run(CMD('https://v.douyin.com/chunk/'));
    const made = calls.slice(before);
    const prep = made.find((c) => c.path.endsWith('/upload_prepare'));
    const finishes = made.filter((c) => c.path.endsWith('/upload_part_finish'));
    const merge = made.find((c) => c.path.endsWith('/files') && c.body?.upload_id);
    assert.ok(prep, '没调 upload_prepare');
    assert.ok(/^[0-9a-f]{32}$/.test(prep!.body?.md5 || '') && /^[0-9a-f]{40}$/.test(prep!.body?.sha1 || ''),
      'md5/sha1 不对：' + JSON.stringify(prep!.body).slice(0, 200));
    assert.ok(prep!.body?.md5_10m && prep!.body?.file_size === String(size), 'md5_10m/file_size 缺失');
    assert.equal(finishes.length, 8, '分片完成数不是 8：' + finishes.length);
    // 关键回归：分片必须严格按 index 串行 PUT+finish，乱序会撞服务端「前序分片未完成」HTTP 500
    const idxs = finishes.map((c) => c.body?.part_index);
    assert.deepEqual(idxs, [1, 2, 3, 4, 5, 6, 7, 8], '分片 finish 顺序不是严格递增：' + JSON.stringify(idxs));
    assert.ok(merge && merge.body?.upload_id, '没合并分片');
    assert.ok(!made.some((c) => c.path.endsWith('/files') && c.body?.file_data), '大文件不该走二进制直传');
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    h.setBlockSize(5 * 1024 * 1024);
  }
});

await test('spjx 分片失败：预上传报错时兜底发链接，不谎报成功', async () => {
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  const origCall = h.ctx.actions.call;
  h.setBlockSize(1024 * 1024);
  globalThis.fetch = (async () => ({
    ok: true, status: 200, arrayBuffer: async () => new Uint8Array(6 * 1024 * 1024).buffer,
  })) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '分片失败视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/chunkfail/', images: [], type: 'video',
  });
  h.ctx.actions.call = (async (p: string, body: any) => {
    if (String(p).endsWith('/upload_prepare')) throw new Error('预上传被拒 850019');
    return origCall(p, body);
  }) as any;
  try {
    const before = sent.length;
    await run(CMD('https://v.douyin.com/chunkfail/'));
    const tail = sent.slice(before).map((x) => x.content).join(' ');
    assert.ok(tail.includes('视频发送失败') && tail.includes('分片失败视频') && tail.includes('https://v.douyin.com/chunkfail/'),
      '分片失败没兜底发链接：' + tail);
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    h.ctx.actions.call = origCall;
    h.setBlockSize(5 * 1024 * 1024);
  }
});

await test('spjx 上传 413：群里只发精简原因，不把 HTML 错误体刷屏', async () => {
  const origFetch = globalThis.fetch;
  const origParser = gqSpjx.parser;
  const origCall = h.ctx.actions.call;
  const origWarn = h.ctx.logger.warn;
  const html = 'HTTP 413 [正式] https://api.sgroup.qq.com/v2/groups/G/files <html> <head><title>413 Request Entity Too Large</title></head> <body><center>413 Request Entity Too Large</center></body> </html>';
  globalThis.fetch = (async () => ({
    ok: true, status: 200,
    arrayBuffer: async () => new Uint8Array(Buffer.from('FAKEVIDEO')).buffer,
  })) as any;
  gqSpjx.parser = async () => ({
    ok: true, platform: 'dy', title: '超限视频', author: '', description: '', stats: {},
    cover: '', videoUrl: 'https://v.douyin.com/413/', images: [], type: 'video',
  });
  let logged = '';
  h.ctx.logger.warn = (...a: any[]) => { logged += a.join(' '); };
  h.ctx.actions.call = (async (p: string, body: any) => {
    if (String(p).endsWith('/files')) throw new Error(html);
    return origCall(p, body);
  }) as any;
  try {
    const before = sent.length;
    await run(CMD('https://v.douyin.com/413/'));
    const tail = sent.slice(before).map((x) => x.content).join(' ');
    assert.ok(tail.includes('视频发送失败') && tail.includes('HTTP 413 请求体过大，网关拒收'), '群里没给精简原因：' + tail);
    assert.ok(!tail.includes('<html') && !tail.includes('api.sgroup.qq.com'), 'HTML/URL 刷屏了：' + tail);
    assert.ok(logged.includes('413 Request Entity Too Large'), '日志没保留原始错误：' + logged);
  } finally {
    globalThis.fetch = origFetch;
    gqSpjx.parser = origParser;
    h.ctx.actions.call = origCall;
    h.ctx.logger.warn = origWarn;
  }
});

await test('spjx 分群：每个群独立开关，G1 关闭不影响 G2', async () => {
  const g1 = CMD('spjx开关开');
  const g2 = { ...CMD('spjx开关开'), group_openid: 'G2' };
  const menu1 = { ...CMD('spjx'), group_openid: 'G1' };
  const menu2 = { ...CMD('spjx'), group_openid: 'G2' };
  try {
    await run(g1);                     // G1 开
    await run({ ...CMD('spjx开关关'), group_openid: 'G2' }); // G2 显式关
    const s1 = await run(menu1);
    const s2 = await run(menu2);
    assert.ok(s1.includes('视频解析 · 运行中'), 'G1 应为运行中：' + s1.slice(0, 40));
    assert.ok(s2.includes('视频解析 · 已关闭'), 'G2 应为已关闭：' + s2.slice(0, 40));
    // G2 单独开，G1 不受影响
    await run(g2);
    const s1b = await run(menu1);
    const s2b = await run(menu2);
    assert.ok(s1b.includes('视频解析 · 运行中'), 'G2 操作后 G1 被改了：' + s1b.slice(0, 40));
    assert.ok(s2b.includes('视频解析 · 运行中'), 'G2 没开起来：' + s2b.slice(0, 40));
  } finally {
    await run(CMD('spjx开关关'));
    await run({ ...CMD('spjx开关关'), group_openid: 'G2' });
  }
});

await test('spjx 权限：海外平台开关仅最高管理员可设，国内群管即可', async () => {
  try {
    // 名单只放 ROOT2，ADMIN1 是群管但不在名单里
    h.setSuperAdmins('ROOT2');
    const denied = await run(CMD('spjxTikTok开'));
    assert.ok(denied.includes('仅最高管理员'), '群管不该能开海外平台：' + denied);
    const menuAfter = await run(CMD('spjx'));
    assert.ok(rowOf(menuAfter, 'TikTok').includes('[🔴]('), '被拒后 TikTok 不该开着：' + rowOf(menuAfter, 'TikTok'));

    // 国内平台群管照常可改
    await run(CMD('spjx抖音关'));
    const menuDom = await run(CMD('spjx'));
    assert.ok(rowOf(menuDom, '抖音').includes('[🔴]('), '国内平台群管应能关：' + rowOf(menuDom, '抖音'));
    await run(CMD('spjx抖音开'));

    // 名单内成员可改海外平台
    const okByRoot = await run(CMD('spjxTikTok开', 'ROOT2', 'admin'));
    assert.ok(okByRoot.includes('TikTok') && !okByRoot.includes('仅最高管理员'), '最高管理员应能开：' + okByRoot.slice(0, 80));
    const menuRoot = await run(CMD('spjx'));
    assert.ok(rowOf(menuRoot, 'TikTok').includes('[🟢]('), '最高管理员开了没生效：' + rowOf(menuRoot, 'TikTok'));
    await run(CMD('spjxTikTok关', 'ROOT2', 'admin'));
  } finally {
    h.setSuperAdmins('ADMIN1, ROOT2; SU3');
  }
});

await test('spjx 能力门控：解析器不支持的平台不进菜单、不接指令、不处理链接', async () => {
  const origDetect = gqSpjx.detect;
  // 模拟旧版解析器：头条分支不存在，detect 认不出来
  gqSpjx.detect = ((t: string) => origDetect(t) === 'toutiao' ? null : origDetect(t)) as any;
  try {
    await run(CMD('spjx开关开'));
    const menu = await run(CMD('spjx'));
    assert.ok(!menu.includes('今日头条'), '旧解析器不该显示今日头条：' + menu);
    const deny = await run(CMD('spjx今日头条开'));
    assert.ok(deny.includes('没有这个指令'), '旧解析器不该接受头条开关：' + deny);
    const before = sent.length;
    await run(CMD('https://www.toutiao.com/video/123456789012345/'));
    assert.equal(sent.length, before, '旧解析器不该处理头条链接');
  } finally {
    gqSpjx.detect = origDetect;
    await run(CMD('spjx开关关'));
  }
});

await test('group_jt 菜单：两个开关 + 两个文案入口，各自带引用块', async () => {
  const s = await run(CMD('group_jt'));
  assert.ok(s.includes('## 进退通知') && s.includes('**进群通知**') && s.includes('**退群通知**'), '菜单缺开关：' + s);
  assert.ok(!s.includes('视频解析'), '通知菜单不该混进视频解析：' + s);
  assert.ok(decodeURIComponent(s).includes('command=group_jt设置进群通知文案'), '缺进群文案入口：' + s);
  assert.ok(decodeURIComponent(s).includes('command=group_jt设置退群通知文案'), '缺退群文案入口：' + s);
  assert.ok(decodeURIComponent(s).includes('command=group_jt重置进群文案') && decodeURIComponent(s).includes('command=group_jt重置退群文案'), '文案设置行右边缺垃圾桶重置入口：' + s);
  assert.ok(s.includes('> [目标头像, 大小:520\\*520, 预览:32\\*32] [艾特:目标]\n> [标题, 一号:欢迎来到[群名]] · [现在时间]'), '进群默认文案不对：' + s);
  assert.ok(s.includes('> [目标头像, 大小:520\\*520, 预览:32\\*32] [文字, 删除线:[用户ID]已离开本群] · [现在时间]'), '退群默认文案不对：' + s);
  assert.ok(decodeURIComponent(s).includes('command=group_jt功能介绍'), '缺功能介绍入口：' + s);
  const atMenu = await run({
    ...CMD('group_jt', 'ADMIN1', 'admin', 'GROUP_AT_MESSAGE_CREATE'),
    content: '<@102000000> group_jt',
  });
  assert.ok(atMenu.includes('## 进退通知'), '@ 机器人后带空格的菜单没响应：' + atMenu);
  const on = await run(CMD('group_jt进群开'));
  assert.ok(decodeURIComponent(on).includes('command=group_jt进群关'), '开启后点击应填关闭指令：' + on);
  const before = sent.length;
  await run(CMD('group_jt进群开', 'NOBODY', 'member'));
  assert.equal(sent.length, before, '普通成员不该改通知开关');
  const byRoot = await run(CMD('group_jt退群开', 'ROOT2', 'admin'));
  assert.ok(decodeURIComponent(byRoot).includes('command=group_jt退群关'), '最高管理员应能改：' + byRoot);
  await run(CMD('group_jt进群关'));
  await run(CMD('group_jt退群关'));
});

await test('group_jt 进群：没开验证直接通知；开了验证等通过后才通知并替代验证通过', async () => {
  await run(CMD('rqyz开关关'));
  await run(CMD('group_jt进群开'));
  const direct = await run({ t: 'GROUP_MEMBER_ADD', id: 'TZ1', group_openid: 'G1', member_openid: 'TZJOIN1', username: '小王' });
  assert.ok(direct.includes('欢迎来到测试群') && /20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(direct), '没验证时没通知：' + direct);
  assert.ok(direct.startsWith('![目标头像#32px #32px]('), '默认进群通知头像该在最前：' + direct);
  assert.ok(lines(direct)[1].startsWith('# 欢迎来到测试群'), '标题没在行首，QQ 不会渲染成标题：' + direct);

  await run(CMD('rqyz开关开'));
  await run(CMD('rqyz扩展初始模式'));
  const uid = 'TZJOIN2';
  const ask = await run({ t: 'GROUP_MEMBER_ADD', id: 'TZ2', group_openid: 'G1', member_openid: uid, username: '小何' });
  assert.ok(ask.includes('## 入群验证') && !ask.includes('欢迎来到测试群'), '验证没过就发了进群通知：' + ask);
  const sess = yzStore.getSession(h.ctx, 'G1', uid);
  assert.ok(sess, '没建验证会话');
  const pass = await run({
    t: 'GROUP_MESSAGE_CREATE', id: 'TZ3', group_openid: 'G1', member_openid: uid,
    author: { member_openid: uid, member_role: 'member' }, content: String(sess?.answer ?? ''),
  });
  assert.ok(pass.includes('欢迎来到测试群') && /20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(pass), '通过后才该发进群通知：' + pass);
  assert.ok(!pass.includes('验证通过'), '进群通知和验证通过提示重复了：' + pass);
  await run(CMD('group_jt进群关'));
  await run(CMD('rqyz开关关'));
});

await test('group_jt 退群：验证踢出优先不通知；主动退群照常通知；他人踢出注明操作者', async () => {
  await run(CMD('rqyz开关开'));
  await run(CMD('rqyz扩展初始模式'));
  await run(CMD('rqyz失败处罚踢出'));
  await run(CMD('rqyz次数1'));
  await run(CMD('group_jt退群开'));
  const uid = 'TZLEAVE1';
  await run({ t: 'GROUP_MEMBER_ADD', id: 'TZ4', group_openid: 'G1', member_openid: uid, username: '小陈' });
  const fail = await run(CMD('0000', uid, 'member'));
  assert.ok(fail.includes('验证失败'), '没走失败处罚：' + fail);
  const before = sent.length;
  await run({ t: 'GROUP_MEMBER_REMOVE', id: 'TZ5', group_openid: 'G1', member_openid: uid, username: '小陈' });
  assert.equal(sent.length, before, '验证踢出不该再发退群通知');

  await run(CMD('rqyz开关关'));
  const self = await run({ t: 'GROUP_MEMBER_REMOVE', id: 'TZ6', group_openid: 'G1', member_openid: 'TZLEAVE2', username: '小张' });
  assert.ok(self.includes('已离开本群') && !self.includes('移出本群'), '主动退群没正常通知：' + self);
  const kicked = await run({ t: 'GROUP_MEMBER_REMOVE', id: 'TZ7', group_openid: 'G1', member_openid: 'TZLEAVE3', username: '小李', operator_openid: 'OP123' });
  assert.ok(kicked.includes('OP123') && kicked.includes('移出本群'), '他人踢出没注明操作者：' + kicked);
  await run(CMD('group_jt退群关'));
});

await test('group_jt 退群艾特：目标本人降级为文本，艾特别人保持正常', async () => {
  await run(CMD('rqyz开关关'));
  await run(CMD('group_jt退群开'));
  await run(CMD('group_jt设置退群通知文案 [艾特:目标] [艾特:OTHER999] [用户ID] 已退群'));
  const uid = 'LEAVEAT1';
  const out = await run({ t: 'GROUP_MEMBER_REMOVE', id: 'AT1', group_openid: 'G1', member_openid: uid, username: '小退' });
  assert.ok(out.includes('已退群'), '没发退群通知：' + out);
  assert.ok(!out.includes(`id="${uid}"`), '退群目标已不在群，不该被艾特：' + out);
  assert.ok(out.includes('id="OTHER999"'), '艾特别的用户该正常显示：' + out);
  assert.ok(out.includes(uid), '[用户ID] 没渲染：' + out);
  await run(CMD('group_jt退群关'));
});

await test('group_jt 文案：变量渲染、换行保留、无效变量原样、图片同行', async () => {
  await run(CMD('rqyz开关关'));
  await run(CMD('group_jt进群开'));
  const tpl = [
    '[艾特:目标]你好 2*3 [用户ID] [现群人数] [群名] [群ID] [群主ID] [艾特:[群主ID]] [标题, 二号:二号标题] [文字, 加粗:粗体] [文字, 删除线:前[用户ID]后[群名]] [文字, 斜体:前[艾特:目标]后] [文字, 加粗:前[用户ID]中[群名]后[现群人数]] [文字, 星号斜体:外[文字, 删除线:内]]',
    '[现在时间] [进群时间]',
    '[目标头像, 大小:520*520, 预览:32*32] [群主头像, 大小:520*520, 预览:32*32] [指定图片:https://img.test/a.png, 预览:32*32]',
    '[无效变量] [目标头像, 预览:32*32] 4*5',
  ].join('\n');
  const saved = await run(CMD('group_jt设置进群通知文案 ' + tpl));
  assert.ok(saved.includes('## 进退通知') && saved.includes('> [无效变量]'), '设置后菜单没显示新文案：' + saved);

  const out = await run({
    t: 'GROUP_MEMBER_ADD', id: 'TPL1', group_openid: 'G1',
    member_openid: 'TPLJOIN', username: '小模板', timestamp: 1784276757,
  });
  assert.ok(out.includes('<qqbot-at-user id="TPLJOIN" />'), '@ 目标没渲染：' + out);
  assert.ok(out.includes('<qqbot-at-user id="OWNER001" />'), '[艾特:[群主ID]] 没渲染：' + out);
  assert.ok(out.includes('测试群') && out.includes('OWNER001') && out.includes(' 42 '), '群信息变量没渲染：' + out);
  assert.ok(out.includes('2026-07-17 16:25:57'), '进群时间没从事件 timestamp 取到：' + out);
  assert.ok(/20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(out), '现在时间没渲染：' + out);
  assert.ok(out.includes('![目标头像#32px #32px](') && out.includes('![群主头像#32px #32px]('), '头像变量没渲染：' + out);
  assert.ok(out.includes('![图#32px #32px](https://img.test/a.png)'), '指定图片没渲染：' + out);
  assert.ok(out.includes('[无效变量]') && out.includes('[目标头像, 预览:32\\*32]'), '无效变量不该报错也不该替换：' + out);
  assert.ok(out.includes('2\\*3') && out.includes('4\\*5'), '文案里的 * 没转义，会被当算式：' + out);
  assert.ok(out.includes('## 二号标题') && out.includes('**粗体**'), '样式变量没渲染：' + out);
  assert.ok(out.includes('~~前TPLJOIN后测试群~~'), '函数里嵌套取值变量没渲染：' + out);
  assert.ok(out.includes('_前[艾特:目标]后_'), '艾特不该被嵌套，应原样显示：' + out);
  assert.ok(out.includes('**前TPLJOIN中测试群后42**'), '一个函数里嵌多个变量没正常渲染：' + out);
  assert.ok(out.includes('*外~~内~~*'), '函数里再嵌函数没正常渲染：' + out);
  const imgLine = lines(out).find((l) => l.includes('![目标头像'));
  assert.ok(imgLine && imgLine.includes('![群主头像') && imgLine.includes('![图'), '指令没换行时图片该同行：' + out);
  assert.ok(out.includes('[无效变量] [目标头像'), '用户没换行的地方不该被拆行：' + out);
  await run(CMD('group_jt进群关'));
});

await test('group_jt 垃圾桶：一键恢复默认文案', async () => {
  await run(CMD('group_jt设置进群通知文案 自定义进群内容'));
  const before = await run(CMD('group_jt'));
  assert.ok(before.includes('> 自定义进群内容'), '自定义文案没保存：' + before);
  const resetJoin = await run(CMD('group_jt重置进群文案'));
  assert.ok(resetJoin.includes('> [目标头像, 大小:520\\*520, 预览:32\\*32] [艾特:目标]\n> [标题, 一号:欢迎来到[群名]] · [现在时间]'), '进群文案没恢复默认：' + resetJoin);

  await run(CMD('group_jt设置退群通知文案 自定义退群内容'));
  const resetLeave = await run(CMD('group_jt重置退群文案'));
  assert.ok(resetLeave.includes('> [目标头像, 大小:520\\*520, 预览:32\\*32] [文字, 删除线:[用户ID]已离开本群] · [现在时间]'), '退群文案没恢复默认：' + resetLeave);
});

await test('group_jt 功能介绍：完整指令各一次，变量逐个说明', async () => {
  const s = await run(CMD('group_jt功能介绍'));
  assert.ok(s.startsWith('## 进退通知 · 功能介绍'), '缺标题：' + s.slice(0, 60));
  assert.ok(s.includes('\n```text\n') && s.trimEnd().endsWith('```'), '功能介绍没用代码块：' + s.slice(0, 120));
  assert.ok(s.includes('【变量 · 取值】') && s.includes('【函数 · 处理内容】'), '变量和函数没分开：' + s.slice(0, 200));
  assert.ok(s.includes('函数里可嵌变量；艾特仅支持嵌群主ID'), '缺嵌套说明：' + s.slice(0, 200));
  for (const v of ['[艾特:目标]', '[艾特:指定用户id]', '[艾特:[群主ID]]', '[用户ID]', '[现群人数]', '[群名]', '[群ID]', '[群主ID]', '[现在时间]', '[进群时间]', '[目标头像', '[群主头像', '[指定图片:url直链, 预览:32*32]', '[标题, 一号:内容内容]', '[标题, 二号:内容内容]', '[文字, 加粗:内容内容]', '[文字, 斜体:内容内容]', '[文字, 加粗斜体:内容内容]', '[文字, 星号斜体:内容内容]', '[文字, 删除线:内容内容]', '[文字, 下划线加粗:内容内容]']) {
    assert.ok(s.includes(v), '功能介绍缺变量 ' + v + '：' + s);
  }
  for (const effect of ['# 内容内容', '## 内容内容', '**内容内容**', '_内容内容_', '***内容内容***', '*内容内容*', '~~内容内容~~', '__内容内容__']) {
    assert.ok(s.includes(effect), '功能介绍缺效果 ' + effect + '：' + s);
  }
  assert.equal(count(s, /group_jt设置进群通知文案/g), 1, '完整指令不该重复出现');
  assert.equal(count(s, /group_jt设置退群通知文案/g), 1, '完整指令不该重复出现');
  assert.ok(s.includes('520*520') && !s.includes('520\\*520'), '代码块里的 * 不该被转义：' + s);
});

await test('spam 菜单：双窗口配置与开关', async () => {
  const s = await run(CMD('spjc'));
  assert.ok(s.includes('## 刷屏检测') && s.includes('10 秒内 6 条') && s.includes('60 秒内 12 条') && s.includes('10 分钟'), '默认参数不对：' + s);
  assert.ok(decodeURIComponent(s).includes('command=spjc禁言关'), '缺禁言开关：' + s);
  const muteOff = await run(CMD('spjc禁言关'));
  assert.ok(decodeURIComponent(muteOff).includes('command=spjc禁言开') && gqSpam.getCfg(h.ctx, 'G1').mute === false, '禁言开关没关掉：' + muteOff);
  await run(CMD('spjc禁言开'));
  const beforeRecall = calls.length;
  const on = await run(CMD('spjc开关开'));
  assert.ok(decodeURIComponent(on).includes('command=spjc开关关'), '总开关没打开：' + on);
  assert.ok(calls.slice(beforeRecall).some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), 'spam 快捷操作没撤回旧菜单');
  await run(CMD('spjc短窗口 5 3'));
  const c1 = gqSpam.getCfg(h.ctx, 'G1');
  assert.equal(c1.shortSec, 5); assert.equal(c1.shortCount, 3);
  await run(CMD('设置刷屏禁言 2'));
  assert.equal(gqSpam.getCfg(h.ctx, 'G1').muteSec, 120, 'MKbot 中文别名没生效');
  await run(CMD('spjc通知开'));
  assert.equal(gqSpam.getCfg(h.ctx, 'G1').notify, true);
  await run(CMD('spjc重置'));
  const d = gqSpam.getCfg(h.ctx, 'G1');
  assert.equal(d.shortSec, 10); assert.equal(d.muteSec, 600); assert.equal(d.on, false);
  await run(CMD('spjc开关关'));
});

await test('spam 检测：短窗口命中禁言撤回通知，管理员不计数', async () => {
  await run(CMD('spjc短窗口 1 2'));
  await run(CMD('spjc禁言 1'));
  await run(CMD('spjc通知开'));
  await run(CMD('spjc开关开'));
  const uid = 'SPAMU1';
  const before = calls.length;
  await run(CMD('刷屏第一条', uid, 'member'));
  const hit = await run(CMD('刷屏第二条', uid, 'member'));
  const after = calls.slice(before);
  assert.ok(after.some((c) => c.path.includes('restrict_chat_setting') && String(c.body?.members?.[0]?.member_openid) === uid), '命中后没禁言：' + JSON.stringify(after.slice(-3)));
  assert.ok(hit.includes('检测到刷屏行为（短窗口）'), '通知没发：' + hit);

  const beforeAdmin = calls.length;
  await run(CMD('管理员刷屏一', 'ADMIN1', 'admin'));
  await run(CMD('管理员刷屏二', 'ADMIN1', 'admin'));
  assert.ok(!calls.slice(beforeAdmin).some((c) => c.path.includes('restrict_chat_setting') && String(c.body?.members?.[0]?.member_openid) === 'ADMIN1'), '管理员不该被当刷屏');

  await run(CMD('spjc重置'));
  await run(CMD('spjc开关关'));
});

await test('spam 处罚全关：跳过检测，不计数也不拦截', async () => {
  await run(CMD('spjc开关开'));
  await run(CMD('spjc短窗口 1 2'));
  await run(CMD('spjc禁言关'));
  await run(CMD('spjc撤回关'));
  await run(CMD('spjc通知关'));
  const menu = await run(CMD('spjc'));
  assert.ok(menu.includes('处罚全关，检测已跳过'), '菜单没提示处罚全关：' + menu);
  const beforeCalls = calls.length;
  const beforeSent = sent.length;
  await run(CMD('跳过一', 'SKIPU1', 'member'));
  await run(CMD('跳过二', 'SKIPU1', 'member'));
  assert.equal(calls.length, beforeCalls, '处罚全关不该调任何接口');
  assert.equal(sent.length, beforeSent, '处罚全关不该发任何消息');
  await run(CMD('spjc重置'));
  await run(CMD('spjc开关关'));
});

await test('jf 菜单：五类禁发与共用处理方式', async () => {
  const s = await run(CMD('jf'));
  for (const label of ['图片', '静态表情', '动态表情', '大表情', '小表情', '视频', '语音', '卡片', '合并转发', '处理方式', '禁言时长']) {
    assert.ok(s.includes(label), '禁发菜单缺 ' + label + '：' + s);
  }
  let last = -1;
  for (const label of ['图片', '视频', '语音', '卡片', '大表情', '小表情', '静态表情', '动态表情', '合并转发']) {
    const at = s.indexOf('**' + label + '**');
    assert.ok(at > last, '菜单没按字数排序：' + label + '\n' + s);
    last = at;
  }
  assert.ok(s.includes('🟢 撤回') && decodeURIComponent(s).includes('command=jf方式切换'), '处理方式没显示当前状态：' + s);
  assert.ok(decodeURIComponent(s).includes('command=jf功能介绍'), '菜单缺功能介绍入口：' + s);
  const intro = await run(CMD('jf功能介绍'));
  assert.ok(intro.startsWith('## 禁发管理 · 功能介绍') && intro.includes('\n```text\n'), '功能介绍没用代码块：' + intro.slice(0, 120));
  assert.ok(intro.includes('faceType=3 或 4') && intro.includes('message_type=102') && intro.includes('撤回+禁言'), '功能介绍缺类型/处理方式说明：' + intro.slice(0, 240));
  const cycled = await run(CMD('jf方式切换'));
  assert.ok(cycled.includes('🟢 禁言'), '处理方式切换没生效：' + cycled);
  await run(CMD('jf方式撤回'));
  const on = await run(CMD('jf开关开'));
  assert.ok(decodeURIComponent(on).includes('command=jf开关关'), '总开关没打开：' + on);
  const beforeRecall = calls.length;
  const img = await run(CMD('jf图片开'));
  assert.ok(gqForbid.getCfg(h.ctx, 'G1').image && decodeURIComponent(img).includes('command=jf图片关'), '禁发图片没开：' + img);
  assert.ok(calls.slice(beforeRecall).some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), 'jf 快捷操作没撤回旧菜单');
  await run(CMD('开启禁发视频'));
  assert.equal(gqForbid.getCfg(h.ctx, 'G1').video, true, '中文别名没生效');
  await run(CMD('jf方式禁言'));
  await run(CMD('jf禁言 5'));
  const c = gqForbid.getCfg(h.ctx, 'G1');
  assert.equal(c.mode, '禁言'); assert.equal(c.muteSec, 300);
  await run(CMD('jf重置'));
  const d = gqForbid.getCfg(h.ctx, 'G1');
  assert.equal(d.image, false); assert.equal(d.mode, '撤回'); assert.equal(d.on, false);
});

await test('jf 检测：命中禁发图片按方式处理，管理员豁免', async () => {
  await run(CMD('jf开关开'));
  await run(CMD('jf图片开'));
  await run(CMD('jf方式撤回'));
  const imageEvt = (text: string, uid: string, role: string) => ({
    ...CMD(text, uid, role),
    attachments: [{ content_type: 'image/jpeg', filename: 'a.jpg' }],
  });
  const before = calls.length;
  await run(imageEvt('禁发图片一', 'JFIMG1', 'member'));
  assert.ok(calls.slice(before).some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), '撤回模式没撤消息');

  await run(CMD('jf方式禁言'));
  const beforeMute = calls.length;
  await run(imageEvt('禁发图片二', 'JFIMG2', 'member'));
  assert.ok(calls.slice(beforeMute).some((c) => c.path.includes('restrict_chat_setting') && String(c.body?.members?.[0]?.member_openid) === 'JFIMG2'), '禁言模式没禁言');

  const beforeAdmin = calls.length;
  await run(imageEvt('管理员图片', 'ADMIN1', 'admin'));
  assert.equal(calls.length, beforeAdmin, '管理员不该被禁发检测处理');
  await run(CMD('jf重置'));
});

await test('wjgl 菜单与词库管理：开关、处理方式、精准/模糊增删清空', async () => {
  const s = await run(CMD('wjgl'));
  assert.ok(s.startsWith('## 违禁管理 · 已关闭'), '标题不对：' + s.slice(0, 40));
  assert.ok(s.includes('**开关**') && s.includes('（关闭）'), '开关没显示状态：' + s);
  assert.ok(s.includes('**处理方式**：🟢 撤回') && s.includes('**禁言时长**：10 分钟'), '处理方式/时长不对：' + s);
  assert.ok(s.includes('**模糊词库**：0 个') && s.includes('**精准词库**：0 个'), '词库数量不对：' + s);
  for (const cmd of ['wjgl添加模糊', 'wjgl添加精准', 'wjgl删除模糊', 'wjgl清空精准', 'wjgl列表']) {
    assert.ok(decodeURIComponent(s).includes('command=' + cmd), '菜单缺入口 ' + cmd + '：' + s);
  }
  const intro = await run(CMD('wjgl功能介绍'));
  assert.ok(intro.startsWith('## 违禁管理 · 功能介绍') && intro.includes('\n```text\n'), '功能介绍不对：' + intro.slice(0, 120));

  let out = await run(CMD('wjgl添加模糊 广告'));
  assert.ok(out.includes('已加入模糊词库') && gqWjgl.getCfg(h.ctx, 'G1').fuzzy.includes('广告'), '添加模糊词失败：' + out);
  out = await run(CMD('wjgl添加违禁词 抽奖'));
  assert.ok(gqWjgl.getCfg(h.ctx, 'G1').fuzzy.includes('抽奖'), '默认模糊库没生效：' + out);
  out = await run(CMD('wjgl添加精准违禁词 办证'));
  assert.ok(gqWjgl.getCfg(h.ctx, 'G1').exact.includes('办证'), '添加精准词失败：' + out);
  out = await run(CMD('wjgl添加模糊 广告'));
  assert.ok(out.startsWith('✕') && out.includes('已经有'), '重复添加没提示：' + out);
  out = await run(CMD('wjgl添加模糊'));
  assert.ok(out.startsWith('✕') && out.includes('不能为空'), '空词没拒绝：' + out);
  out = await run(CMD('wjgl删除模糊 抽奖'));
  assert.ok(!gqWjgl.getCfg(h.ctx, 'G1').fuzzy.includes('抽奖'), '删除模糊词失败：' + out);
  out = await run(CMD('wjgl列表'));
  assert.ok(out.startsWith('## 违禁词列表 · 共 2 个'), '列表标题不对：' + out.slice(0, 40));
  assert.ok(out.includes('**精准（完全匹配）· 1 个**') && out.includes('**模糊（包含匹配）· 1 个**'), '列表分区不对：' + out);
  assert.ok(out.includes('`广告`') && decodeURIComponent(out).includes('command=wjgl删除模糊 广告'), '列表缺词或垃圾桶指令：' + out);

  const beforeRecall = calls.length;
  await run(CMD('wjgl方式禁言'));
  await run(CMD('wjgl禁言 5'));
  const c = gqWjgl.getCfg(h.ctx, 'G1');
  assert.equal(c.mode, '禁言'); assert.equal(c.muteSec, 300);
  await run(CMD('wjgl开关开'));
  assert.ok(gqWjgl.getCfg(h.ctx, 'G1').on === true, '开关没打开');
  assert.ok(calls.slice(beforeRecall).some((x) => x.method === 'DELETE' && x.path.includes('/messages/')), 'wjgl 快捷操作没撤回旧菜单');
  await run(CMD('wjgl清空模糊'));
  assert.equal(gqWjgl.getCfg(h.ctx, 'G1').fuzzy.length, 0, '清空模糊失败');
  await run(CMD('wjgl重置'));
  const d = gqWjgl.getCfg(h.ctx, 'G1');
  assert.equal(d.on, false); assert.equal(d.mode, '撤回'); assert.equal(d.exact.length, 0);
});

await test('wjgl 检测：模糊包含/精准完全匹配，按方式撤回禁言，管理员与白名单豁免', async () => {
  await run(CMD('wjgl添加模糊 广告'));
  await run(CMD('wjgl添加精准 办证'));
  await run(CMD('wjgl方式撤回'));
  await run(CMD('wjgl开关开'));

  let m = calls.length;
  await run(CMD('这里有广告哦', 'WJ_U1', 'member'));
  assert.ok(calls.slice(m).some((x) => x.method === 'DELETE' && x.path.includes('/messages/')), '模糊词命中没撤回');

  m = calls.length;
  await run(CMD('我要办证件', 'WJ_U1', 'member'));
  assert.ok(!calls.slice(m).some((x) => x.method === 'DELETE' || x.path.includes('restrict_chat_setting')), '精准词被部分匹配误伤');

  await run(CMD('wjgl方式禁言'));
  m = calls.length;
  await run(CMD('办证', 'WJ_U2', 'member'));
  assert.ok(calls.slice(m).some((x) => x.path.includes('restrict_chat_setting') && String(x.body?.members?.[0]?.member_openid) === 'WJ_U2'), '精准词没按禁言处理');

  await run(CMD('wjgl方式全处理'));
  m = calls.length;
  await run(CMD('广告来啦', 'WJ_U3', 'member'));
  assert.ok(calls.slice(m).some((x) => x.method === 'DELETE' && x.path.includes('/messages/')), '撤回+禁言没撤回');
  assert.ok(calls.slice(m).some((x) => x.path.includes('restrict_chat_setting') && String(x.body?.members?.[0]?.member_openid) === 'WJ_U3'), '撤回+禁言没禁言');

  m = calls.length;
  await run(CMD('广告', 'ADMIN1', 'admin'));
  assert.equal(calls.length, m, '管理员被违禁检测处理了');

  // 白名单豁免
  await run(CMD('hbmd开关开'));
  await run(CMD('添加本群白名单 WLWJ'));
  await run(CMD('wjgl方式撤回'));
  m = calls.length;
  await run(CMD('广告', 'WLWJ', 'member'));
  assert.ok(!calls.slice(m).some((x) => x.method === 'DELETE' && x.path.includes('/messages/')), '白名单被违禁检测处理了');
  m = calls.length;
  await run(CMD('广告', 'WJ_U4', 'member'));
  assert.ok(calls.slice(m).some((x) => x.method === 'DELETE' && x.path.includes('/messages/')), '普通成员没触发违禁检测');

  await run(CMD('hbmd开关关'));
  await run(CMD('wjgl重置'));
});

await test('jf 类型识别：只看结构化字段，不靠 content', async () => {
  await run(CMD('jf开关开'));
  await run(CMD('jf卡片开'));
  await run(CMD('jf转发开'));
  await run(CMD('jf语音开'));
  await run(CMD('jf方式撤回'));
  const base = CMD('任意文本', 'JFFIELD', 'member');
  const deleted = (from: number): boolean => calls.slice(from).some((c) => c.method === 'DELETE' && c.path.includes('/messages/'));

  // 正文里写这些词不算数
  const beforeText = calls.length;
  await run({ ...base, content: '合并转发 [卡片消息] [视频] [语音]' });
  assert.ok(!deleted(beforeText), '不该靠 content 判断消息类型');

  const beforeCard = calls.length;
  await run({ ...base, message_type: 3, ark_data: { ark_type: 'contact_card' } });
  assert.ok(deleted(beforeCard), 'message_type=3 + ark_data 没识别成卡片');

  const beforeForward = calls.length;
  await run({ ...base, message_type: 102 });
  assert.ok(deleted(beforeForward), 'message_type=102 没识别成合并转发');

  const beforeVoice = calls.length;
  await run({ ...base, attachments: [{ content_type: 'voice', filename: 'a.amr' }] });
  assert.ok(deleted(beforeVoice), 'content_type=voice 没识别成语音');

  const beforeReply = calls.length;
  await run({
    ...base,
    message_type: 103,
    msg_elements: [{ message_type: 102, content: '' }],
  });
  assert.ok(deleted(beforeReply), '引用回复里嵌套的聊天记录没识别成转发');

  const beforePlainReply = calls.length;
  await run({ ...base, message_type: 103, msg_elements: [{ message_type: 0, content: '合并转发' }] });
  assert.ok(!deleted(beforePlainReply), '普通引用回复不该当转发');

  await run(CMD('jf重置'));
});

await test('jf 表情分类：静表 / 动表 / 小表情 / 大表情', async () => {
  await run(CMD('jf开关开'));
  await run(CMD('jf静表开'));
  await run(CMD('jf动表开'));
  await run(CMD('jf大表情开'));
  await run(CMD('jf小表情开'));
  const base = CMD('表情测试', 'JFEMO1', 'member');
  const deleted = (from: number): boolean => calls.slice(from).some((c) => c.method === 'DELETE' && c.path.includes('/messages/'));

  const beforeStatic = calls.length;
  await run({ ...base, content: '<faceType=6,faceId="0"', attachments: [{ content_type: 'image/jpeg' }] });
  assert.ok(deleted(beforeStatic), '静态大表情没识别');

  const beforeGif = calls.length;
  await run({ ...base, content: '<faceType=6,faceId="0"', attachments: [{ content_type: 'image/gif' }] });
  assert.ok(deleted(beforeGif), '动态大表情没识别');

  const beforeSmall = calls.length;
  await run({ ...base, content: '<faceType=1,faceId="14"' });
  assert.ok(deleted(beforeSmall), '经典小表情没识别');

  const beforeNewSmall = calls.length;
  await run({ ...base, content: '<faceType=3,faceId="484",ext="eyJ0ZXh0Ijoi5q+U54ix5b+DIn0="' });
  assert.ok(deleted(beforeNewSmall), '新版小表情没识别');

  const beforeNewBig = calls.length;
  await run({ ...base, content: '<faceType=4,faceId="",ext="eyJ0ZXh0IjoiW+S4jV0ifQ==">' });
  assert.ok(deleted(beforeNewBig), '新版大表情（faceType=4）没识别');

  // 大表情现在只管 faceType=3，关掉静表后 faceType=6 的图不该被处理
  await run(CMD('jf静表关'));
  const beforeBigNotSticker = calls.length;
  await run({ ...base, content: '<faceType=6,faceId="0"', attachments: [{ content_type: 'image/jpeg' }] });
  assert.ok(!deleted(beforeBigNotSticker), '大表情不该再兜底图片表情');

  // 再关掉大表情，只留图片：带 faceType=6 的 jpeg 不该算普通图片
  await run(CMD('jf大表情关'));
  await run(CMD('jf图片开'));
  const beforeBigOff = calls.length;
  await run({ ...base, content: '<faceType=4,faceId="",ext="eyJ0ZXh0IjoiW+S4jV0ifQ==">' });
  assert.ok(!deleted(beforeBigOff), '关掉大表情后新版大表情不该处理');

  const beforeStickerAsImage = calls.length;
  await run({ ...base, content: '<faceType=6,faceId="0"', attachments: [{ content_type: 'image/jpeg' }] });
  assert.ok(!deleted(beforeStickerAsImage), '表情图不该被当普通图片');

  const beforePlainImage = calls.length;
  await run({ ...base, content: '', attachments: [{ content_type: 'image/jpeg' }] });
  assert.ok(deleted(beforePlainImage), '普通图片没识别');
  await run(CMD('jf重置'));
});

await test('验证优先：待验成员不会被刷屏/禁发处理', async () => {
  await run(CMD('rqyz开关开'));
  await run(CMD('spjc开关开'));
  await run(CMD('spjc短窗口 1 2'));
  await run(CMD('jf开关开'));
  await run(CMD('jf图片开'));
  const uid = 'F8D1A5E75B6ABF30883C3B70DEFC62AE';
  await run({ t: 'GROUP_MEMBER_ADD', id: 'EVVF1', group_openid: 'G1', member_openid: uid, username: '待验小白' });
  assert.ok(yzStore.getSession(h.ctx, 'G1', uid), '没建起验证会话');

  const spamEvt = CMD('连续答题一', uid, 'member');
  assert.equal(await gqSpam.check(h.ctx, spamEvt), false, '待验成员被刷屏检测处理了');
  const forbidEvt = { ...CMD('答题带图', uid, 'member'), attachments: [{ content_type: 'image/jpeg' }] };
  assert.equal(await gqForbid.check(h.ctx, forbidEvt), false, '待验成员被禁发检测处理了');

  await run(CMD('spjc重置'));
  await run(CMD('jf重置'));
  await run(CMD('rqyz开关关'));
});

// ==================== 黑白名单（hbmd） ====================
const HMD_EVT = (text: string, ids: string[] = [], uid = 'ADMIN1', role = 'admin') => ({
  ...CMD(text, uid, role),
  mentions: ids.map((x) => ({ id: x, member_openid: x, username: x, bot: false, is_you: false, scope: 'single' })),
});

await test('hbmd 菜单与开关：全局开关仅最高管理员，全局+本群都开才生效', async () => {
  const menu = await run(CMD('hbmd'));
  assert.ok(menu.startsWith('## 黑白名单 · 已关闭'), '默认状态不对：' + menu.slice(0, 40));
  assert.ok(menu.includes('**全局开关**') && menu.includes('**本群开关**') && menu.includes('**本群黑名单**'), '菜单缺项：' + menu);
  // 开关：圆点本身就是蓝字开关入口，括号只写 有权/无权
  const decMenu = decodeURIComponent(menu);
  assert.ok(decMenu.includes('**全局开关** [🔴](') && decMenu.includes('command=hbmd全局开关开'), '全局开关圆点不是开关链接：' + menu);
  assert.ok(decMenu.includes('**本群开关** [🔴](') && decMenu.includes('command=hbmd开关开'), '本群开关圆点不是开关链接：' + menu);
  assert.ok(decMenu.includes('**退群自动拉黑** [🔴](') && decMenu.includes('command=hbmd退群拉黑开'), '退群自动拉黑圆点不是开关链接：' + menu);
  assert.ok(!menu.includes('仅最高管理员') && !menu.includes('关闭)') && !menu.includes('开启)'), '开关括号文案还很长：' + menu);
  assert.ok(decMenu.includes('（有权）') && !decMenu.includes('（无权）'), 'ADMIN1 在最高管理员名单且是群管，应两个都有权：' + menu);
  const menu2u = await run(CMD('hbmd', 'ADMIN2', 'admin'));
  const d2 = decodeURIComponent(menu2u);
  assert.ok(d2.includes('**全局开关** [🔴](') && d2.includes('（无权）') && d2.includes('（有权）'), '普通群管应全局无权、本群有权：' + menu2u);
  // 踢人 / 加黑 / 加白 都是蓝字链接，加黑/加白的本群与全局之间用 | 分隔
  for (const cmd of ['踢人', '添加本群黑名单', '添加全局黑名单', '添加本群白名单', '添加全局白名单']) {
    assert.ok(decMenu.includes('command=' + cmd + '&'), '菜单缺蓝字指令 ' + cmd + '：' + menu);
  }
  assert.ok(menu.includes(') | [全局黑名单](') && menu.includes(') | [全局白名单]('), '加黑/加白两个蓝字之间缺 | 分隔：' + menu);
  const m2 = await run(CMD('hbmd开关开'));
  assert.ok(m2.startsWith('## 黑白名单 · 运行中'), '本群开关开就该对本群生效：' + m2.slice(0, 40));
  assert.ok(m2.includes('全局开关没开：全局名单不生效'), '缺全局名单不生效提示：' + m2);
  const gOff = await run(CMD('添加全局黑名单 GB0'));
  assert.ok(gOff.includes('全局名单未开启'), '全局开关没开不该能加全局名单：' + gOff);
  const deny = await run(CMD('hbmd全局开关开', 'ADMIN2', 'admin'));
  assert.ok(deny.includes('仅最高管理员'), '普通群管能开全局开关：' + deny);
  const m3 = await run(CMD('hbmd全局开关开'));
  assert.ok(m3.startsWith('## 黑白名单 · 运行中'), '全局+本群都开该生效：' + m3.slice(0, 40));
  const manual = await run(CMD('hbmd功能介绍'));
  assert.ok(manual.startsWith('## 黑白名单 · 功能介绍'), '功能介绍标题不对');
  assert.ok(manual.includes('踢人@成员 @成员') && manual.includes('全局白名单 > 全局黑名单 > 本群白名单 > 本群黑名单'), '功能介绍缺内容：' + manual.slice(0, 200));
});

await test('hbmd 两个开关独立：全局只管全局名单，本群只管本群名单', async () => {
  await run(CMD('hbmd开关开'));
  await run(CMD('hbmd全局开关开'));
  hmdStore.add(h.ctx, 'global', 'black', 'G1', ['SW_GB']);
  hmdStore.add(h.ctx, 'group', 'black', 'G1', ['SW_GRP']);
  hmdStore.add(h.ctx, 'global', 'white', 'G1', ['SW_GW']);
  hmdStore.add(h.ctx, 'group', 'white', 'G1', ['SW_GRPW']);
  try {
    // 关全局开本群：本群名单生效，全局名单不生效
    hmdStore.setGlobalOn(h.ctx, false);
    hmdStore.setGroupOn(h.ctx, 'G1', true);
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GB'), 'none', '全局开关关了全局黑还生效');
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GW'), 'none', '全局开关关了全局白还生效');
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GRP'), 'black', '本群开关开时本群黑没生效');
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GRPW'), 'white', '本群开关开时本群白没生效');
    // 开全局关本群：全局名单生效，本群名单不生效
    hmdStore.setGlobalOn(h.ctx, true);
    hmdStore.setGroupOn(h.ctx, 'G1', false);
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GB'), 'black', '全局开关开时全局黑没生效');
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GW'), 'white', '全局开关开时全局白没生效');
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GRP'), 'none', '本群开关关了本群黑还生效');
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GRPW'), 'none', '本群开关关了本群白还生效');
    // 都开：优先级 全局白 > 全局黑 > 本群白 > 本群黑 保持
    hmdStore.setGlobalOn(h.ctx, true);
    hmdStore.setGroupOn(h.ctx, 'G1', true);
    hmdStore.add(h.ctx, 'group', 'white', 'G1', ['SW_GB']); // 全局黑 + 本群白 → 全局黑
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GB'), 'black', '全局黑应压过本群白');
    hmdStore.add(h.ctx, 'global', 'white', 'G1', ['SW_GRP']); // 本群黑 + 全局白 → 全局白
    assert.equal(hmdStore.effective(h.ctx, 'G1', 'SW_GRP'), 'white', '全局白应压过本群黑');
  } finally {
    for (const uid of ['SW_GB', 'SW_GRP', 'SW_GW', 'SW_GRPW']) {
      hmdStore.remove(h.ctx, 'global', 'black', 'G1', [uid]);
      hmdStore.remove(h.ctx, 'global', 'white', 'G1', [uid]);
      hmdStore.remove(h.ctx, 'group', 'black', 'G1', [uid]);
      hmdStore.remove(h.ctx, 'group', 'white', 'G1', [uid]);
    }
    hmdStore.setGlobalOn(h.ctx, true);
    hmdStore.setGroupOn(h.ctx, 'G1', true);
  }
});

await test('hbmd 名单增删查：多 @、理由、单 ID、同级转移与优先级', async () => {
  const before = calls.length;
  const add = await run(HMD_EVT('添加本群黑名单<@H1><@H1><@H2> 理由:广告', ['H1', 'H1', 'H2']));
  // 添加黑名单最终只显示：标题 + 32px 头像 + 前6后6 id + 颜色球，不再有前面那堆新增/理由文案
  assert.ok(add.startsWith('## 添加本群黑名单'), '添加黑名单缺标题：' + add.slice(0, 30));
  assert.ok(add.includes('`H1` 🟢') && add.includes('`H2` 🟢'), '加黑后没显示成功绿球：' + add);
  assert.ok(add.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/H1/640)'), '缺头像：' + add);
  assert.ok(!add.includes('已加入本群黑名单') && !add.includes('新增') && !add.includes('理由：'), '还在显示前面那一堆文案：' + add);
  const kick = calls.slice(before).find((c) => c.path.endsWith('/batch_remove_members'));
  assert.deepEqual(kick?.body?.member_openids, ['H1', 'H2'], '加黑后没立刻移出目标：' + JSON.stringify(kick?.body));
  const list = await run(CMD('本群黑名单列表'));
  assert.ok(list.startsWith('## 本群黑名单 · 2 人'), '列表标题不对：' + list.slice(0, 40));
  // 名单统一格式：32px 头像 + 前6后6 id + 可点击的垃圾桶蓝字（点击填入该用户的删除指令）
  assert.ok(list.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/H1/640) `H1` [🗑]('), '列表缺头像/短id/垃圾桶：' + list);
  assert.ok(decodeURIComponent(list).includes('command=删除本群黑名单 H1&'), '垃圾桶不是删除本群黑名单蓝字：' + list);

  // 重复添加已有的：跳过（仍照常踢，能踢则显示绿球）
  const beforeDup = calls.length;
  const again = await run(CMD('添加本群黑名单 H1'));
  assert.ok(again.includes('`H1` 🟢'), '重复添加能踢时没显示绿球：' + again);
  assert.ok(calls.slice(beforeDup).some((c) => c.path.endsWith('/batch_remove_members') && c.body?.member_openids?.includes('H1')), '重复添加没照样踢');
  assert.ok(!again.includes('已存在'), '重复添加还在显示已存在文案：' + again);
  const toWhite = await run(CMD('添加本群白名单 H1'));
  // 加白与加黑同格式：标题 + 头像 + 前6后6 id + 颜色球（🟢 已加入 / 🔵 已存在跳过）
  assert.ok(toWhite.startsWith('## 添加本群白名单'), '加白缺标题：' + toWhite.slice(0, 30));
  assert.ok(toWhite.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/H1/640) `H1` 🟢'), '加白格式不对：' + toWhite);
  const dupW = await run(CMD('添加本群白名单 H1'));
  assert.ok(dupW.includes('`H1` 🔵'), '重复加白应显示蓝球跳过：' + dupW);
  assert.ok(!(await run(CMD('本群黑名单列表'))).includes('`H1`'), '转移后黑名单还有 H1');
  const wl = await run(CMD('本群白名单列表'));
  assert.ok(wl.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/H1/640) `H1` [🗑]('), '白名单格式不统一：' + wl);
  assert.ok(decodeURIComponent(wl).includes('command=删除本群白名单 H1&'), '白名单垃圾桶不是删除蓝字：' + wl);
  // 长 id 列表里只显示前6后6，但垃圾桶指令里带完整 id
  const longWl = 'ABCDEF1234567890UVWXYZ';
  await run(HMD_EVT(`添加本群白名单 ${longWl}`, []));
  const lwl = await run(CMD('本群白名单列表'));
  assert.ok(lwl.includes('`' + longWl.slice(0, 6) + '…' + longWl.slice(-6) + '`'), '列表长 id 没截成前6后6：' + lwl);
  assert.ok(!lwl.includes('`' + longWl + '`'), '列表长 id 还是完整显示：' + lwl);
  assert.ok(decodeURIComponent(lwl).includes('command=删除本群白名单 ' + longWl + '&'), '垃圾桶指令没带完整 id：' + lwl);

  const gb = await run(CMD('添加全局黑名单 GB1 理由:跨群'));
  assert.ok(gb.startsWith('## 添加全局黑名单') && gb.includes('`GB1` 🟢'), '全局黑名单添加/标题不对：' + gb);
  const gl = await run(CMD('全局黑名单列表'));
  assert.ok(gl.includes('`GB1` [🗑]('), '全局列表缺人/垃圾桶：' + gl);
  assert.ok(decodeURIComponent(gl).includes('command=删除全局黑名单 GB1&'), '全局垃圾桶不是删除全局黑名单蓝字：' + gl);
  const deny = await run(CMD('添加全局黑名单 GB2', 'ADMIN2', 'admin'));
  assert.ok(deny.includes('仅最高管理员'), '普通群管能改全局黑名单：' + deny);
  assert.ok(!(await run(CMD('全局黑名单列表'))).includes('`GB2`'), '被拒后 GB2 仍被写入');

  // 优先级：全局黑 > 本群白；全局白 > 本群黑
  await run(CMD('添加本群白名单 GB1'));
  const chk = await run(CMD('查黑白 GB1'));
  assert.ok(chk.includes('**全局黑名单** 是（理由：跨群）') && chk.includes('**本群白名单** 是'), '查询结果不对：' + chk);
  assert.ok(chk.includes('**最终身份** **黑名单**'), '全局黑应压过本群白：' + chk);
  await run(CMD('添加全局白名单 GW2'));
  await run(CMD('添加本群黑名单 GW2'));
  const chk2 = await run(CMD('查黑白 GW2'));
  assert.ok(chk2.includes('**最终身份** **白名单**'), '全局白应压过本群黑：' + chk2);

  const del = await run(CMD('删除本群黑名单 H2'));
  assert.ok(del.includes('已移出本群黑名单 1 人'), '删除失败：' + del);
  const clr = await run(CMD('清空本群黑名单'));
  assert.ok(clr.includes('已清空本群黑名单'), '清空失败：' + clr);
  assert.ok((await run(CMD('本群黑名单列表'))).includes('暂无'), '清空后列表不空');
  await run(CMD('清空全局黑名单'));
  await run(CMD('清空白名单'));
  await run(CMD('清空全局白名单'));
});

await test('hbmd 黑名单联动：入群审核拒、入群验证踢、发言即踢', async () => {
  await run(CMD('rqsh开关开'));
  await run(CMD('rqsh模式答案'));
  await run(CMD('rqsh精准答案通过暗号'));
  await run(CMD('添加本群黑名单 BL_R1'));
  await run(CMD('添加本群白名单 WL_R1'));
  const apply = (uid: string, answer: string, tag = '') => ({
    t: 'GROUP_JOIN_REQUEST', id: 'HB' + uid + tag, group_openid: 'G1', member_openid: uid, join_request_id: 'HJ' + uid + tag,
    username: '申请人', verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: '暗号', answer }] },
  });
  let mark = calls.length;
  await run(apply('BL_R1', '通过暗号'));
  assert.ok(calls.slice(mark).some((c) => c.path.includes('/approval_join_request/BL_R1') && c.body?.op === 'decline'), '黑名单申请没被直接拒绝');
  mark = calls.length;
  await run(apply('WL_R1', '答错的'));
  assert.ok(calls.slice(mark).some((c) => c.path.includes('/approval_join_request/WL_R1') && c.body?.op === 'approve'), '白名单申请没被直接通过');

  await run(CMD('rqyz开关开'));
  await run(CMD('rqyz模式随机数字'));
  await run(CMD('rqyz扩展初始模式'));
  await run(CMD('rqyz时长300'));
  await run(CMD('添加本群黑名单 BL_Y1'));
  await run(CMD('添加本群白名单 WL_Y1'));
  mark = calls.length;
  await run({ t: 'GROUP_MEMBER_ADD', id: 'HBY1', group_openid: 'G1', member_openid: 'BL_Y1', username: '黑' });
  assert.ok(calls.slice(mark).some((c) => c.path.endsWith('/batch_remove_members') && c.body?.member_openids?.includes('BL_Y1')), '黑名单入群没直接踢');
  assert.equal(yzStore.getSession(h.ctx, 'G1', 'BL_Y1'), null, '黑名单还建了验证会话');
  mark = calls.length;
  await run({ t: 'GROUP_MEMBER_ADD', id: 'HBY2', group_openid: 'G1', member_openid: 'WL_Y1', username: '白' });
  assert.ok(!calls.slice(mark).some((c) => c.path.endsWith('/batch_remove_members')), '白名单入群被踢了');
  assert.equal(yzStore.getSession(h.ctx, 'G1', 'WL_Y1'), null, '白名单还建了验证会话');
  await run({ t: 'GROUP_MEMBER_ADD', id: 'HBY3', group_openid: 'G1', member_openid: 'NM_Y1', username: '普通' });
  assert.ok(yzStore.getSession(h.ctx, 'G1', 'NM_Y1'), '普通成员没出验证题');
  assert.ok(!calls.slice(mark).some((c) => /\/members\//.test(c.path)), '入群黑名单踢人还在调成员详情接口');
  await yzSession.abort(h.ctx, 'G1', 'NM_Y1');
  await run(CMD('rqyz开关关'));

  await run(CMD('添加本群黑名单 BL_M1'));
  mark = calls.length;
  const ev = { ...CMD('随便说句话', 'BL_M1', 'member'), id: 'MSG_BL_1' };
  await run(ev);
  assert.ok(calls.slice(mark).some((c) => c.path.endsWith('/batch_remove_members') && c.body?.member_openids?.includes('BL_M1')), '黑名单发言没被踢');
  assert.ok(calls.slice(mark).some((c) => c.method === 'DELETE' && c.path.endsWith('/messages/MSG_BL_1')), '黑名单发言没被撤回');
  assert.ok(!calls.slice(mark).some((c) => /\/members\//.test(c.path)), '发言踢人还在调成员详情接口');

  // 黑名单成员与机器人同级（管理员）→ 不踢、不撤回（身份取自消息事件，不查接口）
  await run(CMD('添加本群黑名单 BL_ADM'));
  mark = calls.length;
  const admEv = { ...CMD('管理员说句话', 'BL_ADM', 'admin'), id: 'MSG_BL_ADM' };
  await run(admEv);
  assert.ok(!calls.slice(mark).some((c) => c.path.endsWith('/batch_remove_members')), '同级黑名单管理员被踢了');
  assert.ok(!calls.slice(mark).some((c) => c.method === 'DELETE' && c.path.endsWith('/messages/MSG_BL_ADM')), '同级黑名单管理员消息被撤了');

  await run(CMD('rqsh开关关'));
  mark = calls.length;
  await run(apply('BL_R1', '通过暗号', 'B'));
  assert.ok(!calls.slice(mark).some((c) => c.path.includes('/approval_join_request/')), '审核关闭还在处理申请');
  await run(CMD('清空本群黑名单'));
});

await test('hbmd 白名单全豁免：刷屏/禁发/视频解析；黑名单解析跳过、关闭后按普通用户', async () => {
  await run(CMD('添加本群白名单 WL_X1'));
  await run(CMD('添加本群黑名单 BL_X1'));
  const origParser = gqSpjx.parser;
  const parsed: string[] = [];
  const stub = async (t: string) => {
    parsed.push(t);
    return { ok: true, platform: 'dy', title: '测试', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  await run(CMD('spjx开关开'));
  gqSpjx.parser = stub as any;
  try {
    await run(CMD('https://v.douyin.com/bl/', 'BL_X1', 'member'));
    assert.equal(parsed.length, 0, '黑名单链接被解析了');
    await run(CMD('https://v.douyin.com/wl/', 'WL_X1', 'member'));
    assert.equal(parsed.length, 1, '白名单链接没解析');
  } finally { gqSpjx.parser = origParser; await run(CMD('spjx开关关')); }

  // 关掉本群开关：黑名单不再特殊处理，链接照常解析
  await run(CMD('hbmd开关关'));
  await run(CMD('spjx开关开'));
  gqSpjx.parser = stub as any;
  try {
    await run(CMD('https://v.douyin.com/off/', 'BL_X1', 'member'));
    assert.equal(parsed.length, 2, '黑白名单关闭后黑名单链接仍被跳过');
  } finally { gqSpjx.parser = origParser; await run(CMD('spjx开关关')); await run(CMD('hbmd开关开')); }

  // 刷屏检测：白名单豁免；普通成员照常；黑白名单关闭后黑名单按普通用户处理
  await run(CMD('spjc开关开'));
  await run(CMD('spjc短窗口 10 2'));
  await run(CMD('spjc禁言开'));
  await run(CMD('spjc撤回开'));
  await run(CMD('spjc通知关'));
  let m = calls.length;
  for (let i = 0; i < 4; i++) await run(CMD('刷屏白' + i, 'WL_X1', 'member'));
  assert.ok(!calls.slice(m).some((c) => c.path.includes('restrict_chat_setting') && c.body?.members?.[0]?.op === 'add'), '白名单被刷屏检测禁言了');
  m = calls.length;
  await run(CMD('刷屏一', 'SP_X1', 'member'));
  await run(CMD('刷屏二', 'SP_X1', 'member'));
  assert.ok(calls.slice(m).some((c) => c.path.includes('restrict_chat_setting') && String(c.body?.members?.[0]?.member_openid) === 'SP_X1'), '普通成员刷屏没被处理');
  await run(CMD('hbmd开关关'));
  m = calls.length;
  await run(CMD('黑刷屏一', 'BL_X1', 'member'));
  await run(CMD('黑刷屏二', 'BL_X1', 'member'));
  assert.ok(calls.slice(m).some((c) => c.path.includes('restrict_chat_setting') && String(c.body?.members?.[0]?.member_openid) === 'BL_X1'), '黑白名单关闭后黑名单没按普通用户处理');
  await run(CMD('spjc重置'));
  await run(CMD('spjc开关关'));
  await run(CMD('hbmd开关开'));

  // 禁发管理：白名单豁免
  await run(CMD('jf重置'));
  await run(CMD('jf开关开'));
  await run(CMD('jf图片开'));
  await run(CMD('jf方式撤回'));
  m = calls.length;
  await run({ ...CMD('白图', 'WL_X1', 'member'), attachments: [{ content_type: 'image/jpeg' }] });
  assert.ok(!calls.slice(m).some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), '白名单禁发被撤回了');
  m = calls.length;
  await run({ ...CMD('普通图', 'JF_X1', 'member'), attachments: [{ content_type: 'image/jpeg' }] });
  assert.ok(calls.slice(m).some((c) => c.method === 'DELETE' && c.path.includes('/messages/')), '普通成员图片没被撤回');
  await run(CMD('jf重置'));
});

await test('hbmd 踢人：固定前缀、去重、每批 20、白名单保护、身份跳过', async () => {
  const batchCalls = (from: number) => calls.slice(from).filter((c) => c.path.endsWith('/batch_remove_members'));
  // 多 @ 去重；不预查成员详情接口（该接口没权限会 400 刷错误日志）
  let mark = calls.length;
  let out = await run(HMD_EVT('踢人<@K1><@K2><@K1>', ['K1', 'K2', 'K1']));
  assert.ok(!calls.slice(mark).some((c) => /\/members\//.test(c.path)), '踢人还在调成员详情接口');
  let bc = batchCalls(mark);
  assert.equal(bc.length, 1, '去重后应只调一次接口：' + bc.length);
  assert.deepEqual(bc[0].body?.member_openids, ['K1', 'K2'], '重复 @ 没去重：' + JSON.stringify(bc[0].body));
  assert.ok(out.includes('已移出本群 2 人'), '踢人回执不对：' + out);
  // 最终报告逐个用户显示 + 32px 头像预览
  assert.ok(out.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/K1/640) `K1` 🟢 已移出'), '缺 K1 逐人结果/头像：' + out);
  assert.ok(out.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/K2/640) `K2` 🟢 已移出'), '缺 K2 逐人结果/头像：' + out);

  // 过滤后仍超 20 人：分多次调用，每批上限 20
  const ids = Array.from({ length: 45 }, (_, i) => `BATCH${i}`);
  mark = calls.length;
  out = await run(HMD_EVT('踢人' + ids.map((x) => `<@${x}>`).join(''), ids));
  bc = batchCalls(mark);
  assert.deepEqual(bc.map((c) => c.body.member_openids.length), [20, 20, 5], '分批不对：' + JSON.stringify(bc.map((c) => c.body.member_openids.length)));
  assert.ok(out.includes('已移出本群 45 人'), '45 人回执不对：' + out);

  // 白名单保护
  await run(CMD('添加本群白名单 K_W'));
  mark = calls.length;
  out = await run(HMD_EVT('踢人<@K_W><@K_OK>', ['K_W', 'K_OK']));
  bc = batchCalls(mark);
  assert.deepEqual(bc[0]?.body?.member_openids, ['K_OK'], '白名单没被保护：' + JSON.stringify(bc[0]?.body));
  assert.ok(out.includes('白名单保护 1 人') && out.includes('`K_W`'), '回执没写白名单保护：' + out);

  // 操作人自己被 @ 进来：过滤掉自己，其余照踢（接口会因目标含操作者自身拒绝整批）
  mark = calls.length;
  out = await run(HMD_EVT('踢人<@ADMIN1><@K_SELF>', ['ADMIN1', 'K_SELF']));
  bc = batchCalls(mark);
  assert.deepEqual(bc[0]?.body?.member_openids, ['K_SELF'], '没过滤操作人自己：' + JSON.stringify(bc[0]?.body));
  assert.ok(out.includes('已移出本群 1 人'), '过滤自己后回执不对：' + out);
  assert.ok(out.includes('`ADMIN1` 🔵 操作人自己，已跳过'), '没在报告里说明操作人自己已跳过：' + out);
  mark = calls.length;
  out = await run(HMD_EVT('踢人<@ADMIN1>', ['ADMIN1']));
  assert.equal(batchCalls(mark).length, 0, '只 @ 自己还调了踢人接口');
  assert.ok(out.includes('不能移出自己'), '只 @ 自己没提示：' + out);

  // 正文开头残留 <@机器人> 前缀：不能把机器人当目标
  mark = calls.length;
  const botEv = HMD_EVT('<@BOTX> 踢人 <@K_B1>', ['K_B1']);
  botEv.mentions = [{ id: 'BOTX', member_openid: 'BOTX', username: 'bot', bot: true, is_you: true, scope: 'single' }, ...botEv.mentions];
  out = await run(botEv);
  bc = batchCalls(mark);
  assert.deepEqual(bc[0]?.body?.member_openids, ['K_B1'], '把机器人自己当目标了：' + JSON.stringify(bc[0]?.body));

  // 开头不对 / 非群管：不触发
  mark = calls.length;
  let n = sent.length;
  await run(CMD('踢人吗', 'ADMIN1', 'admin'));
  assert.equal(batchCalls(mark).length, 0, '「踢人吗」被误当成踢人指令');
  assert.equal(sent.length, n, '「踢人吗」还回了消息');
  mark = calls.length;
  n = sent.length;
  await run(HMD_EVT('踢人<@K_NOPERM>', ['K_NOPERM'], 'NORMAL', 'member'));
  assert.equal(batchCalls(mark).length, 0, '普通成员能踢人');
  assert.equal(sent.length, n, '普通成员踢人还回了消息');

  // 机器人无群管权限
  h.setBotState({ member_role: 'member' });
  hmdRole.clearCache();
  try {
    out = await run(HMD_EVT('踢人<@K4>', ['K4']));
    assert.ok(out.includes('没有群管权限'), '无权限没提示：' + out);
  } finally {
    h.setBotState({ member_role: 'admin', recv_msg_setting: 'all', allow_proactive_msg: true });
    hmdRole.clearCache();
  }
});

await test('hbmd 入口不再每条消息都打 bot_state：机器人身份缓存', async () => {
  await run(CMD('hbmd开关开'));
  await run(CMD('添加本群黑名单 SELF_ADM'));
  hmdRole.clearCache();
  const before = calls.length;
  await run(CMD('缓存测试一', 'SELF_ADM', 'admin'));
  const first = calls.slice(before).filter((c) => c.path.includes('/bot_state')).length;
  const before2 = calls.length;
  await run(CMD('缓存测试二', 'SELF_ADM', 'admin'));
  const second = calls.slice(before2).filter((c) => c.path.includes('/bot_state')).length;
  assert.ok(second === 0, '同群连续消息还在重复调 bot_state：' + second);
  assert.ok(first <= 1, '首次最多调一次 bot_state：' + first);
  await run(CMD('清空本群黑名单'));
});

await test('hbmd 踢人：机器人/群主按事件身份提前排除并如实报因；报告 id 只留前6后6', async () => {
  const mk = (id: string, extra: any = {}) => ({ id, member_openid: id, username: id, bot: false, is_you: false, scope: 'single', member_role: 'member', ...extra });
  const ev = {
    ...CMD('', 'ADMIN1', 'admin'),
    content: '踢人<@U_OWN><@U_BOT><@U_MEM>',
    mentions: [mk('U_OWN', { member_role: 'owner' }), mk('U_BOT', { bot: true }), mk('U_MEM')],
  };
  let before = calls.length;
  const out = await run(ev);
  const batches = calls.slice(before).filter((c) => c.path.endsWith('/batch_remove_members'));
  assert.equal(batches.length, 1, '不可踢目标应提前排除、不触发备用方案：' + batches.length);
  assert.deepEqual(batches[0].body.member_openids, ['U_MEM'], '不可踢目标进了批次：' + JSON.stringify(batches[0].body));
  assert.ok(out.includes('`U_MEM` 🟢 已移出'), '普通成员没移出：' + out);
  assert.ok(out.includes('`U_OWN` 🔴 移出失败（身份不低于机器人）'), '群主没如实报：' + out);
  assert.ok(out.includes('`U_BOT` 🔴 移出失败（机器人账号，QQ 接口不可移出）'), '机器人目标没如实报：' + out);
  assert.ok(!sent.slice(-6).some((x) => x.content.includes('备用方案')), '不该触发备用方案');

  before = calls.length;
  const longOk = 'AAAABBBBCCCCDDDDEEEEFFFF';
  const out2 = await run(HMD_EVT(`踢人<@${longOk}>`, [longOk]));
  const shown = `${longOk.slice(0, 6)}…${longOk.slice(-6)}`;
  assert.ok(out2.includes('`' + shown + '` 🟢 已移出'), '长 id 没截成前6后6：' + out2);
  assert.ok(!out2.includes('`' + longOk + '`'), '长 id 还是完整显示：' + out2);
});

await test('hbmd 踢人排除法：失败二分重试、提示切换撤回、逐人报告带 32px 头像', async () => {
  h.setKickFail({ FBAD: 'HTTP 400 [正式] https://api.sgroup.qq.com/v2/groups/G1/batch_remove_members 机器人或操作者自身不可被移除' });
  try {
    const before = sent.length;
    const callFrom = calls.length;
    const out = await run(HMD_EVT('踢人<@FA><@FBAD><@FC>', ['FA', 'FBAD', 'FC']));
    const fresh = sent.slice(before);
    const n1 = fresh.find((x) => x.content === '正在使用备用方案一，该方案可能耗时较久，请耐心等待');
    const n2 = fresh.find((x) => x.content === '备用方案一无法适当的处理解决，已启用备用方案二，该方案可能耗时较久，请耐心等待');
    assert.ok(n1, '缺备用方案一提示：' + fresh.map((x) => x.content).join(' | '));
    assert.ok(n2, '缺备用方案二提示：' + fresh.map((x) => x.content).join(' | '));
    assert.ok(calls.slice(callFrom).some((c) => c.method === 'DELETE' && c.path.endsWith('/messages/' + n1.id)), '切换方案二前没撤回方案一提示');
    // 首次 3 人失败 → 方案一 2+1 → 方案二 1+1
    const batches = calls.slice(callFrom).filter((c) => c.path.endsWith('/batch_remove_members')).map((c) => c.body.member_openids);
    assert.deepEqual(batches, [['FA', 'FBAD', 'FC'], ['FA', 'FBAD'], ['FC'], ['FA'], ['FBAD']], '排除法分批不对：' + JSON.stringify(batches));
    assert.ok(out.includes('🟢 已移出本群 2 人') && out.includes('🔴 移出失败 1 人'), '汇总不对：' + out);
    assert.ok(out.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/FA/640) `FA` 🟢 已移出'), 'FA 行不对：' + out);
    assert.ok(out.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/FBAD/640) `FBAD` 🔴 移出失败（HTTP 400 机器人或操作者自身不可被移除）'), '失败行不对：' + out);
    assert.ok(out.includes('![#32px #32px](https://q.qlogo.cn/qqapp/102000000/FC/640) `FC` 🟢 已移出'), 'FC 行不对：' + out);
    assert.ok(calls.slice(callFrom).some((c) => c.method === 'DELETE' && c.path.endsWith('/messages/' + n2.id)), '结束时没撤回最后一条备用方案提示');
  } finally {
    h.setKickFail({});
  }
});

await test('hbmd 踢人：单人失败不启用备用方案', async () => {
  h.setKickFail({ ONE: 'HTTP 400 [正式] https://api.sgroup.qq.com/v2/groups/G1/batch_remove_members 权限不足' });
  try {
    const before = sent.length;
    const out = await run(HMD_EVT('踢人<@ONE>', ['ONE']));
    const fresh = sent.slice(before);
    assert.ok(!fresh.some((x) => x.content.includes('备用方案')), '单人失败也走了备用方案：' + fresh.map((x) => x.content).join(' | '));
    assert.ok(out.includes('🔴 移出失败 1 人') && out.includes('`ONE` 🔴 移出失败（HTTP 400 权限不足）'), '单人失败报告不对：' + out);
  } finally {
    h.setKickFail({});
  }
});

await test('hbmd 踢人：命中超频等待 60 秒重试后成功', async () => {
  const origSleep = hmdKick.sleep;
  const waits: number[] = [];
  hmdKick.sleep = async (ms: number) => { waits.push(ms); };
  h.setKickRate({ RL1: 1 });
  try {
    const before = calls.length;
    const out = await run(HMD_EVT('踢人<@RL1>', ['RL1']));
    assert.deepEqual(waits, [60000], '超频后没等 60 秒：' + JSON.stringify(waits));
    const batches = calls.slice(before).filter((c) => c.path.endsWith('/batch_remove_members'));
    assert.equal(batches.length, 2, '超频后没重试：' + batches.length);
    assert.ok(out.includes('`RL1` 🟢 已移出'), '重试成功后结果不对：' + out);
  } finally {
    h.setKickRate({});
    hmdKick.sleep = origSleep;
  }
});

await test('hbmd 开关关闭时名单操作无效，踢人不依赖开关', async () => {
  await run(CMD('hbmd开关关'));
  let out = await run(CMD('添加本群白名单 OFF_W'));
  assert.ok(out.includes('未开启'), '关闭后还能加名单：' + out);
  out = await run(CMD('本群黑名单列表'));
  assert.ok(out.includes('未开启'), '关闭后还能看列表：' + out);
  const mark = calls.length;
  out = await run(HMD_EVT('踢人<@K_OFF>', ['K_OFF']));
  assert.ok(out.includes('已移出本群 1 人'), '踢人不该依赖黑白名单开关：' + out);
  assert.ok(calls.slice(mark).some((c) => c.path.endsWith('/batch_remove_members')));
  await run(CMD('hbmd开关开'));
  await run(CMD('hbmd全局开关关'));
});

await test('hbmd 名单分页：每页 15 人，底部翻页 + 本群全部取消', async () => {
  await run(CMD('hbmd开关开'));
  await run(CMD('hbmd全局开关开'));
  hmdStore.clear(h.ctx, 'group', 'black', 'G1');
  hmdStore.clear(h.ctx, 'group', 'white', 'G1');
  hmdStore.clear(h.ctx, 'global', 'black', 'G1');
  const ids = Array.from({ length: 16 }, (_, i) => `PAGE${String(i + 1).padStart(2, '0')}`);
  hmdStore.add(h.ctx, 'group', 'black', 'G1', ids);
  hmdStore.add(h.ctx, 'group', 'white', 'G1', ['PAGEWHITE']);
  try {
    let s = await run(CMD('本群黑名单列表'));
    assert.ok(s.startsWith('## 本群黑名单 · 16 人'), '标题人数不对：' + s.slice(0, 40));
    assert.equal((s.match(/\[🗑\]\(/g) || []).length, 15, '第一页不是 15 个：' + (s.match(/\[🗑\]\(/g) || []).length);
    assert.ok(s.includes('`PAGE01`') && !s.includes('`PAGE16`'), '第一页成员范围不对：' + s);
    const d = decodeURIComponent(s);
    assert.ok(s.includes('第 1/2 页') && d.includes('command=本群黑名单列表 2&'), '第一页缺下一页：' + s);
    assert.ok(d.includes('command=清空本群黑名单&') && s.includes('全部取消'), '本群黑名单缺全部取消：' + s);
    s = await run(CMD('本群黑名单列表 2'));
    assert.ok(s.includes('第 2/2 页') && s.includes('`PAGE16`') && !s.includes('`PAGE01`'), '第二页不对：' + s);
    assert.equal((s.match(/\[🗑\]\(/g) || []).length, 1, '第二页不是 1 个');
    assert.ok(decodeURIComponent(s).includes('command=本群黑名单列表 1&'), '第二页缺上一页');
    assert.ok(!s.includes('下一页'), '第二页不该有下一页');
    const w = await run(CMD('本群白名单列表'));
    assert.ok(w.includes('`PAGEWHITE`') && w.includes('全部取消') && decodeURIComponent(w).includes('command=清空本群白名单&'), '白名单底部缺全部取消/指令不对：' + w);
    const gids = Array.from({ length: 16 }, (_, i) => `GPAGE${String(i + 1).padStart(2, '0')}`);
    hmdStore.add(h.ctx, 'global', 'black', 'G1', gids);
    const g = await run(CMD('全局黑名单列表'));
    assert.equal((g.match(/\[🗑\]\(/g) || []).length, 15, '全局名单第一页不是 15 个');
    assert.ok(decodeURIComponent(g).includes('command=全局黑名单列表 2&'), '全局名单缺下一页');
    assert.ok(!g.includes('全部取消'), '全局名单不该有全部取消');
  } finally {
    hmdStore.clear(h.ctx, 'group', 'black', 'G1');
    hmdStore.clear(h.ctx, 'group', 'white', 'G1');
    hmdStore.clear(h.ctx, 'global', 'black', 'G1');
    await run(CMD('hbmd全局开关关'));
  }
});

await test('hbmd 机器人踢出成功不触发退群通知，普通退群照常', async () => {
  await run(CMD('group_jt退群开'));
  try {
    const out = await run(HMD_EVT('踢人<@LEAVE1>', ['LEAVE1']));
    assert.ok(out.includes('`LEAVE1` 🟢 已移出'), '踢人没成功：' + out);
    let before = sent.length;
    await run({ t: 'GROUP_MEMBER_REMOVE', id: 'LV1', group_openid: 'G1', member_openid: 'LEAVE1', timestamp: 1797506164 });
    assert.equal(sent.length, before, '踢人导致的退群还发了退群通知');
    before = sent.length;
    await run({ t: 'GROUP_MEMBER_REMOVE', id: 'LV2', group_openid: 'G1', member_openid: 'LEAVE2', timestamp: 1797506164 });
    assert.ok(sent.length > before && sent[sent.length - 1].content.includes('已离开本群'), '普通退群通知没发');
  } finally {
    await run(CMD('group_jt退群关'));
  }
});

await test('hbmd 添加黑名单先落库：踢出失败也留在名单内', async () => {
  await run(CMD('hbmd全局开关开'));
  await run(CMD('hbmd开关开'));
  h.setKickFail({ ADDKF: 'HTTP 400 [正式] https://api.sgroup.qq.com/v2/groups/G1/batch_remove_members 权限不足' });
  try {
    const out = await run(HMD_EVT('添加本群黑名单<@ADDKF> 理由:测试', ['ADDKF']));
    assert.ok(out.includes('`ADDKF` 🔴'), '新增但踢出失败应显示红球：' + out);
    assert.ok(!out.includes('已加入本群黑名单'), '还在显示前面那堆文案：' + out);
    // 重复添加且仍踢不动 → 蓝球跳过
    const beforeDup = calls.length;
    const dupOut = await run(HMD_EVT('添加本群黑名单<@ADDKF>', ['ADDKF']));
    assert.ok(dupOut.includes('`ADDKF` 🔵'), '重复添加且踢不动应显示蓝球跳过：' + dupOut);
    assert.ok(calls.slice(beforeDup).some((c) => c.path.endsWith('/batch_remove_members') && c.body?.member_openids?.includes('ADDKF')), '重复添加没照样尝试踢');
    const list = await run(CMD('本群黑名单列表'));
    assert.ok(list.includes('`ADDKF` [🗑]('), '踢出失败后名单里没有：' + list);
    assert.ok(decodeURIComponent(list).includes('command=删除本群黑名单 ADDKF&'), '垃圾桶指令不对：' + list);
    const chk = await run(CMD('查黑白 ADDKF'));
    assert.ok(chk.includes('（理由：测试）'), '理由没保存：' + chk);
  } finally {
    h.setKickFail({});
    await run(CMD('清空本群黑名单'));
    await run(CMD('hbmd全局开关关'));
  }
});

await test('hbmd 本群退群自动拉黑：主动/被动/验证未通过理由与退群通知/白名单兼容', async () => {
  await run(CMD('hbmd开关开'));
  await run(CMD('hbmd退群拉黑开'));
  await run(CMD('group_jt退群开'));
  hmdStore.clear(h.ctx, 'group', 'black', 'G1');
  hmdStore.clear(h.ctx, 'group', 'white', 'G1');
  try {
    // 1) 主动退群：加入本群黑名单，理由 主动退群；退群通知追加拉黑声明
    let out = await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV1', group_openid: 'G1', member_openid: 'LEAVE_ACT', timestamp: 1797509000 });
    assert.ok(out.includes('已离开本群') && out.includes('已加入本群黑名单（理由：主动退群）'), '主动退群通知没带拉黑声明：' + out);
    let chk = await run(CMD('查黑白 LEAVE_ACT'));
    assert.ok(chk.includes('**本群黑名单** 是（理由：主动退群）'), '主动退群理由不对：' + chk);

    // 2) 被动退群（管理员踢）：理由 被动退群，通知也声明
    out = await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV2', group_openid: 'G1', member_openid: 'LEAVE_PAS', op_member_openid: 'ADMIN1', timestamp: 1797509001 });
    assert.ok(out.includes('已加入本群黑名单（理由：被动退群）'), '被动退群通知没带拉黑声明：' + out);
    chk = await run(CMD('查黑白 LEAVE_PAS'));
    assert.ok(chk.includes('**本群黑名单** 是（理由：被动退群）'), '被动退群理由不对：' + chk);

    // 3) 踢人指令踢出：退群通知被压制，但仍加入黑名单（被动退群）
    const kickOut = await run(HMD_EVT('踢人<@LEAVE_KICK>', ['LEAVE_KICK']));
    assert.ok(kickOut.includes('`LEAVE_KICK` 🟢'), '踢人没成功：' + kickOut);
    const beforeSent = sent.length;
    await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV3', group_openid: 'G1', member_openid: 'LEAVE_KICK', timestamp: 1797509002 });
    assert.equal(sent.length, beforeSent, '踢人指令踢出的还发了退群通知');
    chk = await run(CMD('查黑白 LEAVE_KICK'));
    assert.ok(chk.includes('**本群黑名单** 是（理由：被动退群）'), '踢人踢出没按被动退群拉黑：' + chk);

    // 4) 重复退群事件：不重复添加、不覆盖已有理由
    await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV4', group_openid: 'G1', member_openid: 'LEAVE_ACT', op_member_openid: 'ADMIN1', timestamp: 1797509003 });
    chk = await run(CMD('查黑白 LEAVE_ACT'));
    assert.ok(chk.includes('（理由：主动退群）'), '重复退群覆盖了原理由：' + chk);
    const list = await run(CMD('本群黑名单列表'));
    assert.equal((list.match(/\[🗑\]\(/g) || []).length, 3, '重复退群写入了重复项：' + list);

    // 5) 白名单保护：不加黑，通知声明未拉黑
    await run(CMD('添加本群白名单 LEAVE_WHITE'));
    out = await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV5', group_openid: 'G1', member_openid: 'LEAVE_WHITE', timestamp: 1797509004 });
    assert.ok(out.includes('未加入本群黑名单（白名单保护）'), '白名单退群声明不对：' + out);
    chk = await run(CMD('查黑白 LEAVE_WHITE'));
    assert.ok(chk.includes('**本群黑名单** 否'), '白名单被拉黑了：' + chk);

    // 6) 入群验证未通过踢出：验证通报声明已拉黑，理由 未通过入群验证，且不重复发退群通知
    await run(CMD('rqyz开关开'));
    await run(CMD('rqyz模式随机数字'));
    await run(CMD('rqyz扩展初始模式'));
    await run(CMD('rqyz次数1'));
    await run(CMD('rqyz失败处罚踢出'));
    await run(CMD('rqyz时长300'));
    const uid = 'LEAVE_VFAIL';
    await run({ t: 'GROUP_MEMBER_ADD', id: 'ALV6', group_openid: 'G1', member_openid: uid, username: '验证失败者' });
    const wrong = await run(CMD('0000', uid, 'member'));
    assert.ok(wrong.includes('验证失败') && wrong.includes('已加入本群黑名单（理由：未通过入群验证）'), '验证失败通报没声明拉黑：' + wrong);
    chk = await run(CMD('查黑白 ' + uid));
    assert.ok(chk.includes('（理由：未通过入群验证）'), '验证失败理由不对：' + chk);
    const b2 = sent.length;
    await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV7', group_openid: 'G1', member_openid: uid, timestamp: 1797509005 });
    assert.equal(sent.length, b2, '验证踢出后又发了退群通知');
    await run(CMD('rqyz开关关'));

    // 7) 本群开关关闭时，退群拉黑不生效
    await run(CMD('hbmd开关关'));
    await run({ t: 'GROUP_MEMBER_REMOVE', id: 'ALV8', group_openid: 'G1', member_openid: 'LEAVE_OFF', timestamp: 1797509006 });
    assert.equal(hmdStore.lookup(h.ctx, 'G1', 'LEAVE_OFF').groupBlack, false, '本群开关关了还在拉黑');
    await run(CMD('hbmd开关开'));
  } finally {
    await run(CMD('hbmd退群拉黑关'));
    await run(CMD('group_jt退群关'));
    await run(CMD('rqyz开关关'));
    hmdStore.clear(h.ctx, 'group', 'black', 'G1');
    hmdStore.clear(h.ctx, 'group', 'white', 'G1');
  }
});

await test('获取我的信息：群聊输出用户与群信息，私聊不带群节点，ID 用行内代码', async () => {
  const ev = {
    t: 'GROUP_MESSAGE_CREATE',
    id: 'INFO1',
    content: '/获取我的信息',
    group_openid: 'G1',
    author: {
      member_openid: 'UINFO1', member_role: 'member', username: '原名字', member_nickname: '群名片',
      nickname: '不该用', avatar: 'https://img.example.com/a.jpg', bot: false,
    },
  };
  const md = await run(ev);
  assert.ok(md.startsWith('## 获取我的信息'), '缺标题：' + md.slice(0, 30));
  assert.ok(md.includes('![#120px #120px](https://img.example.com/a.jpg)'), '缺头像：' + md);
  assert.ok(md.includes('**用户信息**') && md.includes('**本群信息**'), '缺少分组标题：' + md);
  assert.ok(md.includes('***'), '用户信息和群信息之间缺分隔线：' + md);
  assert.ok(md.includes('- **用户ID**：`UINFO1`'), '用户ID 没用行内代码或格式不对：' + md);
  assert.ok(md.includes('- **群内身份**：普通成员'), '缺群内身份：' + md);
  assert.ok(md.includes('- **群内名字**：群名片'), '群内名字不对：' + md);
  assert.ok(md.includes('- **原名字**：原名字'), '原名字不对：' + md);
  assert.ok(md.includes('- **本群名字**：测试群') && md.includes('- **本群ID**：`G1`') && md.includes('- **本群人数**：42'), '群信息不对：' + md);
  assert.ok(!md.includes('不该用'), '原名字误用了 nickname：' + md);

  const priv = await run({
    t: 'C2C_MESSAGE_CREATE', id: 'INFO2', content: '获取我的信息',
    author: { user_openid: 'UPRIV1', username: '私聊用户', avatar: 'https://img.example.com/p.jpg' },
  });
  assert.ok(priv.startsWith('## 获取我的信息'), '私聊缺标题：' + priv.slice(0, 30));
  assert.ok(priv.includes('![#120px #120px](https://img.example.com/p.jpg)'), '私聊缺头像：' + priv);
  assert.ok(priv.includes('**用户信息**') && !priv.includes('***'), '私聊不该有分组分隔线：' + priv);
  assert.ok(priv.includes('- **用户ID**：`UPRIV1`') && priv.includes('- **原名字**：私聊用户'), '私聊用户信息不对：' + priv);
  assert.ok(!priv.includes('本群') && !priv.includes('群内名字') && !priv.includes('群内身份'), '私聊不该有群信息节点：' + priv);
  const lastSent = sent[sent.length - 1];
  assert.ok(lastSent.path === '/v2/users/UPRIV1/messages' && lastSent.body?.msg_id === 'INFO2', '私聊没走单聊接口被动回复');

  const before = sent.length;
  await run({ t: 'C2C_MESSAGE_CREATE', id: 'INFO3', content: '获取信息啊', author: { user_openid: 'UPRIV1', username: 'x' } });
  assert.equal(sent.length, before, '不是精确指令也触发了');
});

await test('webui 后台接口：读取默认模板，保存新群写入各配置文件，黑白名单不动全局', async () => {
  const empty = gqWebui.state(h.ctx, '');
  for (const sec of ['yz', 'rqsh', 'notify', 'spjx', 'spam', 'forbid', 'wjgl', 'hbmd']) {
    assert.ok(empty.sections[sec] && empty.defaults[sec], '缺分区 ' + sec);
  }
  assert.equal(empty.sections.yz.mode, '随机数字');
  assert.equal(empty.sections.spam.shortCount, 6);

  const gid = 'WEBUI_NEW_GROUP';
  gqWebui.save(h.ctx, gid, 'yz', {
    on: true, mode: '随机算式', ext: '禁言按钮', tries: 7, timeout: 120,
    failPunish: '禁言', timeoutPunish: '通报', muteMin: 15, exemptAllShut: false,
  });
  gqWebui.save(h.ctx, gid, 'rqsh', {
    on: true, mode: '答案', fail: '拉黑', len: 5, daily: 3,
    ans: ['甲', '乙'], fuzzy: ['广告'], filters: ['刷单'],
  });
  gqWebui.save(h.ctx, gid, 'notify', { join: true, leave: true, joinText: '欢迎\n第二行', leaveText: '走好' });
  gqWebui.save(h.ctx, gid, 'spjx', {
    on: true, pdf: true, audio: true, bigVideo: 'file',
    platforms: { blbl: true, dy: false, xhs: true, ks: false, toutiao: false, tt: true, x: false, tg: true },
  });
  gqWebui.save(h.ctx, gid, 'spam', {
    on: true, shortSec: 5, shortCount: 3, longSec: 120, longCount: 20,
    mute: false, muteSec: 120, revoke: true, notify: true,
  });
  gqWebui.save(h.ctx, gid, 'forbid', {
    on: true, image: true, stickerStatic: false, stickerGif: true, stickerBig: false, emoji: false,
    video: true, record: false, card: false, forward: true, mode: '撤回+禁言', muteSec: 180,
  });
  gqWebui.save(h.ctx, gid, 'wjgl', { on: true, mode: '禁言', muteSec: 300, fuzzy: ['广告', 'X'], exact: ['办证'] });

  // 全局黑白名单不能被本群保存覆盖
  hmdStore.setGlobalOn(h.ctx, true);
  hmdStore.add(h.ctx, 'global', 'black', '', ['GLOBAL_BAD'], '全局理由');
  gqWebui.save(h.ctx, gid, 'hbmd', {
    on: true, autoBlack: true, black: ['U1', 'U2'], white: ['W1'], reasons: { U1: '广告' },
  });

  const s = gqWebui.state(h.ctx, gid).sections;
  assert.equal(s.yz.on, true); assert.equal(s.yz.mode, '随机算式'); assert.equal(s.yz.ext, '禁言按钮');
  assert.equal(s.yz.tries, 7); assert.equal(s.yz.timeout, 120); assert.equal(s.yz.failPunish, '禁言');
  assert.equal(s.yz.timeoutPunish, '通报'); assert.equal(s.yz.muteMin, 15); assert.equal(s.yz.exemptAllShut, false);
  assert.equal(s.rqsh.on, true); assert.equal(s.rqsh.mode, '答案'); assert.equal(s.rqsh.fail, '拉黑');
  assert.deepEqual(s.rqsh.ans, ['甲', '乙']); assert.deepEqual(s.rqsh.fuzzy, ['广告']); assert.deepEqual(s.rqsh.filters, ['刷单']);
  assert.equal(s.notify.join, true); assert.equal(s.notify.leaveText, '走好'); assert.equal(s.notify.joinText, '欢迎\n第二行');
  assert.equal(s.spjx.on, true); assert.equal(s.spjx.pdf, true); assert.equal(s.spjx.audio, true); assert.equal(s.spjx.bigVideo, 'file');
  assert.equal(s.spjx.platforms.blbl, true); assert.equal(s.spjx.platforms.dy, false); assert.equal(s.spjx.platforms.tt, true);
  assert.equal(s.spam.shortSec, 5); assert.equal(s.spam.shortCount, 3); assert.equal(s.spam.longSec, 120); assert.equal(s.spam.longCount, 20);
  assert.equal(s.spam.mute, false); assert.equal(s.spam.muteSec, 120); assert.equal(s.spam.revoke, true); assert.equal(s.spam.notify, true);
  assert.equal(s.forbid.on, true); assert.equal(s.forbid.image, true); assert.equal(s.forbid.stickerGif, true);
  assert.equal(s.forbid.video, true); assert.equal(s.forbid.forward, true); assert.equal(s.forbid.mode, '撤回+禁言'); assert.equal(s.forbid.muteSec, 180);
  assert.equal(s.wjgl.on, true); assert.equal(s.wjgl.mode, '禁言'); assert.equal(s.wjgl.muteSec, 300);
  assert.deepEqual(s.wjgl.fuzzy, ['广告', 'X']); assert.deepEqual(s.wjgl.exact, ['办证']);
  assert.equal(s.hbmd.on, true); assert.equal(s.hbmd.autoBlack, true);
  assert.deepEqual(s.hbmd.black, ['U1', 'U2']); assert.deepEqual(s.hbmd.white, ['W1']); assert.equal(s.hbmd.reasons.U1, '广告');

  const snap = hmdStore.snapshot(h.ctx, gid);
  assert.equal(snap.globalOn, true); assert.ok(snap.global.black.includes('GLOBAL_BAD'));
  for (const f of ['rqyz.json', 'rqsh.json', 'tz.json', 'spjx.json', 'spam.json', 'forbid.json', 'wjgl.json', 'hbmd.json']) {
    assert.ok(fs.existsSync(path.join(h.tmp, f)), '保存新群后缺文件 ' + f);
  }
  assert.throws(() => gqWebui.save(h.ctx, '', 'yz', {}), '空群ID也能保存');
  assert.throws(() => gqWebui.save(h.ctx, gid, 'nope', {}), '未知分区也能保存');
  hmdStore.setGlobalOn(h.ctx, false);
});

await test('webui 复制粘贴：每类型独立文件、重复复制覆盖、粘贴读取原数据', async () => {
  const gid = 'WEBUI_COPY_GROUP';
  const yzData = {
    on: true, mode: '随机字母', ext: '初始模式', tries: 9, timeout: 600,
    failPunish: '通报', timeoutPunish: '禁言', muteMin: 20, exemptAllShut: false,
  };
  gqWebui.save(h.ctx, gid, 'yz', yzData);
  assert.equal(gqWebui.state(h.ctx, '').clipboards.yz, false, '还没复制时剪贴板应为空');
  gqWebui.copy(h.ctx, gid, 'yz');
  assert.ok(fs.existsSync(path.join(h.tmp, 'webui_copy_yz.json')), '复制后没生成该类型的专属文件');
  assert.equal(gqWebui.state(h.ctx, '').clipboards.yz, true, '复制后该类型剪贴板应为有内容');
  assert.equal(gqWebui.state(h.ctx, '').clipboards.rqsh, false, '其他类型剪贴板仍应为空');
  assert.ok(!fs.existsSync(path.join(h.tmp, 'webui_copy_rqsh.json')), '复制 yz 不该生成其他类型的文件');
  assert.deepEqual(gqWebui.paste(h.ctx, 'yz'), gqWebui.state(h.ctx, gid).sections.yz, '粘贴内容与复制内容不一致');

  gqWebui.save(h.ctx, 'WEBUI_COPY_GROUP2', 'yz', { ...yzData, tries: 11 });
  gqWebui.copy(h.ctx, 'WEBUI_COPY_GROUP2', 'yz');
  assert.equal(gqWebui.paste(h.ctx, 'yz').tries, 11, '重复复制没有覆盖旧内容');

  gqWebui.save(h.ctx, gid, 'wjgl', { on: true, mode: '撤回', muteSec: 600, fuzzy: ['a'], exact: ['b'] });
  gqWebui.copy(h.ctx, gid, 'wjgl');
  assert.ok(fs.existsSync(path.join(h.tmp, 'webui_copy_wjgl.json')), 'wjgl 没生成自己的文件');
  assert.deepEqual(gqWebui.paste(h.ctx, 'wjgl'), gqWebui.state(h.ctx, gid).sections.wjgl);

  gqWebui.copy(h.ctx, gid, 'yz', { ...gqWebui.state(h.ctx, gid).sections.yz, tries: 13 });
  assert.equal(gqWebui.paste(h.ctx, 'yz').tries, 13, '复制覆盖数据没生效');
  assert.ok(fs.existsSync(path.join(h.tmp, 'webui_copy_yz.json')) && fs.existsSync(path.join(h.tmp, 'webui_copy_wjgl.json')), '不同类型应各有独立文件');
  assert.throws(() => gqWebui.paste(h.ctx, 'forbid'), '没复制过的类型也能粘贴');

  gqWebui.clearClipboards(h.ctx);
  assert.ok(!fs.existsSync(path.join(h.tmp, 'webui_copy_yz.json')) && !fs.existsSync(path.join(h.tmp, 'webui_copy_wjgl.json')), '启动清理没删掉复制文件');
  assert.equal(gqWebui.state(h.ctx, '').clipboards.yz, false, '清理后剪贴板状态没变空');
});

// ==================== 健壮性：原子写、时区、热路径缓存 ====================
await test('gqJson：临时文件 + rename 原子写，不留残渣，fallback 不共享', async () => {
  const f = path.join(h.tmp, 'atomic.json');
  gqJson.write(f, { a: 1 });
  assert.deepEqual(gqJson.read(f, () => null), { a: 1 }, '写入后读不到新值');
  gqJson.write(f, { a: 2 });
  assert.deepEqual(gqJson.read(f, () => null), { a: 2 }, '覆盖写后读不到新值');
  assert.ok(!fs.readdirSync(h.tmp).some((n) => n.endsWith('.tmp')), '写盘残留了临时文件');

  // 文件不存在时每次给独立 fallback，调用方改返回值不能污染缓存
  const missing = path.join(h.tmp, 'not-exist.json');
  const a = gqJson.read<any>(missing, () => ({ x: 1 }));
  a.x = 9;
  const b = gqJson.read<any>(missing, () => ({ x: 1 }));
  assert.equal(b.x, 1, '不存在的文件返回了被改脏的共享对象');

  // 外部直接改文件：fresh 立即生效（最高管理员名单走这条路）
  fs.writeFileSync(f, JSON.stringify({ a: 333 }), 'utf8');
  assert.deepEqual(gqJson.read(f, () => null, { fresh: true }), { a: 333 }, 'fresh 读没拿到外部改动');
});

await test('时区统一：跨天与时间展示都按 Asia/Shanghai，不跟宿主时区走', async () => {
  // UTC 2026-12-18 16:30 = 北京时间 2026-12-19 00:30（周六）
  const ts = Date.UTC(2026, 11, 18, 16, 30, 0);
  assert.equal(gqTz.day(ts), '2026-12-19', '每日限额跨天日不对');
  assert.equal(gqTz.time(ts), '2026-12-19 00:30');
  assert.equal(gqTz.clock(ts), '00:30');
  assert.equal(gqTz.stamp(ts), '2026-12-19 00:30:00');
  assert.equal(gqTx.time(ts), '2026-12-19 00:30');
  assert.equal(gqTx.clock(ts), '00:30');
  const wk = gqTz.weekMinute(ts);
  assert.equal(wk.day, 6, '北京时间周几不对');
  assert.equal(wk.time, 30, '北京时间当天分钟数不对');
  assert.equal(gqTx.date(1764840000)?.toISOString(), '2025-12-04T09:20:00.000Z');
});

await test('spjx 待验成员：验证期内发链接不触发解析，消息留给验证答题', async () => {
  // 前面的用例改过验证配置，这里显式定死，保证链接消息走「答错但不处罚」路径
  await run(CMD('rqyz模式随机数字'));
  await run(CMD('rqyz扩展初始模式'));
  await run(CMD('rqyz次数5'));
  await run(CMD('rqyz失败处罚通报'));
  await run(CMD('rqyz超时处罚通报'));
  await run(CMD('rqyz开关开'));
  await run(CMD('spjx开关开'));
  await run(CMD('spjx抖音开'));
  const uid = 'F8D1A5E75B6ABF30883C3B70DEFC62AF';
  await run({ t: 'GROUP_MEMBER_ADD', id: 'EVVF2', group_openid: 'G1', member_openid: uid, username: '待验链接' });
  assert.ok(yzStore.getSession(h.ctx, 'G1', uid), '没建起验证会话');
  const parsed: string[] = [];
  const orig = gqSpjx.parser;
  gqSpjx.parser = async (t: string) => {
    parsed.push(t);
    return { ok: true, platform: 'dy', title: '不该出现', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' };
  };
  try {
    const reply = await run(CMD('看这个 https://v.douyin.com/verify/', uid, 'member'));
    assert.equal(parsed.length, 0, '待验成员的链接被解析了：' + parsed.join(','));
    assert.ok(reply.includes('答错了'), '链接消息没按答题判：' + reply.slice(0, 80));
  } finally {
    gqSpjx.parser = orig;
    await yzSession.abort(h.ctx, 'G1', uid, { recall: false });
    await run(CMD('spjx开关关'));
    await run(CMD('rqyz开关关'));
    await run(CMD('rqyz扩展蓝字交互'));
    await run(CMD('rqyz失败处罚踢出'));
    await run(CMD('rqyz超时处罚踢出'));
  }
});

await test('spjx 链接上限：正好 10 条不报截断，出现第 11 条才提示', async () => {
  await run(CMD('spjx开关开'));
  await run(CMD('spjx抖音开'));
  const logs: string[] = [];
  const origInfo = h.ctx.logger.info;
  h.ctx.logger.info = (m: string) => { logs.push(String(m)); };
  const orig = gqSpjx.parser;
  gqSpjx.parser = async () => ({ ok: true, platform: 'dy', title: '批量', author: '', description: '', stats: {}, cover: '', videoUrl: null, images: [], type: 'video' });
  try {
    const ten = Array.from({ length: 10 }, (_, i) => `https://v.douyin.com/ten${i}/`).join(' ');
    await run(CMD(ten));
    assert.ok(logs.some((l) => l.includes('提取=10')), '10 条链接没全提出来：' + logs.join(' | '));
    assert.ok(!logs.some((l) => l.includes('上限10')), '正好 10 条被误报截断：' + logs.join(' | '));
    logs.length = 0;
    const eleven = Array.from({ length: 11 }, (_, i) => `https://v.douyin.com/ele${i}/`).join(' ');
    await run(CMD(eleven));
    assert.ok(logs.some((l) => l.includes('提取=10') && l.includes('上限10')), '第 11 条没报截断：' + logs.join(' | '));
  } finally {
    gqSpjx.parser = orig;
    h.ctx.logger.info = origInfo;
    await run(CMD('spjx开关关'));
  }
});

await test('全量扫描：没有任何一条消息踩到 QQ markdown 的坑', async () => {
  assert.ok(all.length >= 10, '样本太少：' + all.length);
  for (const s of all) {
    for (const bad of ['###', '<qqbot-at-everyone']) {
      assert.ok(!s.includes(bad), '出现违规片段 ' + bad + '：\n' + s.slice(0, 160));
    }
    const fences = count(s, /```/g);
    assert.ok(fences === 0 || (fences === 2 && (s.startsWith('## 功能介绍') || s.startsWith('## 进退通知 · 功能介绍') || s.startsWith('## 禁发管理 · 功能介绍') || s.startsWith('## 黑白名单 · 功能介绍') || s.startsWith('## 违禁管理 · 功能介绍'))), '代码块只能出现在功能介绍');
    assert.ok(!/[ \t]+\n/.test(s), '行尾有空格：\n' + s.slice(0, 160));
    assert.ok(!/\n{3,}/.test(s), '连续空行会被 QQ 吃掉：\n' + s.slice(0, 160));
    assert.ok(!/^ {4,}\S/m.test(s), '四空格缩进会被当代码块：\n' + s.slice(0, 160));
    // 列表块前必须有空行，否则 QQ 会把它当普通文字
    const rows = s.split('\n');
    const isRow = (x: string) => /^(-{1,2} |\d+\. )/.test(x);
    rows.forEach((l, i) => {
      if (!isRow(l)) return;
      const prev = i > 0 ? rows[i - 1] : '';
      assert.ok(i === 0 || prev === '' || isRow(prev), '列表块前少了空行：' + l.slice(0, 40));
    });
  }
});

h.close();
console.log(failures ? `\n${failures} 项未通过` : `\n全部通过（${all.length} 条消息）`);
process.exit(failures ? 1 : 0);
