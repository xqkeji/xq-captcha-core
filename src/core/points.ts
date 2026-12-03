import type { TrackPoint } from './types';

/**
 * 作答坐标 + 时间戳的采集器（滑动轨迹与点选序列共用同一形状）。
 *
 * t 以本轮手势起点为 0 点：拖动包在 pointerdown 调 `begin()`，点选包不预先
 * begin、由第一次 `record()` 锚定起点，两种口径后端都按「相对首次操作」校验。
 * 坐标一律是图片像素，与后端 posX/posY 同一坐标系。
 */
export class PointRecorder {
  private points: TrackPoint[] = [];
  private start = 0;

  get samples(): TrackPoint[] {
    return this.points;
  }

  /** 新一轮手势开始：丢弃旧采样，并以此刻作为 t=0 基准。 */
  begin(): void {
    this.points = [];
    this.start = Date.now();
  }

  record(x: number, y: number): void {
    this.start ||= Date.now();
    this.points.push({ x: Math.round(x), y: Math.round(y), t: Date.now() - this.start });
  }

  reset(): void {
    this.points = [];
    this.start = 0;
  }
}
