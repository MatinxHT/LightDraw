# 更新日志 / Changelog

## 0.8.0（未发布 / Unreleased）

### 简体中文

- `master` 分支的项目许可证从 PolyForm Noncommercial 1.0.0 改为 [GPL-3.0-only](LICENSE)。旧版本仍适用各自随附的许可条款。
- 当前分支只构建 Web 应用。0.7.4 的 .NET 与 Avalonia 桌面版和浏览器版代码保存在 [archive-dotnet](https://github.com/MatinxHT/LightDraw/tree/archive-dotnet)。
- 几何光学、静电场和静磁场共提供十二个可编辑示例。点击工具栏上的场景名称即可切换示例。
- 新增三棱镜、玻璃砖、圆形玻璃、透射光栅和圆形遮光片。可调整折射率、色散和分光镜透射率，观察全反射与临界角。
- 可在对应画布中打开旧版 `.lightdraw.json` 文件。几何光学支持 `dataVersion` 1 至 15。使用新增元件或自定义分光比时保存为 15，其余仍保存为 14。静电场和静磁场仍使用版本 1。
- 界面改用 React 和 TypeScript。Rust 模拟引擎编译为 WebAssembly，在 Web Worker 中计算光路和电磁场。参见[本地开发说明](CONTRIBUTING.md)。

### English

- The project license on `master` changed from PolyForm Noncommercial 1.0.0 to [GPL-3.0-only](LICENSE). Earlier versions retain the license terms distributed with them.
- This branch now builds only the web app. The .NET and Avalonia source for the 0.7.4 desktop and browser apps is preserved on [archive-dotnet](https://github.com/MatinxHT/LightDraw/tree/archive-dotnet).
- Choose from twelve editable examples across optics, electrostatics and magnetostatics. Click the scene name in the toolbar to switch examples.
- Added the prism, glass slab, glass disk, transmission grating and disk stop. Adjust refractive index, dispersion and splitter transmission, and explore total internal reflection and the critical angle.
- Open older `.lightdraw.json` files in the matching canvas. Optics reads `dataVersion` 1 through 15. Scenes with new elements or a custom splitter ratio use version 15. Other optics scenes still save as version 14. Electrostatics and magnetostatics still use version 1.
- The interface now uses React and TypeScript. The Rust engine compiles to WebAssembly and runs ray tracing and field calculations in a Web Worker. See the [local development instructions](CONTRIBUTING.en.md).
