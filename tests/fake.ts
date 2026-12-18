// fake: 假宿主。拦截 ctx.actions.call，把发出去的消息原样收下来。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plugin_init, plugin_onmessage, plugin_onevent } from '../src/gq_entry.ts';
import { gqSpjx } from '../src/gq_core/gq_spjx.ts';

export type Sent = { path: string; body: any; content: string; id: string };
export type Call = { path: string; method: string; body: any };

export const JOIN_LIST = [
  {
    member_openid: 'A1B2C3D4E5F60718293A4B5C6D7E8F90',
    join_request_id: 'JR1',
    username: '小明',
    apply_at: 1764840000,
    verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: '为什么想进群', answer: '想学点东西' }] },
  },
  {
    member_openid: 'B2C3D4E5F60718293A4B5C6D7E8F90A1',
    join_request_id: 'JR2',
    username: '**粗体**<qqbot-at-everyone />',
    apply_at: 1764840100,
    verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: '暗号', answer: '芝麻开门' }] },
  },
  {
    member_openid: 'C3D4E5F60718293A4B5C6D7E8F90A1B2',
    join_request_id: 'JR3',
    username: '阿强',
    apply_at: 1764840200,
    verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: '从哪知道的', answer: '朋友推荐' }] },
  },
];

export const makeHarness = () => {
  const sent: Sent[] = [];
  const all: string[] = [];
  const calls: Call[] = [];
  const roles = new Map<string, string>();
  let botStateRes: any = { member_role: 'admin', recv_msg_setting: 'all', allow_proactive_msg: true };
  let botStateErr = '';
  let muteMembers: any[] = Array.from({ length: 12 }, (_, i) => ({
    member_openid: `MUTE${String(i + 1).padStart(3, '0')}A4B5C6D7E8F9`,
    username: `禁言用户${i + 1}`,
    mute_expire_at: new Date(Date.now() + (i + 1) * 3600e3).toISOString(),
  }));
  let seq = 0;
  let blockSize = 5 * 1024 * 1024;
  let kickFail: Record<string, string> = {};
  let kickRate: Record<string, number> = {};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiaqi-'));

  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiaqi-cfg-'));
  const cfgFile = path.join(cfgDir, 'config.json');
  const ctx: any = {
    dataPath: tmp,
    configPath: cfgFile,
    frameworkEnv: { appId: '102000000' },
    logger: { info() {}, warn() {}, error() {} },
    actions: {
      async call(p: string, body: any) {
        const method = String(body?.__method || 'POST').toUpperCase();
        calls.push({ path: p, method, body });
        if (p.includes('/restrict_chat_setting') && method === 'POST' && body?.members?.[0]?.op === 'del') {
          const uid = String(body.members[0].member_openid || '');
          muteMembers = muteMembers.filter((m) => m.member_openid !== uid);
        }
        if (method === 'GET') {
          const ginfo = p.match(/\/groups\/([^/]+)\/info$/);
          if (ginfo) {
            return { data: {
              group_openid: ginfo[1], group_name: '测试群', group_member_num: 42, owner_openid: 'OWNER001',
            } };
          }
          const member = p.match(/\/groups\/[^/]+\/members\/([^/?]+)/);
          if (member) {
            return { data: {
              member_openid: member[1], member_role: roles.get(member[1]) || 'member',
              username: '测试用户' + member[1].slice(0, 4), joined_at: '2026-12-01T10:11:12+08:00',
            } };
          }
          if (p.includes('/bot_state')) {
            if (botStateErr) throw new Error(botStateErr);
            return { data: botStateRes };
          }
          if (p.includes('/restrict_chat_setting')) return { data: { global_rule: { mode: 'none' }, members: muteMembers } };
          if (p.includes('join_request_list')) return { data: { list: JOIN_LIST, next_cursor: '' } };
          return { data: {} };
        }
        if (p.endsWith('/messages') && body && (body.msg_type === 2 || body.msg_type === 7)) {
          const content = String(body.markdown?.content ?? body.content ?? '');
          const id = 'm' + ++seq;
          sent.push({ path: p, body, content, id });
          all.push(content);
          return { id };
        }
        if (p.endsWith('/upload_prepare')) {
          const size = Number(body?.file_size || 0);
          const parts = Math.max(1, Math.ceil(size / blockSize));
          return {
            upload_id: 'UP' + ++seq,
            block_size: String(blockSize),
            parts: Array.from({ length: parts }, (_, i) => ({
              index: i + 1, presigned_url: 'https://cos.test/part/' + i, block_size: String(blockSize),
            })),
            upload_config: { concurrency: 1, retry_timeout: 300, retry_delay: 1 },
          };
        }
        if (p.endsWith('/upload_part_finish')) return {};
        if (p.endsWith('/batch_remove_members')) {
          const ids: string[] = Array.isArray(body?.member_openids) ? body.member_openids : [];
          if (ids.some((id) => (kickRate[id] || 0) > 0)) {
            for (const id of ids) if ((kickRate[id] || 0) > 0) kickRate[id] -= 1;
            throw new Error('HTTP 400 [正式] https://api.sgroup.qq.com/v2/groups/G1/batch_remove_members 请求过于频繁，触发频控');
          }
          const bad = ids.find((id) => kickFail[id]);
          if (bad) throw new Error(kickFail[bad]);
          return { remove_members_result: 'success' };
        }
        if (p.endsWith('/files') && method === 'POST') return { file_info: 'FI' + ++seq, ttl: 300 };
        return { id: 'x' + ++seq };
      },
    },
  };

  const CMD = (text: string, uid = 'ADMIN1', role = 'admin', type = 'GROUP_MESSAGE_CREATE') => ({
    t: type,
    id: 'E' + ++seq,
    content: text,
    group_openid: 'G1',
    author: { member_openid: uid, member_role: role, nickname: '管理员' },
  });

  return {
    ctx,
    sent,
    all,
    calls,
    roles,
    tmp,
    CMD,
    setBotState(v: any): void { botStateRes = v; },
    setBotStateError(msg: string): void { botStateErr = msg; },
    setMuteMembers(v: any[]): void { muteMembers = v; },
    setBlockSize(n: number): void { blockSize = n; },
    setKickFail(map: Record<string, string>): void { kickFail = map; },
    setKickRate(map: Record<string, number>): void { kickRate = map; },
    async init(): Promise<void> {
      await plugin_init(ctx);
    },
    // 一次事件可能触发多条消息，返回最后一条
    // spjx 的最终输出（视频/PDF/音频）已改为后台任务，测试仍等它收尾后再断言
    async run(ev: any): Promise<string> {
      const before = sent.length;
      await plugin_onmessage(ctx, ev);
      await plugin_onevent(ctx, ev);
      await gqSpjx.waitIdle();
      return sent.length > before ? sent[sent.length - 1].content : '';
    },
    setSuperAdmins(ids: string): void {
      fs.writeFileSync(cfgFile, JSON.stringify({ superAdmins: ids }), 'utf8');
    },
    close(): void {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(cfgDir, { recursive: true, force: true });
    },
  };
};
