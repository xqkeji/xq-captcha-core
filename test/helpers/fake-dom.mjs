/**
 * Node 里跑门面编排与 UI 外壳用的最小 DOM 桩。
 *
 * 支持的选择器形式：`tag`、`#id`、`.class`、`tag[name="value"]`、`[attr="value"]`，
 * 以及它们的后代组合（`a b`）。够覆盖组件自己写的查询，不追求通用性。
 * 定时器用 node:test 的 mock.timers 驱动，不在这里替换全局。
 */
const SIMPLE = /([a-zA-Z][\w-]*|[.#][\w-]+|\[[^\]]+\])/g;

function parseSelector(selector) {
  return selector.split(/\s+/).filter(Boolean).map((group) => {
    const parts = [];

    for (const token of group.match(SIMPLE) ?? []) {
      if (token.startsWith('.')) {
        parts.push({ kind: 'class', value: token.slice(1) });
      } else if (token.startsWith('#')) {
        parts.push({ kind: 'id', value: token.slice(1) });
      } else if (token.startsWith('[')) {
        const match = /^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(token);
        parts.push({ kind: 'attr', value: match?.[1] ?? '', equals: match?.[2] });
      } else {
        parts.push({ kind: 'tag', value: token.toUpperCase() });
      }
    }

    return parts;
  });
}

function matchesParts(node, parts) {
  return parts.every((part) => {
    if (part.kind === 'tag') {
      return node.tagName === part.value;
    }
    if (part.kind === 'class') {
      return node.classList.contains(part.value);
    }
    if (part.kind === 'id') {
      return node.attrs.id === part.value || node.id === part.value;
    }

    const actual = node.attrs[part.value] ?? (part.value === 'name' ? node.name : undefined);

    if (part.equals === undefined) {
      return actual !== undefined && actual !== null;
    }

    return String(actual) === part.equals;
  });
}

class FakeClassList {
  constructor() {
    this.set = new Set();
  }

  add(...names) {
    for (const name of names) this.set.add(name);
  }

  remove(...names) {
    for (const name of names) this.set.delete(name);
  }

  toggle(name, on) {
    if (on === undefined) {
      if (this.set.has(name)) this.set.delete(name);
      else this.set.add(name);
    } else if (on) {
      this.set.add(name);
    } else {
      this.set.delete(name);
    }
  }

  contains(name) {
    return this.set.has(name);
  }

  toString() {
    return [...this.set].join(' ');
  }
}

function walk(node, visit) {
  for (const child of node.children) {
    visit(child);
    walk(child, visit);
  }
}

function descendants(node) {
  const list = [];
  walk(node, (child) => list.push(child));

  return list;
}

/** 后代选择器：最后一组必须命中节点本身，前面的组在祖先链上按序存在即可。 */
function matchesSelector(node, groups) {
  const last = groups.length - 1;

  if (!matchesParts(node, groups[last])) {
    return false;
  }

  let current = node.parentNode;

  for (let index = last - 1; index >= 0; index--) {
    while (current && !matchesParts(current, groups[index])) {
      current = current.parentNode;
    }

    if (!current) {
      return false;
    }

    current = current.parentNode;
  }

  return true;
}

export function fakeNode(tag, attrs = {}) {
  const node = {
    tagName: String(tag).toUpperCase(),
    children: [],
    dataset: {},
    style: {},
    attrs: { ...attrs },
    classList: new FakeClassList(),
    hidden: false,
    isConnected: true,
    offsetWidth: 240,
    parentNode: null,
    validityError: null,
    get value() {
      return this._value ?? '';
    },
    set value(next) {
      this._value = next;
    },
    get type() {
      return this.attrs.type ?? 'text';
    },
    set type(next) {
      this.attrs.type = next;
    },
    append(...nodes) {
      for (const child of nodes) {
        child.parentNode = this;
        this.children.push(child);
      }
    },
    insertBefore(node, ref) {
      const index = ref ? this.children.indexOf(ref) : -1;
      node.parentNode = this;

      if (index < 0) {
        this.children.push(node);
      } else {
        this.children.splice(index, 0, node);
      }
    },
    remove() {
      const parent = this.parentNode;

      if (parent) {
        parent.children = parent.children.filter((child) => child !== this);
        this.parentNode = null;
      }
      this.isConnected = false;
    },
    listeners: [],
    addEventListener(type, fn) {
      this.listeners.push({ type, fn });
    },
    removeEventListener(type, fn) {
      this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn));
    },
    dispatch(type) {
      for (const listener of [...this.listeners]) {
        if (listener.type === type) {
          listener.fn({ type, currentTarget: this, target: this, preventDefault() {} });
        }
      }
    },
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    },
    getAttribute(name) {
      return this.attrs[name] ?? null;
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    matches(selector) {
      return parseSelector(selector).some((group) => matchesParts(node, group));
    },
    closest(selector) {
      const groups = parseSelector(selector);
      let current = node;

      while (current) {
        if (matchesSelectorAnchored(current, groups)) {
          return current;
        }
        current = current.parentNode;
      }

      return null;
    },
    querySelector(selector) {
      return descendants(node).find((child) => matchesSelector(child, parseSelector(selector))) ?? null;
    },
    querySelectorAll(selector) {
      return descendants(node).filter((child) => matchesSelector(child, parseSelector(selector)));
    },
    getBoundingClientRect() {
      return { width: 240, height: 150, left: 0, top: 0 };
    },
    /** 画布桩：记下绘制调用，够 CanvasSurface 用，不实现 2D 语义。 */
    getContext() {
      this.paintOps = this.paintOps ?? [];

      return {
        drawImage: (...args) => this.paintOps.push(['drawImage', ...args]),
        clearRect: (...args) => this.paintOps.push(['clearRect', ...args]),
      };
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    setCustomValidity(message) {
      this.validityError = message;
    },
  };

  node.id = attrs.id;

  return node;
}

function matchesSelectorAnchored(node, groups) {
  return matchesParts(node, groups[groups.length - 1]) && groups.length === 1;
}

export function installFakeDom() {
  const body = fakeNode('body');
  const document = Object.assign(fakeNode('document'), {
    body,
    documentElement: fakeNode('html'),
    createElement: (tag) => fakeNode(tag),
  });

  globalThis.document = document;
  document.append(body);
  globalThis.window = Object.assign(globalThis, {
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener: addWindowListener,
    removeEventListener: removeWindowListener,
  });
  globalThis.CSS = { escape: (value) => value };

  return { body, document };
}

/**
 * window 级监听器登记表：CanvasAdapter 的 resize 重测靠它，
 * 测试里用 fireWindow() 触发、windowListenerCount() 断言 detach 后不留挂。
 */
const windowListeners = {};

function addWindowListener(type, handler) {
  (windowListeners[type] ??= []).push(handler);
}

function removeWindowListener(type, handler) {
  windowListeners[type] = (windowListeners[type] ?? []).filter((fn) => fn !== handler);
}

export function fireWindow(type) {
  for (const handler of windowListeners[type] ?? []) {
    handler({ type });
  }
}

export function windowListenerCount(type) {
  return (windowListeners[type] ?? []).length;
}

/** 让微任务队列跑完（transport 的 Promise 链）。 */
export async function flush(times = 8) {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}
