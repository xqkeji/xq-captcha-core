import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNode, flush, installFakeDom } from './helpers/fake-dom.mjs';

installFakeDom();
// 门面里的 2000ms 自动关闭 / 1200ms 失败换图用 mock 定时器驱动，测试不真等。
beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});
const { BASE_OPTIONS, BaseCaptcha, CaptchaAdapter, CaptchaDialog, Dom } = await import('../dist/index.mjs');

const HOOKS = {
  logPrefix: 'test-captcha',
  type: 'click',
  defaultOptions: BASE_OPTIONS,
  shell: {
    modal: '#t-modal',
    content: '.t-content',
    shakeClass: 't-shake',
    messages: { msgOk: '.msg-ok', msgError: '.msg-err' },
    refresh: '.t-refresh',
    close: '.t-close',
    hint: '.t-hint',
    closeHook: true,
  },
  loading: { selector: '.t-loading', spinnerClass: 'spinner-border' },
  trigger: { selector: '.xq-captcha', classes: { ripple: 't-pulse', success: 'btn-success', successSolid: true } },
};

function makeTree() {
  const form = fakeNode('form');
  const trigger = fakeNode('div');
  trigger.classList.add('xq-captcha', 'btn', 'btn-outline-primary');
  const guard = fakeNode('input', { name: 'xq_captcha_token', type: 'text' });
  form.append(trigger, guard);
  document.body.append(form);

  // 弹窗根节点刻意不挂到 body：门面走「节点不存在」分支，绕开 Bootstrap 实例化。
  const root = fakeNode('div');
  const content = fakeNode('div');
  content.classList.add('t-content');
  const loading = fakeNode('div');
  loading.classList.add('t-loading', 'd-none');
  const ok = fakeNode('div');
  ok.classList.add('msg-ok');
  ok.hidden = true;
  const err = fakeNode('div');
  err.classList.add('msg-err');
  err.hidden = true;
  const hint = fakeNode('div');
  hint.classList.add('t-hint');
  content.append(loading, ok, err, hint);
  root.append(content);

  return { trigger, guard, content, loading, ok, err, hint, root };
}

function payloadData(challengeId) {
  return JSON.stringify({
    success: true,
    type: 'click',
    image_base64: 'data:image/png;base64,x',
    bg_width: 240,
    bg_height: 150,
    hint: '请依次点击',
    challenge_id: challengeId,
  });
}

/** 建一套可控的 transport：每个请求返回一个外部可落定的 promise。 */
function setup(options = {}) {
  document.body.children = [];
  document.body.listeners = [];

  const tree = makeTree();
  const calls = [];
  const requests = [];
  const deferred = [];

  class TestAdapter extends CaptchaAdapter {
    buildModal() {
      calls.push('buildModal');

      return tree.root;
    }

    render(data) {
      calls.push(`render:${data.challenge_id}`);
      this.ctx.state.imgLoaded = true;
      this.ctx.emitRefresh();
      this.ctx.loading.hide();
    }

    collectAnswer() {
      calls.push('collectAnswer');

      return { points: [{ x: 12, y: 30, t: 0 }] };
    }

    reset() {
      calls.push('reset');
    }

    prepareRefresh() {
      calls.push('prepareRefresh');
      super.prepareRefresh();
    }

    markFailures() {
      calls.push('markFailures');
    }

    beforeRefresh() {
      calls.push('beforeRefresh');
    }

    onDataError() {
      calls.push('onDataError');
      super.onDataError();
    }

    suspend() {
      calls.push('suspend');
    }

    attach() {
      calls.push('attach');
    }

    detach() {
      calls.push('detach');
    }

    destroy() {
      calls.push('destroy');
    }
  }

  const adapter = new TestAdapter();
  const transport = {
    request(method, url, data, signal) {
      const entry = { method, url, data, signal, settled: false };
      requests.push(entry);

      if (options.failWith) {
        return Promise.reject(options.failWith);
      }

      return new Promise((resolve, reject) => {
        entry.resolve = (body) => {
          entry.settled = true;
          signal?.addEventListener('abort', () => {}, { once: true });
          if (signal?.aborted) {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          } else {
            resolve(body);
          }
        };
        entry.reject = (error) => {
          entry.settled = true;
          reject(error);
        };
        deferred.push(entry);
      });
    },
  };

  const events = [];
  class TestCaptcha extends BaseCaptcha {}
  const captcha = new TestCaptcha(adapter, HOOKS, { transport, dataUrl: '/t/data', checkUrl: '/t/check' });

  captcha
    .onShow(() => events.push('show'))
    .onHide(() => events.push('hide'))
    .onClose(() => events.push('close'))
    .onRefresh((type) => events.push(`refresh:${type}`))
    .onSuccess((token) => events.push(`success:${token}`))
    .onFail((message) => events.push(`fail:${message}`))
    .onReset(() => events.push('reset'));

  return { adapter, calls, captcha, deferred, events, requests, tree };
}

const data = (harness, challengeId) => harness.deferred.at(-1)?.resolve(payloadData(challengeId));
const check = (harness, body) => harness.deferred.at(-1)?.resolve(body);

test('show() 的一轮出图按固定顺序编排，且请求带上本轮 signal', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();

  assert.deepEqual(harness.calls.slice(0, 4), ['buildModal', 'attach', 'reset', 'prepareRefresh']);
  const [get] = harness.requests;
  assert.equal(get.method, 'GET');
  assert.equal(get.url, '/t/data');
  assert.equal(get.signal, harness.captcha.rounds.active.signal);
  assert.equal(harness.captcha.rounds.phase, 'loading');

  data(harness, 'ch_1');
  await flush();

  assert.equal(harness.calls.at(-1), 'render:ch_1');
  assert.equal(harness.captcha.rounds.phase, 'ready');
  assert.equal(harness.captcha.rounds.roundId, 'ch_1');
  assert.equal(harness.tree.loading.classList.contains('d-none'), true);
  assert.deepEqual(harness.events, ['show', 'refresh:click']);
});

test('点触发器即弹窗：触发器上挂的是点击打开，成功态类名只在通过后出现', async () => {
  const harness = setup();
  harness.captcha.init();
  assert.equal(harness.tree.trigger.classList.contains('btn-success'), false);

  harness.tree.trigger.dispatch('click');
  await flush();
  data(harness, 'ch_1');
  await flush();
  harness.adapter.ctx.commit();
  await flush();
  check(harness, JSON.stringify({ success: true, token: 'tk_9' }));
  await flush();

  assert.equal(harness.tree.trigger.classList.contains('btn-success'), true);
  assert.equal(harness.tree.trigger.classList.contains('btn-outline-primary'), false);
  assert.equal(harness.tree.trigger.textContent, harness.captcha.options.successText);

  // 复位必须把描边按钮还回来，否则触发器从此没有配色。
  harness.captcha.reset();
  assert.equal(harness.tree.trigger.classList.contains('btn-success'), false);
  assert.equal(harness.tree.trigger.classList.contains('btn-outline-primary'), true);
  assert.equal(harness.tree.trigger.textContent, harness.captcha.options.placeholder);
});

test('换图中止上一轮请求，旧响应不再画到画布上', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  const first = harness.requests[0];

  harness.captcha.refresh();
  await flush();

  assert.equal(first.signal.aborted, true);
  assert.equal(harness.requests.length, 2);

  // 旧轮次的响应即使迟到，也只能被丢弃。
  first.resolve(payloadData('ch_1'));
  await flush();
  assert.equal(harness.calls.includes('render:ch_1'), false);

  data(harness, 'ch_2');
  await flush();
  assert.equal(harness.calls.at(-1), 'render:ch_2');
});

test('提交走 collectAnswer + challenge_id，重复提交只发一次请求', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  data(harness, 'ch_1');
  await flush();

  const ctx = harness.adapter.ctx;
  ctx.commit();
  ctx.commit();
  await flush();

  const post = harness.requests.find((entry) => entry.method === 'POST');
  assert.equal(harness.requests.filter((entry) => entry.method === 'POST').length, 1);
  assert.deepEqual(post.data, { points: [{ x: 12, y: 30, t: 0 }], challenge_id: 'ch_1' });
  assert.equal(post.signal, harness.captcha.rounds.active.signal);
  // 交互层读的输入闸门就是上下文里的轮次阶段，不再有第二套 busy 标志。
  assert.equal(harness.adapter.ctx.phase, 'submitting');
  assert.equal(harness.captcha.rounds.phase, 'submitting');
  assert.equal(harness.calls.filter((call) => call === 'collectAnswer').length, 2);
});

test('acceptsInput 是唯一输入闸门：图片就绪 + 轮次 ready 才收作答', async () => {
  const harness = setup();
  harness.captcha.init();
  const ctx = harness.adapter.ctx;
  assert.equal(ctx.acceptsInput(), false, '还没出图');

  harness.captcha.show();
  await flush();
  assert.equal(ctx.acceptsInput(), false, 'loading 中不接受输入');

  data(harness, 'ch_1');
  await flush();
  assert.equal(ctx.acceptsInput(), true);

  ctx.commit();
  await flush();
  assert.equal(ctx.acceptsInput(), false, '提交在途不再收输入');
});

test('校验通过：放行表单守卫、写令牌、2 秒后自动关闭', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  data(harness, 'ch_1');
  await flush();
  harness.adapter.ctx.commit();
  await flush();
  check(harness, JSON.stringify({ success: true, token: 'tk_9', message: 'ok' }));
  await flush();

  assert.equal(harness.captcha.result(), true);
  assert.equal(harness.captcha.getToken(), 'tk_9');
  assert.equal(harness.tree.guard.validityError, '');
  assert.equal(harness.tree.guard.value, 'tk_9');
  assert.equal(harness.tree.ok.textContent, harness.captcha.options.successText);
  assert.equal(harness.tree.ok.hidden, false);
  assert.equal(harness.captcha.rounds.phase, 'passed');
  assert.deepEqual(harness.events, ['show', 'refresh:click', 'success:tk_9']);

  mock.timers.runAll();
  await flush();
  assert.equal(harness.captcha.rounds.phase, 'idle');
  assert.equal(harness.calls.includes('suspend'), true);
  assert.deepEqual(harness.events.at(-1), 'hide');
});

test('校验失败：抖动 + 标记错误 + 1.2 秒后自动换图并作废令牌', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  data(harness, 'ch_1');
  await flush();
  harness.adapter.ctx.commit();
  await flush();
  check(harness, JSON.stringify({ success: false, message: '验证失败，请重试' }));
  await flush();

  assert.equal(harness.captcha.result(), false);
  assert.equal(harness.captcha.getToken(), null);
  assert.equal(harness.tree.guard.validityError, harness.captcha.options.guardText);
  assert.equal(harness.tree.guard.value, '');
  assert.equal(harness.tree.err.textContent, '验证失败，请重试');
  assert.equal(harness.calls.includes('markFailures'), true);
  assert.equal(harness.tree.content.classList.contains('t-shake'), true);
  assert.equal(harness.captcha.rounds.phase, 'failed');

  mock.timers.runAll();
  await flush();
  assert.equal(harness.calls.includes('beforeRefresh'), true);
  assert.equal(harness.requests.length, 3);
  assert.equal(harness.requests.at(-1).method, 'GET');
  assert.notEqual(harness.requests.at(-1).signal, undefined);
});

test('出图失败：遮罩转失败态并提示，不自动刷图', async () => {
  const harness = setup({ failWith: new Error('验证码已过期，请刷新重试') });
  harness.captcha.init();
  harness.captcha.show();
  await flush();

  assert.equal(harness.calls.includes('onDataError'), true);
  assert.equal(harness.tree.loading.classList.contains('xq-captcha-loading-error'), true);
  assert.equal(harness.tree.err.textContent, '验证码已过期，请刷新重试');
  assert.equal(harness.captcha.rounds.phase, 'failed');
  assert.equal(harness.adapter.ctx.phase, 'failed');
  assert.equal(harness.captcha.state.imgLoaded, false);
  assert.deepEqual(harness.events, ['show', 'fail:验证码已过期，请刷新重试']);

  mock.timers.runAll();
  await flush();
  assert.equal(harness.requests.length, 1);
});

test('dispose 是终态：在途响应不渲染、回调全失效、请求被中止', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  const pending = harness.requests[0];

  harness.captcha.dispose();
  assert.equal(pending.signal.aborted, true);

  pending.resolve(payloadData('ch_late'));
  await flush();
  mock.timers.runAll();
  await flush();

  assert.equal(harness.calls.some((call) => call.startsWith('render:')), false);
  // dispose 解开守卫（clearValidity），但迟到的响应绝不会反向授予令牌。
  assert.equal(harness.tree.guard.validityError, '');
  assert.equal(harness.captcha.result(), false);
  assert.equal(harness.captcha.getToken(), null);
  assert.deepEqual(harness.events, ['show']);
  assert.equal(harness.captcha.rounds.disposed, true);
  assert.equal(harness.calls.includes('detach'), true);
  assert.equal(harness.calls.includes('destroy'), true);

  // dispose 之后所有公开方法都不再发起请求或抛错。
  harness.captcha.show();
  harness.captcha.refresh();
  harness.captcha.reset();
  harness.captcha.setTheme('dark');
  await flush();
  assert.equal(harness.requests.length, 1);
  harness.captcha.dispose();
});

test('hide() 期间不重复上报 close：程序关闭与用户关闭分流', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  data(harness, 'ch_1');
  await flush();

  harness.captcha.hide();
  await flush();
  assert.deepEqual(harness.events.slice(-1), ['hide']);
  assert.equal(harness.captcha.rounds.phase, 'idle');
});

test('setHint 只写 hooks.shell.hint 声明的节点，未声明 hint 时静默跳过', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.adapter.ctx.setHint('请依次点击「天」「蓝」');
  assert.equal(harness.tree.hint.textContent, '请依次点击「天」「蓝」');

  // 宿主自带的弹窗里没有提示条：适配器照常调 setHint，内核查不到节点也不能抛错。
  const bare = new CaptchaDialog(new Dom(), { ...HOOKS.shell, hint: undefined }, { onUserClose: () => {} });
  assert.doesNotThrow(() => bare.setHint('无提示条'));
});

test('表单错误事件只复位本实例所属的表单', async () => {
  const harness = setup();
  harness.captcha.init();
  harness.captcha.show();
  await flush();
  data(harness, 'ch_1');
  await flush();

  const own = harness.tree.trigger.parentNode;

  // 另一张表单里也放一个触发器：按 handleDom 选择器匹配会误判成「我的表单」，
  // 同页多实例就会各自复位、各发一次出图请求。
  const other = fakeNode('form');
  const otherTrigger = fakeNode('div');
  otherTrigger.classList.add('xq-captcha');
  other.append(otherTrigger);
  document.body.append(other);

  const fire = (target) => {
    for (const listener of [...document.listeners]) {
      if (listener.type === 'xq.form.error') {
        listener.fn({ type: 'xq.form.error', target });
      }
    }
  };

  harness.events.length = 0;
  fire(other);
  await flush();
  assert.deepEqual(harness.events, [], '别人家的表单报错不该让本实例重来');

  fire(own);
  await flush();
  assert.deepEqual(harness.events, ['hide', 'reset']);
  assert.equal(harness.captcha.result(), false);
});
