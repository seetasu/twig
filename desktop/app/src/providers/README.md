# Provider 适配契约

- `index.js` 是唯一分发出口；UI 传 `provider` 配置编号和模型编号，主进程据此选择适配器、读取独立 Keychain 条目，不把密钥回传给页面。
- 每个适配器暴露 `id`、`label`、`listModels(options)`、`streamChat(options)`、`mapError`。ChatGPT 包装既有 Responses 实现，API Key 适配器工厂处理 OpenAI Chat Completions 与 Anthropic Messages 两种流协议；CLI 为独立适配器。
- `listModels` 返回 `{models:[{slug,display_name}], source, warning?}`；Key 方式初始不联网，手动刷新读取官方目录，失败回退明确标注的内置清单。ChatGPT 的回退仅供展示，发送前仍须原账户目录断言。
- `streamChat` 接收 `model / mode / messages / signal / onEvent / key?`，返回最终正文；发出 `delta` 和可选 `usage`，不绕开现有 IPC 停止与错误交互。错误携带安全文案、`code / status / partial`，不输出原始上游报文或 Key。
- 新增兼容协议服务商可在 `catalog.js` 注册固定官方 HTTPS 地址和内置模型；新协议实现独立适配器，再加入 `adapters`。不要允许任意代理地址获得用户凭证。
- API Key 元数据存 `providers.json`，秘密值存 `Twig API Key · <provider>` service；旧 `ChatBranch SIWC` 不迁移、不扫描、不删除。
- CLI 检测只运行本机 `codex login status` 与帮助，不读取 OAuth token；Gemini/Claude 因本次接入边界不提供订阅适配器。Codex 真正运行仅由发送问题触发，禁用用户工具配置、Shell、Apps、浏览器及 hooks，以临时只读目录运行，不保存 CLI 会话，正文按 CLI 消息事件回传（可能晚于逐 token API 流）。
