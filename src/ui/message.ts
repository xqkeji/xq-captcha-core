import type { Dom } from './dom';

/** 刻意长于内核的 FAIL_REFRESH_MS：自动换图后红条仍留在新图上，才看得到失败原因。 */
const VISIBLE_MS = 3000;
/** 与 Bootstrap `.fade` 的过渡时长一致。 */
const FADE_MS = 150;

export interface MessageSelectors {
  msgOk: string;
  msgError: string;
}

/** 成功 / 失败反馈条，复用 Bootstrap alert + fade。同一时刻只显示一条。 */
export class Message {
  private timers: number[] = [];

  constructor(
    private readonly dom: Dom,
    private readonly selectors: MessageSelectors,
  ) {}

  show(text: string, ok: boolean): void {
    this.clearTimers();

    const target = this.dom.query(ok ? this.selectors.msgOk : this.selectors.msgError);
    const other = this.dom.query(ok ? this.selectors.msgError : this.selectors.msgOk);

    if (other) {
      other.classList.remove('show');
      other.hidden = true;
    }

    if (!target) {
      return;
    }

    target.textContent = text;
    target.hidden = false;
    // 强制重排，保证连续两次 show 时 Bootstrap 的 fade 过渡也能重新播放。
    void target.offsetWidth;
    target.classList.add('show');

    this.timers.push(
      window.setTimeout(() => {
        target.classList.remove('show');
        this.timers.push(
          window.setTimeout(() => {
            target.hidden = true;
          }, FADE_MS),
        );
      }, VISIBLE_MS),
    );
  }

  hideOk(): void {
    const node = this.dom.query(this.selectors.msgOk);

    if (node) {
      node.classList.remove('show');
      node.hidden = true;
    }
  }

  dispose(): void {
    this.clearTimers();
  }

  private clearTimers(): void {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers = [];
  }
}
