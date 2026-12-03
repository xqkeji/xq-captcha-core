import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNode, fireWindow, installFakeDom, windowListenerCount } from './helpers/fake-dom.mjs';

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

test('解码在途时换图：陈旧一轮不落笔也不放行', async () => {
  const { adapter, canvas, ctx, seen } = probe();
  let round = 'probe#1';

  Object.defineProperty(ctx, 'roundId', { get: () => round, configurable: true });

  const pending = adapter.paintBackground({
    bg_width: 320,
    image_base64: 'data:image/png;base64,ok',
  });

  round = 'probe#2';
  const image = await pending;

  assert.equal(image, null);
  assert.deepEqual(canvas.paintOps ?? [], [], '旧图盖住新图会让用户照着错的图作答');
  assert.equal(canvas.style.display, undefined, '陈旧渲染不显形');

  adapter.markReady();
  assert.equal(ctx.state.imgLoaded, false, '不是当前轮的成果不得放行作答');
  assert.equal(seen.hide, 0);
});

test('窗口尺寸变化后重测量、重画背景并走子类工序，detach 即失效', async () => {
  const { adapter, canvas, ctx } = probe();
  let repainted = 0;

  adapter.repaint = () => {
    repainted++;
  };
  adapter.attach();
  assert.equal(windowListenerCount('resize'), 1);

  await adapter.paintBackground({ bg_width: 320, image_base64: 'data:image/png;base64,ok' });
  adapter.markReady();
  const scaleBefore = ctx.state.scale;
  assert.equal(repainted, 0, '首绘不走 resize 工序');

  canvas.getBoundingClientRect = () => ({ width: 160, height: 100 });
  fireWindow('resize');

  assert.notEqual(ctx.state.scale, scaleBefore, 'scale 要按新的显示宽度重算');
  assert.equal(ctx.state.scale, 160 / 320);
  assert.equal(repainted, 1, '叠加层要跟着重算折算');
  assert.deepEqual(canvas.paintOps.map(([op]) => op), ['drawImage', 'drawImage']);

  adapter.detach();
  assert.equal(windowListenerCount('resize'), 0);
  canvas.getBoundingClientRect = () => ({ width: 320, height: 200 });
  fireWindow('resize');
  assert.equal(ctx.state.scale, 160 / 320, 'detach 之后不再重算');
  assert.equal(repainted, 1);
});

test('换图未完成时 resize 不动手', async () => {
  const { adapter, canvas, ctx } = probe();
  let repainted = 0;
  let round = 'probe#1';

  Object.defineProperty(ctx, 'roundId', { get: () => round, configurable: true });
  adapter.repaint = () => {
    repainted++;
  };
  adapter.attach();
  await adapter.paintBackground({ bg_width: 320, image_base64: 'data:image/png;base64,ok' });

  adapter.clearCanvas();
  round = 'probe#2';
  const scale = ctx.state.scale;
  canvas.getBoundingClientRect = () => ({ width: 160, height: 100 });
  fireWindow('resize');

  assert.equal(ctx.state.scale, scale, '这一轮已无背景图，resize 不该改折算基准');
  assert.equal(repainted, 0, '新一轮图还没到，等它自己测');

  adapter.detach();
});
