# Windows 桌面版：下载与更新提醒

Windows 版复用网页界面，具有桌面专用的本地存储管理和渠道传输模块。图片、缓存及应用数据统一存放于用户选择的目录，默认沿用旧本地地址，卸载时保留。本文是发布安装包的步骤，图片存储设计见 [桌面图片传输](desktop-image-transfer.md)。普通网站仍独立构建。

仓库里的 `public/releases/desktop-windows.json` 是**示例**，`placeholder: true`、`available: false`。不要把它改成已发布再提交。真正生效的清单在服务器上，见下文。

云端 Linux 打不出要发给用户的 `.exe`。打包在 Windows 上做。

## 用户在哪里下载

- **个人设置 → 桌面版**：已登录后的入口。设置菜单本来就管账号和这台电脑，不放进创作导航。有安装包时这里有版本号和「下载」；还没有时显示「即将提供」，不出现一个点不了的按钮。
- **登录页页脚**：只有清单标记为已发布时才出现「Windows 桌面版」和版本号。未发布时不占这一行，避免登录框上多一个无效链接。

浏览器不会弹出「有新版本」。那只发生在已经装好的 Windows 壳里。

## 清单

公开地址（不需要登录 GitHub）：

`/releases/desktop-windows.json`（相对于当前站点，例如 `http://<server-ip>/releases/desktop-windows.json`）

已发布时长这样：

```json
{
  "platform": "windows",
  "available": true,
  "version": "1.0.2",
  "downloadUrl": "/releases/windows/EasyAI-Setup-1.0.2.exe",
  "notes": "",
  "publishedAt": "2026-11-03T12:00:00.000Z"
}
```

| 字段 | 要求 |
|------|------|
| `platform` | 必须是 `windows` |
| `available` | `true` 才提供下载，也才提醒已安装的壳 |
| `placeholder` | 示例文件才有，且为 `true`。服务器上的正式清单不要留这个字段 |
| `version` | `主.次.修订`，如 `1.0.1`。必须和打包时 `electron/package.json` 的 `version` 一致 |
| `downloadUrl` | 使用以 `/releases/windows/` 开头的相对路径，按当前站点解析。不要带参数。HTTP 站点仅允许同源地址，HTTPS 清单不能降级为 HTTP |
| `notes` | 可省略。有的话一句以内，壳的提醒和设置页问号会用到 |
| `publishedAt` | 可省略。只给人看，程序不拿它比较 |

`version` 按数字比较：`1.0.10` 比 `1.0.9` 新，`1.10.0` 比 `1.2.0` 新。

安装包文件名来自 electron-builder：`EasyAI-Setup-${version}.exe`（NSIS）。只生成安装版，输出到仓库同级的 `momoaigc-installers/`，不在 Git 工作目录内生成安装包。

## 一次性：服务器目录和 Nginx

现有站点如果还没有下面两段，要加到 `server { }` 里，并且放在 `location /` **之前**。完整示例在 `deployment.md`。

```nginx
location = /releases/desktop-windows.json {
    alias /var/lib/easyai/releases/desktop-windows.json;
    default_type application/json;
    add_header Cache-Control "no-cache";
}

location ^~ /releases/windows/ {
    alias /var/lib/easyai/releases/windows/;
    default_type application/octet-stream;
    add_header Content-Disposition "attachment";
    add_header Cache-Control "public, max-age=86400";
}
```

然后：

```bash
mkdir -p /var/lib/easyai/releases/windows
# 先放示例清单。available 仍是 false，网站显示「即将提供」。
cp ~/momo-aigc/public/releases/desktop-windows.json /var/lib/easyai/releases/desktop-windows.json
chmod -R a+rX /var/lib/easyai
nginx -t && systemctl reload nginx
```

`/var/lib/easyai/releases/` 在仓库外面。之后 `git pull` 和 `npm run build` 不会删掉安装包，也不会把示例清单盖回服务器上的正式清单。

未改 Nginx 时，网站读的是构建产物里的示例清单，同样显示「即将提供」。

确认清单不是首页 HTML：

```bash
curl -fsS https://example.com/releases/desktop-windows.json
```

应看到 `"platform": "windows"`。若返回的是网页 HTML，说明请求掉进了 SPA 回退，上面的 `location =` 还没生效。

## 每次发布

在 **Windows** 上，用已经包含本功能的代码：

1. 把 `electron/package.json` 的 `version` 加大，例如 `1.0.1` → `1.0.2`。安装包里的版本和文件名都来自这里。忘了改的话，已安装的壳不会认为有新版本。
2. 在仓库根目录执行 `npm --prefix electron run pack:win -- --config.extraMetadata.apiOrigin=http://<server-ip> --config.extraMetadata.desktopManifestUrl=http://<server-ip>/releases/desktop-windows.json`。命令自动运行 `build:desktop`，产物为 `electron/dist`；不要把普通网站 `dist` 复制进安装包。实际站点变化时同步替换这两个地址。
3. 产物在仓库同级的 `momoaigc-installers/EasyAI-Setup-1.0.2.exe`（本机为 `C:/code/momo/momoaigc-installers/`）。这个文件不提交到 git。
4. 上传到服务器：

```bash
scp ../momoaigc-installers/EasyAI-Setup-1.0.2.exe root@<生产服务器IP>:/var/lib/easyai/releases/windows/
ssh root@<生产服务器IP> 'chmod a+r /var/lib/easyai/releases/windows/EasyAI-Setup-1.0.2.exe'
```

5. **先确认文件真的能下**，再改清单。下面的结果不能是 `text/html`：

```bash
curl -fsSI http://<server-ip>/releases/windows/EasyAI-Setup-1.0.2.exe | head
```

6. 编辑服务器上的 `/var/lib/easyai/releases/desktop-windows.json`：`available` 设为 `true`，写上新的 `version` 和 `downloadUrl`，**删掉 `placeholder`**。保存后网站和已安装的壳都会读到，不需要重新构建前端，也不需要重启 PM2。

壳只在版本**大于**自己的 `app.getVersion()` 时提醒。第一次发出去的包如果清单版本和它相同，不会弹窗。下一次加大版本号才会提醒。点「下载」或「稍后」之后，同一个版本不再弹。

这次提醒只存在于**用本功能打出来的安装包**里。更早的壳不会自己检查更新，需要从网站重新下载。

## 本地开发

`npm run dev` 会直接提供仓库里的示例清单，设置页显示「即将提供」，登录页没有下载链接。这是预期的。

更新提醒只在打包后的 Windows 进程里跑。`electron:dev` / `electron:start` 默认不弹。要在 Windows 上试提醒，设 `EASYAI_DESKTOP_UPDATE=1`，并把 `EASYAI_DESKTOP_MANIFEST_URL` 指到一份版本更高的清单。`EASYAI_DESKTOP_UPDATE=0` 可关掉。

`EASYAI_API_ORIGIN` 只改壳把 `/api`、`/docs`、`/releases` 转到哪。版本检查优先使用 `EASYAI_DESKTOP_MANIFEST_URL`，其次是包内 `desktopManifestUrl`，均未设置时才回退到品牌域名。网站与壳里的设置页按当前站点解析相对下载地址。
