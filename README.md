# SkyRally (凌羽 · 云霞台)

3D 浏览器羽毛球对战游戏源码（单机人机 / 云端低延迟联机 / 本地局域网房主服务器）。

在线游玩：[https://skyrally.funcdle.win](https://skyrally.funcdle.win)

## 目录结构

- `build_src/` — 前端源码与构建脚本（Three.js 渲染、空气动力学物理引擎 `physics.cjs`、动作与 AI 系统 `play.js`、大厅与触控 `lobby.js` / `touch.js`、3D 模型与音效素材）
- `src/` — Cloudflare Workers + Durable Objects 区域优选联机服务端（`worker.js`）与 WebRTC P2P 运行时（`p2p_runtime.js`）
- `local_host/` — 零依赖 Node.js 局域网房主服务器（`server.cjs`、`启动房主服务器.cmd`、`关闭房主服务器.cmd`）
- `dist/` — 构建产物（`index.html`、`SkyRally-LAN-Host-v2.0.zip`）
- `wrangler.jsonc` — Cloudflare Workers 部署配置

## 2.0 观战与回放

- 「联机 / 观战」中输入房主提供的局域网号码或云端 6 位房间号，选择加入比赛或进入观战。每房 2 位玩家、8 位只读观众，支持中途加入。观众用 C 或屏幕按钮切换转播、双方跟拍、场边四个视角；Esc 退出观战。
- 每局结束自动回放 6–12 秒。单机可直接跳过；联机需要双方确认，观众只能退出自己的回放。结算页可按局重看。回放为内存中的 3D 状态片段，不录屏，重新开赛或房间销毁后不保留。
- 回合拍数按原有计分板口径不含发球；速度为飞行模型初始速度模长换算的 km/h。称号与统计覆盖整分，长回合可能剪辑为关键动作及最后得分两段。
- `local_host/highlights.cjs` 为单机、局域网、云端共享的记录及评分模块；`local_host/booth.cjs` 管理观众和回放分发。P2P 模式由主机额外向云端发送低频状态，玩家对战仍走直连。前端与服务端需同时更新。

## 核心特性（v2.0）

- **空气动力学物理引擎**：闭式指数空气阻力 + 重力弹道解算，支持高远球、吊球、扣杀末端减速、甜区加速下压、高发球与网前短发球。
- **拟真动作与挥拍判定**：自然步态与下肢朝向、长按 `K` 满蓄力起跳扣杀（空中惯性锁定）、实时同步对手蓄力姿态与蓄力光环、时机挥拍判定与半场飞身扑救。
- **体力与透支机制**：扣杀消耗 `30` 体力，飞身扑救消耗 `20` 体力（体力 `> 20` 触发），移动不耗体力，每分结束回满；透支状态（体力 `< 0`）下回球球速降至 `30%`。
- **三级人机 AI**：标准 / 困难 / 极限（1-Ply Minimax + 习惯学习，支持蓄力暴扣绝杀）。
- **多模式低延迟联机**：
  - 云端自动优选边缘节点 + WebRTC P2P 自动升级直连；
  - 局域网房主服务器（纯 Node.js 原生 RFC6455 WebSocket + `TCP_NODELAY`，0.5–2ms）。

## 本地运行与部署

### 局域网开服（无需安装依赖）

```bash
cd local_host
node server.cjs --open
```

Windows 下房主双击 `local_host/启动房主服务器.cmd`，浏览器自动建房。把联机号码告诉好友即可。好友只需用新版 `SkyRally.html` 或 `dist/index.html` 打开「联机 / 观战」，输入号码加入或观战，不用启动 Node.js。手机也可直接打开邀请链接。

局域网直连码在 `local_host/lan-code.cjs` 中由房主的私网 IPv4 编码生成，常见地址为 6 位，其余为 8 位，默认端口 8788。号码不是密码，不经过公网查询，也不扫描网络。每台房主默认一个直连房间。请在同一可互访的局域网内使用；换网后重启房主服务器。

### 构建前端

```bash
cd build_src
npm ci
node build.cjs
node --test broadcast.test.cjs
```

构建会更新 `dist/index.html` 与 `local_host/SkyRally.html`。在项目根目录执行 `python build_src/package_lan.py` 更新局域网压缩包。测试使用 Node.js 22.13 或以上版本。

### 部署到 Cloudflare Workers

```bash
wrangler deploy
```
