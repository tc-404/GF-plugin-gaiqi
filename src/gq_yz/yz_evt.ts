// yz_evt: 入群验证事件与指令入口
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqAva } from '../gq_fmt/gq_ava.ts';
import { gqBack } from '../gq_util/gq_back.ts';
import { gqSend } from '../gq_core/gq_send.ts';
import { yzStore } from './yz_store.ts';
import { yzMenu } from './yz_menu.ts';
import { yzSession } from './yz_session.ts';
import { yzApi } from './yz_api.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';
import { hmdKick } from '../gq_hbmd/hmd_kick.ts';

const modes = ['随机数字', '随机算式', '随机字母'];
const exts = ['初始模式', '蓝字交互', '禁言按钮'];
const answerCmd = /^rqyz答([0-9a-f]{8})(\d{1,2})$/i;
const buttonData = /^yz([0-9a-f]{8})(\d{1,2})$/i;

// 蓝字 / 直答靠普通群消息回答案，而普通群消息要机器人开「接收所有消息」才收得到。
// 这里记一下本群到底收没收到过，让配置时和菜单上能说实话。
const fullSeen = new Set<string>();
const FULL_TIP = '本群还没收到过普通群消息：蓝字和直答要靠它回答案，去开放平台开「接收所有消息」，开不了就换「禁言按钮」';

export const yzEvt = {
  async init(ctx: any): Promise<void> { await yzSession.restore(ctx); },
  stop(): void { yzSession.stop(); },
  hasFull(gid: string): boolean { return fullSeen.has(gid); },
  // 普通群消息先记一笔，help 等提前接手的指令也不会漏掉「接收所有消息」的判断
  seen(ev: any): void {
    if (ev?.t === 'GROUP_MESSAGE_CREATE' && ev?.group_openid) fullSeen.add(gqTx.s(ev.group_openid));
  },

  async one(ctx: any, ev: any): Promise<void> {
    if (!ev) return;
    if (ev.t === 'INTERACTION_CREATE') return yzEvt.click(ctx, ev);
    if (ev.t === 'GROUP_MEMBER_REMOVE') return yzEvt.leave(ctx, ev);
    if (ev.t !== 'GROUP_MEMBER_ADD') return;
    const gid = gqTx.s(ev.group_openid);
    const uid = gqTx.s(ev.member_openid);
    if (!gid || !uid) return;
    if (!await yzApi.isAdmin(ctx, gid)) return;
    const cfg = yzStore.getCfg(ctx, gid);
    if (!cfg.on) return;
    // 黑白名单生效时：白名单免验证直接放行；黑名单不出题，能踢就直接踢（同级/更高或机器人无权限则跳过）
    const st = hmdStore.effective(ctx, gid, uid);
    if (st === 'white') return;
    if (st === 'black') {
      await hmdKick.kick(ctx, gid, [uid]);
      return;
    }
    if (cfg.exemptAllShut && await yzApi.allShut(ctx, gid)) return;
    if (yzStore.getSession(ctx, gid, uid)) return;
    await yzSession.start(ctx, gid, uid, gqTx.s(ev.username), cfg, Number(ev.timestamp) || 0);
  },

  // 退群：验证状态作废，旧题目撤回；禁言不动（人已走）
  async leave(ctx: any, ev: any): Promise<void> {
    if (!ev) return;
    const gid = gqTx.s(ev.group_openid);
    const uid = gqTx.s(ev.member_openid);
    if (!gid || !uid) return;
    await yzSession.abort(ctx, gid, uid, { unmute: false });
  },

  async click(ctx: any, ev: any): Promise<void> {
    if (Number(ev?.type) !== 11) return;
    const resolved = (ev?.data && ev.data.resolved) || {};
    const data = String(resolved.button_data || '');
    const m = data.match(buttonData);
    if (!m) return;
    await yzApi.ack(ctx, gqTx.s(ev?.id));
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.group_member_openid);
    if (!gid || !uid) return;
    const s = yzStore.findToken(ctx, m[1].toLowerCase());
    if (!s || s.gid !== gid || s.uid !== uid) return;
    if (s.expireAt <= Date.now()) return yzSession.expire(ctx, gid, uid);
    const i = Number(m[2]);
    // 越界选项（旧卡残留、手改 data）不答题也不扣次数
    if (!Number.isInteger(i) || i < 0 || i >= s.options.length) return;
    await yzSession.answer(ctx, s, s.options[i] === s.answer, '');
  },

  async msg(ctx: any, ev: any): Promise<void> {
    if (!ev) return;
    if (ev.t !== 'GROUP_AT_MESSAGE_CREATE' && ev.t !== 'GROUP_MESSAGE_CREATE') return;
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.author?.member_openid);
    if (!gid || !uid) return;
    yzEvt.seen(ev);
    let text = gqTx.s(ev?.content).replace(/^(?:<@!?[^>]*>\s*)+/, '').replace(/^\//, '').trim();

    const hit = text.match(answerCmd);
    if (hit) {
      const s = yzStore.findToken(ctx, hit[1].toLowerCase());
      if (!s || s.gid !== gid || s.uid !== uid) return;
      if (s.expireAt <= Date.now()) return yzSession.expire(ctx, gid, uid);
      const i = Number(hit[2]);
      if (!Number.isInteger(i) || i < 0 || i >= s.options.length) return;
      return yzSession.answer(ctx, s, s.options[i] === s.answer, gqTx.s(ev?.id));
    }

    const s = yzStore.getSession(ctx, gid, uid);
    if (s) {
      if (s.expireAt <= Date.now()) return yzSession.expire(ctx, gid, uid);
      const role = gqTx.s(ev?.author?.member_role);
      if (role === 'admin' || role === 'owner' || role === 'bot') {
        // 验证期间被提权：就地取消，不当成待验成员处罚
        await yzSession.abort(ctx, gid, uid);
      } else if (!/^rqyz/i.test(text)) {
        // 打字发答案一律认：蓝字和按钮只是便捷入口，不能让会打字的人反而被判错
        return yzSession.answer(ctx, s, text === s.answer, gqTx.s(ev?.id));
      }
    }

    if (!/^rqyz/i.test(text)) return;
    text = text.slice(4).replace(/^[\s:：]*/, '').trim();
    const compact = text.replace(/\s+/g, '');
    const reply = (msg: string): Promise<void> => gqSend.md(ctx, gid, msg);
    const take = (key: string): string => gqTx.s(text.slice(key.length).replace(/^[\s:：]*/, '')).trim();
    const canRead = gqPerm.canRead(ctx, ev);
    const canManage = gqPerm.canManage(ctx, ev);
    const page = async (build: (back: string) => string): Promise<void> => {
      const b = gqBack.make(gid, 'rqyz');
      const res = await gqSend.md(ctx, gid, build(b.link));
      gqBack.bind(b.token, gqSend.id(res));
    };

    // 点页脚：撤回那一屏，再把验证菜单重新摆出来（管理操作，普通成员不可用）
    const backHit = compact.match(/^回([0-9a-f]{8})$/i);
    if (backHit) {
      if (!canManage) return;
      const it = gqBack.take(backHit[1]);
      if (it && it.gid === gid && it.mid) await gqSend.recall(ctx, gid, it.mid);
      return reply(yzMenu.text(yzStore.getCfg(ctx, gid), yzEvt.hasFull(gid)));
    }

    if (!text || /^菜单$/i.test(compact)) {
      if (!canRead) return;
      return reply(yzMenu.text(yzStore.getCfg(ctx, gid), yzEvt.hasFull(gid)));
    }
    if (compact === '规则') {
      if (!canManage) return;
      const cfg = yzStore.getCfg(ctx, gid);
      const active = yzStore.sessions(ctx).filter((x) => x.gid === gid).length;
      return page((b) => yzMenu.rules(cfg, active, yzEvt.hasFull(gid), b));
    }
    if (compact === '功能介绍' || compact === '说明书') {
      if (!canRead) return;
      return page((b) => yzMenu.manual(b));
    }
    if (compact === '待验') {
      if (!canManage) return;
      const items = yzStore.sessions(ctx)
        .filter((x) => x.gid === gid)
        .map((x) => ({
          uid: x.uid,
          token: x.token,
          avatar: gqAva.url(ctx, { member_openid: x.uid }),
        }));
      return page((b) => yzMenu.wait(items, b));
    }

    // 以下全是改配置/取消验证的管理操作：普通成员只可看菜单/说明
    if (!canManage) return;
    const cancelHit = compact.match(/^取消([0-9a-f]{8})$/i);
    if (cancelHit) {
      const target = yzStore.findToken(ctx, cancelHit[1]);
      if (!target || target.gid !== gid) return reply(yzMenu.bad('这条取消链接已失效'));
      await yzSession.abort(ctx, gid, target.uid);
      return reply(yzMenu.done(`已取消验证 · ${gqUi.c(target.uid)}`));
    }

    if (compact.startsWith('开关')) {
      const v = compact.slice(2);
      if (v !== '开' && v !== '关') return reply(yzMenu.param('开关', '写开或关', 'rqyz开关开'));
      const on = v === '开';
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.on = on; }) && yzMenu.done(`入群验证已${v === '开' ? '开启' : '关闭'}`));
    }
    if (compact.startsWith('模式')) {
      const m = compact.slice(2);
      if (!modes.includes(m)) return reply(yzMenu.param('模式', '从 随机数字 / 随机算式 / 随机字母 里选一个', 'rqyz模式随机数字'));
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.mode = m; }) && yzMenu.done(`题目换成 ${m}`));
    }
    if (compact.startsWith('扩展')) {
      const e = compact.slice(2);
      if (!exts.includes(e)) return reply(yzMenu.param('扩展', '从 初始模式 / 蓝字交互 / 禁言按钮 里选一个', 'rqyz扩展蓝字交互'));
      const cfg = yzStore.editCfg(ctx, gid, (c) => { c.ext = e; });
      // 换到靠普通消息回答案的模式时，先把「收不到答案」这个坑说清楚
      const tip = e !== '禁言按钮' && !yzEvt.hasFull(gid) ? yzMenu.warn(FULL_TIP) : '';
      return reply(gqUi.lines(yzMenu.done(`交互换成 ${cfg.ext}`), tip));
    }
    if (compact.startsWith('次数')) {
      const v = take('次数');
      if (!/^\d+$/.test(v)) return reply(yzMenu.param('次数', '后面跟数字，至少 1', 'rqyz次数5'));
      const n = Math.max(1, Number(v));
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.tries = n; }) && yzMenu.done(`最多试 ${n} 次`));
    }
    if (compact.startsWith('时长')) {
      const v = take('时长');
      if (!/^\d+$/.test(v)) return reply(yzMenu.param('时长', '后面跟秒数，至少 10', 'rqyz时长300'));
      const n = Math.max(10, Number(v));
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.timeout = n; }) && yzMenu.done(`限时 ${n} 秒`));
    }
    if (compact.startsWith('失败处罚')) {
      const v = compact.slice(4);
      if (!['踢出', '禁言', '通报'].includes(v)) return reply(yzMenu.param('失败处罚', '从 踢出 / 禁言 / 通报 里选一个', 'rqyz失败处罚禁言'));
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.failPunish = v; }) && yzMenu.done(`验证失败改为 ${v}`));
    }
    if (compact.startsWith('超时处罚')) {
      const v = compact.slice(4);
      if (!['踢出', '禁言', '通报'].includes(v)) return reply(yzMenu.param('超时处罚', '从 踢出 / 禁言 / 通报 里选一个', 'rqyz超时处罚禁言'));
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.timeoutPunish = v; }) && yzMenu.done(`超时改为 ${v}`));
    }
    if (compact.startsWith('禁言分钟')) {
      const v = take('禁言分钟');
      if (!/^\d+$/.test(v)) return reply(yzMenu.param('禁言分钟', '后面跟分钟数，至少 1', 'rqyz禁言分钟60'));
      const n = Math.max(1, Number(v));
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.muteMin = n; }) && yzMenu.done(`处罚禁言 ${n} 分钟`));
    }
    // 新指令自己说清干什么；「免验」作为旧别名继续认
    if (compact.startsWith('全员禁言放行') || compact.startsWith('免验')) {
      const key = compact.startsWith('全员禁言放行') ? '全员禁言放行' : '免验';
      const v = compact.slice(key.length);
      if (v !== '开' && v !== '关') return reply(yzMenu.param(key, '写开或关', `rqyz${key}开`));
      const on = v === '开';
      return reply(yzStore.editCfg(ctx, gid, (c) => { c.exemptAllShut = on; }) && yzMenu.done(`全员禁言时${on ? '直接放行' : '照常验证'}`));
    }
    return reply(yzMenu.bad('没有这个指令 · 发 rqyz 看菜单'));
  },
};
