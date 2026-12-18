// gq_entry: GF 插件生命周期出口
import { gqEvt } from './gq_core/gq_evt.ts';
import { gqHelp } from './gq_core/gq_help.ts';
import { gqInfo } from './gq_core/gq_info.ts';
import { gqJylb } from './gq_core/gq_jylb.ts';
import { gqSpjx } from './gq_core/gq_spjx.ts';
import { gqNotify } from './gq_core/gq_notify.ts';
import { gqSpam } from './gq_core/gq_spam.ts';
import { gqForbid } from './gq_core/gq_forbid.ts';
import { gqWjgl } from './gq_core/gq_wjgl.ts';
import { yzEvt } from './gq_yz/yz_evt.ts';
import { gqHmd } from './gq_hbmd/hmd_evt.ts';
import { registerWebUi, gqWebui } from './gq_webui.ts';

// 插件配置页：最高管理员名单，海外平台开关只认名单内的用户 id（标点可分隔多个）
export const plugin_config_ui = [
  {
    key: 'superAdmins',
    type: 'string',
    label: '最高管理员',
    description: '填写用户 ID，多个用逗号/分号/顿号/空格等标点分隔。名单内成员视同群管，可使用全部管理菜单；海外平台（TikTok/X/Telegram）开关仅名单内成员可切换。',
    placeholder: '如 9A7B...C1, 4D2E...F8',
    default: '',
  },
];

export async function plugin_init(ctx: any): Promise<void> {
  ctx?.logger?.info?.('[钙妻] 已加载，入群审核与入群验证待命');
  try { gqWebui.clearClipboards(ctx); } catch { /* 清理复制文件失败不影响启动 */ }
  try { registerWebUi(ctx); } catch (err: any) {
    ctx?.logger?.warn?.('[钙妻] WebUI 注册失败：' + (err?.message || String(err)));
  }
  try {
    await yzEvt.init(ctx);
  } catch (err: any) {
    ctx?.logger?.warn?.('[钙妻] 恢复待验会话失败：' + (err?.message || String(err)));
  }
  try { gqSpam.init(); } catch { /* 计时器起不来也不影响其他功能 */ }
}

// 卸载/热重载：把验证计时器全停掉。留着的话，旧实例醒来会把新实例的会话判成超时
export async function plugin_cleanup(ctx: any): Promise<void> {
  try { yzEvt.stop(); } catch { /* 清不掉也拦不住进程退出 */ }
  try { gqSpam.stop(); } catch { /* 同上 */ }
  ctx?.logger?.info?.('[钙妻] 已卸载，验证计时器已停');
}

export async function plugin_onmessage(ctx: any, ev: any): Promise<void> {
  if (!ev) return;
  yzEvt.seen(ev);
  // 黑名单成员发言：黑白名单生效且机器人能管就先踢走，后续指令与解析不再处理
  try { if (await gqHmd.check(ctx, ev)) return; } catch { /* 踢人异常不挡后续处理 */ }
  // 刷屏检测要在指令处理之前，命中的消息不再触发任何命令
  try { if (await gqSpam.check(ctx, ev)) return; } catch { /* 检测异常不挡后续指令 */ }
  try { if (await gqWjgl.check(ctx, ev)) return; } catch { /* 违禁检测异常不挡后续指令 */ }
  try { if (await gqForbid.check(ctx, ev)) return; } catch { /* 禁发检测异常不挡后续指令 */ }
  try { if (await gqHelp.handle(ctx, ev)) return; } catch { /* 主菜单失败不影响指令处理 */ }
  try { if (await gqInfo.handle(ctx, ev)) return; } catch { /* 获取我的信息失败不影响事件循环 */ }
  try { if (await gqHmd.handle(ctx, ev)) return; } catch { /* 黑白名单指令失败不影响事件循环 */ }
  try { if (await gqJylb.handle(ctx, ev)) return; } catch { /* 禁言查询失败不影响事件循环 */ }
  try { if (await gqForbid.handle(ctx, ev)) return; } catch { /* 禁发配置失败不影响事件循环 */ }
  try { if (await gqWjgl.handle(ctx, ev)) return; } catch { /* 违禁配置失败不影响事件循环 */ }
  try { if (await gqSpam.handle(ctx, ev)) return; } catch { /* 刷屏配置失败不影响事件循环 */ }
  try { if (await gqNotify.handle(ctx, ev)) return; } catch { /* 通知管理失败不影响事件循环 */ }
  try { if (await gqSpjx.handle(ctx, ev)) return; } catch { /* 视频解析失败不影响事件循环 */ }
  try { await gqEvt.msg(ctx, ev); } catch { /* 指令处理失败不影响事件循环 */ }
  try { await yzEvt.msg(ctx, ev); } catch { /* 入群验证消息处理失败不影响事件循环 */ }
}

export async function plugin_onevent(ctx: any, ev: any): Promise<void> {
  if (!ev) return;
  if (ev.t === 'GROUP_JOIN_REQUEST') {
    try {
      await gqEvt.one(ctx, ev);
    } catch (err: any) {
      ctx?.logger?.error?.('[钙妻] 申请处理失败：' + (err?.message || String(err)));
    }
    return;
  }
  if (ev.t === 'GROUP_MEMBER_ADD' || ev.t === 'GROUP_MEMBER_REMOVE') {
    try {
      await gqNotify.one(ctx, ev);
    } catch (err: any) {
      ctx?.logger?.error?.('[tz] 进群/退群通知处理失败：' + (err?.message || String(err)));
    }
  }
  if (ev.t === 'GROUP_MEMBER_ADD' || ev.t === 'GROUP_MEMBER_REMOVE' || ev.t === 'INTERACTION_CREATE') {
    try {
      await yzEvt.one(ctx, ev);
    } catch (err: any) {
      ctx?.logger?.error?.('[rqyz] 入群验证处理失败：' + (err?.message || String(err)));
    }
  }
}
