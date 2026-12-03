import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNode, installFakeDom } from './helpers/fake-dom.mjs';

installFakeDom();
const { BASE_OPTIONS, FormGuard, Dom } = await import('../dist/index.mjs');

/** 起一个「form > trigger + 可选静态守卫」的最小页面。 */
function page({ guardType = 'text', name = 'xq_captcha_token' } = {}) {
  document.body.children = [];

  const form = fakeNode('form');
  const trigger = fakeNode('div');
  trigger.classList.add('xq-captcha');
  form.append(trigger);
  document.body.append(form);

  let guard;

  if (name) {
    guard = fakeNode('input', { name, type: guardType });
    form.append(guard);
  }

  return { form, guard, trigger };
}

function guard(options = {}) {
  return new FormGuard(new Dom(), { ...BASE_OPTIONS, ...options });
}

test('静态守卫：未通过时拦截提交，通过后放行并写令牌', () => {
  const tree = page();
  const instance = guard();
  instance.mount();

  assert.equal(tree.guard.value, '');
  assert.equal(tree.guard.validityError, instance.options.guardText);

  instance.sync('tk_1');
  assert.equal(tree.guard.value, 'tk_1');
  assert.equal(tree.guard.validityError, '');

  instance.block();
  assert.equal(tree.guard.value, '');
  assert.equal(tree.guard.validityError, instance.options.guardText);
});

test('data-xq-guard-text 覆盖默认提示语', () => {
  const tree = page();
  tree.guard.dataset.xqGuardText = '请先完成人机验证';
  const instance = guard();
  instance.mount();

  assert.equal(tree.guard.validityError, '请先完成人机验证');
});

test('dispose 解除拦截，但不删宿主的静态元素', () => {
  const tree = page();
  const instance = guard();
  instance.mount();
  instance.sync('tk_1');
  instance.dispose();

  assert.equal(tree.guard.value, '');
  assert.equal(tree.guard.validityError, '');
  assert.equal(tree.form.children.includes(tree.guard), true);
});

test('type=hidden 不算守卫元素：回退为动态插入隐藏字段', () => {
  const tree = page({ guardType: 'hidden' });
  const instance = guard();
  instance.mount();

  // 静态 hidden 不会被写值（它拦不住提交），守卫模式未启用。
  instance.sync('tk_1');
  assert.equal(tree.guard.value, '');

  const inserted = tree.form.children.at(-1);
  assert.notEqual(inserted, tree.guard);
  assert.equal(inserted.type, 'hidden');
  assert.equal(inserted.name, 'xq_captcha_token');
  assert.equal(inserted.value, 'tk_1');

  instance.block();
  assert.equal(tree.form.children.includes(inserted), false);
  instance.dispose();
});

test('页面没有守卫元素：按 autoInsertInput 决定插到触发器后面', () => {
  const tree = page({ name: '' });
  const instance = guard();
  instance.mount();
  instance.sync('tk_2');

  const inserted = tree.form.children.at(-1);
  assert.equal(inserted?.name, 'xq_captcha_token');
  assert.equal(inserted?.value, 'tk_2');

  // 第二次同步只更新值，不会重复插入字段。
  instance.sync('tk_3');
  assert.equal(tree.form.children.filter((node) => node.tagName === 'INPUT').length, 1);
  assert.equal(inserted.value, 'tk_3');
});

test('autoInsertInput=false 时不动态插入字段', () => {
  const tree = page({ name: '' });
  const instance = guard({ autoInsertInput: false });
  instance.mount();
  instance.sync('tk_4');

  assert.equal(tree.form.children.some((node) => node.tagName === 'INPUT'), false);
});

test('inputName 为空：守卫与回退都不生效', () => {
  const tree = page();
  const instance = guard({ inputName: '' });
  instance.mount();
  instance.sync('tk_5');

  assert.equal(tree.guard.value, '');
  assert.equal(tree.guard.validityError, null);
});

test('同名守卫限定在触发器所属表单内', () => {
  const tree = page();
  const other = fakeNode('form');
  const otherGuard = fakeNode('input', { name: 'xq_captcha_token', type: 'text' });
  other.append(otherGuard);
  document.body.append(other);

  const instance = guard();
  instance.mount();
  instance.sync('tk_6');

  assert.equal(tree.guard.value, 'tk_6');
  assert.equal(otherGuard.value, '');
});
