# Frost ID 接入与用户中心

2026-10-06 已正式注册生产客户端并部署 API / PostgreSQL，<https://visamap.frostrain.tech/> 已公开上线。真实 Frost ID 联调修复及公网桌面/手机浏览器验收完成，覆盖登录回调、拒绝授权、档案持久化、Secure Cookie、CSRF、账号隔离和退出。以[云端部署记录](云端部署-2026-10-06.md)为准，下文保留此前接入设计与实施步骤。

## 已实现

- 顶部导航为地图、证件、用户中心；手机端为地图、证件、我的。原 `#reminders` 链接进入用户中心。提醒开关、提前提醒天数、期限时间线、日历导出合并在此页面。
- `apps/api` 为 Hono / Node.js 后端。生产使用 PostgreSQL；未提供数据库地址的开发环境使用磁盘 PGlite。生产拒绝回退到嵌入式数据库。
- Frost ID 授权码 + PKCE S256；服务端交换令牌，校验 RS256 ID Token、公钥、issuer、audience、nonce、时效与 `at_hash`。浏览器不保存访问令牌或客户端密钥。
- 登录事务保存在数据库，十分钟有效，以随机 state 和浏览器 HttpOnly Cookie 绑定，原子消费；会话使用随机 Cookie，数据库只保存其哈希。生产 Cookie 为 Secure、HttpOnly、SameSite=Lax、`__Host-`。
- 账号以 Frost ID 的 `(issuer, sub)` 唯一关联，不以邮箱或用户名关联。不读写 Frost ID 用户表或密码。
- 账号私有数据采用独立的旅行证件、签证、提醒天数及查询设置表。签证以 `(account_id, document_id)` 外键绑定，不能跨账号引用证件。档案 JSON 仅为兼容当前前端的传输格式，不是数据库中的整份 JSON 存储。
- 修改使用 CSRF Token 和配置的前端 Origin 双校验；数据读取与写入均使用会话账号；客户端无法传入目标账号 ID。返回 `no-store`。
- 档案修订号避免多标签页或多设备覆盖，冲突返回 409；页面保留未同步记录并支持导出。更新串行提交。
- 登录已有档案时加载账号数据；首次登录需主动选择“导入当前本地记录”。保留未登录档案，账号数据不写入 localStorage。退出后重新加载本地档案。
- 到期提醒仍为页面内提醒与日历导出，没有后台推送、邮件或短信。设置可以随账号档案保存。

## 本地启动

```powershell
npm install
npm run dev:api
npm run dev
```

复制 `.env.example` 为不提交的 `.env`，填写服务端配置。Vite 将同源 `/api` 请求转发到 `127.0.0.1:8787`。后端仅监听本机回环，不额外开放局域网数据库或 API 端口。

未配置 `FROST_ID_CLIENT_SECRET` 时保留本地模式，登录入口不可用，不使用虚拟账号替代真实认证。已验证生产公开公钥端点 `https://frostrain.tech/oauth/jwks` 可访问；没有执行真实账号登录或交换生产令牌。

`VISAMAP_APP_URL` 是实际用户访问的唯一回调 Origin。`localhost`、`127.0.0.1`、局域网 IP 属于不同 Origin；使用真实认证时必须从配置并注册的地址访问。普通本地模式不受此限制。

## 生产配置待执行

执行前需要用户明确授权部署；目前不执行远程命令。

1. 确定 VisaMap HTTPS 域名及回调 `${VISAMAP_APP_URL}/api/auth/callback`。不预设或占用共享服务器上的项目域名。
2. 在 Frost ID 管理模块注册机密客户端 `visamap-client`，权限 `openid profile email`，授权方式 `authorization_code`。本地已准备 `scripts\ensure-visamap-client.mjs`，要求显式提供 `VISAMAP_APP_URL` 与至少 32 字符的 `VISAMAP_CLIENT_SECRET`；不打印或更换现有密钥。该脚本尚未执行。
3. VisaMap 服务端配置同一密钥为 `FROST_ID_CLIENT_SECRET`，`FROST_ID_ISSUER=https://frostrain.tech`。Frost ID 的生产 `APP_URL` 必须与令牌 issuer 相同，RSA 私钥应持久化；不共享 Frost ID 的 HS256 密钥。
4. 独立 PostgreSQL 数据库与最低权限服务角色；正式迁移建议由单独角色执行。当前启动迁移会建表及种子目录，需要建表权限；部署时应先执行迁移，再改为受限运行角色。
5. `npm run build:api`，生产 `NODE_ENV=production`，运行 `npm run start:api`；反向代理同一域名下的 `/api` 到回环 API。不开放 PostgreSQL 端口。
6. 验证真实登录、拒绝授权、退出、多账号隔离及恢复备份，再启用生产入口。

会话最长一小时，并且不超过 ID Token 到期日；当前不保存或刷新 Frost ID 长期令牌。退出只撤销 VisaMap 会话，不影响其他 Frost ID 应用。

## 架构边界

这次落地的是认证和账号私有档案服务。现有政策与规则仍在前端使用本地快照；签证类型目录在数据库有带外键的种子表，来源仍为当前目录。完整政策发布、规则查询、旅行者国籍与历史行程等仍按[后端架构设计](后端架构与数据模型-v0.2.md)逐步迁移，不能据此称整个政策引擎已经数据库化。

实际运行迁移为 `apps/api/migrations/001_accounts.sql`。`database/design/schema.sql` 是更完整的架构草案，不与实际迁移混用。

## 验证

自动测试使用本地模拟 Frost ID，真实 RSA 签名及 PostgreSQL 兼容 PGlite 执行 SQL，覆盖状态与 Cookie 绑定、PKCE、非法令牌声明、CSRF、未登录访问、同邮箱不同账号、外键绑定、冲突、回访与退出。

依据：[Frost ID 本地授权代码](<D:/Nodejs Projects/Frost ID/src/lib/server/oidc/id-token.ts>)、[OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation)、[PKCE RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636)、[Hono Node.js](https://hono.dev/docs/getting-started/nodejs)、[PGlite](https://pglite.dev/docs/)。
