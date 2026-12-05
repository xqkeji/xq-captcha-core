import type { BaseOptions } from '../core/options';

/** 创建元素并批量设置属性；只走 setAttribute / textContent，不拼 innerHTML。 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  attrs: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (className) {
    node.className = className;
  }

  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, value);
  }

  return node;
}

/**
 * 弹窗骨架声明：两个内置包（以及后续新类型）共用的 Bootstrap Modal 结构，
 * 只有类名、无障碍属性、关闭按钮形式和内容插槽不同，全部以数据传入。
 */
export interface ModalShellSpec {
  /** 弹窗根节点 id（不带 #）。 */
  id: string;
  /** 写入根节点 data-xq-captcha-kind 的类型标识。 */
  kind: string;
  /** 根节点附加类名（跟在 modal fade 之后）。 */
  rootClass?: string;
  /** 根节点附加属性（role / aria-* 等）。 */
  rootAttrs?: Record<string, string>;
  /** modal-dialog 附加类名。 */
  dialogClass?: string;
  /** modal-content 附加类名，同时是抖动动画的作用节点。 */
  contentClass?: string;
  /** 标题文案。 */
  title: string;
  /** 标题节点 id（供根节点 aria-labelledby 引用）。 */
  titleId?: string;
  /** 关闭按钮：dismiss 交给 Bootstrap 的 data-bs-dismiss，manual 由组件自行绑定。 */
  close?: { mode: 'dismiss' | 'manual'; class?: string; label?: string };
  /** modal-body 内容插槽：messages 之前 / 之后。 */
  body: { top?: HTMLElement[]; bottom?: HTMLElement[] };
  /**
   * 成功 / 失败反馈条的完整类名。`container` 给出时两条塞进该节点
   * （类型包自己的画布容器，便于相对画布定位），缺省落在 top / bottom 插槽之间。
   */
  messages: { ok: string; error: string; container?: HTMLElement };
  /** modal-footer 附加类名。 */
  footerClass?: string;
  /** 版权链接类名。 */
  copyrightClass: string;
  /** 刷新按钮（类名 + 文案 + 可选 title）；不传则不渲染。 */
  refresh?: { class: string; text: string; title?: string };
}

/**
 * 按 spec 构建弹窗骨架，返回 modal 根节点。
 *
 * 结构完全采用 Bootstrap 5 的 Modal 标记：
 * .modal > .modal-dialog > .modal-content > header/body/footer，
 * 遮罩、焦点陷阱、ESC 关闭与 body 滚动锁定都由 Bootstrap Modal JS 负责。
 *
 * 弹窗是单例：同 id 的节点已存在时直接复用（宿主重复 init 或多个实例共用一个弹窗）。
 * 所有文案走 textContent / setAttribute，避免宿主配置或后端下发内容被当成标记执行。
 */
export function buildModalShell(options: BaseOptions, spec: ModalShellSpec): HTMLElement {
  const selector = `#${spec.id}`;
  const existing = document.querySelector<HTMLElement>(selector);

  if (existing) {
    return existing;
  }

  const modal = el('div', ['modal', 'fade', spec.rootClass].filter(Boolean).join(' '), {
    id: spec.id,
    'data-xq-captcha-kind': spec.kind,
    ...spec.rootAttrs,
  });

  const dialog = el('div', ['modal-dialog', 'modal-dialog-centered', spec.dialogClass].filter(Boolean).join(' '));
  const content = el('div', ['modal-content', spec.contentClass].filter(Boolean).join(' '));

  const header = el('div', 'modal-header');
  const title = el('h5', 'modal-title h6', spec.titleId ? { id: spec.titleId } : {});
  title.textContent = spec.title;
  header.append(title);

  if (options.showClose && spec.close) {
    header.append(
      el('button', ['btn-close', spec.close.class].filter(Boolean).join(' '), {
        type: 'button',
        ...(spec.close.mode === 'dismiss' ? { 'data-bs-dismiss': 'modal' } : {}),
        'aria-label': spec.close.label ?? '关闭',
      }),
    );
  }

  content.append(header);

  const body = el('div', 'modal-body');
  const messages = buildMessages(spec.messages);

  body.append(...(spec.body.top ?? []));

  if (spec.messages.container) {
    spec.messages.container.append(...messages);
  } else {
    body.append(...messages);
  }

  body.append(...(spec.body.bottom ?? []));
  content.append(body);

  const footer = el('div', ['modal-footer', spec.footerClass].filter(Boolean).join(' '));
  const copyright = el('a', spec.copyrightClass, {
    href: options.copyright.url,
    target: '_blank',
    rel: 'noopener noreferrer',
    title: options.copyright.title,
  });
  copyright.textContent = options.copyright.text;
  footer.append(copyright);

  if (options.showRefresh && spec.refresh) {
    const refresh = el('button', spec.refresh.class, {
      type: 'button',
      ...(spec.refresh.title ? { title: spec.refresh.title } : {}),
      'aria-label': '刷新验证码',
    });
    refresh.textContent = spec.refresh.text;
    footer.append(refresh);
  }

  content.append(footer);
  dialog.append(content);
  modal.append(dialog);
  document.body.append(modal);

  return modal;
}

function buildMessages(selectors: ModalShellSpec['messages']): HTMLElement[] {
  const error = el('div', selectors.error, { role: 'alert' });
  error.hidden = true;

  const ok = el('div', selectors.ok, { role: 'status' });
  ok.hidden = true;

  return [error, ok];
}
