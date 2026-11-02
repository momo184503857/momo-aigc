# ToAPIs 浏览器直连 CORS 实测

时间：2026-11-02。环境：云端代理出口，未使用真实用户 Key（探测令牌会被 401）。

请求 Origin：`http://localhost:5173`。

| 请求 | 结果 |
|---|---|
| `OPTIONS https://toapis.cn/v1/images/generations` | 204，`access-control-allow-origin: *`，允许 `Authorization` 与 `Content-Type`，方法含 POST |
| `OPTIONS https://toapis.cn/v1/uploads/images` | 204，同样允许跨域 POST |
| `POST https://toapis.cn/v1/images/generations` | 401 JSON，响应带 `access-control-allow-origin: *` |
| `GET https://toapis.cn/v1/models` | 401 JSON，响应带 `access-control-allow-origin: *` |
| `OPTIONS https://toapis.com/v1/images/generations` | 204，`access-control-allow-origin: *` |
| `OPTIONS https://toapis.cn/v1/balance` | 204，`access-control-allow-origin: *`，允许 `Authorization`，方法含 GET |

结论：ToAPIs 生图 API、参考图上传和余额查询预检允许浏览器跨域。实现按浏览器直连提交、轮询和查询余额。余额接口见 https://docs.toapis.com/docs/cn/api-reference/account/token-balance 。

未在本次用真实任务验证结果图 CDN。历史记录里结果图 URL 可能没有 CORS。客户端会先尝试自己下载；失败则调用本站 `POST /api/oss/import-result`（只传图片 URL，不传 Key）再写入作品。若两步都失败，任务失败文案会说明是跨域，不会把 Key 发给本服务器。

备选（未实现）：若上游将来关掉 `Access-Control-Allow-Origin`，需要改回服务端代发或由用户浏览器扩展放行。当前实测不需要。
