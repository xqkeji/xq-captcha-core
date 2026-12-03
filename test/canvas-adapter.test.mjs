import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNode, installFakeDom } from './helpers/fake-dom.mjs';

/**
 * CanvasAdapter 是所有「有背景画布」的类型共同继承的一层，
 * 这里单独钉住它的渲染仪式、就绪出口与解码失败语义。
 */
installFakeDom();

// loadImage 只用到 new Image() 与 onload / onerror：桩按 src 决定成败，异步回调一次。
globalThis.Image = class {
  set src(value) {
    if (String(value).includes('bad')) {
      queueMicrotask(() => this.onerror?.());

      return;
    }

    this.naturalWidth = 320;
    queueMicrotask(() => this.onload?.());
  }
};

const { CanvasAdapter, CanvasSurface, Dom, RoundState } = await import('../dist/index.mjs');

function probe() {
  document.body.children = [];

  const canvas = fakeNode('canvas', { id: 'bg' });
  const modal = fakeNode('div');
  modal.append(canvas);
  document.body.append(modal);

  const seen = { hide: 0, show: 0, refresh: 0 };
  const ctx = {
    dom: new Dom(),
    state: new RoundState('probe'),
    options: {},
    type: 'probe',
    loading: { show: () => seen.show++, hide: () => seen.hide++, fail: () => {} },
    roundId: null,
    phase: 'ready',
    acceptsInput: () => true,
    commit: () => {},
    setHint: () => {},
    emitRefresh: () => seen.refresh++,
  };

  class ProbeAdapter extends CanvasAdapter {
    buildModal() {
      return modal;
    }

    render() {}

    collectAnswer() {
      return {};
    }

    reset() {}
  }

  const adapter = new ProbeAdapter();
  adapter.bindContext(ctx);
  adapter.canvas = new CanvasSurface(ctx.dom, ctx.state, { selectors: ['canvas#bg'] });

  return { adapter, canvas, ctx, seen };
}

test('paintBackground 走完渲染仪式，就绪只由 markReady 放行', async () => {
  const { adapter, canvas, ctx, seen } = probe();

  await adapter.paintBackground({ bg_width: 320, bg_height: 200, image_base64: 'data:image/png;base64,ok' });

  assert.equal(ctx.state.imgWidth, 320);
  assert.equal(ctx.state.imgHeight, 200);
  assert.equal(canvas.width, 320, '画布像素尺寸必须跟住图片，坐标换算才不失真');
  assert.equal(canvas.style.display, 'block');
  assert.equal(ctx.state.scale, 240 / 320, 'measure() 量的是显示宽 / 画布宽');
  assert.deepEqual(canvas.paintOps.map(([op]) => op), ['drawImage']);
  assert.equal(seen.refresh, 1);
  assert.equal(ctx.state.imgLoaded, false);
  assert.equal(seen.hide, 0);

  adapter.markReady();
  assert.equal(ctx.state.imgLoaded, true);
  assert.equal(seen.hide, 1);
});

test('后端没下发尺寸时回落 DEFAULT_BG，与本轮状态初值同源', async () => {
  const { adapter, canvas, ctx } = probe();

  await adapter.paintBackground({ image_base64: 'data:image/png;base64,ok' });

  assert.equal(ctx.state.imgWidth, 240);
  assert.equal(ctx.state.imgHeight, 150);
  assert.equal(canvas.width, 240);
  assert.equal(canvas.height, 150);
});

test('clearCanvas 收起旧图并亮出遮罩', async () => {
  const { adapter, canvas, ctx, seen } = probe();

  await adapter.paintBackground({ bg_width: 320, image_base64: 'data:image/png;base64,ok' });
  adapter.markReady();
  adapter.clearCanvas();

  assert.equal(canvas.style.display, 'none');
  assert.equal(seen.show, 1);
  assert.equal(ctx.state.imgLoaded, true, '清画布不动就绪标志，那是轮次状态机的事');
});

test('解码失败时抛给门面：不显形、不就绪、不画空图', async () => {
  const { adapter, canvas, ctx, seen } = probe();

  await assert.rejects(
    () => adapter.paintBackground({ bg_width: 320, image_base64: 'bad' }),
    /验证码图片加载失败/,
  );

  assert.equal(canvas.style.display, undefined);
  assert.deepEqual(canvas.paintOps ?? [], []);
  assert.equal(ctx.state.imgLoaded, false);
  assert.equal(seen.hide, 0);
});
