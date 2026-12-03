import type { CaptchaType } from './types';

/**
 * 内核持有的共享状态：本轮图片的几何信息 + 交互锁。
 *
 * 刻意不含任何类型特有字段（点击字符数、滑块位移、raf 句柄等），那些属于
 * 各自适配器的内部状态；也不含 token / passed / challengeId，它们分别归
 * TokenStore 与 Round 管。
 */
export class RoundState {
  constructor(public type: CaptchaType) {}

  /** 后端下发的图片像素尺寸（坐标换算基准）。 */
  imgWidth = 240;
  imgHeight = 150;
  /** 显示像素 / 图片像素 的缩放比及其倒数。 */
  scale = 1;
  invScale = 1;
  /** 图片是否已绘制可用：未可用时不接受作答。 */
  imgLoaded = false;
  /** 交互锁：加载中或提交中不接受新的输入。 */
  busy = false;

  /** 开启全新一次验证（show / reset）。 */
  beginRound(): void {
    this.busy = false;
    this.imgLoaded = false;
  }

  /** 换图（refresh）：旧图作废，但弹窗仍在。 */
  beginRefresh(): void {
    this.busy = false;
    this.imgLoaded = false;
  }
}
