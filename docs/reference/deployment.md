# 自托管部署指南

本文档说明如何在 Linux 服务器（Ubuntu / Debian 等）上使用 Nginx + PM2 部署 `momo-aigc`。

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | Vue 3 + TypeScript + Vite + Tailwind CSS + Pinia + Vue Router |
| 后端 | Express + TypeScript + better-sqlite3（SQLite WAL）+ JWT |
| 图片存储 | 本机磁盘（默认，零云依赖）或 阿里云 OSS（管理后台随时切换） |
| 进程守护 | PM2 |
| 反向代理 | Nginx |

---

## 1. 环境准备

要求 Node.js 20.9+（建议使用 Node 20 LTS 或 Node 22 LTS）。由于 `better-sqlite3` 与 `sharp` 包含原生模块，Linux 需具备编译工具链：

```bash
sudo apt update
sudo apt install -y curl git build-essential python3 nginx
npm install -g pm2
```

> 注意：构建依赖与 PM2 运行时请务必使用**同一版本**的 Node，否则原生模块（`better-sqlite3` / `sharp`）会因 ABI 不一致而无法加载。

---

## 2. 拉取代码并安装依赖

```bash
git clone https://github.com/momo184503857/momo-aigc.git /opt/momo-aigc
cd /opt/momo-aigc
npm ci
```

---

## 3. 配置环境变量

```bash
cp .env.example .env
nano .env
```

最小可用配置（本机直接传模式，无需任何云存储）：

```env
JWT_SECRET=<使用 openssl rand -hex 32 生成>
ENCRYPTION_KEY=<使用 openssl rand -hex 32 生成>
PORT=3000

# 可选自定义品牌与域名
BRAND_NAME=简单ai
VITE_BRAND_NAME=简单ai
VITE_BRAND_DOMAIN=
VITE_SITE_URL=

TOAPIS_BASE_URL=https://toapis.cn
```

如需启用阿里云 OSS 存储，推荐在服务启动后登录管理后台「模型配置 → 存储配置」填写并测试连接（配置保存在数据库 `system_config`，优先级高于 `.env`）。也可用 `.env` 中的 `OSS_*` 变量作为兜底预填：

```env
OSS_ENDPOINT=oss-cn-hangzhou.aliyuncs.com
OSS_BUCKET=your-bucket-name
OSS_ACCESS_KEY_ID=<your-access-key-id>
OSS_ACCESS_KEY_SECRET=<your-access-key-secret>
# 可选：留空则由服务端直接下载上传到 OSS；配置 FC Worker 时需同时配置共享密钥
OSS_RESULT_IMPORT_WORKER_URL=
OSS_RESULT_IMPORT_WORKER_SECRET=
```

---

## 4. 构建并启动服务

```bash
npm run build:server
npm run build

mkdir -p server/data
pm2 start server/dist/index.js --name momo-aigc
pm2 save
```

首次启动会自动初始化 SQLite 表结构并创建默认管理员账号 `admin / admin123`，**请登录后立即在后台修改密码**。

---

## 5. 配置 Nginx 反向代理

创建 `/etc/nginx/sites-available/momo-aigc`（示例配置，按实际域名与证书路径调整）：

```nginx
server {
    listen 80;
    server_name your-domain.example.com;

    root /opt/momo-aigc/dist;
    index index.html;

    client_max_body_size 50m;

    # 前端入口（用户端 index.html 与独立管理后台 admin.html）
    location / {
        try_files $uri $uri/ /index.html;
    }

    location = /admin.html {
        try_files /admin.html =404;
    }

    # 后端 API（含同步生图长超时与流式传输）
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
        proxy_buffering off;
    }
}
```

启用配置并重载：

```bash
sudo ln -sf /etc/nginx/sites-available/momo-aigc /etc/nginx/sites-enabled/momo-aigc
sudo nginx -t && sudo systemctl reload nginx
```

生产环境强烈建议配合 Certbot 或反向代理配置 HTTPS。

---

## 6. 日常更新与数据备份

```bash
cd /opt/momo-aigc
git pull origin master
npm ci
npm run build:server
npm run build
pm2 restart momo-aigc --update-env
```

- 仅修改 `src/` 时，只需 `npm run build`，无需重启 PM2。
- 修改 `server/` 或 `.env` 后，需执行 `npm run build:server` 并 `pm2 restart momo-aigc --update-env`。
- 数据库位于 `server/data/momo.db`（WAL 模式），备份前建议使用 `sqlite3 server/data/momo.db ".backup '/path/to/momo.backup.db'"` 做一致性热备。
