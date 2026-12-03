import type { Dom } from './dom';

/**
 * 加载遮罩的差异化配置。两个内置包的遮罩节点位置、显隐方式一致，
 * 只有 spinner 尺寸、说明文案与失败态排版不同，其余状态机逻辑共用。
 */
export interface LoadingSpec {
  /** 遮罩节点选择器（弹窗作用域内）。 */
  selector: string;
  /** Bootstrap spinner 类名，如 `spinner-border spinner-border-sm text-primary`。 */
  spinnerClass: string;
  /** spinner 的可读替代文案（visually-hidden span）；不传则不渲染。 */
  srLabel?: string;
  /** spinner 之后追加的可见说明（滑动包的「加载中...」）；不传则不渲染。 */
  caption?: string;
  /** 失败态：往遮罩节点里填自己的排版；缺省渲染 alert-danger 一行文案。 */
  renderError?(node: HTMLElement): void;
  /** 失败态附加在遮罩节点上的类名。 */
  errorClass?: string;
  /** 隐藏遮罩用的类名（Bootstrap 工具类）。 */
  hiddenClass?: string;
}

const DEFAULT_ERROR_TEXT = '加载失败，请刷新重试';

/** 加载遮罩：Bootstrap spinner-border + 失败态提示，绝不自建转圈动画。 */
export class Loading {
  constructor(
    private readonly dom: Dom,
    private readonly spec: LoadingSpec,
  ) {}

  show(): void {
    const node = this.element;

    if (!node) {
      return;
    }

    const spinner = document.createElement('div');
    spinner.className = this.spec.spinnerClass;
    spinner.setAttribute('role', 'status');

    if (this.spec.srLabel) {
      const label = document.createElement('span');
      label.className = 'visually-hidden';
      label.textContent = this.spec.srLabel;
      spinner.append(label);
    }

    const children: Element[] = [spinner];

    if (this.spec.caption) {
      const text = document.createElement('span');
      text.textContent = this.spec.caption;
      children.push(text);
    }

    node.replaceChildren(...children);
    node.classList.remove(this.errorClass);
    node.classList.remove(this.hiddenClass);
  }

  hide(): void {
    const node = this.element;

    if (!node) {
      return;
    }

    node.replaceChildren();
    node.classList.remove(this.errorClass);
    node.classList.add(this.hiddenClass);
  }

  fail(): void {
    const node = this.element;

    if (!node) {
      return;
    }

    (this.spec.renderError ?? renderDefaultError)(node);
    node.classList.add(this.errorClass);
    node.classList.remove(this.hiddenClass);
  }

  private get element(): HTMLElement | null {
    return this.dom.query(this.spec.selector);
  }

  private get errorClass(): string {
    return this.spec.errorClass ?? 'xq-captcha-loading-error';
  }

  private get hiddenClass(): string {
    return this.spec.hiddenClass ?? 'd-none';
  }
}

function renderDefaultError(node: HTMLElement): void {
  const alert = document.createElement('div');
  alert.className = 'alert alert-danger py-2 small mb-0';
  alert.setAttribute('role', 'alert');
  alert.textContent = DEFAULT_ERROR_TEXT;
  node.replaceChildren(alert);
}
