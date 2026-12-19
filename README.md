<p align="center">
  <img src="public/lightdraw.svg" alt="光绘课堂图标" width="84" height="84" />
</p>

<h1 align="center">光绘课堂 · LightDraw</h1>

<p align="center">在浏览器中搭建光路，探索电场和磁场。</p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/React-TypeScript-2563eb" alt="React 与 TypeScript" /></a>
  <a href="engine/Cargo.toml"><img src="https://img.shields.io/badge/Rust-WebAssembly-6750a4" alt="Rust 与 WebAssembly" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--only-176b45" alt="许可协议 GPL-3.0-only" /></a>
</p>

<p align="center">
  <a href="https://lightdraw.martinphysics.club/"><strong>打开光绘课堂</strong></a>
  · <a href="docs/guide.md">使用参考</a>
  · <a href="docs/technical.md">技术参考</a>
  · <a href="docs/performance.md">性能记录</a>
  · <a href="README.en.md">English</a>
</p>

光绘课堂是一款面向物理教学的二维模拟工具。拖动透镜、改变电荷量或反转电流，观察光路和场线随之变化。无需安装，模拟和文件读写都在浏览器内完成，场景文件留在本机。

## 快速开始

- **想先试一试？** [打开模拟器](https://lightdraw.martinphysics.club/)，从下方的凸透镜实验开始。
- **准备上课？** [使用参考](docs/guide.md)有三个课堂实验的操作步骤，还介绍了如何搭建自己的场景。
- **准备改代码？** 先[在本地运行](#本地开发与部署)，再看[贡献指南](CONTRIBUTING.md)和[测试说明](tests/README.md)。

请使用启用 JavaScript、支持 WebAssembly、模块化 Web Worker 和 Canvas 2D 的现代浏览器。项目已在 [Chrome 158 上测试](docs/performance.md)。点击顶部的地球图标可切换简体中文和英语，月亮或太阳图标可切换明暗主题。

## 红光和蓝光，哪种先会聚？

打开**几何光学**，选中**凸透镜色散**示例里的透镜。正常色散时，蓝光的焦点离透镜更近。将**色散模式**改为**反常色散**，观察红、蓝光的焦点交换位置。再选**无色散**，看看黄色光束在哪里会聚。

[![几何光学画布中复色平行光通过凸透镜后分成蓝、绿、红光](assets/web/optics.png)](assets/web/optics.png)

点击工具栏上的场景名称即可切换示例。三个画布共有十二个示例，也可以新建空白场景，自行放置光源、三棱镜、玻璃砖、反射镜、光阑、光栅、电荷、导线和线圈等元件。

| 静电场 | 静磁场 |
| --- | --- |
| [![静电场画布中的电场线](assets/web/electric.png)](assets/web/electric.png) | [![静磁场画布中的磁场分布](assets/web/magnetic.png)](assets/web/magnetic.png) |
| 在**电偶极子**中，把右侧电荷从 −1 nC 改为 1 nC。两个电荷同号后，它们之间的场线怎样弯曲？ | 在**反向平行电流**中，把右侧导线的电流从 −1 A 改为 1 A。两根导线的电流同向后，中间的磁场怎样变化？ |

## 保存实验与制作课件

- 想下次继续编辑，请用**保存场景**下载 `.lightdraw.json` 文件。下次切换到对应画布，选择**打开场景**。这也适用于[支持的旧版文件](docs/technical.md#场景文件)。
- **制作课件**时，调整视图、网格和标签，等模拟就绪后选择**导出 PNG**。图片不含编辑手柄。
- **关闭页面前**，请分别保存需要保留的场景。三个画布各自保留编辑和撤销记录，刷新或关闭页面会丢失未保存的内容。

模拟主要用于课堂教学与概念演示。精密工程计算或专业决策需要另行验证。

## 本地开发与部署

准备好 Git、Node.js 24（推荐）、npm 和 rustup。如果已经下载了源码，请进入仓库根目录，从 `npm ci` 开始执行。

```bash
git clone https://github.com/MatinxHT/LightDraw.git
cd LightDraw
npm ci
npm run dev
```

首次编译时，rustup 会按 [`rust-toolchain.toml`](rust-toolchain.toml) 准备稳定版 Rust（最低 1.90）和 WebAssembly 编译目标。打开终端中 Vite 显示的本地地址。其他可用的 Node.js 版本和常见构建问题见[开发环境](docs/technical.md#开发环境)。

当前分支只构建 Web 应用。[React 和 TypeScript](src/App.tsx) 管理编辑状态，[Canvas 2D](src/canvas/) 绘制画面。[Web Worker](src/simulation/) 调用编译为 WebAssembly 的 [Rust 引擎](engine/src/) 计算光路和电磁场。详见[代码与数据流](docs/technical.md#代码与数据流)。

运行 `npm run build` 生成静态站点，运行 `npm run preview` 预览。点击发布版中的 LightDraw 标志，打开“关于”窗口，即可下载与该版本对应的源码包 `source.zip`。

Cloudflare Pages 通过 Git 集成从 `master` 分支部署，使用 [`bash scripts/build-cloudflare-pages.sh`](scripts/build-cloudflare-pages.sh) 构建，输出目录为 `artifacts/cloudflare-pages/wwwroot`。

## 获取帮助与参与

项目由 [@MatinxHT](https://github.com/MatinxHT) 维护。点击应用中的问号查看操作提示，或在 [GitHub Issues](https://github.com/MatinxHT/LightDraw/issues) 提问、反馈问题和分享教学案例。报告安全漏洞请按[安全政策](SECURITY.md)私下联系。

[更新日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md)

<details>
<summary>历史版本</summary>

旧版代码保存在 [archive-dotnet](https://github.com/MatinxHT/LightDraw/tree/archive-dotnet)。历史发布记录见 [GitHub Releases](https://github.com/MatinxHT/LightDraw/releases) 和 [Microsoft Store](https://apps.microsoft.com/detail/9P9JGS0LB77D?hl=zh-cn&gl=CN&ocid=pdpshare)。

</details>

## 许可与致谢

`master` 分支上重写的 Web 版光绘课堂采用 [GNU 通用公共许可证第 3 版](LICENSE)（仅限该版本，SPDX 标识为 `GPL-3.0-only`）。这份 [OSI 批准的开源许可证](https://opensource.org/license/gpl-3.0)允许商业使用、修改和再分发。历史发布版及归档代码仍适用各自随附的许可证。

再分发时，请附上许可证并保留版权、许可和免责声明。分发修改版时，须显著标明修改事实和日期，并按 GPLv3 授权整个修改版。分发编译产物（包括 WebAssembly）时，须按许可证第 6 条向接收者提供对应的完整源代码。

创作灵感来自 [Ray Optics Simulation](https://github.com/ricktu288/ray-optics)，感谢该项目的作者和贡献者。LightDraw 是独立项目，与其没有官方隶属或背书关系。
