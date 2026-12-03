import type { CaptchaType } from './types';

/**
 * 后端未下发 `bg_width` / `bg_height` 时的兜底尺寸（图片像素）。
 *
 * 同源三处：本轮状态的初值、弹窗模板里画布的 `width` / `height` 属性、渲染前的尺寸回落。
 */
export const DEFAULT_BG = { width: 240, height: 150 } as const;

/**
 * 内核持有的共享状态：本轮图片的几何信息。
 *
 * 刻意不含任何类型特有字段（点击字符数、滑块位移、raf 句柄等），那些属于
 * 各自适配器的内部状态；也不含 token / passed / challengeId / 可作答判定，
 * 它们分别归 TokenStore、Round 与 RoundController.phase 管——「谁能作答」
 * 只有轮次状态机一个真源，交互层不再自己维护输入锁。
 */
export class RoundState {
  constructor(public type: CaptchaType) {}

  /** 后端下发的图片像素尺寸（坐标换算基准）。 */
  imgWidth: number = DEFAULT_BG.width;
  imgHeight: number = DEFAULT_BG.height;
  /** 显示像素 / 图片像素 的缩放比及其倒数。 */
  scale = 1;
  invScale = 1;
  /** 图片是否已绘制可用：未可用时不接受作答。置真只走 `CanvasAdapter.markReady()`。 */
  imgLoaded = false;

  /** 开启全新一次验证（show / reset）。 */
  beginRound(): void {
    this.imgLoaded = false;
  }

  /** 换图（refresh）：旧图作废，但弹窗仍在。 */
  beginRefresh(): void {
    this.imgLoaded = false;
  }
}
