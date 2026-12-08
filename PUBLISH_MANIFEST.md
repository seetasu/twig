# 发布快照清单

生成日期：2026-12-08。原仓库此前没有 publish/，本次新建；所有原文件保持原样，只复制并整理发布副本。此目录现作为独立 Git 仓库，默认分支 main；仅配置目标远程，不创建 GitHub 仓库、不推送。来源路径均相对原仓库根，目标路径均相对此目录。

## 范围与排除

包含网页版及本地渲染脚本、Python 服务与随包 Python 依赖、桌面 app 的 src/html/package.json/package-lock.json、构建脚本、兼容入口、Swift 源码、构建所需图标、文档与常规配置。只从 node_modules 复制经审核的 markdown-it 压缩脚本和许可证，不复制依赖目录。Twig.icns 是构建必需的图标资源，不是可执行二进制。

明确排除：

- 会话记录/、所有用户 JSON、导出、自动保存及真实对话截图：用户隐私；只允许两个经扫描的 npm 构建描述 JSON，不带运行配置或账户数据。
- 任何 .env、凭证、token 值、Keychain 数据或导出：账户机密；Keychain 的 JS / Swift 实现源码保留，这是构建必需的代码，不含实际凭证。
- desktop/dist、desktop/releases-r3、desktop/baseline、desktop/build*、所有 node_modules、DMG、App、编译后的 keychain-helper：构建产物、依赖缓存、历史基线或二进制。
- .vscode、日志、临时目录、evidence 验收截图与日志、.DS_Store、__pycache__：开发机状态或内部验收资料。
- archive/、branding/、DELIVERY.md、旧启动脚本：历史样稿、非必要素材、内部验收/旧发布记录或固定端口启动逻辑，不属于最小可运行快照。
- 原仓库 .git：不复制历史与远程配置，避免泄露旧提交资料；此目录单独初始化全新历史，本地 .git 元数据不属于提交内容。
- vendor/bin 及 Python dist-info 的 RECORD/METADATA/安装状态：安装器痕迹或带机器解释器路径的入口，不是运行所必需；保留包源码、类型数据与 LICENSE 原文。

## 发布副本改写

- 两个 HTML：移除 Google Fonts 网络引用，统一使用随包 vendor 脚本与系统字体；源页面无真实会话嵌入。
- chatbranch.py / history.py：加入 TWIG_PORT 与 TWIG_NO_BROWSER 配置，默认端口不变；补上 vendor 脚本专用路由，历史链接跟随所选端口。
- desktop/build.sh：保留 npm ci 与锁文件安装流程，删除构建时 security find-identity 查询；构建只采用 ad-hoc 签名。
- desktop/main.js：原副本依赖不存在的同级模块，发布副本改为转发至完整 app 源码入口。
- NOTICE / THIRD_PARTY_NOTICES / FIRST_CONNECTION / DMG_README / package.json：移除内部验收、旧发布包、内部路径与基线记录，现已统一项目 MIT 许可声明，保留实际使用限制；package.json 与锁文件的项目 license 同步为 MIT，private: true 仅防止意外发布到 npm。
- vendor/linkify_it/main.py：仅将文档与注释中的三个示例邮箱改为非邮箱占位描述；不改变第三方逻辑与版权文件。

## 扫描与核对结果

- 首次提交前复扫全部 138 个文件（含隐藏配置；图标为二进制资源）：未发现真实本机绝对路径、邮箱、疑似密钥、UUID 字面值或硬编码凭证。模式命中仅为 desktop/build.sh 的路径检查规则、两处 pwd 命令、桌面 HTML 的两处 password 输入属性及本清单的字段说明；均非秘密，保留必要代码，并在初始提交说明中记录。

- 已逐一读取所有文本文件，扫描开发机绝对路径、项目开发者姓名/用户名、邮箱、AWS/OpenAI/GitHub/Google 密钥形态、硬编码 Bearer、UUID 字面值及密码赋值；快照内容未发现这些真实值。保留的 Bearer 拼接、token/password/session 字段和 UUID 校验正则属于运行逻辑，不能当作真实用户数据删除。扫描规则描述不等于扫描结果中的秘密。
- 原 FIRST_CONNECTION 中的机器绝对路径与旧包标识未带入；vendor/bin 的本机 shebang 未带入；没有从历史、账号存储或钥匙串读取内容。
- 第三方 LICENSE 原文中的作者版权署名按许可保留；没有项目开发者个人信息。疑似密钥扫描只是静态检查，不构成对未知格式秘密的绝对保证。
- 浏览器实际打开核对受阻：当前环境 browser access host unavailable，未获得页面渲染结果；没有以其它自动化绕过。
- 静态核对两份 HTML 的本地脚本引用，资源均随包；Python 服务为该脚本提供固定路径路由。直接 file 打开仅适合查看界面，完整网页版需 Python 服务。
- 静态核对 17 个 JS 文件与 8 个 HTML 内联脚本块的语法、JS 相对模块引用、Python 语法、构建脚本语法、package 与 lockfile 一致性及构建所需资源；构建以 npm ci 开始，适用于没有 node_modules 的新目录。
- 未启动任何服务，未触碰已有端口进程，未安装依赖或完整构建，未运行 App、CLI 授权、钥匙串操作或模型请求。未执行功能测试；首次实际安装、完整构建与端到端使用仍需后续验证。

## 已决策

- 项目采用 MIT 许可证，版权为 Copyright (c) 2026 seetasu。
- 全部开源，包含网页版与 Mac 桌面版源码；上述用户数据、凭证、构建产物及其它排除项仍不纳入仓库。
- 目标仓库：https://github.com/seetasu/twig；本次仅配置 origin，不创建仓库、不推送。
- 默认分支 main；提交身份仅在本仓库配置，使用 GitHub 账号与 noreply 邮箱，不更改全局配置。

## 后续发布核实事项

1. 核实 ChatGPT 桌面授权集成的公开发布资格与品牌/服务条款，以及网页版旧 Gemini / CodeBuddy 适配的可用性与授权边界。
2. 审核 Twig 名称、图标的公开使用权及第三方通知；若分发 App，另决定 Developer ID 签名、公证、更新策略及支持范围。
3. 在独立环境实际执行依赖安装、macOS 完整构建、连接与会话流程，并确认数据存储说明；本次不把静态核对描述为功能验收。

## 逐文件来源与体积

体积为文件内容字节数；下列清单不含本清单自身，避免自引用。SHA-256 用于核对本次副本。

| 目标 | 来源 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| `.editorconfig` | `新增发布文档/配置` | 139 | `0236baaa876eef2fbe3d4a9b01aac87d148b925fac3f58e1bc0cc9819ed88dab` |
| `.gitignore` | `新增发布文档/配置` | 431 | `ad6fc47ba6e747996d701106050f00ec21848bc1cd2825733e3755527892b9f6` |
| `LICENSE` | `新增发布文档/配置` | 1064 | `7ef5e155375e3d62b5f105dfc74d71b4c0b3fe470d845c2631ec0c0e37d1ca54` |
| `README.md` | `新增发布文档/配置` | 3563 | `71f6b963a88e12f5a3042f824e20879480d970326bfcc06e02c0dde1e8859974` |
| `THIRD_PARTY_NOTICES.md` | `新增发布文档/配置` | 682 | `d0f7b181a540cccc87e6af58c891bc46b73768f65b44a49f46b16f76b5778040` |
| `branch-chat-live.html` | `branch-chat-live.html` | 163436 | `b887acd40daa6d5c1b33b09a91920fa8b8dfb3e94e58605fec169a982274d74d` |
| `chatbranch.py` | `chatbranch.py` | 29215 | `9f9e18765967808a72c4e6f8e16454f06f1fa46882f1e5c4630cb0a07b5c69b2` |
| `desktop/DMG_README.txt` | `desktop/DMG_README.txt（整理为对外说明）` | 322 | `c26b716ed9e084f9048ff5deeed2d87d6fc71305128877063e62438a3c641444` |
| `desktop/FIRST_CONNECTION.md` | `desktop/FIRST_CONNECTION.md（移除机器路径、历史包信息、验收记录后重写）` | 890 | `c853bb0324a04a534fd8279f0e66b5260076ffcc4e4a2a0eb5b5ef85268ac6c7` |
| `desktop/NOTICE.md` | `新增发布文档/配置` | 404 | `1ddf279e7f78c4018b1b44e8535eaf6da32a216925920bf9517c6382347ace19` |
| `desktop/THIRD_PARTY_NOTICES.md` | `desktop/THIRD_PARTY_NOTICES.md（整理为对外说明）` | 831 | `f4af776fdbab64b0611f39ed3911a35fed1010e36ba3ca2b452dd2a35e1230da` |
| `desktop/app/html/branch-chat-live.html` | `desktop/app/html/branch-chat-live.html` | 178432 | `0f6866efe0ae540c818b25e81294779a59e54b12ac80c7493d92f33f8a3cc1e9` |
| `desktop/app/html/vendor/markdown-it.min.js` | `desktop/app/node_modules/markdown-it/dist/markdown-it.min.js` | 123618 | `38c70a1e7ca91ab40e2d9e6e60129851a717ed1c7d4acbbdd41bf9503791cf68` |
| `desktop/app/package-lock.json` | `desktop/app/package-lock.json` | 27639 | `38509b47a1a1579600243e23cf070367d6dbef293f339594ec522c12c25a71a0` |
| `desktop/app/package.json` | `desktop/app/package.json` | 454 | `44c55a766392ef1162b9aadea8fadcfa34f1bbb46b1a9b2d5c9c9fbebe41d6f5` |
| `desktop/app/src/account.js` | `desktop/app/src/account.js` | 28882 | `0614d827ab03179f43499e851d3a1b16a7e9237948a15ba698c9ae4f38a71e26` |
| `desktop/app/src/api.js` | `desktop/app/src/api.js` | 5525 | `a7efde2b286a3edc378dccfd4382979eaa0da610d8a18f7283d4853f776e1203` |
| `desktop/app/src/common.js` | `desktop/app/src/common.js` | 4183 | `f0ff0a4b85111d3e8cd591b2459df78e973eccef76ca3f6bafa7f80755d82d65` |
| `desktop/app/src/history-store.js` | `desktop/app/src/history-store.js` | 6675 | `c83fbe993fc92d87ae6dc982f10fa5a9d23b2cef08695ab79d6050a296d70bb3` |
| `desktop/app/src/keychain-transport.js` | `desktop/app/src/keychain-transport.js` | 6172 | `e16e9c33ee464953df7aed660b0f63255f6053e906b4ea9a959dc107311c6b48` |
| `desktop/app/src/keychain.js` | `desktop/app/src/keychain.js` | 2782 | `3a53144c65d4fd282337b20398111108ec2b770a4ac2f710ebda6284677b98d4` |
| `desktop/app/src/main.js` | `desktop/app/src/main.js` | 10595 | `ef803e7edfa85320449450b2ae134f6c69f32acdeaf9c376ab2bc9bf152be342` |
| `desktop/app/src/network.js` | `desktop/app/src/network.js` | 3708 | `6d990b2372123cc4fcb4d7fdc52f513b585332f7e06d996e6f4a9ce277b6cdcc` |
| `desktop/app/src/preload.js` | `desktop/app/src/preload.js` | 1208 | `cec4c68a1d6d8ca1ba8d1bf4998686daa071b3fd728fbfbde5c69328ba007b2e` |
| `desktop/app/src/providers/README.md` | `desktop/app/src/providers/README.md` | 1725 | `b5ce14abfc999804372cde46590c519b0470d2307c5a1c3fe0c2f5be5a418006` |
| `desktop/app/src/providers/api-key.js` | `desktop/app/src/providers/api-key.js` | 7359 | `c06324dea42619eb1270a8582a363828256c58db6ac442d0432fded6c5dd73ff` |
| `desktop/app/src/providers/catalog.js` | `desktop/app/src/providers/catalog.js` | 1035 | `b96fc38417b6327db8974210a922eaa8b7ecd20fddbabd8a227a5dfe725ae1ce` |
| `desktop/app/src/providers/chatgpt.js` | `desktop/app/src/providers/chatgpt.js` | 676 | `164ffa439045eb982f2b1a15d5df04b24fd0b61d60487ce3d0bde6b31fd05cbb` |
| `desktop/app/src/providers/cli.js` | `desktop/app/src/providers/cli.js` | 6033 | `6f32c0dcfb32bb8453c5a33701f7a101897ca9e07b577c7a71641119a5e69116` |
| `desktop/app/src/providers/errors.js` | `desktop/app/src/providers/errors.js` | 1665 | `00abbad5c6b46106c30909c92a8b7f74f6c9e4c438148020f64095cf2d6137e9` |
| `desktop/app/src/providers/index.js` | `desktop/app/src/providers/index.js` | 5003 | `4d0a08b48071dd9c98b1f6b499ed08bd0520d75355e75dcd48f4d4a5931dd67f` |
| `desktop/app/src/responses.js` | `desktop/app/src/responses.js` | 12375 | `47b262bd4b062cf0295a0bb50addea71e3b442cb38e38a48e8bc890034498514` |
| `desktop/assets/Twig.icns` | `desktop/assets/Twig.icns` | 1111784 | `de5de0e246a7864e69d25ced1c3b034a644ed15c324724ad718870401196770d` |
| `desktop/build.sh` | `desktop/build.sh` | 9121 | `4c4d44754a0a7484498f74b5895839ec131b2019ba3c67be983d027a04346c92` |
| `desktop/helper/KeychainHelper.swift` | `desktop/helper/KeychainHelper.swift` | 3445 | `0fe8f306c08d5de8012132270b2f26b8f3d15600dd4617738741777c5702e70a` |
| `desktop/main.js` | `desktop/main.js` | 118 | `bad3088fd41dbee8c093aa36e7fd8890af4bb90db8cd7d74fb5062ab48bb2bff` |
| `history.py` | `history.py` | 6037 | `1688f92f7e31db8cf68eb7c4f8289fc81bd2ed74cd431e49a5b99f70eb79444a` |
| `requirements.txt` | `新增发布文档/配置` | 235 | `d343692ab8d434477a3581e0081251d23fe2b5d79198957c408b5bd7c27afb66` |
| `vendor/licenses/markdown-it.LICENSE` | `desktop/app/node_modules/markdown-it/LICENSE` | 1073 | `792c48c5a849a15fdf9e37e8bcf9e6d1dd13b32b46c642a748a0a46a9919d473` |
| `vendor/linkify_it/__init__.py` | `vendor/linkify_it/__init__.py` | 111 | `6672925004d41fc640cbf9535ab12048ae1483bbb0e3a6a8c926168a9766e388` |
| `vendor/linkify_it/main.py` | `vendor/linkify_it/main.py` | 21343 | `21f24464e5f9ba74a756fd951c617a7b4407ea2ad570729a279f3c9005405353` |
| `vendor/linkify_it/tlds.py` | `vendor/linkify_it/tlds.py` | 20791 | `a8c8871a5ad71ce43ca3f3cb228f753dd96fa8493551146aeef069cb69beade4` |
| `vendor/linkify_it/ucre.py` | `vendor/linkify_it/ucre.py` | 7103 | `5247bb26b9aec28ff2587271d3ea76a946bffb2bdd42e83dcbda9630e2bbf2fd` |
| `vendor/linkify_it_py-2.0.3.dist-info/LICENSE` | `vendor/linkify_it_py-2.0.3.dist-info/LICENSE` | 2234 | `db5d71f61f0f781f5078df4b6a00d5d3c799fb0bb82bcf448a688e9762618a2e` |
| `vendor/markdown-it.min.js` | `desktop/app/node_modules/markdown-it/dist/markdown-it.min.js` | 123618 | `38c70a1e7ca91ab40e2d9e6e60129851a717ed1c7d4acbbdd41bf9503791cf68` |
| `vendor/markdown_it/__init__.py` | `vendor/markdown_it/__init__.py` | 113 | `f6fdef083ed7409ba37192d4d85d784fc3bcf0924ef77ad9694a0abbb728707f` |
| `vendor/markdown_it/_compat.py` | `vendor/markdown_it/_compat.py` | 246 | `99f85a94fa1b1e997cb98b7657a482399ab71ea6869563fc323202c03bd2ff11` |
| `vendor/markdown_it/_punycode.py` | `vendor/markdown_it/_punycode.py` | 2364 | `63f9be7f3739132fcac34f4c3cd3794d43273d79b6700094644feac1491f16b3` |
| `vendor/markdown_it/cli/__init__.py` | `vendor/markdown_it/cli/__init__.py` | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `vendor/markdown_it/cli/parse.py` | `vendor/markdown_it/cli/parse.py` | 2901 | `6624d2c7ab7b9cb93bac602d222d1ad36101f6c0c6267ed82e328ab6e7ddc0d0` |
| `vendor/markdown_it/common/__init__.py` | `vendor/markdown_it/common/__init__.py` | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `vendor/markdown_it/common/entities.py` | `vendor/markdown_it/common/entities.py` | 156 | `eae9448c1016607e655686e0a67e650a13d884f2a474fc951e9353eced7fc7dd` |
| `vendor/markdown_it/common/html_blocks.py` | `vendor/markdown_it/common/html_blocks.py` | 932 | `d5c301a7a8c8757a821ef12cda6a49a951aa4ee162e84c4be153bbe78ca4b205` |
| `vendor/markdown_it/common/html_re.py` | `vendor/markdown_it/common/html_re.py` | 929 | `d2ae501644a75ff97b39bdfb3034a3d94613d289c23f3ff4ee15287762be6ba0` |
| `vendor/markdown_it/common/normalize_url.py` | `vendor/markdown_it/common/normalize_url.py` | 2568 | `6af3979cb77dc70e63535ab93cb7ed8c033da6f1b1f25f500c4926652cab3208` |
| `vendor/markdown_it/common/utils.py` | `vendor/markdown_it/common/utils.py` | 10728 | `976ca952ea7b8d507019925bf0cda5c659664d6abcc0de53315e3432776abb50` |
| `vendor/markdown_it/helpers/__init__.py` | `vendor/markdown_it/helpers/__init__.py` | 253 | `f56ec6c9ca5972adaea7509d55c52974defb8bd565e0dd024f7cb7a8c9138d8e` |
| `vendor/markdown_it/helpers/parse_link_destination.py` | `vendor/markdown_it/helpers/parse_link_destination.py` | 1977 | `c21268128e36466822569c9cd939936fbde73cadcbf8366e66a7c4d9ff01db44` |
| `vendor/markdown_it/helpers/parse_link_label.py` | `vendor/markdown_it/helpers/parse_link_label.py` | 1036 | `1d70271a500bfb63a9e88fa57debb30482418c4482459c2ceb128a4b794a1528` |
| `vendor/markdown_it/helpers/parse_link_title.py` | `vendor/markdown_it/helpers/parse_link_title.py` | 1425 | `e61e5872d0143e669e06a025083cf3076db4fa2eb81f1632276eee8bec4c067d` |
| `vendor/markdown_it/main.py` | `vendor/markdown_it/main.py` | 12772 | `ec16009016c39a06dd54636ba4069667ffaedbe0e862c382b575a0e6ebf71af8` |
| `vendor/markdown_it/parser_block.py` | `vendor/markdown_it/parser_block.py` | 3911 | `d5bbd930321d7c162b44d1e964fce65fa5b81975da1540eaab689ac4358ff813` |
| `vendor/markdown_it/parser_core.py` | `vendor/markdown_it/parser_core.py` | 1010 | `6ac3c79ef2f4b24da8a960baf5533c380a8ab3e0e4fbe1911e11b06689cb9bab` |
| `vendor/markdown_it/parser_inline.py` | `vendor/markdown_it/parser_inline.py` | 4997 | `d19022471d86910df9bdad504710de0d9be96b8e30641367545b06cc2ca3fcfa` |
| `vendor/markdown_it/port.yaml` | `vendor/markdown_it/port.yaml` | 2446 | `17a5afb431718ee679a3436d9893b43fc4a41ba39f38d0a3fe080a831e226165` |
| `vendor/markdown_it/presets/__init__.py` | `vendor/markdown_it/presets/__init__.py` | 970 | `b4b73da1de625c1124291eb06d73953c2e52e6f90660afbaeed42c9615aeecb6` |
| `vendor/markdown_it/presets/commonmark.py` | `vendor/markdown_it/presets/commonmark.py` | 2868 | `a6a5673a73260a6899587bcd9d7c78135152f15574ee372a516d44b07baff6b1` |
| `vendor/markdown_it/presets/default.py` | `vendor/markdown_it/presets/default.py` | 1810 | `4e0aa78e31d7e9259c125939ca35b58683fcb76f84499d10cab987a6b9882f5f` |
| `vendor/markdown_it/presets/zero.py` | `vendor/markdown_it/presets/zero.py` | 2112 | `daf113411456d6ff548374ec75184cf6beb081946e4dcbe88f072a0dcb197e42` |
| `vendor/markdown_it/py.typed` | `vendor/markdown_it/py.typed` | 26 | `f0f8f2675695a10a5156fb7bd66bafbaae6a13e8d315990af862c792175e6e67` |
| `vendor/markdown_it/renderer.py` | `vendor/markdown_it/renderer.py` | 9970 | `8d9eb6a0afb2faa6b3f28f130f109432f4b939abeb689dbed6e69656aad40afd` |
| `vendor/markdown_it/ruler.py` | `vendor/markdown_it/ruler.py` | 9199 | `275f0faeeeeeefb92a25f9cc0b9a22156827c3fe7cbe46df9398564018040fbb` |
| `vendor/markdown_it/rules_block/__init__.py` | `vendor/markdown_it/rules_block/__init__.py` | 553 | `f2cbb5b4ec43c3f211f4949d82a7e419948d758a59642042f4c32614e0dd6e61` |
| `vendor/markdown_it/rules_block/blockquote.py` | `vendor/markdown_it/rules_block/blockquote.py` | 8887 | `eeeca64b7e9d72b9de7770ec21a45ca9c6c5535365ca686fb19a445d30f7fe7f` |
| `vendor/markdown_it/rules_block/code.py` | `vendor/markdown_it/rules_block/code.py` | 859 | `0120278ac838852d918673ffeffd7fa63c7835b152626aecea51c382d1cf5c8a` |
| `vendor/markdown_it/rules_block/fence.py` | `vendor/markdown_it/rules_block/fence.py` | 2537 | `049814f8fa99e2f0250aa19cadcf14b5d2e9249c8c79158df86f8ea7ecf1acc7` |
| `vendor/markdown_it/rules_block/heading.py` | `vendor/markdown_it/rules_block/heading.py` | 1746 | `7bd367bd72db6356efa30abf3dde12fa0e8b6d5837882c76eaacf0bf78cb5321` |
| `vendor/markdown_it/rules_block/hr.py` | `vendor/markdown_it/rules_block/hr.py` | 1226 | `7cf27eb6e6c52a3c49c6128f89303154ffbf2c761b02adf6899e76279b05c4e5` |
| `vendor/markdown_it/rules_block/html_block.py` | `vendor/markdown_it/rules_block/html_block.py` | 2721 | `c00f296f7e0bb59af50642004e018a4012065f98d034e930665f54184aaf6f93` |
| `vendor/markdown_it/rules_block/lheading.py` | `vendor/markdown_it/rules_block/lheading.py` | 2625 | `7d6a04b94a3b4b6b2faf950c2a6c9032487486179800783680c336eba32882ce` |
| `vendor/markdown_it/rules_block/list.py` | `vendor/markdown_it/rules_block/list.py` | 9668 | `808a1d900245c8e2322826428f994094bee3223e64033ac36fe2bed8c14da656` |
| `vendor/markdown_it/rules_block/paragraph.py` | `vendor/markdown_it/rules_block/paragraph.py` | 1818 | `a50a939fcc980c8ebf9965fefe6e8f5d8e30bc3401d67678755529de02aed460` |
| `vendor/markdown_it/rules_block/reference.py` | `vendor/markdown_it/rules_block/reference.py` | 6168 | `ab347e289ffad16f19ceec1818b94ed5b8071d540fe2a9581b8c85a4ea4d96c0` |
| `vendor/markdown_it/rules_block/state_block.py` | `vendor/markdown_it/rules_block/state_block.py` | 8422 | `1e8c2c432cb98465226c7e0745958a7cb2255de0d49ee58bee4a45d3ead2c283` |
| `vendor/markdown_it/rules_block/table.py` | `vendor/markdown_it/rules_block/table.py` | 6987 | `66391cd37efc42d7d0ceb86b3560b691562c1a738b699c83ddd5c6d6e81f5feb` |
| `vendor/markdown_it/rules_core/__init__.py` | `vendor/markdown_it/rules_core/__init__.py` | 394 | `25934ea4b6788b5bd1e7a4ad89d51af80fc0b355ed6c3c1047488412b397c8e2` |
| `vendor/markdown_it/rules_core/block.py` | `vendor/markdown_it/rules_core/block.py` | 372 | `d3f258d42532f87d8ea2816d204640002b6ea0650ca21831a3867a03f5229d28` |
| `vendor/markdown_it/rules_core/inline.py` | `vendor/markdown_it/rules_core/inline.py` | 325 | `f685a67818491c4ef1e3ba0970df72a7a52c019b6b118fc0f9599fa0cbca95de` |
| `vendor/markdown_it/rules_core/linkify.py` | `vendor/markdown_it/rules_core/linkify.py` | 5141 | `9a342aa64fe51cb876371c3850568bc5ae3b1608be3879e60da9a58179e19afd` |
| `vendor/markdown_it/rules_core/normalize.py` | `vendor/markdown_it/rules_core/normalize.py` | 402 | `a959013b87a58ad3f3c8ffec404361a3ec9c525f2ce1e359d7366bb11d800209` |
| `vendor/markdown_it/rules_core/replacements.py` | `vendor/markdown_it/rules_core/replacements.py` | 3470 | `3472fd30eb849cfb8c14f2c3b536032bdca3ec5d854a578cafa6cfae8f9c89a4` |
| `vendor/markdown_it/rules_core/smartquotes.py` | `vendor/markdown_it/rules_core/smartquotes.py` | 7443 | `0ad6b011c4c7620cc8599c31206b3c7bca122a19b407bb61db7d3923714d11cd` |
| `vendor/markdown_it/rules_core/state_core.py` | `vendor/markdown_it/rules_core/state_core.py` | 570 | `1ea599094af97d6ef11ba8de4190dd3b4844f61c71ca5dfff9b6b080ecb9ec76` |
| `vendor/markdown_it/rules_core/text_join.py` | `vendor/markdown_it/rules_core/text_join.py` | 1172 | `255baaff6ecba08d088c90e60973ae4624ecd6b99216115452387a31d17f6029` |
| `vendor/markdown_it/rules_inline/__init__.py` | `vendor/markdown_it/rules_inline/__init__.py` | 696 | `66f97c3fc57cdf4bc385c40a12578b299fe9682fb2a539fb796a6615af72c924` |
| `vendor/markdown_it/rules_inline/autolink.py` | `vendor/markdown_it/rules_inline/autolink.py` | 2079 | `978118ece2f3b9d6b7e74713e83bbf760804c1c6fde93bc3ed83d77f61fa3f53` |
| `vendor/markdown_it/rules_inline/backticks.py` | `vendor/markdown_it/rules_inline/backticks.py` | 2037 | `27b6dece38cdc625e52aabc77347c99076701fbfb69c1b1756370ac9d93c1383` |
| `vendor/markdown_it/rules_inline/balance_pairs.py` | `vendor/markdown_it/rules_inline/balance_pairs.py` | 4851 | `be27dab269ded36b0d681070b99b00e32234daf9afd60bd5378a91f9bf66eb61` |
| `vendor/markdown_it/rules_inline/emphasis.py` | `vendor/markdown_it/rules_inline/emphasis.py` | 3123 | `eda0cb671d0995e92ebdbbb7b845130e1269d346743e3ea0e02dfe54b848f02a` |
| `vendor/markdown_it/rules_inline/entity.py` | `vendor/markdown_it/rules_inline/entity.py` | 1651 | `084f00206322e62b046b6e1136c7a8d304664d36a3e582db81315d0e605eb005` |
| `vendor/markdown_it/rules_inline/escape.py` | `vendor/markdown_it/rules_inline/escape.py` | 1658 | `e4311aecee81c947d775766e75c17b259c0bc571b59e302e5c8394b0d0cf3ea5` |
| `vendor/markdown_it/rules_inline/fragments_join.py` | `vendor/markdown_it/rules_inline/fragments_join.py` | 1493 | `ff725bc16609cfbe2044779993a4fc79d5494f62154ac8bb15f98926589e4250` |
| `vendor/markdown_it/rules_inline/html_inline.py` | `vendor/markdown_it/rules_inline/html_inline.py` | 1130 | `48183a1d1d0746a09dae491e73475f398b90740ab27de2d114b790820b608ef8` |
| `vendor/markdown_it/rules_inline/image.py` | `vendor/markdown_it/rules_inline/image.py` | 4135 | `00c3bb925b3973e0b803f4b6ac188894a0fc050f2f220c96517eef0a95f2fd0b` |
| `vendor/markdown_it/rules_inline/link.py` | `vendor/markdown_it/rules_inline/link.py` | 4318 | `c117533318cd605895eaea2e64c30bddf20fbf216b3ed3075b324d0507102d5d` |
| `vendor/markdown_it/rules_inline/linkify.py` | `vendor/markdown_it/rules_inline/linkify.py` | 1704 | `8261f0e7d4ac3102c89afeafd5190363d95c40099337e519e06c1116247c8e58` |
| `vendor/markdown_it/rules_inline/newline.py` | `vendor/markdown_it/rules_inline/newline.py` | 1296 | `2c4221041ff73cf2de08081a0b69da85e3235b937a6fd51a001eac878ec2933f` |
| `vendor/markdown_it/rules_inline/state_inline.py` | `vendor/markdown_it/rules_inline/state_inline.py` | 5101 | `ad798c5f43f4a427febfed35dd8076e0c050c4c9f674986849940c358019f074` |
| `vendor/markdown_it/rules_inline/strikethrough.py` | `vendor/markdown_it/rules_inline/strikethrough.py` | 3214 | `a7070f972864879a6a155c51092add5b974d0883ad5387838aded35434cf2150` |
| `vendor/markdown_it/rules_inline/text.py` | `vendor/markdown_it/rules_inline/text.py` | 901 | `1b098c559ce2026863e3c97d55a5c05f0cf350a0e485a035e2d86ff9309a4b63` |
| `vendor/markdown_it/token.py` | `vendor/markdown_it/token.py` | 6439 | `344beea1801e0e1f3feb34fa7ee9337689dcbac54e8f250ac36ce3b0d8199a9e` |
| `vendor/markdown_it/tree.py` | `vendor/markdown_it/tree.py` | 11421 | `6314aaab7a92ba11c79b59d0a4f521c83038548587bbf1bff766ca7547175c63` |
| `vendor/markdown_it/utils.py` | `vendor/markdown_it/utils.py` | 5365 | `ccfa10f2586fc6d25f83a88d4a29b42dc9c02f46385e75771b80c820a98bf0e5` |
| `vendor/markdown_it_py-3.0.0.dist-info/LICENSE` | `vendor/markdown_it_py-3.0.0.dist-info/LICENSE` | 1078 | `4a2260d6e2cd0f5a151a1e86dbfe7d3ed552b1e2beabf9941c1ba5c49cbce484` |
| `vendor/markdown_it_py-3.0.0.dist-info/LICENSE.markdown-it` | `vendor/markdown_it_py-3.0.0.dist-info/LICENSE.markdown-it` | 1073 | `792c48c5a849a15fdf9e37e8bcf9e6d1dd13b32b46c642a748a0a46a9919d473` |
| `vendor/mdurl/__init__.py` | `vendor/mdurl/__init__.py` | 547 | `d6fa44f3d3725e7888459342ff87fa04f9b751be1b3e7b637f2ca12d147ba295` |
| `vendor/mdurl/_decode.py` | `vendor/mdurl/_decode.py` | 3004 | `dd0fe00d0a94fff4ef0dbbbbc7e6fd2e36d5978416cb983fa85c258dcbaf37f6` |
| `vendor/mdurl/_encode.py` | `vendor/mdurl/_encode.py` | 2602 | `82824b505b75878ad564daaa9bdb75e4dc365be6c55d8404cb7691d352265afb` |
| `vendor/mdurl/_format.py` | `vendor/mdurl/_format.py` | 626 | `c5972dd2675e3d70341f7900ab18c6b650793bce86df90c060c1a4038e02981e` |
| `vendor/mdurl/_parse.py` | `vendor/mdurl/_parse.py` | 11374 | `7b365290cdbfe0d436671d38eec11d7091bb3584111478992bb63c20d1c5cf06` |
| `vendor/mdurl/_url.py` | `vendor/mdurl/_url.py` | 284 | `e6442745037603f1b8b2f2e747365c1b46dfa03f406c1ad80d7a2eb031d9df3d` |
| `vendor/mdurl/py.typed` | `vendor/mdurl/py.typed` | 26 | `f0f8f2675695a10a5156fb7bd66bafbaae6a13e8d315990af862c792175e6e67` |
| `vendor/mdurl-0.1.2.dist-info/LICENSE` | `vendor/mdurl-0.1.2.dist-info/LICENSE` | 2338 | `7c605df6e28667a9603118e98274f64a49ce3eed0d26fccce9534a345e0ef955` |
| `vendor/uc_micro/__init__.py` | `vendor/uc_micro/__init__.py` | 88 | `7743615a0e9e7e7540fcd376511564d54d0fe46c00e70531c51db1c9fea9c721` |
| `vendor/uc_micro/categories/Cc/__init__.py` | `vendor/uc_micro/categories/Cc/__init__.py` | 25 | `b81dd2ef806560390183dedba2f5fa4d34368767baac55a8e38be12f50fee670` |
| `vendor/uc_micro/categories/Cc/regex.py` | `vendor/uc_micro/categories/Cc/regex.py` | 30 | `5884aa62da1e29e9f3d2b5b7a6d3b4b2849bc24ca5506639ba59b03168875e66` |
| `vendor/uc_micro/categories/Cf/__init__.py` | `vendor/uc_micro/categories/Cf/__init__.py` | 25 | `b81dd2ef806560390183dedba2f5fa4d34368767baac55a8e38be12f50fee670` |
| `vendor/uc_micro/categories/Cf/regex.py` | `vendor/uc_micro/categories/Cf/regex.py` | 239 | `4a4e5e6dd3b7cda39b6b868a58922df9781ad8532c8fd73f5729f49de4bab927` |
| `vendor/uc_micro/categories/P/__init__.py` | `vendor/uc_micro/categories/P/__init__.py` | 25 | `b81dd2ef806560390183dedba2f5fa4d34368767baac55a8e38be12f50fee670` |
| `vendor/uc_micro/categories/P/regex.py` | `vendor/uc_micro/categories/P/regex.py` | 1916 | `0f6e69a37bf7891738725c4cf8141003e8eef9b5a16c4ad4b0b4c7b3cbe53196` |
| `vendor/uc_micro/categories/Z/__init__.py` | `vendor/uc_micro/categories/Z/__init__.py` | 25 | `b81dd2ef806560390183dedba2f5fa4d34368767baac55a8e38be12f50fee670` |
| `vendor/uc_micro/categories/Z/regex.py` | `vendor/uc_micro/categories/Z/regex.py` | 68 | `652cc0d8bd4a6ccdf1742ad23a13afb44d0f2a151fb8fcddc035b8d682166ab4` |
| `vendor/uc_micro/categories/__init__.py` | `vendor/uc_micro/categories/__init__.py` | 70 | `dbfcf52c9e215e4f7f63023969d60583ca958ba37879cc589e3c9aeda9ca3c04` |
| `vendor/uc_micro/properties/Any/__init__.py` | `vendor/uc_micro/properties/Any/__init__.py` | 25 | `b81dd2ef806560390183dedba2f5fa4d34368767baac55a8e38be12f50fee670` |
| `vendor/uc_micro/properties/Any/regex.py` | `vendor/uc_micro/properties/Any/regex.py` | 154 | `1e3631ae356e8711d836ce1fb1dca4b1130e6ba92a32b665d45c98cc9e267d64` |
| `vendor/uc_micro/properties/__init__.py` | `vendor/uc_micro/properties/__init__.py` | 19 | `cf91c5879f61362f4f5edec9fcd7fabe55456d927a24bda0e246cba573e5c4ac` |
| `vendor/uc_micro_py-1.0.3.dist-info/LICENSE` | `vendor/uc_micro_py-1.0.3.dist-info/LICENSE` | 2253 | `270c94e1a22aca5eb28f4e67490062530b319b2f61d2f5d55390828d59760a95` |

内容合计：137 个文件，2,185,485 字节（不含本清单）。
