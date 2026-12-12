# 参与光绘课堂开发

[返回首页](README.md) · [English](CONTRIBUTING.en.md)

欢迎贡献教学案例、问题报告、文档、翻译、界面设计、测试和代码。光绘课堂侧重在浏览器里搭建二维物理场景，让学生能改变一个条件，观察结果，并解释原因。

## 提出建议或报告问题

先搜索[已有 Issue](https://github.com/MatinxHT/LightDraw/issues)。小型修复和文档改进可直接发起 Pull Request。引入新元件、改变场景格式或进行大规模重构前，请先开 Issue 讨论。发现安全漏洞时，请按[安全政策](SECURITY.md)私下报告。

- **教学案例**请说明教学目标、初始场景、学生要改变的参数，以及预期观察到的现象。可以附上自己制作的 `.lightdraw.json` 文件。
- **操作问题**请提供浏览器名称和版本、操作系统、应用版本或提交号、最短复现步骤，以及预期和实际结果。界面问题还可附上窗口尺寸、缩放比例、输入设备和截图。
- **计算问题**请附上可复现的最小场景，写明几何尺寸、单位、光线或场线密度、可核对的理论结果和允许误差。涉及公开教材或论文时，可给出参考出处。

请勿提交密钥、账号信息、学生个人资料、未经授权的教材或来源不明的素材。公开场景和截图前，请检查元件名称、文件名和浏览器界面是否包含私人信息。

当前范围是几何光学、静电场和静磁场。带电粒子的受力分析与运动轨迹留给学生自行推导。镜面镀膜等研究级建模需求超出本项目的教学范围。

## 在本地运行

从 `master` 创建一个聚焦单个问题的分支。安装 npm、rustup 和 Node.js。推荐使用 [Node.js 24](.node-version)，支持的版本范围为 `^22.12.0 || ^24.0.0 || >=26.0.0`。在仓库根目录执行以下命令。

```bash
npm ci
npm run dev
```

[`rust-toolchain.toml`](rust-toolchain.toml) 让 rustup 为本仓库选择稳定版 Rust（最低 1.90），并准备 `wasm32-unknown-unknown`、rustfmt 和 Clippy。首次编译可能需要下载这些组件。遇到工具链问题时，参阅[开发环境](docs/technical.md#开发环境)。

开发服务器启动前会编译 Rust。打开终端中 Vite 显示的本地地址。修改 Rust 代码后，在另一个终端中运行 `npm run wasm` 再刷新页面。修改 React 组件时，Vite 会自动更新页面。

## 代码组织与约定

| 目录或文件 | 职责 |
| --- | --- |
| [`engine/src/`](engine/src/) | Rust 向量运算、光线追迹、电场与磁场模拟。计算逻辑应能脱离浏览器独立测试 |
| [`src/simulation/`](src/simulation/) | `useSimulation.ts` 调度计算，`engine.ts` 编解码数值，`simulation.worker.ts` 加载并调用 Wasm |
| [`src/scene/`](src/scene/) | `model.ts` 定义元件，`scene.ts` 读写场景文件，`history.ts` 管理撤销记录 |
| [`src/canvas/`](src/canvas/) | `geometry.ts` 处理坐标变换与命中检测，`render.ts` 绘制画面，`Canvas.tsx` 处理指针交互 |
| [`src/main.tsx`](src/main.tsx)、[`src/App.tsx`](src/App.tsx) | 启动应用、切换画布、管理文档和快捷键 |
| [`src/browser.ts`](src/browser.ts) | 文件下载、界面偏好存储和快捷键提示 |
| [`src/components/`](src/components/)、[`src/styles/`](src/styles/) | 工具栏、元件库、属性面板、通用控件和界面样式 |
| [`src/i18n/catalog.ts`](src/i18n/catalog.ts)、[`src/scene/examples.ts`](src/scene/examples.ts) | 中英文界面文字和内置示例 |

- 保持 Rust 和 TypeScript 现有风格，解决类型检查和编译警告。请只格式化本次改动涉及的文件。
- 计算公式注明单位和适用条件。用容差比较浮点数，并测试退化线段、平行或共线、极端缩放及场源附近的边界情况。
- 新增元件或改变 Wasm 输入布局时，同步检查两端的类型编号、字段顺序、记录长度和基准测试输入。用 [`tests/kernel.test.ts`](tests/kernel.test.ts) 验证编译后的 Wasm。
- 修改场景格式时，补充旧文件读取和保存后再次打开的测试。破坏兼容性的改动需要提高相应场景的 `dataVersion` 并提供迁移路径。详见[技术参考](docs/technical.md)。
- 界面文字和使用说明应同时提供简体中文和英语。修改交互后，请检查键盘操作、明暗主题和窄屏布局。

## 提交前验证

在仓库根目录运行以下检查。首次使用 Playwright 时先安装 Chromium。Linux 上若缺少系统依赖，可使用 `npx playwright install --with-deps chromium`。

```bash
npx playwright install chromium
npm run check
npm test
npm run build
npm run test:e2e
```

`npm run check` 包含 `npm run format:check`、TypeScript 类型检查、Rust 格式检查和 Clippy。`npm run format` 会用 Prettier 格式化 TypeScript、TSX、CSS、脚本和项目配置。提交前请检查差异，避免混入无关的格式改动。

`npm test` 运行 Rust 和 Vitest 测试。Playwright 在 4173 端口预览生产构建，修改代码后需重新构建。用 `npm run screenshots` 更新中英文首页截图时，也需要准备 Chromium。

Cloudflare Pages 通过 Git 集成从 `master` 部署。运行 [`bash scripts/build-cloudflare-pages.sh`](scripts/build-cloudflare-pages.sh) 可在本地复现构建。在发布版中点击 LightDraw 标志，打开“关于”窗口，即可下载对应的源码包 `source.zip`。

修改模拟或渲染性能时，可在同一设备、相同场景下比较改动前后的表现。`npm run bench` 在 Node.js 中测量 Wasm 计算时间。`npm run bench:browser` 通过 Chromium 测量拖动元件时的帧间隔和模拟完成所需时间。使用已安装的 Chrome 时，给浏览器测试或基准命令设置环境变量 `PLAYWRIGHT_CHANNEL=chrome`。详见[测试说明](tests/README.md)和[性能记录](docs/performance.md)。

## 提交 Pull Request

说明要解决的问题及教学价值、实现方式和重要取舍。列出运行过的检查、手动测试使用的浏览器和操作步骤，并说明对性能、兼容性和现有文件的影响。行为变化应有回归测试。界面改动可附前后对照截图。请避免混入无关重构、构建产物或本地配置。

## 许可与原创性

`master` 分支上的 Web 重写版采用 [GNU 通用公共许可证第 3 版](LICENSE)（仅限该版本，`GPL-3.0-only`）。这份 [OSI 批准的开源许可证](https://opensource.org/license/gpl-3.0)允许商业使用。历史发布版及归档代码仍适用各自随附的许可证。

- 提交前，请确认你有权按 `GPL-3.0-only` 提供本次贡献。
- 如使用第三方代码、数据、图片、字体或文字，请注明来源和许可证，并保留必要的声明。
- 分发修改版时，须按 GPLv3 授权整个修改版，显著标明修改事实和日期，保留版权、许可和免责声明，并附上许可证。分发编译产物时，须按许可证第 6 条向接收者提供对应的完整源代码。

请勿从许可证不兼容的项目复制代码。署名无法消除许可证冲突。对授权范围有疑问时，请先开 Issue 讨论。

## 行为准则

参与讨论和提交改动时，请遵守[行为准则](CODE_OF_CONDUCT.md)。

尊重不同经验背景和观点，围绕问题本身展开讨论。禁止人身攻击、骚扰、歧视、泄露他人隐私或破坏社区安全。维护者可以编辑、隐藏或拒绝违反这些原则的内容，并限制持续违规者参与。
