// yz_session: 入群验证会话、答案判定、撤回重发、超时处罚
import { randomBytes } from 'node:crypto';
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { yzStore, type gqYzSession } from './yz_store.ts';
import { yzQuestion } from './yz_question.ts';
import { yzApi } from './yz_api.ts';
import { gqNotify } from '../gq_core/gq_notify.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';

const gqTimers = new Map<string, any>();
// 过半提醒单独一条表：到点是「催一下」，不是「判超时」，两者必须能各自取消
const gqNudges = new Map<string, any>();
const MUTE_MS = ((29 * 24 + 23) * 3600 + 59 * 60 + 59) * 1000;

// 题目是自己生成的，只挡换行和反引号，不做 markdown 转义
const raw = (v: unknown): string => gqTx.s(v).replace(/[`\r\n]/g, '');

const dropTimer = (map: Map<string, any>, key: string): void => {
  const t = map.get(key);
  if (t) { try { t.unref?.(); t.close?.(); } catch { /* 忽略 */ } clearTimeout(t); }
  map.delete(key);
};

const cancel = (key: string): void => {
  dropTimer(gqTimers, key);
  dropTimer(gqNudges, key);
};

// 只保证不回退成负数；到期与否由 expire / nudge 自己再判一次
const after = (ms: number, fn: () => Promise<void>): any => {
  const t = setTimeout(() => { void fn().catch(() => { /* 定时器里没人接异常，吞掉免得上抛 */ }); }, Math.max(0, ms));
  t.unref?.();
  return t;
};

const schedule = (ctx: any, s: gqYzSession): void => {
  const key = yzStore.key(s.gid, s.uid);
  cancel(key);
  const now = Date.now();
  const ms = s.expireAt - now;
  gqTimers.set(key, after(ms, () => yzSession.expire(ctx, s.gid, s.uid)));

  // 过半还没验证：补一条带 @ 的提醒。nudgeAt 在 start 时就定死，重发题目不会把它往后推
  const nudgeMs = Number(s.nudgeAt) - now;
  if (!s.nudged && nudgeMs > 0 && nudgeMs < ms) {
    gqNudges.set(key, after(nudgeMs, () => yzSession.nudge(ctx, s.gid, s.uid)));
  }
};

// 把处罚配置翻成人话：两种处罚一样就一句话，不一样就分开说。次数不写在这里，那只出现一次
const penalty = (cfg: any): string => {
  const one = (m: string): string => m === '踢出' ? '踢出本群' : m === '禁言' ? `禁言 ${Number(cfg?.muteMin) || 0} 分钟` : '通报给管理员';
  const fail = one(String(cfg?.failPunish || ''));
  const timeout = one(String(cfg?.timeoutPunish || ''));
  return fail === timeout ? `不通过就${fail}` : `答错${fail} · 超时${timeout}`;
};

// 验证卡：默认题目最大；过半提醒时反过来，横幅最大、题目退一级
const content = (s: gqYzSession, name: string, cfg: any, opt: { wrong?: boolean; nudge?: boolean } = {}): string => {
  const left = Math.max(0, s.tries - s.used);
  const who = gqTx.name(name || s.name || '');
  const at = gqUi.at(s.uid);
  const out: string[] = [];
  if (at) out.push(at, '');
  if (opt.nudge) {
    out.push(gqUi.h1('验证还没完成'), '');
    out.push(gqUi.quote(`还剩 ${left} 次机会 · ${gqTx.clock(s.expireAt)} 前完成`), '');
    out.push(gqUi.h2(raw(s.question)), '');
  } else {
    out.push(gqUi.h2(`入群验证${who ? ' · ' + who : ''}`), '');
    if (opt.wrong) out.push(`✕ 答错了 · 还剩 ${gqUi.b(left + ' 次')}`, '');
    out.push(gqUi.h1(raw(s.question)), '');
  }
  if (s.ext === '蓝字交互') {
    // 「任意一个」会被读成「随便点哪个都行」，必须说死点哪一个
    out.push(s.mode === '随机算式' ? '点下面正确的那个，也可以直接发答案' : '点下面和题目一样的那个，也可以直接发答案');
    out.push('');
    for (const r of yzQuestion.rows(s.options, (label, i) => gqTx.link(label, 'rqyz答' + s.token + i))) out.push(r);
  } else if (s.ext === '禁言按钮') {
    out.push('点下方正确答案的按钮，答对即解除禁言');
  } else {
    out.push('直接发送答案即可');
  }
  // 次数只出现一次：首卡写在截止行，答错卡写在错误行，催办写在引用里
  if (opt.nudge) out.push('');
  else if (opt.wrong) out.push('', gqUi.row(`${gqTx.clock(s.expireAt)} 前完成`));
  else out.push('', gqUi.row(`${gqTx.clock(s.expireAt)} 前完成`, `共 ${s.tries} 次机会`));
  out.push(gqUi.b(penalty(cfg)));
  return gqUi.join(out);
};

// 通报一律「头像 + 完整 openid + 文案」压在同一行，方便对号找人
const line = (ctx: any, s: gqYzSession, text: string): string => {
  const ava = gqAva.url(ctx, { member_openid: s.uid });
  return `${ava ? `![#32px #32px](${ava}) ` : ''}${gqUi.c(s.uid)} ${text}`;
};

// 提权后不再验证：群主 / 管理员 / 机器人不该被当成待验成员处罚
const promoted = async (ctx: any, s: gqYzSession): Promise<boolean> => {
  const role = await yzApi.userRole(ctx, s.gid, s.uid);
  return role === 'admin' || role === 'owner' || role === 'bot';
};

// 通报收尾时若此前被我们禁言过，必须解回来，否则会留下永久禁言
const punish = async (ctx: any, s: gqYzSession, kind: 'fail' | 'timeout'): Promise<void> => {
  const c = yzStore.getCfg(ctx, s.gid);
  const mode = kind === 'timeout' ? c.timeoutPunish : c.failPunish;
  const why = kind === 'timeout' ? '超时未验证' : '验证失败';
  let result = '仅通报，未处罚';
  let note = '';
  if (mode === '踢出') {
    const done = await yzApi.kick(ctx, s.gid, s.uid);
    result = done ? '已移出本群' : '移出没成功，检查机器人有没有「移除群成员」权限';
    // 验证优先于退群通知：标记这次踢人，后续 remove 事件不再报「退群」
    if (done) gqNotify.markVerifyKick(ctx, s.gid, s.uid, 'verify');
    // 本群退群自动拉黑生效时，同步写入本群黑名单并在通报里声明
    if (done) {
      const st = hmdStore.autoBlackAdd(ctx, s.gid, s.uid, '未通过入群验证');
      note = gqNotify.autoBlackNote(st, '未通过入群验证');
    }
  } else if (mode === '禁言') {
    const done = await yzApi.mute(ctx, s.gid, s.uid, c.muteMin * 60000);
    result = done ? `已禁言 ${c.muteMin} 分钟` : '禁言没成功，检查机器人有没有禁言权限';
  }
  if (s.muted && mode !== '禁言') await yzApi.unmute(ctx, s.gid, s.uid);
  await yzApi.send(ctx, s.gid, line(ctx, s, `${why} · ${result}${note ? ' · ' + note : ''}`));
};

export const yzSession = {
  // 重启后：还在有效期内的会话接着计时；已过期或上次连题目都没发出去的，只解禁、不处罚
  async restore(ctx: any): Promise<void> {
    const now = Date.now();
    const dead: gqYzSession[] = [];
    for (const s of yzStore.sessions(ctx)) {
      if (!s || !s.gid || !s.uid) continue;
      cancel(yzStore.key(s.gid, s.uid));
      if (!s.msgId || !(Number(s.expireAt) > now)) { dead.push(s); continue; }
      schedule(ctx, s);
    }
    for (const s of dead) {
      yzStore.delSession(ctx, s.gid, s.uid);
      // 禁言是我们下的，人却已经不在验证流程里了，必须解回来
      if (s.muted) await yzApi.unmute(ctx, s.gid, s.uid);
    }
  },

  // 卸载时停掉全部计时器：否则热重载后旧实例会把新实例刚建的会话判超时
  stop(): void {
    for (const k of new Set([...gqTimers.keys(), ...gqNudges.keys()])) cancel(k);
  },

  // 当前挂着的计时器数量（含过半提醒），自检用
  count(): number { return gqTimers.size + gqNudges.size; },

  // 取消单个验证：停表、删数据、撤题目、必要时解禁
  async abort(
    ctx: any, gid: string, uid: string,
    opts: { recall?: boolean; unmute?: boolean } = {},
  ): Promise<gqYzSession | null> {
    const s = yzStore.getSession(ctx, gid, uid);
    if (!s) return null;
    cancel(yzStore.key(gid, uid));
    yzStore.delSession(ctx, gid, uid);
    if (opts.recall !== false) await yzApi.recall(ctx, gid, s.msgId);
    if (s.muted && opts.unmute !== false) await yzApi.unmute(ctx, gid, s.uid);
    return s;
  },

  async start(ctx: any, gid: string, uid: string, name: string, cfg: any, joinAt = 0): Promise<void> {
    const key = yzStore.key(gid, uid);
    cancel(key);
    const q = yzQuestion.make(cfg.mode);
    const token = randomBytes(4).toString('hex');
    const expireAt = Date.now() + cfg.timeout * 1000;
    const s: gqYzSession = {
      gid, uid, jid: '', token,
      answer: q.answer, question: q.question,
      options: cfg.ext === '初始模式' ? [] : yzQuestion.options(q.answer, cfg.mode),
      mode: cfg.mode, ext: cfg.ext, tries: cfg.tries, used: 0,
      expireAt, msgId: '', muted: false,
      // 过半提醒的时间点在这里定死：后面答错重发也不会把它往后推
      nudgeAt: Date.now() + Math.round((expireAt - Date.now()) / 2), nudged: false,
      name: gqTx.s(name), joinAt,
    };
    if (cfg.ext === '禁言按钮') s.muted = await yzApi.mute(ctx, gid, uid, MUTE_MS);
    yzStore.setSession(ctx, s);
    const keyboard = cfg.ext === '禁言按钮' ? yzQuestion.keyboard(s.options, s.token) : undefined;
    s.msgId = await yzApi.send(ctx, gid, content(s, name, yzStore.getCfg(ctx, gid)), keyboard);
    yzStore.setSession(ctx, s);
    schedule(ctx, s);
  },

  async answer(ctx: any, s: gqYzSession, ok: boolean, userMsgId: string): Promise<void> {
    if (ok) return yzSession.pass(ctx, s);
    return yzSession.fail(ctx, s, userMsgId);
  },

  async pass(ctx: any, s: gqYzSession): Promise<void> {
    cancel(yzStore.key(s.gid, s.uid));
    yzStore.delSession(ctx, s.gid, s.uid);
    if (s.muted) await yzApi.unmute(ctx, s.gid, s.uid);
    // 通过了就把题目卡撤掉，别让带按钮的旧题留在群里
    await yzApi.recall(ctx, s.gid, s.msgId);
    // 开了进群通知就用通知替代「验证通过」，只响一次
    if (await gqNotify.onVerifyPass(ctx, s.gid, s.uid, s.name || '', Number(s.joinAt) || 0)) return;
    await yzApi.send(ctx, s.gid, line(ctx, s, `验证通过${s.muted ? ' · 禁言已解除' : ''}`));
  },

  async fail(ctx: any, s: gqYzSession, userMsgId: string): Promise<void> {
    if (await promoted(ctx, s)) return void yzSession.abort(ctx, s.gid, s.uid);
    await yzApi.recall(ctx, s.gid, s.msgId);
    if (userMsgId && s.ext !== '禁言按钮') await yzApi.recall(ctx, s.gid, userMsgId);
    s.used += 1;
    if (s.used >= s.tries) {
      cancel(yzStore.key(s.gid, s.uid));
      yzStore.delSession(ctx, s.gid, s.uid);
      await punish(ctx, s, 'fail');
      return;
    }
    if (s.ext !== '初始模式') s.options = yzQuestion.options(s.answer, s.mode);
    yzStore.setSession(ctx, s);
    const keyboard = s.ext === '禁言按钮' ? yzQuestion.keyboard(s.options, s.token) : undefined;
    s.msgId = await yzApi.send(ctx, s.gid, content(s, s.name || '', yzStore.getCfg(ctx, s.gid), { wrong: true }), keyboard);
    yzStore.setSession(ctx, s);
    schedule(ctx, s);
  },

  // 过半提醒：只发一次，题目照旧，横幅换成催办。先发新的再撤旧的，发不出去就保持原样
  async nudge(ctx: any, gid: string, uid: string): Promise<void> {
    const s = yzStore.getSession(ctx, gid, uid);
    if (!s || s.nudged) return;
    if (!(Number(s.expireAt) > Date.now())) return;
    const keyboard = s.ext === '禁言按钮' ? yzQuestion.keyboard(s.options, s.token) : undefined;
    const next = await yzApi.send(ctx, gid, content(s, s.name || '', yzStore.getCfg(ctx, gid), { nudge: true }), keyboard);
    // 发消息这段时间里人可能已经答对/被踢：会话没了就到此为止，别把它写回来
    const cur = yzStore.getSession(ctx, gid, uid);
    if (!cur || cur.token !== s.token) return;
    cur.nudged = true;
    if (next) {
      await yzApi.recall(ctx, gid, cur.msgId);
      cur.msgId = next;
    }
    yzStore.setSession(ctx, cur);
  },

  async expire(ctx: any, gid: string, uid: string): Promise<void> {
    const s = yzStore.getSession(ctx, gid, uid);
    if (!s) return;
    if (await promoted(ctx, s)) return void yzSession.abort(ctx, gid, uid);
    cancel(yzStore.key(gid, uid));
    yzStore.delSession(ctx, gid, uid);
    await yzApi.recall(ctx, gid, s.msgId);
    await punish(ctx, s, 'timeout');
  },
};
