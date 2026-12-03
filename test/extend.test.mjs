import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNode, flush, installFakeDom } from './helpers/fake-dom.mjs';

/**
 * 接入性验证：以内核公开 API 现造一个内核从未见过的第三种类型 rotate，
 * 它只实现 CaptchaAdapter 的 4 个必选方法，并携带内核未声明的专有字段 angle。
 * 这一轮跑通即证明「接新类型不必改 core」是可执行的事实，而不只是注释。
 */
installFakeDom();

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
});

const { BASE_OPTIONS, BaseCaptcha, CaptchaAdapter } = await import('../dist/index.mjs');

const HOOKS = {
  logPrefix: 'rotate-captcha',
  type: 'rotate',
  defaultOptions: BASE_OPTIONS,
  shell: {
    modal: '#r-modal',
    content: '.r-content',
    shakeClass: 'r-shake',
    messages: { msgOk: '.r-ok', msgError: '.r-err' },
    refresh: '.r-refresh',
    close: '.r-close',
    closeHook: true,
  },
  loading: { selector: '.r-loading', spinnerClass: 'spinner-border' },
  trigger: { selector: '.xq-captcha', classes: { ripple: 'r-pulse', success: 'r-done' } },
};

function setup() {
  document.body.children = [];
  document.body.listeners = [];

  const form = fakeNode('form');
  const trigger = fakeNode('div');
  trigger.classList.add('xq-captcha');
  const guard = fakeNode('input', { name: 'xq_captcha_token', type: 'text' });
  form.append(trigger, guard);
  document.body.append(form);

  const root = fakeNode('div');
  const content = fakeNode('div');
  content.classList.add('r-content');
  const loading = fakeNode('div');
  loading.classList.add('r-loading');
  const ok = fakeNode('div');
  ok.classList.add('r-ok');
  const err = fakeNode('div');
  err.classList.add('r-err');
  content.append(loading, ok, err);
  root.append(content);

  const rendered = [];
  const requests = [];

  /** 只实现 4 个必选方法，其余全用内核默认实现。 */
  class RotateAdapter extends CaptchaAdapter {
    angle = 0;

    buildModal() {
      return root;
    }

    render(data) {
      rendered.push(data);
      this.ctx.state.imgLoaded = true;
      this.ctx.emitRefresh();
      this.ctx.loading.hide();
    }

    collectAnswer() {
      return { angle: this.angle };
    }

    reset() {
      this.angle = 0;
    }

    /** 模拟用户转到目标角度后松手。 */
    turn(degrees) {
      this.angle = degrees;
      this.ctx.commit();
    }
  }

  const adapter = new RotateAdapter();
  const transport = {
    request(method, url, data, signal) {
      const entry = { method, url, data, signal };
      requests.push(entry);

      return new Promise((resolve) => {
        entry.resolve = resolve;
      });
    },
  };

  const events = [];
  const captcha = new BaseCaptcha(adapter, HOOKS, {
    transport,
    dataUrl: '/r/data',
    checkUrl: '/r/check',
  });

  captcha
    .onRefresh((type) => events.push(`refresh:${type}`))
    .onSuccess((token) => events.push(`success:${token}`))
    .onFail((message) => events.push(`fail:${message}`));

  captcha.init();
  captcha.show();

  return { adapter, captcha, content, events, guard, rendered, requests };
}

const last = (harness) => harness.requests.at(-1);

test('陌生类型带自己的字段也能出图：内核原样把 data 交给 render', async () => {
  const harness = setup();
  await flush();
  last(harness).resolve(JSON.stringify({
    success: true,
    type: 'rotate',
    image_base64: 'data:image/png;base64,x',
    bg_width: 200,
    bg_height: 200,
    angle: 137,
    target_hint: '旋转到正立',
    challenge_id: 'ch_r1',
  }));
  await flush();

  assert.equal(harness.rendered.length, 1);
  assert.equal(harness.rendered[0].angle, 137);
  assert.equal(harness.rendered[0].target_hint, '旋转到正立');
  assert.equal(harness.captcha.rounds.phase, 'ready');
  assert.deepEqual(harness.events, ['refresh:rotate']);
});

test('专有字段进校验载荷，roundId 作为 challenge_id 带回', async () => {
  const harness = setup();
  await flush();
  last(harness).resolve(JSON.stringify({
    success: true,
    type: 'rotate',
    image_base64: 'data:image/png;base64,x',
    bg_width: 200,
    bg_height: 200,
    angle: 137,
    challenge_id: 'ch_r1',
  }));
  await flush();

  harness.adapter.turn(137);
  await flush();

  const check = last(harness);
  assert.equal(check.method, 'POST');
  assert.equal(check.url, '/r/check');
  assert.deepEqual(check.data, { angle: 137, challenge_id: 'ch_r1' });
  assert.equal(check.signal, harness.captcha.rounds.active.signal);
});

test('后端 type 与适配器声明不符即拒绝，不会画出别的类型的图', async () => {
  const harness = setup();
  await flush();
  last(harness).resolve(JSON.stringify({
    success: true,
    type: 'click',
    image_base64: 'data:image/png;base64,x',
    bg_width: 240,
    bg_height: 150,
  }));
  await flush();

  assert.equal(harness.rendered.length, 0);
  assert.deepEqual(harness.events, ['fail:验证码数据格式不正确']);
});

test('适配器误把 token 当答案交出，内核仍然不会带上它', async () => {
  const harness = setup();
  harness.adapter.collectAnswer = () => ({ angle: 90, token: 'leak' });
  await flush();
  last(harness).resolve(JSON.stringify({
    success: true,
    type: 'rotate',
    image_base64: 'data:image/png;base64,x',
    bg_width: 200,
    bg_height: 200,
    challenge_id: 'ch_r2',
  }));
  await flush();

  harness.adapter.turn(90);
  await flush();

  assert.deepEqual(last(harness).data, { angle: 90, challenge_id: 'ch_r2' });
});

test('成功签发令牌、失败退回本地 roundId：新类型共用同一套轮次语义', async () => {
  const harness = setup();
  await flush();
  last(harness).resolve(JSON.stringify({
    success: true,
    type: 'rotate',
    image_base64: 'data:image/png;base64,x',
    bg_width: 200,
    bg_height: 200,
  }));
  await flush();

  assert.equal(harness.captcha.rounds.round.roundId, 'rotate#1');

  harness.adapter.turn(45);
  await flush();
  assert.equal('challenge_id' in last(harness).data, false);

  last(harness).resolve(JSON.stringify({ success: true, token: 'tk_rotate' }));
  await flush();

  assert.equal(harness.captcha.result(), true);
  assert.equal(harness.captcha.getToken(), 'tk_rotate');
  assert.equal(harness.guard.value, 'tk_rotate');
  assert.equal(harness.guard.validityError, '');
  assert.deepEqual(harness.events, ['refresh:rotate', 'success:tk_rotate']);
});
