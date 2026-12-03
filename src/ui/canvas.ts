import type { Dom } from './dom';
import type { RoundState } from '../core/state';

export function context2d(
  canvas: HTMLCanvasElement,
  willReadFrequently = false,
): CanvasRenderingContext2D | null {
  return canvas.getContext('2d', { willReadFrequently });
}

/**
 * 画布差异配置。
 *
 * 点选包只有一张背景画布，隐藏时用 `visibility` 保留布局（舞台高度不塌）；
 * 滑动包是「背景 + 叠加图层」两张，隐藏时用 `display`，量宽时还要能退回容器宽。
 */
export interface CanvasSpec {
  /** 画布选择器，第 0 个为背景画布（测量与绘制的基准），其余为叠加图层。 */
  selectors: string[];
  /** 隐藏方式，默认 display。 */
  hide?: 'visibility' | 'display';
  /** 背景画布自身量不到宽度时的兜底宽度（如容器 clientWidth）。 */
  fallbackWidth?(): number;
}

/**
 * 验证码画布层：尺寸跟随图片像素、绘制背景图、把 CSS 宽度换算回图片像素。
 * 具体的标记绘制 / 滑块图层留在各类型适配器里，这里只共用几何。
 */
export class CanvasSurface {
  constructor(
    private readonly dom: Dom,
    private readonly state: RoundState,
    private readonly spec: CanvasSpec,
  ) {}

  /** 背景画布。 */
  get element(): HTMLCanvasElement | null {
    return this.at(0);
  }

  at(index: number): HTMLCanvasElement | null {
    const selector = this.spec.selectors[index];

    return selector ? this.dom.query<HTMLCanvasElement>(selector) : null;
  }

  /** 画布像素尺寸随后端下发的 bg_width / bg_height 走，坐标换算才不失真。 */
  resize(width: number, height: number): void {
    for (const canvas of this.canvases()) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  clear(): void {
    for (const canvas of this.canvases()) {
      this.clearCanvas(canvas);
    }
  }

  /** 只清第 index 张（滑动包换轮时清滑块图层，背景保留到 loading）。 */
  clearAt(index: number): void {
    const canvas = this.at(index);

    if (canvas) {
      this.clearCanvas(canvas);
    }
  }

  setVisible(visible: boolean): void {
    for (const canvas of this.canvases()) {
      if (this.spec.hide === 'visibility') {
        canvas.style.visibility = visible ? 'visible' : 'hidden';
      } else {
        canvas.style.display = visible ? 'block' : 'none';
      }
    }
  }

  /** 必须在画布可见后测量：display:none 时 getBoundingClientRect() 恒为 0。 */
  measure(): void {
    const canvas = this.element;

    if (!canvas || canvas.width <= 0) {
      return;
    }

    // 优先量背景画布自身：答案偏移的折算基准就是它的实际显示宽度，
    // 容器宽度含边框会把折算结果系统性算小，白吃服务端容差。
    const width =
      canvas.getBoundingClientRect().width || this.spec.fallbackWidth?.() || canvas.width;
    this.state.scale = width / canvas.width;
    this.state.invScale = canvas.width / width;
  }

  drawBackground(image: HTMLImageElement): void {
    const canvas = this.element;
    const ctx = canvas && context2d(canvas);

    if (!canvas || !ctx) {
      return;
    }

    const { imgWidth, imgHeight } = this.state;
    ctx.drawImage(image, 0, 0, imgWidth, imgHeight, 0, 0, imgWidth, imgHeight);
  }

  private canvases(): HTMLCanvasElement[] {
    const found: HTMLCanvasElement[] = [];

    for (const selector of this.spec.selectors) {
      const canvas = this.dom.query<HTMLCanvasElement>(selector);

      if (canvas) {
        found.push(canvas);
      }
    }

    return found;
  }

  private clearCanvas(canvas: HTMLCanvasElement): void {
    const ctx = context2d(canvas);

    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
}
