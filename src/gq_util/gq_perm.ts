// gq_perm: 统一权限判断。群主/管理员，或插件配置页「最高管理员」名单里的用户。
// 所有管理菜单都走这里，不再各自抄一份 canManage。
import { gqTx } from './gq_tx.ts';
import { gqJson } from './gq_json.ts';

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

  superAdmins,
};
