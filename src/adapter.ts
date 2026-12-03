import type { CaptchaData, CaptchaType } from './core/types';
import type { RoundPhase } from './core/round';
import type { RoundState } from './core/state';
import type { BaseOptions } from './core/options';
import type { Dom } from './ui/dom';
import type { Loading } from './ui/loading';
import type { ModalShellSpec } from './ui/modal-shell';

/**
 * 内核注入给适配器的共享上下文。
 *
 * 适配器不要自己 new Dom / RoundState / Loading，否则会和门面的状态脱节。
 */
export interface CaptchaContext {
  dom: Dom;
  state: RoundState;
  options: BaseOptions;
  /** 本适配器声明的验证码类型（开放字符串，不再是封闭联合）。 */
  type: CaptchaType;
  /** 画布加载遮罩（结构差异由 hooks.loadingSpec 声明，状态机在内核）。 */
  loading: Loading;
  /** 当前轮次的 roundId：出图与校验共用同一个标识。 */
  roundId: string | null;
  /**
   * 当前轮次的阶段。交互层一般用不到它——能不能作答直接问 `acceptsInput()`；
   * 只有在需要区分「加载中 / 已提交 / 已失败」画不同反馈时才读。
   */
  phase: RoundPhase;
  /**
   * 本轮是否还接受作答输入：图片已就绪且轮次处于 `ready`。
   *
   * 这是唯一的输入闸门，各类型不要自己写 `imgLoaded && phase === 'ready'`——
   * 两处口径迟早漂移成一套锁管不住另一套。手势自身的中间态（如滑块拖动中）
   * 由类型包自己的状态追加判断。
   */
  acceptsInput(): boolean;
  /**
   * 作答完成，请求内核提交本轮答案。
   * 内核会取 collectAnswer()、挂上 challenge_id、走状态机并带上本轮的 AbortSignal。
   */
  commit(): void;
  /** 改写弹窗提示条文案（选择器由 hooks.shell.hint 声明，未声明则忽略）。 */
  setHint(text: string): void;
  /** 上报「已换图」回调（refresh 事件）。 */
  emitRefresh(): void;
}

/**
 * 验证码类型适配器。
 *
 * 必须实现 4 个方法：
 * - `buildModal`：给出弹窗结构（一般就是 `buildModalShell(options, spec)` 一行）
 * - `render`：把后端数据画出来并更新几何状态
 * - `collectAnswer`：交出本轮作答载荷（如 `{points}` / `{offset, track}`）
 * - `reset`：清掉本轮作答
 *
 * 其余交互钩子全部有默认实现，按需覆盖即可，接入新类型不必空写九个方法。
 * 所有方法都只在组件未 dispose 时被调用。
 *
 * 类型自己有背景画布时改继承 `CanvasAdapter`（本文件之外，主入口导出）：
 * 渲染仪式与「本轮就绪」的收尾收在那里，不必每个类型照抄一遍。
 */
export abstract class CaptchaAdapter {
  protected ctx!: CaptchaContext;

  bindContext(ctx: CaptchaContext): void {
    this.ctx = ctx;
  }

  abstract buildModal(options: BaseOptions): HTMLElement;
  abstract render(data: CaptchaData): void | Promise<void>;
  abstract collectAnswer(): Record<string, unknown> | null;
  abstract reset(): void;

  /** init 时挂载交互监听。 */
  attach(): void {}

  /** dispose 时解绑交互监听。 */
  detach(): void {}

  /** 弹窗关闭：中止进行中的交互（如拖动、待触发的键盘提交）。 */
  suspend(): void {}

  /**
   * 换图前：默认清空本轮作答并显示加载遮罩；
   * 需要额外清理（淡出标记、清图层）时覆盖并调用 super.prepareRefresh()。
   */
  prepareRefresh(): void {
    this.reset();
    this.ctx.loading.show();
  }

  /** 校验失败后的反馈（点选包标出错误点）。 */
  markFailures(): void {}

  /** 失败自动换图前的额外清理。 */
  beforeRefresh(): void {}

  /** 弹窗完全显示后（滑动包需重新测量画布）。 */
  onShown(): void {}

  /** 数据 / 图片不可用时的兜底：默认把遮罩切成失败态。 */
  onDataError(): void {
    this.ctx.loading.fail();
  }

  /** 释放适配器自有的定时器与节点。 */
  destroy(): void {}
}

/** 弹窗骨架 + 交互钩子的最小声明，供 `buildModalShell` 使用。 */
export type { ModalShellSpec };
