import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoundController, Submitter } from '../dist/logic.mjs';

function harness(responder) {
  const calls = { success: [], failure: [] };
  const transport = { request: responder };
  const options = { checkUrl: '/check', failText: '验证失败，请重试' };
  const outcome = {
    onSuccess: (result, round) => calls.success.push({ result, round }),
    onFailure: (message, round) => calls.failure.push({ message, round }),
  };
  const rounds = new RoundController('click');
  const round = rounds.begin();
  rounds.ready(round, 'ch_1');
  rounds.submitting(round);

  return { calls, round, rounds, submitter: new Submitter(options, transport, outcome) };
}

test('业务 success=false 走 onFailure，不误判为通过', async () => {
  const { calls, round, submitter } = harness(() =>
    Promise.resolve(JSON.stringify({ success: false, token: null, message: '验证失败，请重试' })),
  );
  submitter.submit({ captcha_r: '0' }, round);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(calls.success.length, 0);
  assert.deepEqual(calls.failure.map((f) => f.message), ['验证失败，请重试']);
  assert.equal(calls.failure[0].round, round);
});

test('业务 success=true 走 onSuccess 并携带 token', async () => {
  const { calls, round, submitter } = harness(() =>
    Promise.resolve(JSON.stringify({ success: true, token: 'tk_123', message: 'ok' })),
  );
  submitter.submit({ captcha_r: '100' }, round);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(calls.failure.length, 0);
  assert.equal(calls.success.length, 1);
  assert.equal(calls.success[0].result.token, 'tk_123');
  assert.equal(calls.success[0].result.success, true);
});

test('网络异常走 onFailure', async () => {
  const { calls, round, submitter } = harness(() => Promise.reject(new Error('network')));
  submitter.submit({ captcha_r: '1' }, round);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(calls.success.length, 0);
  assert.deepEqual(calls.failure.map((f) => f.message), ['验证失败，请重试']);
});

test('校验请求带上本轮的 AbortSignal', async () => {
  let seen = null;
  const { calls, round, rounds, submitter } = harness((method, url, data, signal) => {
    seen = signal;
    return Promise.resolve(JSON.stringify({ success: true, token: 'tk' }));
  });
  submitter.submit({ offset: 10 }, round);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(seen, round.signal);
  assert.equal(rounds.phase, 'submitting');
  assert.equal(calls.success.length, 1);
});

test('轮次被中止后不再回调，避免误报网络错误', async () => {
  const { calls, round, rounds, submitter } = harness(() => {
    const error = new Error('aborted');
    error.name = 'AbortError';
    return Promise.reject(error);
  });
  rounds.dispose();
  submitter.submit({ offset: 10 }, round);
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(calls.success, []);
  assert.deepEqual(calls.failure, []);
});
