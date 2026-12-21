# GF-plugin-钙妻（钙妻）— 开发者文档

> 面向**源码持有者与二次开发者**。
> 如果你只是插件使用者，请阅读 `插件文档.md`（会随发布包一起分发）；本文件讲内部机制、构建流程与发布方式。

QQ 官方机器人群管套件：入群审核 / 入群验证 / 违禁词 / 禁发 / 刷屏检测 / 黑白名单 / 视频解析 / 进退通知，附带一个原生 WebUI 配置后台。

- 插件 ID：`GF-plugin-钙妻`
- 版本：0.5.1
- 作者：tc-404
- 技术栈：TypeScript（esbuild 打成单文件 `index.mjs`，跑在咔咔珂宿主的 Node 环境）+ 原生 JS 单文件 WebUI（无框架）
- 运行时依赖：无（`@jsquash/webp` / `omggif` / `pngjs` 全部打进 `index.mjs`）

---

## 1. 目录结构

```
官方 - 钙妻/
├── src/
│   ├── gq_entry.ts              # 生命周期出口：plugin_init / plugin_cleanup / plugin_onmessage / plugin_onevent
│   ├── gq_webui.ts              # WebUI 后台接口：按群读取/保存 8 个分区配置、复制粘贴剪贴板
│   ├── gq_core/                 # 群管核心（审核/验证/黑白名单之外的功能与公共设施）
│   │   ├── gq_cmd.ts            # rqsh 指令入口 + 待审/人工处理口令
│   │   ├── gq_audit.ts          # 审核判定（字数/答案、过滤词、每日上限）与审批接口
│   │   ├── gq_evt.ts            # GROUP_JOIN_REQUEST 事件处理（自动处置 / 人工卡片）
│   │   ├── gq_manual.ts         # 人工处理卡片（随机口令）
│   │   ├── gq_wait.ts           # 待审申请分页列表
│   │   ├── gq_send.ts           # Markdown 发送：被动优先 / msg_seq 重试 / 降级主动
│   │   ├── gq_help.ts           # help 主菜单（群管 / 工具 / 其他三个分区 10 个入口）
│   │   ├── gq_info.ts           # 「获取我的信息」（群聊 / 私聊）
│   │   ├── gq_jylb.ts           # 禁言查询 / 解禁
│   │   ├── gq_forbid.ts         # 禁发管理（9 类消息识别）
│   │   ├── gq_wjgl.ts           # 违禁管理（模糊/精准词库）
│   │   ├── gq_spam.ts           # 刷屏检测（短/长双窗口）
│   │   ├── gq_notify.ts         # 进退通知（模板变量渲染）+ 退群自动拉黑联动
│   │   ├── gq_spjx.ts           # 视频解析（8 平台、图集 PDF、音频、分片上传）
│   │   ├── gq_pdf.ts            # 纯 Node PDF 合成（JPEG 直通 / PNG·WebP·GIF 解码重编码）
│   │   ├── gq_imgsize.ts        # 图片尺寸探测
│   │   ├── gq_webp_wasm.ts      # WebP 解码 wasm 的 base64 内联常量（生成物，勿手改）
│   │   └── kakake-parse.mjs     # 宿主 src/tools/media/parse-media.ts 的打包产物（生成物，勿手改）
│   ├── gq_yz/                   # 入群验证
│   │   ├── yz_evt.ts            # 入群/退群/按钮事件与 rqyz 指令入口
│   │   ├── yz_session.ts        # 验证会话：计时、答题、重发、过半提醒、超时处罚
│   │   ├── yz_question.ts       # 题目生成与 3x4 选项/键盘
│   │   ├── yz_api.ts            # 官方接口封装（身份、禁言、踢人、全体验证时段判断）
│   │   ├── yz_store.ts          # 配置与会话落盘（rqyz.json）
│   │   └── yz_menu.ts           # 菜单 / 规则 / 待验列表 / 功能介绍
│   ├── gq_hbmd/                 # 黑白名单
│   │   ├── hmd_evt.ts           # hbmd 指令 + 无前缀指令（踢人、添加/删除/清空/列表/查黑白）+ 黑名单发言即踢
│   │   ├── hmd_kick.ts          # 统一踢人封装：分批、二分重试、超频等待、身份过滤
│   │   ├── hmd_menu.ts          # 菜单 / 手册 / 分页列表 / 查黑白结果
│   │   └── hmd_store.ts         # 全局 + 单群名单（hbmd.json），优先级与互斥转移
│   ├── gq_fmt/                  # 输出排版（QQ Markdown 约束）
│   │   ├── gq_ui.ts             # 标题、引用、加粗、行内代码、at、列对齐
│   │   ├── gq_menu.ts           # rqsh 菜单 / 规则页 / 功能介绍 / 回执
│   │   ├── gq_ava.ts            # 头像直链拼接
│   │   └── gq_md.ts             # 入群申请卡片排版（人工处理卡片复用）
│   └── gq_util/                 # 基础设施
│       ├── gq_tx.ts             # 文本归一/转义、蓝字链接（mqqapi inlinecmd）
│       ├── gq_tz.ts             # 北京时间（Asia/Shanghai）统一格式化
│       ├── gq_json.ts           # JSON 读写：mtime 缓存 + 1 秒 stat 节流 + 原子写
│       ├── gq_perm.ts           # 统一权限：群主/管理员/最高管理员名单
│       ├── gq_store.ts          # rqsh.json 读写
│       ├── gq_mem.ts            # 每群最近消息 mid、事件去重
│       ├── gq_pending.ts        # 人工处理随机口令（30 分钟）
│       ├── gq_back.ts           # 分页返回口令（页脚"返回菜单"）
│       └── gq_menuid.ts         # 各菜单最后一次消息 id（刷新时原地撤回旧菜单）
├── webui/admin.html             # 后台页面（单文件，原生 JS）
├── tests/
│   ├── fake.ts                  # 假宿主：拦截 ctx.actions.call 收消息、模拟 QQ 接口
│   ├── fmt.test.ts              # 全量回归测试（120 个用例 / 590 条消息断言）
│   └── preview.ts               # 生成排版对照页 preview.html（调试用，产物已 gitignore）
├── build.mjs                    # 构建脚本（有宿主 / 无宿主两种模式，见第 7 节）
├── pack.py                      # 发布打包：GF-plugin-钙妻-v<version>.zip（顶层 GF-plugin-钙妻/）
├── package.json / package-lock.json / plugin.json
├── build.bat / test.bat / preview.bat
├── .github/workflows/release.yml
├── .gitignore
├── README.md                    # 本文件（开发者）
└── 插件文档.md                  # 面向使用者的文档（随发布包分发）
```

构建产物目录 `dist/`（发布包内容）：

```
dist/
├── index.mjs                    # esbuild 打包后的插件入口
├── package.json
├── plugin.json
├── 插件文档.md
└── webui/admin.html
```

---

## 2. 快速开始

```bash
npm ci                # 安装依赖（含 esbuild 开发依赖）
npm test              # 全量回归测试（120 用例 / 590 条消息断言）
npm run build         # node build.mjs → dist/（本地找到 kakake 宿主时还会更新宿主目录）
python pack.py        # 生成 GF-plugin-钙妻-v0.5.1.zip
```

Windows 可用快捷脚本：`build.bat`（本地完整构建）、`test.bat`（跑测试）、`preview.bat`（生成并打开 `preview.html` 排版对照页）。

### 构建的两种模式

`build.mjs` 会优先找 kakake 宿主（环境变量 `KAKAKE_ROOT` → 同级/祖先目录的 `kakake/`，需包含 `src/tools/media/parse-media.ts` 与 `node_modules/esbuild`、`adm-zip`）：

- **找到宿主（本地开发）**：重建 `src/gq_core/kakake-parse.mjs` → 打包 `dist/index.mjs` → 复制配置与 WebUI → 用 adm-zip 生成 `GF-plugin-钙妻.zip` → 同步到宿主 `plugins/GF-plugin-钙妻` 和 `plugins_two/{appId}/GF-plugin-钙妻`（运行实例）。
- **找不到宿主（GitHub Actions 等干净环境）**：改用本仓库 `devDependencies` 的 esbuild 打包 → 沿用仓库里已提交的 `src/gq_core/kakake-parse.mjs`（仅确认存在）→ 跳过本地 zip 与宿主部署，只产出 `dist/`，交给 `pack.py` 打成带版本号的发布包。

> 升级宿主解析器时，必须在有宿主的机器上跑一次 `build.bat`，把更新后的 `src/gq_core/kakake-parse.mjs` 提交进仓库，否则 CI 打出的包还是旧解析器。

---

## 3. 运行时架构

### 3.1 生命周期

- `plugin_init(ctx)`：清理上次遗留的 WebUI 剪贴板文件 → 注册 WebUI 页面与接口 → 恢复未过期的验证会话并续计时 → 启动刷屏检测的定时清理（`unref`，不阻止退出）。
- `plugin_cleanup(ctx)`：停掉验证计时器（`yzSession.stop()`）与刷屏清理定时器（`gqSpam.stop()`），避免热重载后旧实例把新实例的会话判超时。

### 3.2 `plugin_onmessage` 处理顺序

每条群消息按固定顺序过一遍，任何一步返回 `true` 即停止后续处理（每步独立 try/catch，异常不影响其他功能）：

1. `yzEvt.seen(ev)`：记下本群收到过普通群消息（判断「接收所有消息」是否已开）
2. `gqHmd.check`：黑名单成员发言 → 撤回并踢出（机器人身份需严格高于对方）
3. `gqSpam.check`：刷屏检测（命中即撤回/禁言/通知，并吞掉后续指令）
4. `gqWjgl.check`：违禁词（模糊/精准）
5. `gqForbid.check`：禁发类型
6. `gqHelp.handle`：`help` 主菜单
7. `gqInfo.handle`：`获取我的信息`（群聊/私聊）
8. `gqHmd.handle`：`hbmd` 前缀指令 + 无前缀指令（踢人 / 黑白名单增删查）
9. `gqJylb.handle`：`jylb` 禁言查询
10. `gqForbid.handle`：`jf` 禁发配置
11. `gqWjgl.handle`：`wjgl` 违禁配置
12. `gqSpam.handle`：`spjc` 刷屏配置
13. `gqNotify.handle`：`group_jt` 进退通知
14. `gqSpjx.handle`：`spjx` 指令 + 裸链接自动解析
15. `gqEvt.msg` → `gqCmd.handle`：`rqsh` 审核指令与人工口令
16. `yzEvt.msg`：`rqyz` 指令、验证答案与蓝字/按钮答题

`plugin_onevent` 按事件类型分派：

- `GROUP_JOIN_REQUEST` → `gqEvt.one`（按审核规则自动通过/拒绝，或发人工卡片）
- `GROUP_MEMBER_ADD` / `GROUP_MEMBER_REMOVE` → `gqNotify.one`（进退通知、退群自动拉黑、踢人标记）
- `GROUP_MEMBER_ADD` / `GROUP_MEMBER_REMOVE` / `INTERACTION_CREATE` → `yzEvt.one`（发起验证、退群作废、按钮答题）

### 3.3 权限模型（`gqPerm`）

- 群主 / 管理员：事件里的 `author.member_role` 为 `owner` / `admin`。
- 最高管理员：插件配置页 `superAdmins` 字段（存储在宿主 `configPath` 指向的配置文件里，按非字母数字分隔，大小写不敏感），匹配 `member_openid / id / user_openid / union_openid` 任意一个。
- 所有管理/写操作（开关、参数、审批、踢人、解禁、取消验证、名单增删等）统一走 `gqPerm.canManage(ctx, ev)`；**仅最高管理员**可操作：全局黑白名单开关/名单增删、视频解析的海外平台开关（TikTok / X / Telegram）。
- 普通群成员可直接用的只读入口仅限 `help` 主菜单、各模块菜单与功能介绍、`jylb` 禁言查询（`gqPerm.canRead`，能看不能改）；待验成员（`yzStore.getSession` 有会话）与生效中的黑名单成员连菜单也不可用；`canManage` 为 true 的直接放行。
- 明细页与写操作统一按 `canManage` 处理，普通成员发送静默忽略：`rqsh` 的规则/列表、待审列表及翻页、页脚回；`rqyz` 的规则、待验列表、页脚回；`hbmd` 的名单列表与查黑白；`wjgl` 的列表/词库/违禁词；以及所有开关与参数修改。
- `hbmd` 菜单按 `isSuperAdmin / isGroupAdmin` 显示（有权）/（无权），普通成员打开时两项均为无权；菜单里所有开关/名单蓝字普通成员点了发送也不生效。
- 最高管理员名单用 `gqJson.read(..., { fresh: true })` 读取，配置文件一改立刻生效，不吃读缓存。

### 3.4 数据落盘（`ctx.dataPath`）

| 文件 | 归属 | 内容 |
| --- | --- | --- |
| `rqsh.json` | `gq_store.ts` | 入群审核：每群规则 + 每日计数 `days` |
| `rqyz.json` | `yz_store.ts` | 入群验证：`groups` 配置 + `sessions` 会话（重启恢复用） |
| `tz.json` | `gq_notify.ts` | 进退通知开关与文案 |
| `spjx.json` | `gq_spjx.ts` | 视频解析：每群开关、平台、PDF/音频/大视频 |
| `spam.json` | `gq_spam.ts` | 刷屏检测：双窗口、禁言/撤回/通知 |
| `forbid.json` | `gq_forbid.ts` | 禁发管理：9 类开关、方式、禁言时长 |
| `wjgl.json` | `gq_wjgl.ts` | 违禁管理：词库、方式、禁言时长 |
| `hbmd.json` | `hmd_store.ts` | 黑白名单：全局 + 每群（含理由、退群自动拉黑开关） |
| `webui_copy_<分区>.json` | `gq_webui.ts` | WebUI 复制粘贴的剪贴板（启动时清理） |

`gqJson` 负责统一读写：

- 读：按 `mtimeMs + size` 缓存解析结果；命中后 **1 秒内不再 `statSync`**（文件不存在也缓存为负结果，避免热路径反复 ENOENT）；外部改动最多延迟 1 秒生效，传 `{ fresh: true }` 可绕过节流立刻校验。
- 写：**临时文件 + `rename` 原子替换**（同目录），杜绝半截 JSON；`rename` 被占用失败时退回直接写并清理临时文件；写完刷新缓存，`read` 立刻拿到新值。
- 读失败/文件损坏只返回 `fallback()`，不会把旧缓存当数据写回覆盖原文件。

### 3.5 时区

所有面向用户的时间与跨天判断统一走 `gq_util/gq_tz.ts`（`Intl.DateTimeFormat` + `timeZone: 'Asia/Shanghai'`，`hourCycle: 'h23'`），不跟随宿主进程时区：

- `gqTz.day()`：北京时间 YYYY-MM-DD，**入群审核每日上限按它跨天**（不是 UTC 午夜）。
- `gqTx.time / clock`、`gq_notify` 的时间变量、`gq_jylb` 的禁言到期时间、`gq_spjx` 失败兜底时间、`yz_api` 的禁言时段规则判断全部经由它输出。
- 源码里不要再出现 `getHours()` / `toLocaleDateString()` 这类本地时区格式化。

### 3.6 发送链路（`gqSend`）

- `gqMem` 记住每群最近一条消息的 `id`（3 分钟有效）；优先用它走**被动回复**。
- 同一 `msg_id` 的 `msg_seq` 自增（上限 50，超过则不再携带 `msg_id`）；遇到去重/越权/过期类错误换 seq 重试最多 4 次，仍失败则**降级主动消息**。
- `gqSend.recall` 静默撤回，失败直接跳过（超窗口/无权限）。
- 每条消息最多回复 50 次是平台限制，`nextSeq` 的 200 条上限清空靠失败重试兜底。

### 3.7 黑白名单（`hmd_store`）

- 优先级：**全局白 > 全局黑 > 本群白 > 本群黑**；同一级黑白互斥，`add` 时会自动从对面名单移出并转移理由。
- 两个开关相互独立：`globalOn` 只管全局名单，`groups[gid].on` 只管本群名单，只解析已开启开关对应的名单。
- 联动点：
  - 群消息：黑名单成员发言 → `hmd_evt.check` 踢人+撤回（机器人需管理员且身份高于对方）。
  - 加群审核：`gq_audit.check` 白名单直接通过、黑名单直接拒绝。
  - 入群验证：白名单免验、黑名单直接踢。
  - 进退通知：黑名单成员进群不报喜、机器人主动踢人不发退群通知。
  - 退群自动拉黑（`autoBlack` 且本群开关开）：主动退群/被动退群/验证未通过都会被记入本群黑名单并带原因，白名单受保护。
  - 白名单豁免刷屏/禁发/违禁/视频解析检测。

### 3.8 入群验证状态机（`yz_session`）

- 会话存 `rqyz.json`，字段含题目、答案、选项、token、已用次数、`expireAt`、`nudgeAt`、`msgId`、`muted` 等。
- 面板：`蓝字交互` / `初始模式` 靠普通群消息回答案（需机器人开「接收所有消息」）；`禁言按钮` 靠并发的 3x4 按钮事件（`INTERACTION_CREATE`），不依赖普通消息。
- `禁言按钮` 模式进群先禁言近 30 天（`MUTE_MS`），通过或取消时解禁；`rqyz待验` 可逐个取消。
- 计时器：到期 `expire` 按 `timeoutPunish` 处罚；`nudgeAt`（过半）发一次带 @ 的提醒，重发题目不推迟它；`stop()` 在卸载时清空全部计时器。
- 重启恢复（`restore`）：未过期的会话续计时；已过期或上次没发出题目的只解禁、不处罚。
- 验证期间被提为管理员/群主/机器人：自动取消验证，不当成待验成员处罚。
- 待验成员的消息被刷屏/违禁/禁发/视频解析全部豁免，交给验证答题。

### 3.9 视频解析（`gq_spjx`）

- 入口：`spjx` 指令走 `handle` 前段的指令分支；裸链接在 `cfg.on` 时自动识别，不要求 @。
- 链接提取：通用 URL、BV/av/ep/ss、t.me、小红书链接四类正则，**单条消息最多 10 条有效链接**（出现第 11 条才标截断）。
  - 已经包在 URL 里的裸 BV/av/ep/ss 号不再单独抽出（否则 `bilibili.com/video/BV...` 会被拆成「完整 URL + BV 号」解析两遍）。
  - `linkKey` 对 B 站链接按内容 ID 归一（`/video/BV…`、`/video/av…`、`/bangumi/play/ep|ss…` 与裸号同 key），同一条视频带不同分享参数也只解析一次；其余平台沿用去协议头/域名前缀/尾斜杠+小写。
- 平台能力门控：`supported(key)` 用 `CAP_PROBE` 试探打包进来的 `kakake-parse.mjs` 的 `detectPlatform`，解析器不支持的平台不进菜单、不接指令、不处理链接。
- B站短链预处理：`b23.tv` 等先由插件自己跟随跳转（`expandBiliShort`，最多 5 跳、只放行 B 站/短链域名白名单）拿到完整内容链接再交给解析器；展开失败原样交回解析器兜底。解析器自带短链跳转失败时会吞掉原因、报成「未找到 BV 号」。
- 流程：每个平台并发 `parseMedia(token)` → 结果汇入报告队列（按原消息链接顺序排序，合并成一条报告发送）→ 每条结果各自后台发最终输出（PDF 图集 → 视频 → 音频，谁先完成谁先发）。
  - 最终输出用 `trackJob` 挂后台队列，`handle` 发完报告就返回，**不等视频下载/分片上传**（宿主对 `plugin_onmessage` 有 30 秒超时，超时后同群后续消息会延迟派发；测试用 `gqSpjx.waitIdle()` 等收尾）。
- 大视频阈值：`VIDEO_SOFT = 30MB`（超过按 `bigVideo` 配置：默认发链接，可改走文件）、`VIDEO_HARD = 200MB`（无论如何只发链接）。下载前先 `HEAD` 探 `Content-Length`，超限不落内存。
- 上传：≤5MB 二进制直传 `/files`；>5MB 走 `upload_prepare → 顺序 PUT 预签名 URL → upload_part_finish → 合并`，严格串行（官方默认并发 1，并发会 500），单片失败重试 3 次。
- 视频格式：按文件头嗅探，只有 mp4 走 `file_type=2` 视频，其余（webm/mov 等）按 `file_type=4` 文件发。
- 图集 PDF：开启 `pdf` 且有效图片 ≥2 张时合成 PDF 发文件，失败补发图片网格兜底。
- 豁免：黑名单不解析；待验成员不解析（消息继续走验证答题）；白名单照常解析（只豁免刷屏/禁发/违禁检测）。

---

## 4. 排版与文案约束

QQ Markdown 有几条硬限制，`gq_ui` / `gq_tx` 已经封装好，新增文案请遵守：

- 不用 `###` 及更深的标题（主标题 `##`，次标题 `#` 或 `-` 列表）。
- 代码块 ` ``` ` 只出现在「功能介绍」里，且必须闭合。
- 引用块用 `> `；分隔线用 `***`；行尾不能有多余空格；不能有连续 3 个以上空行；不要用 4 空格缩进（会被当代码块）。
- 行内图片用 `![alt#宽px #高px](url)` 指定尺寸。
- 蓝字按钮链接用 `[文字](mqqapi://aio/inlinecmd?command=...&enter=false&reply=false)`（`gqTx.link`）——**点蓝字只是把指令填进输入框，需要用户自己发送**。
- 用户可控内容一律经 `gqTx.md`（行内转义）或 `gqTx.name`（剔除 markdown 符号）输出；`gqSpjx` 标题用 `escapeMd`。
- `npm test` 的最后一条「全量扫描」会拦住所有踩坑的消息，改完文案必须跑一遍。

---

## 5. 测试

- 入口：`tests/fmt.test.ts`（`npm test` / `test.bat`），运行在 `node --experimental-strip-types`（Node 22+）。
- `tests/fake.ts` 提供假宿主：`makeHarness()` 造一个 `ctx`，拦截 `actions.call` 把发出的消息收进 `sent`，模拟 `/messages`、`/files`、`/upload_prepare`、`/batch_remove_members`、`/restrict_chat_setting`、`/members/{uid}`、`/bot_state` 等接口；`CMD(text, uid, role, type)` 构造群消息事件；`run(ev)` 依次走 `plugin_onmessage` + `plugin_onevent`，返回最后一条消息。
- 当前规模：**120 个用例 / 590 条消息断言**，覆盖所有功能分区、权限、事件流、WebUI 接口与 markdown 全量扫描。`spjx` 的最终输出是后台任务，假宿主的 `run()` 会 `await gqSpjx.waitIdle()` 等收尾后再断言。
- 全部时间展示按 `Asia/Shanghai` 计算，宿主在 UTC（如 GitHub runner）下同样通过，可本地用 `TZ=UTC npm test` 验证。
- `tests/preview.ts`（`preview.bat`）用同一批样本生成 `preview.html` 排版对照页，属调试产物，已在 `.gitignore` 中忽略。

---

## 6. 常见改动指引

- **新增配置项 / 新分区**：同步 5 处——模块的 `getCfg` / `editCfg` / `fixCfg` 默认值 → `gq_webui.ts` 的 `SECTIONS`、`loadSections`、`saveSection` → `webui/admin.html` 对应 `<details data-section>` 的表单与字段 → `tests/fmt.test.ts` 的 webui 用例 → 文档。
- **新增指令**：接在对应模块的 `handle` 分支，权限统一走 `gqPerm.canManage`；注意 `plugin_onmessage` 的顺序（先匹配到的模块会吞掉消息）。
- **写文件**：一律走 `gqJson.write`（原子写），不要直接 `fs.writeFileSync` 配置。
- **时间**：用 `gqTz`（或 `gqTx.time / clock`），不要用 `toLocale*` / `getHours`。
- **加依赖**：`npm install` 会同步 `package-lock.json`；CI 使用 `npm ci`，lock 必须提交。运行依赖会被 esbuild 内联进 `index.mjs`，`devDependencies`（esbuild）只在构建期使用。
- **升级宿主解析器**：本地有 kakake 时运行 `build.bat`，提交更新后的 `src/gq_core/kakake-parse.mjs`。
- **测试**：`npm test` 全绿是提交前的最低要求；「全量扫描」失败说明文案踩了 QQ markdown 的坑。

---

## 7. 构建与发布

### 7.1 本地构建产物

- `dist/`：`index.mjs`、`package.json`、`plugin.json`、`插件文档.md`、`webui/admin.html`
- `GF-plugin-钙妻.zip`（仅本地有宿主时生成，adm-zip，无版本号）
- 宿主部署：`kakake/plugins/GF-plugin-钙妻/` 与 `kakake/plugins_two/{appId}/GF-plugin-钙妻/`（运行实例）

### 7.2 发布包（`pack.py`）

- 读取 `package.json` 的 `version`，把 `dist/` 打成 `GF-plugin-钙妻-v<version>.zip`。
- 顶层目录固定为 `GF-plugin-钙妻/`，解压即插件目录；UTF-8 文件名（zip flag `0x800`）；全量 `ZIP_DEFLATED`，`compresslevel=6`。
- 不设 `ZipInfo.compress_level`（Python 3.13 才有），兼容 CI 的 Python 3.11。

### 7.3 GitHub Actions（`.github/workflows/release.yml`）

在 GitHub 上**发布 Release（published）** 时自动触发，流程与 `扩展 - 音乐插件前置` 一致：

1. `actions/checkout@v4`，`ref` 取 `github.event.release.tag_name`（检出 Release 对应的 tag）
2. `actions/setup-node@v4`（Node 22）+ `actions/setup-python@v5`（Python 3.11）
3. `npm ci`
4. `npm test`（`node --experimental-strip-types tests/fmt.test.ts`）
5. `npm run build`（无 kakake 宿主 → 走 devDependencies 的 esbuild，只出 `dist/`）
6. `python3 pack.py`（生成 `GF-plugin-钙妻-v<version>.zip`）
7. `gh release upload "$TAG" GF-plugin-钙妻-v*.zip --clobber`（用 `secrets.GITHUB_TOKEN`，`permissions: contents: write`）

发布步骤：同步改 `package.json` 与 `plugin.json` 的 `version` → 推送 → 在 GitHub 创建 Release（tag 建议 `v<version>`）→ Actions 自动构建并把 zip 挂到该 Release 的附件区。

本地复现 CI（无宿主模式）：把源码目录复制到一个没有 `kakake/` 的位置后执行 `npm ci && npm test && npm run build && python pack.py`。

### 7.4 宿主加载与数据

- 宿主会把插件复制到 `plugins_two/{appId}/GF-plugin-钙妻/` 运行，读的是那份副本；本地 `build.bat` 会同步更新。
- 所有群配置保存在宿主分配的 `dataPath`（见 3.4 表格），升级插件不影响这些文件。

---

## 8. 排障

日志前缀：`[钙妻]`（入口/初始化）、`[spjx]`（视频解析，含任务 `#N` 分配/解析/报告/输出）、`[hbmd]`（黑名单踢人）、`[rqyz]`（验证事件）、`[tz]`（进退通知）。

- **管理动作没反应**：确认机器人是本群管理员；`yzApi.isAdmin` 走 `GET /v2/groups/{gid}/bot_state` 读 `member_role`，接口不通时才退回权限试探（缓存 5 分钟 / 失败 1 分钟）。
- **踢人/禁言报 40103011 / 40103012**：机器人或群主没开「移除群成员 / 禁言」权限，错误会原样提示在群里。
- **验证收不到答案**：开放平台没开「接收所有消息」；`rqyz` 菜单会用 `!` 提示本群是否收到过普通群消息，收不到就改「禁言按钮」。
- **视频解析失败**：看 `[spjx]` 日志里的任务号与原始错误；群里只发压缩过的一句话原因（`cleanReason`）。常见：HTTP 413 请求体过大、403 无上传权限、分片失败、超 200MB 硬限制。
- **黑白名单没生效**：全局开关与本群开关独立，确认对应开关已开（`hbmd` 菜单里显示「全局开关没开：全局名单不生效」）。
- **每日上限何时重置**：按北京时间 0 点（`gqTz.day()`），不是 UTC 0 点。
- **配置异常**：`dataPath` 下各 JSON 可人工查看；损坏文件会被当作不存在 1 秒后重读，不会触发写回覆盖。
