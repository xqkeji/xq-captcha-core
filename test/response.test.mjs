import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCheckResponse, failureMessage } from '../dist/logic.mjs';
import { HttpError } from '../dist/logic.mjs';

test('标准 success/token/message 响应', () => {
  assert.deepEqual(
    parseCheckResponse('{"success":true,"token":"tk_1","message":"通过"}', '兜底'),
    { success: true, token: 'tk_1', message: '通过' },
  );
});

test('兼容 code=200 / status=ok / error 字段', () => {
  assert.equal(parseCheckResponse('{"code":200}', '兜底').success, true);
  assert.equal(parseCheckResponse('{"status":"ok"}', '兜底').success, true);
  assert.equal(parseCheckResponse('{"success":false,"error":"错了"}', '兜底').message, '错了');
});

test('兼容 {code,data} 信封，从 data 层取 token/message', () => {
  assert.deepEqual(
    parseCheckResponse(
      '{"code":200,"data":{"success":true,"token":"tk_env","message":"通过"}}',
      '兜底',
    ),
    { success: true, token: 'tk_env', message: '通过' },
  );
  assert.equal(
    parseCheckResponse('{"code":500,"data":{"success":false,"message":"答错了"}}', '兜底').success,
    false,
  );
  // 顶层带 message 的信封：令牌仍在 data 层，取值要跨层回落，不能因为选了顶层而丢令牌。
  assert.deepEqual(
    parseCheckResponse('{"code":200,"message":"ok","data":{"token":"tk_deep"}}', '兜底'),
    { success: true, token: 'tk_deep', message: 'ok' },
  );
  // 无 data 层时顶层字段照旧生效。
  assert.equal(parseCheckResponse('{"code":200,"token":"tk_flat"}', '兜底').token, 'tk_flat');
});

test('显式 success 优先：信封里的业务失败不被顶层 code 翻案', () => {
  // 后端把「答错了」包进 {code:200,...} 时，code 只代表请求送达，不代表作答通过。
  assert.equal(
    parseCheckResponse('{"code":200,"message":"ok","data":{"success":false,"token":null}}', '兜底')
      .success,
    false,
  );
  assert.equal(
    parseCheckResponse('{"code":200,"data":{"success":false}}', '兜底').success,
    false,
  );
  // 顶层 success:false 也不被同层的 code:200 覆盖。
  assert.equal(parseCheckResponse('{"code":200,"success":false}', '兜底').success, false);
  // 数据层的失败同样压得住 status。
  assert.equal(
    parseCheckResponse('{"status":"ok","data":{"success":false}}', '兜底').success,
    false,
  );
});

test('纯文本 legacy ok 默认关闭，需 legacyOkText 显式开启', () => {
  assert.equal(parseCheckResponse('OK', '兜底').success, false);
  assert.equal(parseCheckResponse('1', '兜底').success, false);
  assert.equal(parseCheckResponse('nope', '兜底', true).success, false);
  assert.equal(parseCheckResponse('OK', '兜底', true).success, true);
  assert.equal(parseCheckResponse('true', '兜底', true).success, true);
});

test('token 缺失时为 null，message 缺失时用兜底', () => {
  const r = parseCheckResponse('{"success":true}', '兜底文案');
  assert.equal(r.token, null);
  assert.equal(r.message, '兜底文案');
});

test('failureMessage 区分超时/网络/服务端消息', () => {
  assert.equal(failureMessage(new HttpError(-1, ''), '兜底'), '请求超时，请重试');
  assert.equal(failureMessage(new HttpError(0, ''), '兜底'), '网络错误，请检查网络连接');
  assert.equal(
    failureMessage(new HttpError(500, '{"message":"服务器炸了"}'), '兜底'),
    '服务器炸了',
  );
  assert.equal(failureMessage(new Error('other'), '兜底'), '兜底');
});
