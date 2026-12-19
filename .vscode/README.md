# 在 VS Code 调试 LightDraw

按[技术参考](../docs/technical.md)安装 Node.js、Rust 和 WebAssembly 目标，在仓库根目录运行 `npm ci`。选择 **LightDraw Web** 后按 F5。预启动任务会编译 Rust 并启动 Vite，浏览器调试器连接 `http://localhost:5173`。

macOS 上若 F5 报 `command not found: npm`，可以将官方 Node.js 24 压缩包解压到仓库的 `.tools/node/`，使 `.tools/node/bin/node` 和 `.tools/node/bin/npm` 可直接运行。VS Code 任务会将此目录加入 PATH，目录已由 Git 忽略。普通终端可在仓库根目录执行 `export PATH="$PWD/.tools/node/bin:$PATH"`，仅对当前会话生效。

如果 5173 已被其他进程占用，可先结束占用端口的本地任务，或运行 `npm run dev` 并打开 Vite 给出的地址。调试结束后可使用 VS Code 的“终止任务”停止 Vite。修改 Rust 后运行 `npm run wasm`，刷新浏览器。Rust Analyzer 项目入口是 `engine/Cargo.toml`。
