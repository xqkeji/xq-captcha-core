import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataClient, Round, RoundController, TokenStore, isAbortError } from '../dist/logic.mjs';

function fresh() {
  const rounds = new RoundController('click');
  const round = rounds.begin();

  return { rounds, round };
}

test('begin 出一轮新 id 并进入 loading', () => {
  const rounds = new RoundController('slide');
  assert.equal(rounds.phase, 'idle');

  const round = rounds.begin();
  assert.equal(rounds.phase, 'loading');
  assert.equal(round.seq, 1);
  assert.equal(round.type, 'slide');
  // 后端还没下发 challenge_id 时用本地序号兜底，只用于判轮次，不进载荷。
  assert.equal(round.roundId, 'slide#1');
  assert.equal(rounds.roundId, 'slide#1');
});

test('challenge_id 落地后 roundId 即服务端标识', () => {
  const { rounds, round } = fresh();
  rounds.ready(round, 'ch_9');

  assert.equal(round.roundId, 'ch_9');
  assert.equal(rounds.phase, 'ready');
});

test('新一轮开始时上一轮的请求被中止', () => {
  const { rounds, round } = fresh();
  const next = rounds.begin();

  assert.equal(round.aborted, true);
  assert.equal(round.signal.aborted, true);
  assert.equal(rounds.isCurrent(round), false);
  assert.equal(rounds.isCurrent(next), true);
});

test('非法流转抛错：未 ready 就提交', () => {
  const rounds = new RoundController('click');
  const round = rounds.begin();

  assert.throws(() => rounds.submitting(round), /illegal captcha round transition/);
});

test('重复提交被静默拒绝（连点不会打两次校验）', () => {
  const { rounds, round } = fresh();
  rounds.ready(round, 'ch_1');
  assert.equal(rounds.submitting(round), true);
  assert.equal(rounds.submitting(round), false);
});

test('旧轮次的迟到结果一律落空', () => {
  const { rounds, round } = fresh();
  rounds.ready(round, 'ch_1');
  rounds.submitting(round);
  rounds.begin();

  assert.equal(rounds.settle(round, true), false);
  assert.equal(rounds.phase, 'loading');
});

test('dispose 是终态：不能再 begin，且中止在途请求', () => {
  const { rounds, round } = fresh();
  rounds.dispose();

  assert.equal(rounds.disposed, true);
  assert.equal(round.aborted, true);
  assert.equal(rounds.phase, 'disposed');
  assert.throws(() => rounds.begin(), /disposed/);
  // 终态之后的 idle() 不再试图流转。
  rounds.idle();
  assert.equal(rounds.phase, 'disposed');
});

test('hide 用 idle() 中止本轮，show 之后仍可开新轮', () => {
  const { rounds, round } = fresh();
  rounds.idle();

  assert.equal(round.aborted, true);
  assert.equal(rounds.phase, 'idle');
  assert.equal(rounds.begin() instanceof Round, true);
});

test('passed 之后可以再次换图，settle 不可重复', () => {
  const { rounds, round } = fresh();
  rounds.ready(round, 'ch_1');
  rounds.submitting(round);
  assert.equal(rounds.settle(round, true), true);
  assert.equal(rounds.phase, 'passed');
  assert.equal(rounds.settle(round, false), false);
  assert.equal(rounds.begin().seq, 2);
});

test('RoundController 在 abort 时回调（供上层做清理）', () => {
  const aborted = [];
  const rounds = new RoundController('click', (round) => aborted.push(round.seq));
  const first = rounds.begin();
  rounds.begin();
  rounds.dispose();

  assert.deepEqual(aborted, [1, 2]);
  assert.equal(first.aborted, true);
});

test('TokenStore 只管令牌与通过标记，backend_only 无令牌也算通过', () => {
  const tokens = new TokenStore();
  tokens.grant(null);
  assert.equal(tokens.passed, true);
  assert.equal(tokens.token, null);
  tokens.grant('tk_1');
  assert.equal(tokens.token, 'tk_1');
  tokens.revoke();
  assert.deepEqual([tokens.passed, tokens.token], [false, null]);
});

test('DataClient 把 signal 透传给 transport', async () => {
  const controller = new AbortController();
  let seen = null;
  const client = new DataClient(
    { dataUrl: '/data' },
    {
      request: async (method, url, data, signal) => {
        seen = signal;
        return JSON.stringify({
          success: true,
          type: 'click',
          image_base64: 'data:image/png;base64,x',
          bg_width: 240,
          bg_height: 150,
        });
      },
    },
    'click',
  );
  await client.load(controller.signal);

  assert.equal(seen, controller.signal);
});

test('出图请求被中止时抛 AbortError，由上层判废', async () => {
  const controller = new AbortController();
  controller.abort();
  const client = new DataClient(
    { dataUrl: '/data' },
    {
      request: async () => {
        const error = new Error('signal aborted');
        error.name = 'AbortError';
        throw error;
      },
    },
    'click',
  );

  await assert.rejects(() => client.load(controller.signal), (error) => isAbortError(error));
});
