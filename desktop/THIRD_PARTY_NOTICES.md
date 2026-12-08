# 第三方软件通知

- Electron 45.6.1（包括 Node.js / Chromium）：Electron 采用 MIT；Chromium 及内含组件各有许可证。构建脚本从安装的 Electron 复制 LICENSE 和 LICENSES.chromium.html 到应用资源目录。
- markdown-it 14.1.0：MIT。
- markdown-it 运行时依赖：argparse 2.0.1（Python-2.0）、entities 4.5.0（BSD-2-Clause）、linkify-it 5.0.2（MIT）、mdurl 2.1.0（MIT）、punycode.js 2.3.1（MIT）、uc.micro 1.0.3（MIT）。构建时将安装的各组件许可证原文复制到应用 licenses/。
- @electron/packager 20.3.1：BSD-2-Clause，仅用于构建；依赖由 package-lock.json 固定，许可证随 npm 安装内容提供。

Twig 自身采用 MIT 许可证，第三方组件仍适用各自许可证。发布构建产物前应核对安装内容和随包许可证。
