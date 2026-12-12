# 更新日志 / Changelog

## 0.8.0（未发布 / Unreleased）

### 简体中文

- `master` 分支的项目许可证从 PolyForm Noncommercial 1.0.0 改为 [GPL-3.0-only](LICENSE)。旧版本仍适用各自随附的许可条款。
- 当前分支只构建 Web 应用。0.7.4 的 .NET 与 Avalonia 桌面版和浏览器版代码保存在 [archive-dotnet](https://github.com/MatinxHT/LightDraw/tree/archive-dotnet)。
- 几何光学、静电场和静磁场共提供九个可编辑示例。点击工具栏上的场景名称即可切换示例。
- 可在对应画布中打开旧版 `.lightdraw.json` 文件。几何光学支持 `dataVersion` 1 至 14，保存时写入 14。静电场和静磁场仍使用版本 1。
- 界面改用 React 和 TypeScript。Rust 模拟引擎编译为 WebAssembly，在 Web Worker 中计算光路和电磁场。参见[本地开发说明](CONTRIBUTING.md)。

### English

- The project license on `master` changed from PolyForm Noncommercial 1.0.0 to [GPL-3.0-only](LICENSE). Earlier versions retain the license terms distributed with them.
- This branch now builds only the web app. The .NET and Avalonia source for the 0.7.4 desktop and browser apps is preserved on [archive-dotnet](https://github.com/MatinxHT/LightDraw/tree/archive-dotnet).
- Choose from nine editable examples across optics, electrostatics and magnetostatics. Click the scene name in the toolbar to switch examples.
- Open older `.lightdraw.json` files in the matching canvas. Optics reads `dataVersion` 1 through 14 and saves version 14. Electrostatics and magnetostatics still use version 1.
- The interface now uses React and TypeScript. The Rust engine compiles to WebAssembly and runs ray tracing and field calculations in a Web Worker. See the [local development instructions](CONTRIBUTING.en.md).
