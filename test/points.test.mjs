import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PointRecorder } from '../dist/logic.mjs';

// t 的口径是这套采集器唯一的正确性主张，直接把 Date.now 钉成可控时钟。
let clock = 1000;
Date.now = () => clock;
const at = (ms) => {
  clock = ms;
};

test('begin() 之后 t 相对手势起点，坐标四舍五入到整像素', () => {
  const recorder = new PointRecorder();
  recorder.begin();
  at(1120);
  recorder.record(31.4, 88.6);

  assert.deepEqual(recorder.samples, [{ x: 31, y: 89, t: 120 }]);
});

test('未 begin 直接 record：首个采样自锚定为 0 点', () => {
  const recorder = new PointRecorder();
  at(5000);
  recorder.record(10, 20);
  at(5040);
  recorder.record(30, 40);

  assert.deepEqual(recorder.samples, [
    { x: 10, y: 20, t: 0 },
    { x: 30, y: 40, t: 40 },
  ]);
});

test('begin() 丢弃上一轮采样，重新开始计时', () => {
  const recorder = new PointRecorder();
  recorder.record(1, 2);
  at(1400);
  recorder.begin();
  at(1500);
  recorder.record(3, 4);

  assert.deepEqual(recorder.samples, [{ x: 3, y: 4, t: 100 }]);
});

test('reset() 清空采样并放开锚点，下一次 record 重新以当前时刻为 0 点', () => {
  const recorder = new PointRecorder();
  recorder.begin();
  at(1800);
  recorder.record(5, 6);
  recorder.reset();

  assert.deepEqual(recorder.samples, []);

  at(3000);
  recorder.record(7, 8);
  assert.deepEqual(recorder.samples, [{ x: 7, y: 8, t: 0 }]);
});
