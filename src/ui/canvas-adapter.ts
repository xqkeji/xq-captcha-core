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

  /** 最近一次落笔所属轮次；换图期间的迟到解码据此作废。 */
  private paintedRound: string | null = null;
  private background: HTMLImageElement | null = null;

  private readonly handleResize = (): void => {
    if (!this.background || this.paintedRound !== this.ctx.roundId) {
      return;
    }

    // 视口变了，缓存的 scale / invScale 会把作答坐标整体带偏（滑动容差只有几像素）。
    this.canvas.measure();
    this.canvas.drawBackground(this.background);
    this.repaint();
  };

  override attach(): void {
    window.addEventListener('resize', this.handleResize);
  }

  override detach(): void {
    window.removeEventListener('resize', this.handleResize);
  }

  /**
   * 画后端下发的背景图，返回解码好的图片供子类叠自己的图层。
   *
   * 解码失败时让异常抛给门面：本轮判失败、遮罩转错误态，不会画出半张图。
   * 解码在途时若已换图（轮次变了）就返回 null 且不落笔——旧图盖住新图会让用户照着
   * 看到的图作答，而校验比对的是最新一轮的答案，必然误判失败。
   */
  protected async paintBackground(data: CaptchaData): Promise<HTMLImageElement | null> {
    const { state } = this.ctx;
    const roundId = this.ctx.roundId;

    state.imgWidth = data.bg_width || DEFAULT_BG.width;
    state.imgHeight = data.bg_height || DEFAULT_BG.height;
    this.canvas.resize(state.imgWidth, state.imgHeight);
    this.ctx.emitRefresh();

    const image = await loadImage(data.image_base64);

    if (this.ctx.roundId !== roundId) {
      return null;
    }

    this.canvas.setVisible(true);
    this.canvas.measure();
    this.canvas.drawBackground(image);
    this.background = image;
    this.paintedRound = roundId;

    return image;
  }

  /** 本轮可作答：图片与类型自己的图层都已画好，收起遮罩并打开输入闸门。 */
  protected markReady(): void {
    if (this.paintedRound !== this.ctx.roundId) {
      return;
    }

    this.ctx.state.imgLoaded = true;
    this.ctx.loading.hide();
  }

  /** 背景重画后子类的自有工序，默认无操作；有叠加层的类型在这里重算几何与图层。 */
  protected repaint(): void {}

  /** 换图前：收起旧图并亮出加载遮罩。类型自有的清理（淡出标记、清图层）在覆盖里先做。 */
  protected clearCanvas(): void {
    this.canvas.setVisible(false);
    this.canvas.clear();
    this.ctx.loading.show();
  }
}
