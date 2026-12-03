import Modal from 'bootstrap/js/dist/modal.js';
import type { Dom } from './dom';

const SHAKE_MS = 500;

export interface ModalHostHooks {
  /** 用户主动关闭（btn-close / ESC / 遮罩）时触发；程序调用 close() 不触发。 */
  onUserClose?(): void;
  /** Bootstrap 过渡结束、弹窗完全显示后触发。 */
  onShown?(): void;
}

/**
 * Bootstrap Modal 的统一封装：显隐、遮罩、ESC、焦点陷阱、body 滚动锁定交给 Modal JS。
 * 组件只保留失败抖动、关闭回调与 shown 回调。
 */
export class ModalHost {
  private instance: Modal | null = null;
  private shakeTimer: number | null = null;
  private hideHandler: (() => void) | null = null;
  private shownHandler: (() => void) | null = null;
  private programmatic = false;

  constructor(
    private readonly dom: Dom,
    private readonly modalSelector: string,
    private readonly contentSelector: string,
    private readonly shakeClass: string,
    private readonly hooks: ModalHostHooks = {},
  ) {}

  get element(): HTMLElement | null {
    return this.dom.queryGlobal(this.modalSelector);
  }

  mount(): void {
    const element = this.element;

    if (!element) {
      return;
    }

    if (this.shownHandler) {
      element.removeEventListener('shown.bs.modal', this.shownHandler);
    }

    this.shownHandler = () => this.hooks.onShown?.();
    element.addEventListener('shown.bs.modal', this.shownHandler);

    if (!this.instance) {
      this.instance = Modal.getOrCreateInstance(element, {
        backdrop: true,
        keyboard: true,
        focus: true,
      });
    }

    if (!this.hideHandler) {
      this.hideHandler = () => {
        if (!this.programmatic) {
          this.hooks.onUserClose?.();
        }
        this.programmatic = false;
      };
      element.addEventListener('hide.bs.modal', this.hideHandler);
    }
  }

  open(): void {
    const element = this.element;

    // 弹窗节点还没挂载（未 init 或已被宿主移除）时不报错，交给宿主自己决定时机。
    if (!element) {
      return;
    }

    if (!this.instance) {
      this.instance = Modal.getOrCreateInstance(element, {
        backdrop: true,
        keyboard: true,
        focus: true,
      });
    }

    this.instance.show();
  }

  close(): void {
    const element = this.element;

    if (!element || !Modal.getInstance(element)) {
      return;
    }

    this.programmatic = true;
    this.instance?.hide();
  }

  setType(type: string): void {
    this.element?.setAttribute('data-xq-captcha-type', type);
  }

  shake(): void {
    const content = this.dom.query(this.contentSelector);

    if (!content) {
      return;
    }

    content.classList.add(this.shakeClass);
    this.clearShakeTimer();
    this.shakeTimer = window.setTimeout(() => {
      content.classList.remove(this.shakeClass);
      this.shakeTimer = null;
    }, SHAKE_MS);
  }

  dispose(): void {
    this.clearShakeTimer();

    const element = this.element;

    if (!element) {
      this.instance = null;
      return;
    }

    if (this.hideHandler) {
      element.removeEventListener('hide.bs.modal', this.hideHandler);
      this.hideHandler = null;
    }
    if (this.shownHandler) {
      element.removeEventListener('shown.bs.modal', this.shownHandler);
      this.shownHandler = null;
    }

    // 拆除必须同步做完：等 hidden.bs.modal 再删节点，紧随其后的二次 init 会按
    // 同一个 id 复用这个节点，然后被上一任的清理删掉——弹窗从此点不开。
    this.instance?.dispose();
    this.instance = null;
    element.remove();
    this.sweepBackdrop();
  }

  private sweepBackdrop(): void {
    if (document.querySelector('.modal.show')) {
      return;
    }

    for (const backdrop of document.querySelectorAll('.modal-backdrop')) {
      backdrop.remove();
    }
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('padding-right');
  }

  private clearShakeTimer(): void {
    if (this.shakeTimer !== null) {
      clearTimeout(this.shakeTimer);
      this.shakeTimer = null;
    }
  }
}
