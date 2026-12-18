// gq_store: 按群保存审核规则，数据落在宿主分配的 dataPath
import path from 'node:path';
import { gqJson } from './gq_json.ts';

type gqRule = {
  on: boolean; mode: string; fail: string; ans: string[]; fuzzy: string[]; len: number;
  filters: string[]; daily: number; days: Record<string, Record<string, number>>;
};

const gqDef = (): gqRule => ({ on: false, mode: '字数', fail: '拒绝', ans: [], fuzzy: [], len: 0, filters: [], daily: 0, days: {} });

const gqMode = (m: string): string => {
  if (m === '答案' || m === '精准答案' || m === '模糊答案' || m === '准确' || m === '包含' || m === '准确多重' || m === '模糊多重') return '答案';
  return '字数';
};

const gqFix = (r: any): gqRule => {
  const out: any = { ...gqDef(), ...r };
  if (typeof out.ans === 'string') out.ans = out.ans ? [out.ans] : [];
  if (!Array.isArray(out.ans)) out.ans = [];
  if (!Array.isArray(out.fuzzy) || !out.fuzzy.length) out.fuzzy = Array.isArray(out.conds) ? out.conds : [];
  if (!Array.isArray(out.filters)) out.filters = [];
  out.mode = gqMode(String(out.mode || ''));
  if (!out.fail) out.fail = '拒绝';
  return out as gqRule;
};

export const gqStore = {
  file(ctx: any): string {
    const root = String(ctx?.dataPath || '').trim();
    return root ? path.join(root, 'rqsh.json') : '';
  },

  all(ctx: any): Record<string, any> {
    const v = gqJson.read<any>(gqStore.file(ctx), () => ({}));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  },

  save(ctx: any, data: Record<string, any>): void {
    gqJson.write(gqStore.file(ctx), data);
  },

  get(ctx: any, gid: string): gqRule {
    return gqFix(gqStore.all(ctx)[gid]);
  },

  edit(ctx: any, gid: string, fn: (r: gqRule) => string): string {
    const all = gqStore.all(ctx);
    all[gid] = gqFix(all[gid]);
    const msg = fn(all[gid]);
    gqStore.save(ctx, all);
    return msg;
  },
};
