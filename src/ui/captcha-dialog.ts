import { Dom } from './dom';
import { Message, type MessageSelectors } from './message';
import { ModalHost } from './modal-host';
import { Theme } from './theme';
import type { CaptchaType, Theme as ThemeName } from '../core/types';

/** 弹窗外壳的 DOM 契约：选择器与关闭上报方式，全部由类型包注入。 */
export interface DialogHooks {
  /** 弹窗根节点选择器（`#xq-captcha-modal`）。 */
  modal: string;
  /** 抖动动画作用节点（modal-content 或其变体）。 */
  content: string;
  /** 抖动类名。 */
  shakeClass: string;
  /** 成功 / 失败反馈条选择器。 */
  messages: MessageSelectors;
  /** 刷新按钮选择器；不传则不绑定。 */
  refresh?: string;
  /** 组件自绘的关闭按钮选择器（滑动包），点了等同用户主动关闭。 */
  close?: string;
  /** 提示条选择器；不传则 setHint 不做任何事。 */
  hint?: string;
  /**
   * 是否把 Bootstrap 的 hide.bs.modal 视为用户主动关闭（遮罩 / ESC / data-bs-dismiss）。
   * 关闭按钮由组件自己绑定时置 false，避免遮罩关闭也上报一次 close。
   */
  closeHook?: boolean;
  /** 标记「已绑定」的 dataset 键，对应 data-xq-captcha-bound。 */
  boundAttr?: string;
}

export interface DialogHandlers {
  /** 用户主动关闭弹窗（关闭按钮 / 遮罩 / ESC）；程序调用 close() 不触发。 */
  onUserClose(): void;
  /** 弹窗完全显示后（滑动包需重新测量画布）。 */
  onShown?(): void;
  /** 刷新按钮。 */
  onRefresh?(): void;
}

/**
 * UI 外壳：把 ModalHost（显隐 / 抖动）、Message（反馈条）、Theme（配色）
 * 与工具按钮绑定收在一处，只做展示与交互，不做任何验证决策。
 */
export class CaptchaDialog {
  private readonly modal: ModalHost;
  private readonly message: Message;
  private readonly theme: Theme;
  private readonly handlers: DialogHandlers;

  constructor(
    private readonly dom: Dom,
    private readonly hooks: DialogHooks,
    handlers: DialogHandlers,
  ) {
    this.handlers = handlers;
    this.modal = new ModalHost(dom, hooks.modal, hooks.content, hooks.shakeClass, {
      onUserClose:
        hooks.closeHook === false ? undefined : () => this.handlers.onUserClose(),
      onShown: () => this.handlers.onShown?.(),
    });
    this.message = new Message(dom, hooks.messages);
    this.theme = new Theme(dom, hooks.modal);
  }

  /**
   * 挂载并绑定工具按钮。
   * closeHook 为 false（关闭按钮自己绑）时，hide.bs.modal 不再上报用户关闭，
   * 但 ModalHost 仍需要区分「程序调用 close()」与「用户点关闭按钮」，
   * 因此这里把按钮点击直接转成 onUserClose()。
   */
  mount(): void {
    this.modal.mount();

    if (this.hooks.refresh) {
      this.bindButton(this.hooks.refresh, () => this.handlers.onRefresh?.());
    }

    if (this.hooks.close) {
      this.bindButton(this.hooks.close, () => {
        if (this.hooks.closeHook === false) {
          this.handlers.onUserClose();
        } else {
          this.modal.close();
        }
      });
    }
  }

  open(): void {
    this.modal.open();
  }

  close(): void {
    this.modal.close();
  }

  shake(): void {
    this.modal.shake();
  }

  show(text: string, ok: boolean): void {
    this.message.show(text, ok);
  }

  hideOk(): void {
    this.message.hideOk();
  }

  /**
   * 改写提示条文案。提示条由骨架一次性建好、始终可见，
   * 所以这里只需要写 textContent，不需要复位任何隐藏态。
   */
  setHint(text: string): void {
    if (this.hooks.hint) {
      const node = this.dom.query(this.hooks.hint);

      if (node) {
        node.textContent = text;
      }
    }
  }

  setType(type: CaptchaType): void {
    this.modal.setType(type);
  }

  applyTheme(theme: ThemeName): void {
    this.theme.apply(theme);
  }

  /** 绑定到弹窗内按钮，重复 init 不会二次挂监听。 */
  bindButton(selector: string, action: () => void): void {
    const attr = this.hooks.boundAttr ?? 'xqCaptchaBound';
    const node = this.dom.query<HTMLElement>(selector);

    if (!node || node.dataset[attr] === '1') {
      return;
    }

    node.dataset[attr] = '1';
    node.addEventListener('click', action);
  }

  dispose(): void {
    this.message.dispose();
    this.theme.dispose();
    this.modal.dispose();
  }
}
