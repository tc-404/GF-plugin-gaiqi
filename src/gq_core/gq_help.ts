// gq_help: help 主菜单，只给两个蓝字入口，不写标题和说明
import { gqTx } from '../gq_util/gq_tx.ts';
import { gqPerm } from '../gq_util/gq_perm.ts';
import { gqUi } from '../gq_fmt/gq_ui.ts';
import { gqMem } from '../gq_util/gq_mem.ts';
import { gqSend } from './gq_send.ts';

// 每个类型下的蓝字一行最多三个，用普通字符 | 分隔
const links = (items: [string, string][]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < items.length; i += 3) {
    out.push(items.slice(i, i + 3).map(([label, cmd]) => gqTx.link(label, cmd)).join(' | '));
  }
  return out;
};

export const gqHelp = {
  menu(): string {
    return gqUi.lines(
      gqUi.b('群管类'),
      ...links([
        ['入群验证', 'rqyz'],
        ['入群审核', 'rqsh'],
        ['禁言查询', 'jylb'],
        ['刷屏检测', 'spjc'],
        ['禁发管理', 'jf'],
        ['黑白名单', 'hbmd'],
        ['违禁管理', 'wjgl'],
      ]),
      gqUi.hr,
      gqUi.b('工具类'),
      ...links([['视频解析', 'spjx']]),
      gqUi.hr,
      gqUi.b('其他类'),
      ...links([['进退通知', 'group_jt'], ['获取我的信息', '获取我的信息']]),
    );
  },

  // 返回 true 表示 help 已被吃掉，后续 rqsh / rqyz 指令处理不再接手
  async handle(ctx: any, ev: any): Promise<boolean> {
    if (!ev) return false;
    if (ev.t !== 'GROUP_AT_MESSAGE_CREATE' && ev.t !== 'GROUP_MESSAGE_CREATE') return false;
    const text = gqTx.s(ev?.content).replace(/^(?:<@!?[^>]*>\s*)+/, '').replace(/^\//, '').trim();
    if (!/^help$/i.test(text)) return false;
    const gid = gqTx.s(ev?.group_openid);
    if (!gid) return true;
    gqMem.put(gid, gqTx.s(ev?.id));
    if (gqPerm.canManage(ctx, ev)) await gqSend.md(ctx, gid, gqHelp.menu());
    return true;
  },
};
