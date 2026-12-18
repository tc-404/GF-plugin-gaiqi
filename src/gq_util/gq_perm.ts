// gq_perm: 统一权限判断。群主/管理员，或插件配置页「最高管理员」名单里的用户。
// 管理/写操作走 canManage；普通成员只保留菜单/功能介绍这类入口走 canRead；
// 规则/列表/待审/待验/名单列表/词库等全部按 canManage 处理。
// 待验成员（有验证会话）与生效中的黑名单成员连 canRead 也不放行。
import { gqTx } from './gq_tx.ts';
import { gqJson } from './gq_json.ts';
import { yzStore } from '../gq_yz/yz_store.ts';
import { hmdStore } from '../gq_hbmd/hmd_store.ts';

const superAdmins = (ctx: any): Set<string> => {
  const out = new Set<string>();
  const cfgFile = String(ctx?.configPath || '').trim();
  if (!cfgFile) return out;
  // 最高管理员名单来自宿主配置页，改了要立即生效，不能吃 gqJson 的 1 秒读缓存
  const cfg = gqJson.read<any>(cfgFile, () => ({}), { fresh: true });
  const raw = cfg?.superAdmins ?? cfg?.最高管理员 ?? '';
  for (const part of String(raw).split(/[^0-9A-Za-z]+/)) {
    const id = part.trim().toUpperCase();
    if (id) out.add(id);
  }
  return out;
};

export const gqPerm = {
  role(ev: any): string {
    return gqTx.s(ev?.author?.member_role);
  },

  isGroupAdmin(ev: any): boolean {
    const role = gqPerm.role(ev);
    return role === 'admin' || role === 'owner';
  },

  isBot(ev: any): boolean {
    return gqPerm.role(ev) === 'bot';
  },

  isSuperAdmin(ctx: any, ev: any): boolean {
    const a = ev?.author ?? {};
    const ids = [a.member_openid, a.id, a.user_openid, a.union_openid]
      .map((v: unknown) => String(v ?? '').trim().toUpperCase()).filter(Boolean);
    if (!ids.length) return false;
    const list = superAdmins(ctx);
    return ids.some((id: string) => list.has(id));
  },

  // 群管/群主，或最高管理员名单内成员
  canManage(ctx: any, ev: any): boolean {
    return gqPerm.isGroupAdmin(ev) || gqPerm.isSuperAdmin(ctx, ev);
  },

  // 入口级只读权限：可看各模块菜单与功能介绍，不能改配置，也不能看规则/列表/名单。
  // 群主、管理员、最高管理员照旧；普通成员可用；待验成员与生效中的黑名单成员不可用。
  canRead(ctx: any, ev: any): boolean {
    if (gqPerm.canManage(ctx, ev)) return true;
    const gid = gqTx.s(ev?.group_openid);
    const uid = gqTx.s(ev?.author?.member_openid || ev?.member_openid);
    if (!gid || !uid) return false;
    if (yzStore.getSession(ctx, gid, uid)) return false;
    if (hmdStore.effective(ctx, gid, uid) === 'black') return false;
    return true;
  },

  superAdmins,
};
