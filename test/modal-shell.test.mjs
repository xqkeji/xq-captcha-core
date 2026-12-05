import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNode, installFakeDom } from './helpers/fake-dom.mjs';

installFakeDom();

const { BASE_OPTIONS, buildModalShell } = await import('../dist/index.mjs');

/** 桩里没有 className→classList 的联动，所以按类串顺序断言节点归属。 */
function bodyOf(shell) {
  const content = shell.children[0].children[0];

  return content.children.find((node) => node.className === 'modal-body');
}

function spec(messages, body) {
  return {
    id: `shell-${messages.error}`,
    kind: 'test',
    title: '安全验证',
    body,
    messages,
    copyrightClass: 'xq-copyright',
  };
}

test('反馈条缺省插在 body.top 与 body.bottom 之间', () => {
  document.body.children = [];

  const top = fakeNode('div');
  const bottom = fakeNode('div');
  top.className = 'the-top';
  bottom.className = 'the-bottom';

  const shell = buildModalShell(BASE_OPTIONS, spec({ ok: 'msg msg-ok', error: 'msg msg-error' }, { top: [top], bottom: [bottom] }));
  const body = bodyOf(shell);

  assert.deepEqual(
    body.children.map((node) => node.className),
    ['the-top', 'msg msg-error', 'msg msg-ok', 'the-bottom'],
  );
});

test('指定 container 时反馈条归类型包的容器，modal-body 不再插入节点', () => {
  document.body.children = [];

  const stage = fakeNode('div');
  stage.className = 'xq-stage position-relative';

  const shell = buildModalShell(
    BASE_OPTIONS,
    spec({ ok: 'msg msg-ok', error: 'msg msg-error', container: stage }, { top: [stage] }),
  );

  assert.deepEqual(
    stage.children.map((node) => node.className),
    ['msg msg-error', 'msg msg-ok'],
  );
  assert.deepEqual(
    bodyOf(shell).children.map((node) => node.className),
    ['xq-stage position-relative'],
  );
});

test('反馈条建好即隐藏并带 alert / status 语义', () => {
  document.body.children = [];

  const stage = fakeNode('div');
  stage.className = 'xq-stage';

  buildModalShell(BASE_OPTIONS, spec({ ok: 'msg msg-ok', error: 'msg msg-error', container: stage }, { top: [stage] }));

  const [error, ok] = stage.children;

  assert.equal(error.attrs.role, 'alert');
  assert.equal(ok.attrs.role, 'status');
  assert.equal(error.hidden, true);
  assert.equal(ok.hidden, true);
});
