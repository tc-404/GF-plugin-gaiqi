// gq_menuid: 各模块「上一次菜单」消息 id 落盘。
// 只放内存的话重启后旧菜单撤不掉，再点一次菜单就堆两条；这里按 模块 + 群 记最后一次。
import path from 'node:path';
import { gqJson } from './gq_json.ts';

const file = (ctx: any): string => {
  const root = String(ctx?.dataPath || '').trim();
  return root ? path.join(root, 'menuid.json') : '';
};

const all = (ctx: any): Record<string, any> => {
  const v = gqJson.read<any>(file(ctx), () => ({}));
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};

export const gqMenuId = {
  get(ctx: any, mod: string, gid: string): string {
    const m = all(ctx)[mod];
    return m && typeof m === 'object' ? String(m[gid] || '') : '';
  },

  set(ctx: any, mod: string, gid: string, id: string): void {
    const f = file(ctx);
    if (!f || !gid || !id) return;
    const data = all(ctx);
    const m = data[mod] && typeof data[mod] === 'object' ? data[mod] : {};
    m[gid] = id;
    data[mod] = m;
    gqJson.write(f, data);
  },
};
