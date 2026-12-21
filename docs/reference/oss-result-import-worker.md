# OSS Result Import Worker

可选的阿里云函数计算（FC 3.0）结果转存 Worker，用于在 OSS 模式下把上游生成的结果图流式转存到你自己的 OSS Bucket，避免大图片字节全部经过主业务服务器带宽。

> 如果不部署此 Worker（将 `OSS_RESULT_IMPORT_WORKER_URL` 留空），OSS 模式会自动由主业务服务端直接下载结果图并签名上传到 OSS，开箱可用。

## 数据流

```text
main server (带 X-Worker-Secret / workerSecret) -> FC Worker
FC Worker -> 校验密钥与源地址 SSRF -> 下载上游结果图
FC Worker -> PUT 写入 OSS results/{userId}/...
main server <- 返回 OSS 公网地址
```

## 主服务端配置

在 `.env` 或管理后台「模型配置 → 存储配置」中填写：

```env
OSS_RESULT_IMPORT_WORKER_URL=https://your-function-url.cn-hangzhou.fcapp.run
OSS_RESULT_IMPORT_WORKER_SECRET=use-a-long-random-string
```

## OSS CORS

浏览器直传 OSS 需要在 Bucket CORS 中允许你的 Web 域名发起至少以下方法：

```text
POST, GET, HEAD
```

## Worker 环境变量与安全要求

将 `workers/` 目录部署到阿里云 FC 3.0（Node.js 20+）并配置以下环境变量：

```env
OSS_ENDPOINT=oss-cn-hangzhou.aliyuncs.com
OSS_BUCKET=your-bucket-name
OSS_ACCESS_KEY_ID=<your-access-key-id>
OSS_ACCESS_KEY_SECRET=<your-access-key-secret>
OSS_RESULT_IMPORT_WORKER_SECRET=use-the-same-long-random-string
```

安全约束（内置于 `workers/oss-result-import-worker.mjs`）：
- **强制共享密钥鉴权**：未配置 `OSS_RESULT_IMPORT_WORKER_SECRET` 时拒绝服务（500）；每次请求必须携带匹配的 `X-Worker-Secret` 请求头（或 `Authorization: Bearer` / JSON body `workerSecret`），采用常量时间比对，不匹配返回 401。
- **SSRF 与路径穿越防护**：拒绝非 `http/https` 协议、拒绝解析至内网/环回/云元数据地址（`169.254.169.254` 等）的 `sourceUrl`（包含重定向跳校验），并强制 `targetObjectKey` 位于 `results/{userId}/` 前缀下且不含 `..`。

## 请求契约

```json
{
  "taskId": "tsk_img_xxx",
  "userId": 1,
  "sourceUrl": "https://upstream-result.example.com/image.png",
  "targetObjectKey": "results/1/2026/05/uuid.png",
  "workerSecret": "use-the-same-long-random-string"
}
```

## 响应契约

```json
{
  "success": true,
  "taskId": "tsk_img_xxx",
  "objectKey": "results/1/2026/05/uuid.png",
  "publicUrl": "https://your-bucket-name.oss-cn-hangzhou.aliyuncs.com/results/1/2026/05/uuid.png",
  "contentType": "image/png",
  "sizeBytes": 156329
}
```
