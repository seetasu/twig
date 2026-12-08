# Twig

Twig 是一个本地运行的分支对话界面：划选回答发起追问，把相关分支合并为一次综合提问，并将会话保存在本机。此目录是独立的源码发布候选快照，可单独复制或作为仓库根目录使用。

本项目以 MIT 许可证开源，包含网页版与 Mac 桌面版源码。

## 运行网页版

需要 Python 3.10 或更新版本。Markdown 依赖已随 `vendor/` 提供，正常使用不需要先安装 Python 包。在此目录执行：

```sh
python3 chatbranch.py
```

服务仅绑定本机回环地址，默认打开 `http://127.0.0.1:47831`。如果已有实例占用该端口，请保留已有服务，另选空闲端口：

```sh
TWIG_PORT=47832 python3 chatbranch.py
```

在启动终端按 Ctrl+C 停止本次启动的服务。会话运行后存入本目录 `会话记录/`，该目录不应提交到 GitHub。`TWIG_NO_BROWSER=1` 可关闭自动打开浏览器。

直接打开 `branch-chat-live.html` 可以加载界面和本地脚本；发送、保存与读取会话仍需要上面的 Python 服务。页面不依赖在线字体。

网页版使用本机外部 CLI，未捆绑 CLI 或其账号。当前源码含 ChatGPT / Codex、Gemini / agy、CodeBuddy 的历史适配；这些适配的兼容性、授权资格与供应商使用条件应在启用前自行确认，不把旧连接入口视为可用性承诺。安装相应 CLI 后需自行在官方工具完成授权，且 CLI 必须出现在 PATH 中。只查看页面不需要模型账号。

## 构建 macOS 桌面版

需要 macOS 13+、Node.js 22 或 24（含 npm）、Apple Command Line Tools（提供 Swift 编译器与系统构建工具），以及下载 npm / Electron 依赖的网络连接。构建只生成当前 Mac 的 arm64 或 x64 版本，不生成 Universal 包。

从本目录执行：

```sh
bash desktop/build.sh
```

脚本会进入 `desktop/app/`，按 `package-lock.json` 执行 `npm ci`，因此无需预先准备 `node_modules/`；接着编译 Swift 助手，打包 Electron，生成 ad-hoc 签名的 App 和 DMG。输出在 `desktop/dist/<构建编号>/`，中间文件在 `desktop/build/<构建编号>/`，开发用助手在 `desktop/helper/keychain-helper`；以上均不应提交。脚本拒绝覆盖已有同名构建输出。`TWIG_BUILD_ID`、`TWIG_BUILD_ROOT`、`TWIG_OUTPUT_ROOT` 可用于指定新的构建目录。

构建无需启动 App、登录或读取系统钥匙串。应用真正运行时，凭证由 macOS Keychain 管理；本快照只包含实现代码，没有凭证。构建后的程序没有 Developer ID 签名或公证，macOS 可能阻止打开；是否信任由使用者决定。

## 当前限制与数据

- 桌面版有 ChatGPT 授权、自备 API Key 与本机 Codex CLI 路线；授权成功不代表拥有模型资格或额度，桌面授权集成的公开发布资格仍需核实。Claude / Gemini 仅提供 API Key 接入；API 由服务商独立计费。
- Python 网页版与 Electron 桌面版接入实现不同，不承诺配置互通。桌面程序沿用 `~/Library/Application Support/ChatBranch` 保存本机数据；源代码目录不包含这些数据。
- 未验证所有 CLI、账号、平台、模型或 macOS 13 真机组合。此次快照只做静态核对，没有完整安装、构建、登录或模型请求验证。
- 没有托管服务；请勿把 Python 服务暴露到公网。会话和导出内容可能含个人信息，公开前需自行审核。
- 项目采用 MIT 许可证；第三方许可与版权声明应保留，详见 `THIRD_PARTY_NOTICES.md`。
