// gq_ava: 头像地址，直接用申请人的 member_openid
import fs from 'node:fs';
import path from 'node:path';
import { gqTx } from '../gq_util/gq_tx.ts';

export const gqAva = {
  url(ctx: any, ev: any): string {
    const direct = gqTx.url(ev?.avatar || ev?.author?.avatar);
    if (direct) return direct;
    const uid = gqTx.s(ev?.member_openid || ev?.author?.member_openid || ev?.author?.user_openid || ev?.union_openid);
    if (!uid) return '';
    let app = gqTx.s(ctx?.frameworkEnv?.appId || ctx?.frameworkEnv?.botAppId);
    if (!app) {
      const root = gqTx.s(ctx?.frameworkEnv?.projectRoot);
      if (root) {
        try {
          const cfg = JSON.parse(fs.readFileSync(path.join(root, 'data', 'connections.json'), 'utf8'));
          const conn = (cfg?.connections || []).find((c: any) => c?.type === 'qq_official' && c?.enable);
          app = gqTx.s(conn?.appId);
        } catch { /* 宿主配置不可读时留空 */ }
      }
    }
    if (app) return `https://q.qlogo.cn/qqapp/${app}/${uid}/640`;
    if (/^\d{5,}$/.test(uid)) return `https://q4.qlogo.cn/g?b=qq&nk=${uid}&s=640`;
    return '';
  },
};
