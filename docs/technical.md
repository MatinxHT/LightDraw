# 光绘课堂技术参考

[返回首页](../README.md) · [使用参考](guide.md) · [English](technical.en.md)

## 构建与部署

LightDraw 是静态 Web 应用。React 和 TypeScript 负责编辑和绘制，Rust 编译成 WebAssembly，在浏览器的 Web Worker 中计算光路和场线。打开场景、运行模拟和导出文件都在本地完成。

### 开发环境

安装 npm、rustup 和 Node.js。推荐使用 [`.node-version`](../.node-version) 指定的 Node.js 24。开发和测试依赖支持的范围为 `^22.12.0 || ^24.0.0 || >=26.0.0`。从仓库根目录运行以下命令。

```bash
npm ci
npm run dev
```

`npm run dev` 先编译 Rust，再启动 Vite。打开终端显示的本地地址。修改 Rust 代码后，在另一个终端运行 `npm run wasm` 并刷新页面。修改 React 组件时，Vite 会自动更新页面。

[`rust-toolchain.toml`](../rust-toolchain.toml) 为本仓库选择稳定版 Rust（最低 1.90）、`wasm32-unknown-unknown` 目标、rustfmt 和 Clippy。首次编译时 rustup 可能需要联网下载工具链或组件。若编译器版本过低，用 `rustup show active-toolchain` 检查是否有环境变量或目录设置覆盖了仓库配置。若 stable 本身过旧，运行 `rustup update stable`。若提示缺少 Wasm 目标，运行 `rustup target add wasm32-unknown-unknown --toolchain stable`。

首次运行浏览器测试、截图或浏览器基准前，执行 `npx playwright install chromium`，也可以设置环境变量 `PLAYWRIGHT_CHANNEL=chrome` 使用已安装的 Chrome。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行 Rust 单元测试，编译 Wasm，再用 Vitest 检查场景读写和实际 Wasm 接口 |
| `npm run check` | 运行 `npm run format:check`、TypeScript 类型检查、Rust 格式检查和 Clippy |
| `npm run format` | 用 Prettier 格式化 TypeScript、TSX、CSS、脚本和项目配置 |
| `npm run build` | 编译发布版 Wasm，检查类型并打包静态站点 |
| `npm run preview` | 通过 HTTP 预览最近一次构建的站点 |
| `npm run test:e2e` | 用 Playwright 验证生产构建，先执行 `npm run build`，详见[测试说明](../tests/README.md) |
| `npm run screenshots` | 生成中英文首页截图 |
| `npm run bench`、`npm run bench:browser` | 分别测量 Wasm 内核耗时和浏览器交互表现，详见[性能记录](performance.md) |

### 浏览器环境

请通过 HTTP 或 HTTPS 加载应用。直接双击 `index.html` 可能导致浏览器阻止模块或 Worker 加载。浏览器需启用 JavaScript，支持 WebAssembly、模块化 Web Worker 和 Canvas 2D。编辑器还使用 `ResizeObserver`、`Array.prototype.findLast` 和原生 `<dialog>`。项目在 Chrome 158 上做过[性能测试](performance.md)，本地端到端测试使用 Chromium 或 Chrome。

### Cloudflare Pages

| 设置 | 值 |
| --- | --- |
| 生产分支 | `master` |
| 根目录 | 仓库根目录 |
| 构建命令 | `bash scripts/build-cloudflare-pages.sh` |
| 构建输出目录 | `artifacts/cloudflare-pages/wwwroot` |

在本地运行[同一个脚本](../scripts/build-cloudflare-pages.sh)可复现 Pages 构建。脚本检查 Node.js 和 npm，按需安装 rustup、稳定版 Rust 工具链和 Wasm 编译目标，然后按锁文件安装依赖并构建。成功退出前会检查 HTML、Wasm、许可证和源码包。Cloudflare Pages 通过 Git 集成直接构建并发布 `master`，本地测试和性能基准独立运行。

生产构建用[打包脚本](../scripts/package-source.mjs)生成与本次构建对应的 `source.zip`。解压并进入 `LightDraw` 目录后，可用同一 Pages 命令重建站点。应用的“关于”窗口提供源码、[GPL 第 3 版](../LICENSE)和第三方许可入口。源码包仅在点击下载时传输。

部署整个输出目录，保留 `index.html` 与带哈希的 JavaScript、CSS、Worker 和 Wasm 资源的相对路径。若页面打开后没有模拟结果，在浏览器网络面板确认 Worker 和 `.wasm` 请求是否成功。Wasm 的响应类型应为 `application/wasm`。若响应是 HTML，请先检查输出目录和路径重写规则。

## 代码与数据流

1. React 在主线程中管理交互、文档历史和画布。[`src/scene/scene.ts`](../src/scene/scene.ts) 在磁盘上的分类数组和编辑器使用的元件列表之间转换。
2. [`src/simulation/simulation.worker.ts`](../src/simulation/simulation.worker.ts) 通过 Vite 引用 `engine/target/wasm32-unknown-unknown/release/lightdraw.wasm`，使用浏览器的 WebAssembly 接口加载模块，再由 [`src/simulation/engine.ts`](../src/simulation/engine.ts) 调用模拟函数。
3. `engine/src/lib.rs` 将输入解码为 `Element`。`optics.rs` 负责光线追迹，`fields/` 负责电场和磁场。计算代码可用 `cargo test --manifest-path engine/Cargo.toml --locked` 独立测试。
4. Worker 用可转移的数组缓冲区送回结果。画布分为模拟层和编辑层。平移和缩放只改变坐标映射，选中元件或绘制预览只更新编辑层。

[`useSimulation.ts`](../src/simulation/useSimulation.ts) 在上一次计算结束前只保留最新的待处理请求。元件数不变时，编辑器按对象引用识别变化。只有变化的元件少于总数的一半，才发送这些元件的参数行及索引。例如，拖动三个元件中的一个只需发送一行，拖动电偶极子中的一个电荷会发送两行。只调整密度时可复用全部输入行。首次加载、元件数变化或上次求解失败后，会发送完整场景。Worker 在同一实例上按序应用更新。

实测数据详见[性能记录](performance.md)，复测请参阅[内核与浏览器基准](../tests/README.md#performance)。

### Wasm 接口

Rust 持有输入和输出缓冲区。`prepare(count)` 返回输入起始字节地址，最多为 100,000 个元件分配空间。调用方通过 `Float64Array` 写入每个元件的 20 个值，包含元件类型、坐标、状态和物理参数。光学元件复用从零计数的第 16～18 槽，分别传递折射率、玻璃砖厚度和分光镜透射率。名称、ID 和组合关系留在编辑器。增加元件类型时，同步更新 `src/scene/model.ts` 中的 `kinds`、`src/simulation/engine.ts` 中的编码和 `engine/src/lib.rs` 中的解码，并扩充 [Wasm 接口测试](../tests/kernel.test.ts)。

`simulate(mode, density)` 的模式 `0 / 1 / 2` 依次对应光学、静电场和静磁场，返回输出中的 `f64` 数量。`output()` 返回输出起始字节地址。Wasm 内存可能在计算时增长，调用方需重新读取内存缓冲区，并在下一次模拟前复制结果。

| 记录 | 编码 |
| --- | --- |
| 光线线段 | `[x₁, y₁, x₂, y₂, 显示波长, 相对强度]` |
| 场线 | `[点数 n, x₁, y₁, …, xₙ, yₙ]`，各点沿场的方向排列 |
| 磁场法向分量 | `[0, x, y, Bz]`，以特斯拉为单位 |

输出为空表示当前没有可绘制的模拟结果。输入无效或场源数量超过计算上限时，引擎返回 `[NaN]`，Worker 将其转换为错误状态。

## 场景文件

`.lightdraw.json` 为 UTF-8 JSON。`scene.name` 是场景名称。坐标是包含 `x` 和 `y` 的对象，长度单位为毫米，角度单位为度。下表列出的必需数组即使为空也要写成 `[]`。省略可选数组等同于空数组。

| 场景 | `sceneType` | 可读的 `dataVersion` | 写出版本 | `scene` 中的必需数组 |
| --- | --- | --- | --- | --- |
| 几何光学 | 可省略或填 `"optical"`，保存时省略 | 1～15 | 14 或 15 | `lightSources`、`mirrors` |
| 静电场 | `"electrostatic"` | 1 | 1 | `charges` |
| 静磁场 | `"magnetostatic"` | 1 | 1 | `conductors` |

文件上限为 16 MiB，每个分类数组最多 10,000 项。数值必须有限且绝对值不超过 10⁹，线段长度必须大于 10⁻⁶ mm。读取时会校验场景类型、版本、几何和光学 ID。**文件容量与实时计算上限不同**，后者见各节说明。变更字段含义时应提升对应场景的版本，保留旧文件迁移路径和回归测试。

### 几何光学

以下场景让一束复色平行光通过凸透镜。可以用它核对色散方向和焦距。

```json
{
  "dataVersion": 14,
  "scene": {
    "name": "Dispersion",
    "lightSources": [{
      "kind": "parallelLine",
      "position": { "x": -250, "y": 60 },
      "end": { "x": -250, "y": -60 },
      "directionDegrees": 0,
      "spectrum": "composite"
    }],
    "mirrors": [],
    "lenses": [{
      "start": { "x": 0, "y": -100 },
      "end": { "x": 0, "y": 100 },
      "kind": "convex",
      "focalLength": 300,
      "dispersionMode": "normal",
      "dispersionLevel": 5
    }]
  }
}
```

| 数组 | 几何和参数 |
| --- | --- |
| `lightSources` | `position` 为点光源位置或平行光源起点。`kind` 默认为 `point`，`parallelLine` 还需 `end`。`directionDegrees` 为发射方向，`spreadDegrees` 为点光源张角，默认 360° |
| `mirrors`、`beamSplitters`、`screens` | `start` 和 `end` 确定平面镜、分光镜或光屏的有限线段 |
| `circleGlasses`、`circleBlockers` | `center` 为圆心，`radius` 为半径 |
| `prisms` | `center` 为等边三角形中心，`radius` 为外接圆半径，`angleDegrees` 为中心指向一个顶点的角度 |
| `glassSlabs` | `start`、`end` 定义玻璃砖中线，`thickness` 为垂直于中线的厚度 |
| `transmissionGratings` | 线段几何与刻线密度同反射光栅 |
| `apertures` | `start`、`end` 确定外部线段，`openingSize` 为中央通孔宽度 |
| `concaveSphericalMirrors`、`convexSphericalMirrors` | `vertex` 为镜面顶点，`centerOfCurvature` 为球心，`arcAngleDegrees` 为圆心角，默认 180°。两点距离为曲率半径 `R`，近轴焦距大小为 `R/2` |
| `reflectionGratings`、`concaveGratings` | 前者使用线段几何，后者使用凹球面镜几何。`grooveDensityLinesPerMillimeter` 是每毫米刻线数，默认 600 |
| `lenses` | `start`、`end` 确定薄透镜。`kind` 为 `convex` 或 `concave`，`focalLength` 为基准焦距大小，新建时为 300 mm。`dispersionMode` 默认为 `none`，`dispersionLevel` 取 0～10，默认 5 |

使用圆形玻璃、圆形遮光片、三棱镜、玻璃砖、透射光栅或分光镜透射率不等于 0.5 时写出版本 15，其余光学场景写出版本 14。分光镜的 `transmission` 范围为 0～1，缺省值 0.5。玻璃的 `refractiveIndex` 范围为 1～4，缺省值 1.5，色散字段与透镜相同。玻璃砖厚度、外接圆半径和圆形元件半径至少为 0.001 mm。

光学元件可含 `id`、`name` 和 `isTemporarilyHidden`。隐藏元件仍会显示，追迹时跳过。读取旧文件会补齐缺失的 ID 和名称。重复的非空 ID 会被拒绝。`groups` 记录每组的 `id`、`name`、`memberIds` 和 `primaryMemberId`。移除失效引用后，至少有两个有效成员的组合才会保留。每个元件只属于一个组合。

#### 光路

光线与最近的有效表面相交。凹面只反射从球心一侧入射的光，凸面只反射从另一侧入射的光。光屏和光阑的遮挡部分截停光线。圆形遮光片在圆周截停光线。分光镜以透射率 T 和反射率 1 − T 分配强度，跳过强度为零的分支。每条路径最多发生 12 次相互作用，未命中时绘制 2,400 mm。单次计算最多输出 100,000 条线段，包围盒与表面的求交测试合计不超过 1,600 万次。达到上限时，`capped()` 返回真，界面建议降低密度。

小场景直接搜索最近命中。可见表面不少于 64 个且密度至少为 96，或表面达到该数量且已经计算了 96 条线段时，追迹器构建层次包围盒树（BVH）。沿光线优先访问较近的子树，跳过不可能命中更近表面的区域。弧形元件用圆弧端点和弧内的坐标极值确定边界。距离相同时仍按元件优先级和原顺序处理。

#### 玻璃折射与全反射

玻璃砖、等边三棱镜和圆形玻璃均按空气与玻璃的独立界面计算。角度相对法线测量，按 `n₁ sin θ₁ = n₂ sin θ₂` 求折射方向。光线从玻璃射向空气且 `n sin θ₁ > 1` 时发生全反射。其余情况只追迹折射光，忽略菲涅耳部分反射和吸收。支持玻璃内部光源。请避免玻璃重叠、共边或光线正好射向棱角。

以 550 nm 处的折射率为基准，使用教学近似 `n(λ) = max(1, n₅₅₀ + B(1/λ² − 1/0.55²))`。波长以微米计，计算时限制在 0.38～0.78 μm。正常色散取 `B = 0.002 × dispersionLevel` μm²，反常色散取负值，无色散取零。临界角为 `arcsin(1/n₅₅₀)`，仅在折射率大于 1 时显示。

#### 光谱与色散

`spectrum` 默认为 `monochromatic`，`wavelengthNanometers` 默认为 580。`composite` 光源保存 550 nm 参考值，实际包含等强的 450、550 和 650 nm 三个分量。未分开的复色光显示为黄色。复色光首次命中启用色散的透镜或玻璃时分成三束，此后按各自波长计算。

令 `t = clamp((λ − 550) / 100, −1, 1)`，`s = 0.05 × dispersionLevel`。正常色散 `normal` 使用 `f(λ) = f₀(1 + st)`，反常色散 `anomalous` 使用 `f(λ) = f₀(1 − st)`。基准焦距 `f₀` 对应 550 nm，计算焦距下限为 1 mm。上例的蓝、绿、红光分别聚焦在 `x = 225、300、375 mm`。`none` 或等级 0 关闭色散。

#### 衍射

反射和透射光栅在命中点的切线方向求解 `sin βₘ = sin α + mλ/d`。`λ` 用实际波长从纳米换算到毫米，`d` 为刻线密度的倒数。凹面光栅使用局部球面法线。只保留可传播的 0、±1、±2、±3 级。0 级保留混合光谱，在反射光栅上按镜面反射，在透射光栅上沿原方向传播，非零级按每个分量的波长分别计算。按级次绝对值从 0 到 3，显示强度系数依次为 0.9、0.5、0.25、0.1。这些系数用于课堂可视化，不能用来推算光栅的总能量效率。

### 静电场

```json
{
  "dataVersion": 1,
  "sceneType": "electrostatic",
  "scene": {
    "charges": [{ "position": { "x": -100, "y": 0 }, "chargeNanocoulombs": 1 }],
    "plates": [{
      "start": { "x": 100, "y": -150 },
      "end": { "x": 100, "y": 150 },
      "potentialVolts": 0
    }]
  }
}
```

`charges` 记录 `position` 和 `chargeNanocoulombs`，`plates` 记录 `start`、`end` 和 `potentialVolts`。电势以无穷远为零点。上例在正点电荷右侧放置了一块接地平板。

引擎把导体平板划分为总计最多 256 个面元，以各面元中点的给定电势建立线性方程组，用带部分选主元的高斯消元法求感应电荷。对点电荷和感应电荷的库仑场叠加后，沿归一化场方向用四阶龙格–库塔法积分。单条场线最多取 700 步，采样间隔为 7 mm。在远离场源的平滑区域可合并积分步，再用三次 Hermite 插值恢复采样点。遇急转弯时缩短积分步。计算上限为 512 个有效点电荷和 256 块平板。

### 静磁场

```json
{
  "dataVersion": 1,
  "sceneType": "magnetostatic",
  "scene": {
    "conductors": [],
    "verticalConductors": [{ "position": { "x": 0, "y": 0 }, "currentAmperes": 1 }]
  }
}
```

`conductors` 使用 `start`、`end` 表示面内直导线。`verticalConductors` 使用 `position` 表示垂直画布的无限长导线。`planarLoops` 和 `verticalLoops` 使用 `center`、`radius` 表示圆形电流，后者另用 `angleDegrees` 指定线圈平面和画布交线的方向。四类元件均用 `currentAmperes` 保存带符号的电流。电流反号会反转磁场方向。

面内电流产生的法向磁场用带符号的 `Bz` 采样表示。有限直导线使用毕奥–萨伐尔积分的解析式，圆形电流使用 96 个中点做数值积分，导线附近采用 5 mm 的有限芯半径近似。上例的单根垂直导线产生同心圆场线。多根垂直导线的场线由行进方格法提取磁矢势 `Az` 的等值线。存在垂直线圈时，改用四阶龙格–库塔法追踪面内合场。利用圆环对称性成对处理积分点，预先计算积分系数表并做三次 Hermite 插值，导线芯附近改为直接积分。两种方向合计最多计算 256 根有效导线和 32 个有效线圈。

三类模拟均面向教学演示。复杂场景会受到采样密度、近源近似和计算上限的影响。
