import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataClient, BASE_OPTIONS } from '../dist/logic.mjs';

const data = {
  success: true,
  type: 'click',
  image_base64: 'data:image/png;base64,xxx',
  bg_width: 240,
  bg_height: 150,
};

test('DataClient 接受期望 type 的数据', async () => {
  const client = new DataClient(BASE_OPTIONS, { request: async () => JSON.stringify(data) }, 'click');
  assert.deepEqual(await client.load(), data);
});

test('DataClient 接受 type 为 null 的兼容数据', async () => {
  const client = new DataClient(
    BASE_OPTIONS,
    { request: async () => JSON.stringify({ ...data, type: null }) },
    'click',
  );
  assert.equal((await client.load()).type, null);
});

test('type 不匹配时拒绝', async () => {
  const client = new DataClient(BASE_OPTIONS, { request: async () => JSON.stringify(data) }, 'slide');
  await assert.rejects(() => client.load(), /格式不正确/);
});

test('DataClient 解包 xq-app-admin 的 {code,data} 信封', async () => {
  const envelope = {
    code: 200,
    data: {
      type: 'click',
      image_base64: 'data:image/webp;base64,xxx',
      bg_width: 240,
      bg_height: 150,
      hint: '请依次点击：很 → 风',
      char_count: 2,
    },
  };
  const client = new DataClient(
    BASE_OPTIONS,
    { request: async () => JSON.stringify(envelope) },
    'click',
  );
  const loaded = await client.load();
  assert.equal(loaded.success, true);
  assert.equal(loaded.type, 'click');
  assert.equal(loaded.image_base64, envelope.data.image_base64);
  assert.equal(loaded.hint, envelope.data.hint);
});

test('信封 code 非 200 时不判成功', async () => {
  const client = new DataClient(
    BASE_OPTIONS,
    {
      request: async () =>
        JSON.stringify({ code: 500, data: { type: 'click', image_base64: 'x' } }),
    },
    'click',
  );
  await assert.rejects(() => client.load(), /格式不正确/);
});

test('challenge_id 原样透传（信封与扁平结构都要保留）', async () => {
  const flat = new DataClient(
    BASE_OPTIONS,
    { request: async () => JSON.stringify({ ...data, challenge_id: 'cid_flat' }) },
    'click',
  );
  assert.equal((await flat.load()).challenge_id, 'cid_flat');

  const envelope = new DataClient(
    BASE_OPTIONS,
    {
      request: async () =>
        JSON.stringify({
          code: 200,
          data: { type: 'slide', image_base64: 'data:image/webp;base64,x', bg_width: 240, bg_height: 150, challenge_id: 'cid_env' },
        }),
    },
    'slide',
  );
  assert.equal((await envelope.load()).challenge_id, 'cid_env');
});

test('限流信封把后端 message 透出来，而不是「格式不正确」', async () => {
  const client = new DataClient(
    BASE_OPTIONS,
    { request: async () => JSON.stringify({ code: 203, message: '请求过于频繁，请稍后再试' }) },
    'slide',
  );
  await assert.rejects(() => client.load(), /请求过于频繁/);
});

test('后端直出 success:false 的限流数组时报后端文案，不放进 render', async () => {
  // xqkeji/captcha 限流返回 ['success'=>false,'type'=>null,'image'=>'','image_base64'=>'','message'=>...]
  // 这个形状能通过 isValidData（success 是布尔、image_base64 是字符串），必须在这里就判掉。
  const client = new DataClient(
    BASE_OPTIONS,
    {
      request: async () =>
        JSON.stringify({
          success: false,
          type: null,
          image: '',
          image_base64: '',
          message: '请求过于频繁，请稍后再试',
        }),
    },
    'slide',
  );
  await assert.rejects(() => client.load(), /请求过于频繁/);
});

test('success:false 无 message 时给可读兜底', async () => {
  const client = new DataClient(
    BASE_OPTIONS,
    { request: async () => JSON.stringify({ success: false, type: 'slide', image_base64: '' }) },
    'slide',
  );
  await assert.rejects(() => client.load(), /验证码暂时无法获取/);
});

test('失败文案在信封内层也透得出来', async () => {
  const client = new DataClient(
    BASE_OPTIONS,
    {
      request: async () =>
        JSON.stringify({ code: 203, data: { message: '该 IP 请求过于频繁', type: 'slide' } }),
    },
    'slide',
  );
  await assert.rejects(() => client.load(), /该 IP 请求过于频繁/);
});

test('信封 code=200 但内层 success:false 时业务字段优先，不被洗成成功', async () => {
  const client = new DataClient(
    BASE_OPTIONS,
    {
      request: async () =>
        JSON.stringify({
          code: 200,
          data: { success: false, type: 'click', image_base64: '', message: '字体缺失' },
        }),
    },
    'click',
  );
  await assert.rejects(() => client.load(), /字体缺失/);
});
