# xq-captcha-core

`xq-click-captcha` 与 `xq-slide-captcha` 的共享核心：请求传输、响应解析、回调、状态、选项合并、通用 UI 基础件与门面基类 `BaseCaptcha`。

两个验证码包只保留各自特有的交互实现，公开 API 与后端协议由 core 统一保证，避免两处重复维护导致行为漂移。

## 环境要求

- Node.js `^20.19.0 || >=22.12.0`
- 构建：unbuild；测试：Node 内置 `node:test`（无额外测试依赖）

## 使用

普通用户不直接安装本包——安装 `xq-click-captcha` 或 `xq-slide-captcha` 时会自动带入。

如果你想基于同一套后端协议实现新的验证码类型：

```ts
import {
  BaseCaptcha,
  CaptchaAdapter,
  buildModalShell,
  type BaseOptions,
  type CaptchaData,
  type CaptchaHooks,
  type ModalShellSpec,
} from 'xq-captcha-core';

class MyAdapter extends CaptchaAdapter {
  buildModal(options: BaseOptions) {
    return buildModalShell(options, shellSpec);   // 弹窗外壳由 core 生成，类型只提供规格
  }
  render(data: CaptchaData) { /* 画这张图 */ }
  collectAnswer() { return { /* 提交给 captchacheck 的答案 */ }; }
  reset() { /* 清空本轮作答 */ }
}

class MyCaptcha extends BaseCaptcha {}
new MyCaptcha(new MyAdapter(), hooks, options);
```

`CaptchaAdapter` 只有这 4 个必选方法，其余交互钩子（`attach` / `detach` / `suspend` / `prepareRefresh` /
`markFailures` / `beforeRefresh` / `onShown` / `onDataError` / `destroy`）都有默认实现，按需覆盖即可，
接入新类型不必空写九个方法。适配器通过 `bindContext()` 拿到基类注入的 `dom / state / options / loading /
roundId / phase / acceptsInput / commit / setHint / emitRefresh`，不要自行创建 `Dom` 或 `RoundState`，否则会与门面状态脱节。

答案只能经 `ctx.commit()` 交给内核：内核负责状态机流转、拼 `challenge_id`、发校验请求，
适配器没有任何直接提交或写令牌的通道。

**「这一轮还能不能作答」只问 `ctx.acceptsInput()`**——图片就绪且轮次处于 `ready` 才收输入，
`loading / submitting / passed / failed` 一律拒绝。闸门口径只有内核这一处：类型包不要再写
`state.imgLoaded && ctx.phase === 'ready'`，两处迟早漂移成一套锁管不住另一套。手势自身的中间态
（如滑块拖动中）由类型包自己的状态追加判断，`RoundState` 里没有 `busy` 之类的第二把锁。

有背景画布的类型改继承 **`CanvasAdapter`**（`CaptchaAdapter` 的子类，可选）：尺寸回落、resize、
上报换图、解码、显形、测量、落笔这套渲染仪式由基类的 `paintBackground()` 完成，画完调 `markReady()`
放行作答，`state.imgLoaded` 就不再被类型包直写；换图前的收场走 `clearCanvas()`。

### 接入新类型清单

1. **JS 适配包**：继承 `BaseCaptcha`，提供 `CaptchaHooks`（日志前缀、`type`、默认选项、弹窗外壳
   `shell`、加载遮罩 `loading`、触发器 `trigger` 的选择器与类名）+ 一个 `CaptchaAdapter`
   （有背景画布就继承 `CanvasAdapter`）。两类共有的部分已经在 core：坐标 + 计时用 `PointRecorder` 采、
   提示条文案用 `ctx.setHint()` 写、图片解码与背景绘制用 `CanvasAdapter.paintBackground()`，
   新类型不需要再写一遍。
2. **类型专有字段不用改 core**：`CaptchaData` 只声明各类型共有的契约（`success` / `type` /
   `image_base64` / `bg_width` / `bg_height` / `challenge_id` 等），其余一律走它的
   `[extra: string]: unknown` 扩展位——适配器在 `render(data)` 里按自己的字段名读、在
   `collectAnswer()` 里原样交出，内核不解释校验载荷的内容。
   [`test/extend.test.mjs`](test/extend.test.mjs) 就是这条的可执行范例：一个内核从未见过的
   `rotate` 类型，只实现 4 个必选方法并携带自有字段 `angle`，一轮出图 → 提交 → 签发令牌全通。
3. **PHP 后端**：在 `xqkeji/captcha` 的 `src/<type>/` 下实现出题与校验，并在 `config/captcha.php` 注册。
4. **`type` 必须两端一致**：`isValidData()` 会拒绝 `data.type` 与内核 `hooks.type` 不符的响应，
   不一致时表现为「获取验证码失败」而不是静默降级。
5. `CaptchaType` 是开放联合（`'slide' | 'click' | (string & {})`），新增字符串不需要改 core。
6. **输入闸门问 `ctx.acceptsInput()`**：交互处理器入口写 `if (!ctx.acceptsInput()) return;`，
   不要自己拼 `imgLoaded && phase === 'ready'`，也不要加「已提交」布尔量——提交后内核把轮次推到
   `submitting`，闸门自然关闭。
7. **门面壳不必自存适配器**：`BaseCaptcha` 的 `adapter` 是 `protected readonly` 且带泛型参数
   （`class MyCaptcha extends BaseCaptcha<MyAdapter>`），自己的取值器直接 `this.adapter.xxx` 即可。

## 导出

- 主入口 `xq-captcha-core`：全部 API，含依赖 DOM 与 Bootstrap 的 UI shell（`CaptchaDialog` /
  `Trigger` / `FormGuard` / `Loading` / `CanvasSurface` / `CanvasAdapter` / `ModalHost` / `buildModalShell` /
  `loadImage` / `ThemeController`）。
- 纯逻辑入口 `xq-captcha-core/logic`：**完全不碰 DOM** 的内核，可在 Node 环境直接引用或测试——
  `RoundController` / `Round` / `RoundState` / `DEFAULT_BG` / `TokenStore` / `Callbacks` / `DataClient` /
  `Submitter` / `PointRecorder` / `createTransport` / `parseCheckResponse` / `failureMessage` /
  `buildCheckPayload` / `resolveOptions` / `BASE_OPTIONS`。

内核各件的职责：

| 件 | 职责 |
| --- | --- |
| `RoundController` | 显式轮次状态机 `idle → loading → ready → submitting → passed/failed`（终态 `disposed`）；一个 `roundId` 贯穿出图与校验；非法流转抛错，过期轮次返回 `false` |
| `Transport` / `FetchTransport` | `request(method, url, data?, signal?)`，支持外部 `AbortSignal`；超时 `-1`、网络失败 `0` 走 `HttpError`，主动中止走 `AbortError` |
| `parseCheckResponse` / `failureMessage` | 响应归一化成 `CheckResult`：判定见[校验响应判定](#校验响应判定) |
| `TokenStore` | 令牌与通过态的前端缓存 |
| `Callbacks` | 宿主回调注册表，`clear()` 用于 dispose 后彻底失效 |
| `PointRecorder` | 作答坐标 + 相对时间戳采集：`begin()` 锚定手势起点，未 begin 时首个 `record()` 自锚定，坐标取整到图片像素 |
| `CanvasAdapter` | 可选适配器基类：`paintBackground()` 跑完背景渲染仪式并返回解码好的图片，`markReady()` 是 `state.imgLoaded` 的唯一出口，`clearCanvas()` 负责换图前的收场 |

## 安全边界

**表单守卫不是安全边界。** `FormGuard` 的 `setCustomValidity` 与隐藏字段只存在于浏览器里，
curl、改 DOM、直接打接口都能绕过它。它的作用只是让用户填错时立刻看到提示、不白跑一次提交。

服务端必须对令牌做二次校验：`xqkeji/captcha` 的 `SecondaryToken::verify($token, $type)`
（见 `config/captcha.php` 的校验模式配置）。另外 `captchacheck` 请求**永远不带 token** 字段——
后端是 dual 模式，收到 token 会走令牌二次校验并把它消费掉，后续表单提交必然失败；
token 只能由校验成功的响应下发。

### 校验响应判定

`parseCheckResponse(body, fallbackMessage, legacyOkText = false)` 把各种后端形态收敛成
`{ success, token, message }`，判定只有三条规则，**默认拒绝**：

1. **显式成功状态才算数**：`data.success === true` 或顶层 `success === true`。
   业务字段优先于信封——`{code:200, data:{success:false}}` 是失败，信封码只说明「请求送到了」。
2. **没有显式 `success` 时才看成功信号**：`code === 200`（严格等号，字符串 `"200"` 不认）、
   `status === 'ok' | 'success'`，信封层与数据层都查。
3. **解析不出对象就是失败**：非 JSON 的响应体默认 `success: false`。

`token` / `message` 的取值按「数据层优先、顶层兜底」逐项回落，`message` 再退到 `error` 字段与 `failText`。

老后端直接返回纯文本 `ok` / `"ok"` / `true` / `1` 的，用 `legacyOkText: true` 显式开启——
默认关闭，因为任何返回 `1` 的端点都会被当成验证通过。前端判定只是体验层，
真正的边界始终是 `SecondaryToken::verify()`。

## 开发与验证

```bash
npm install
npm run typecheck
npm test        # 76 项：轮次状态机、响应判定优先级、选项合并、transport、载荷、门面编排、输入闸门、画布渲染仪式、表单守卫与归属、坐标采集器、新类型接入
npm run build   # dist/index.{mjs,cjs,d.ts} + dist/logic.*
```

测试跑的是构建产物 `dist/*.mjs`（`node --test test/*.test.mjs`），门面编排用
`test/helpers/fake-dom.mjs` 的最小 DOM 桩 + `node:test` 的 `mock.timers` 驱动，不依赖浏览器与 Bootstrap。

## 发布

OIDC Trusted Publishing，打 `v*` tag 触发 workflow。必须先于两个消费包发布：

1. `xq-captcha-core`
2. `xq-click-captcha` / `xq-slide-captcha`

## 许可

AGPL-3.0-only © xqkeji.cn
