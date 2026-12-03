import { CaptchaAdapter } from '../adapter';
import { DEFAULT_BG } from '../core/state';
import type { CaptchaData } from '../core/types';
import { CanvasSurface } from './canvas';
import { loadImage } from './image';

/**
 * 「一张背景画布」类型的适配器基类——**可选**继承。
 *
 * 每个画布类型都要抄一遍的渲染仪式收在这里：尺寸回落 → 画布 resize → 上报换图 →
 * 解码 → 显形 → 测量 → 落笔，最后 `markReady()` 收起遮罩并放行作答。
 * 不用画布的类型（行为式、短验式）继续直接继承 `CaptchaAdapter`，不必绕这一层。
 *
 * 子类负责在 `bindContext()` 里按自己的选择器装配 `canvas`，
 * 以及在自己图层画完后调用 `markReady()`——顺序决定「图就绪」时用户看得见什么。
 */
export abstract class CanvasAdapter extends CaptchaAdapter {
  /** 背景画布（可含若干叠加图层），由子类在 bindContext 中装配。 */
  protected canvas!: CanvasSurface;

  /**
   * 画后端下发的背景图，返回解码好的图片供子类叠自己的图层。
   *
   * 解码失败时让异常抛给门面：本轮判失败、遮罩转错误态，不会画出半张图。
   */
  protected async paintBackground(data: CaptchaData): Promise<HTMLImageElement> {
    const { state } = this.ctx;

    state.imgWidth = data.bg_width || DEFAULT_BG.width;
    state.imgHeight = data.bg_height || DEFAULT_BG.height;
    this.canvas.resize(state.imgWidth, state.imgHeight);
    this.ctx.emitRefresh();

    const image = await loadImage(data.image_base64);
    this.canvas.setVisible(true);
    this.canvas.measure();
    this.canvas.drawBackground(image);

    return image;
  }

  /** 本轮可作答：图片与类型自己的图层都已画好，收起遮罩并打开输入闸门。 */
  protected markReady(): void {
    this.ctx.state.imgLoaded = true;
    this.ctx.loading.hide();
  }

  /** 换图前：收起旧图并亮出加载遮罩。类型自有的清理（淡出标记、清图层）在覆盖里先做。 */
  protected clearCanvas(): void {
    this.canvas.setVisible(false);
    this.canvas.clear();
    this.ctx.loading.show();
  }
}
