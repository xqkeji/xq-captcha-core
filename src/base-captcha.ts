import { Callbacks } from './core/callbacks';
import { DataClient } from './core/data-client';
import { isAbortError } from './core/http';
import { createTransport, resolveOptions, type BaseOptions } from './core/options';
import { RoundController, type Round, type RoundPhase } from './core/round';
import { RoundState } from './core/state';
import { TokenStore } from './core/tokens';
import type { CaptchaType, CheckResult, Theme as ThemeName } from './core/types';
import type { Transport } from './core/http';
import { CaptchaDialog, type DialogHooks } from './ui/captcha-dialog';
import { Dom } from './ui/dom';
import { FormGuard } from './ui/form-guard';
import { Loading, type LoadingSpec } from './ui/loading';
import { Trigger, type TriggerClasses } from './ui/trigger';
import type { CaptchaAdapter, CaptchaContext } from './adapter';
import { Submitter, type SubmitOutcome } from './verify/submitter';
import { buildCheckPayload } from './verify/payload';

const SUCCESS_HIDE_MS = 2000;
const FAIL_REFRESH_MS = 1200;
export const FORM_ERROR_EVENT = 'xq.form.error';

/** 类型包的静态声明：日志前缀、类型标识、默认选项与 DOM 契约。 */
export interface CaptchaHooks {
  logPrefix: string;
  type: CaptchaType;
  defaultOptions: BaseOptions;
  /** 弹窗外壳的 DOM 契约（选择器、抖动类、关闭上报方式）。 */
  shell: DialogHooks;
  /** 画布加载遮罩的结构差异。 */
  loading: LoadingSpec;
  /** 触发按钮：选择器 + 状态类名（成功态样式也在这里声明，核心不再判类型）。 */
  trigger: { selector: string; classes: TriggerClasses };
}

/**
 * 点选 / 滑动 / 后续新类型验证码共用的门面编排。
 * 公开 API 全部在此实现；类型差异由 CaptchaAdapter（交互与绘制）
 * 和 CaptchaHooks（选择器与类名）注入，内核只做状态与请求编排。
 */
/**
 * 类型包的门面基类：把适配器、hooks 与选项接进内核编排。
 *
 * 泛型参数只让子类的 `this.adapter` 保住具体类型，门面壳就不必再自存一份适配器字段；
 * 不写参数时等同于 `CaptchaAdapter`，宿主的 `extends BaseCaptcha` 照旧可用。
 */
export abstract class BaseCaptcha<A extends CaptchaAdapter = CaptchaAdapter> {
  protected readonly options: BaseOptions;
  protected readonly dom: Dom;
  protected readonly state: RoundState;
  protected readonly callbacks: Callbacks;
  protected readonly tokens: TokenStore;
  protected readonly rounds: RoundController;

  protected readonly dialog: CaptchaDialog;
  protected readonly loading: Loading;
  protected readonly trigger: Trigger;
  protected readonly guard: FormGuard;
  protected dataClient: DataClient;
  protected submitter: Submitter;
  private transport: Transport;

  private successHideTimer: number | null = null;
  private failRefreshTimer: number | null = null;
  private formErrorHandler: ((event: Event) => void) | null = null;
  /** dispose 终态：所有在途回调、定时器与事件监听一律失效。 */
  private disposed = false;

  private readonly outcome: SubmitOutcome = {
    onSuccess: (result, round) => this.handleSuccess(result, round),
    onFailure: (message, round) => this.handleFail(message, round),
  };

  constructor(
    protected readonly adapter: A,
    protected readonly hooks: CaptchaHooks,
    options: Partial<BaseOptions> = {},
  ) {
    this.options = resolveOptions(hooks.defaultOptions, options);
    this.dom = new Dom();
    this.state = new RoundState(hooks.type);
    this.callbacks = new Callbacks(hooks.logPrefix);
    this.tokens = new TokenStore();
    this.rounds = new RoundController(hooks.type);
    this.loading = new Loading(this.dom, hooks.loading);

    const rounds = this.rounds;
    const context: CaptchaContext = {
      dom: this.dom,
      state: this.state,
      options: this.options,
      type: hooks.type,
      loading: this.loading,
      get roundId(): string | null {
        return rounds.active?.roundId ?? null;
      },
      get phase(): RoundPhase {
        return rounds.phase;
      },
      acceptsInput: () => this.state.imgLoaded && rounds.phase === 'ready',
      commit: () => this.commit(),
      setHint: (text) => this.dialog.setHint(text),
      emitRefresh: () => this.emitRefresh(),
    };
    this.adapter.bindContext(context);

    this.dialog = new CaptchaDialog(
      this.dom,
      hooks.shell,
      {
        onUserClose: () => {
          this.callbacks.emit('close');
          this.hide();
        },
        onShown: () => this.adapter.onShown(),
        onRefresh: () => this.refresh(),
      },
    );
    this.trigger = new Trigger(this.dom, this.options, hooks.trigger.classes, hooks.trigger.selector);
    this.guard = new FormGuard(this.dom, this.options);

    this.transport = createTransport(this.options);
    this.dataClient = new DataClient(this.options, this.transport, hooks.type);
    this.submitter = new Submitter(this.options, this.transport, this.outcome);
  }

  init(options?: Partial<BaseOptions>): this {
    if (this.disposed) {
      return this;
    }

    if (options) {
      Object.assign(this.options, resolveOptions(this.hooks.defaultOptions, options));
      this.transport = createTransport(this.options);
      this.dataClient = new DataClient(this.options, this.transport, this.hooks.type);
      this.submitter = new Submitter(this.options, this.transport, this.outcome);
    }

    this.dom.setRoot(this.adapter.buildModal(this.options));
    this.dialog.mount();
    this.dialog.applyTheme(this.options.theme);
    this.dialog.setType(this.hooks.type);

    this.adapter.attach();
    this.trigger.bind(() => this.show());
    this.bindFormError();
    this.guard.mount();

    return this;
  }

  show(): void {
    if (this.disposed) {
      return;
    }

    this.clearTimers();
    this.state.beginRound();
    this.tokens.revoke();
    this.adapter.reset();
    this.guard.block();
    this.trigger.showPlaceholder();
    this.dialog.hideOk();

    this.dialog.open();
    this.refresh();
    this.callbacks.emit('show');
  }

  hide(): void {
    if (this.disposed) {
      return;
    }

    this.adapter.suspend();
    // 弹窗关闭后这一轮已无人查看，在途的出图 / 校验请求直接中止。
    this.rounds.idle();
    this.dialog.close();
    this.callbacks.emit('hide');
  }

  refresh(): void {
    if (this.disposed) {
      return;
    }

    this.clearFailTimer();
    this.state.beginRefresh();
    this.adapter.prepareRefresh();

    // begin() 会中止上一轮的请求：旧图既不会画出来，也不会配到新 challenge_id。
    const round = this.rounds.begin();

    this.dataClient
      .load(round.signal)
      .then((data) => {
        if (this.invalid(round)) {
          return;
        }

        // challenge_id 必须和「这次要画的图」同步落库，不能等到图片解码完再写。
        this.rounds.ready(round, data.challenge_id ?? null);

        return this.adapter.render(data);
      })
      .catch((error: unknown) => {
        if (this.invalid(round) || isAbortError(error)) {
          return;
        }

        console.error(`${this.hooks.logPrefix}: 获取验证码失败`, error);
        // 数据解析/请求失败时 render 不会被调用，loading 会一直转。
        // 这里给出可见反馈并置回未通过守卫；不自动刷新，避免后端持续失败时死循环。
        this.rounds.fail(round);
        this.adapter.onDataError();
        const reason = error instanceof Error ? error.message : this.options.failText;
        this.dialog.show(reason, false);
        this.tokens.revoke();
        this.guard.block();
        this.callbacks.emit('fail', reason);
      });
  }

  reset(): this {
    if (this.disposed) {
      return this;
    }

    this.hide();
    this.clearTimers();
    this.state.beginRound();
    this.tokens.revoke();
    this.guard.block();
    this.trigger.showPlaceholder();
    this.refresh();
    this.callbacks.emit('reset');
    return this;
  }

  result(): boolean {
    return this.tokens.passed;
  }

  getToken(): string | null {
    return this.tokens.token;
  }

  getCaptchaType(): CaptchaType {
    return this.state.type;
  }

  setTheme(theme: ThemeName): this {
    if (this.disposed) {
      return this;
    }

    this.options.theme = theme || 'auto';
    this.dialog.applyTheme(this.options.theme);
    return this;
  }

  onSuccess(fn: (token: string | null) => void): this {
    this.callbacks.set('success', fn);
    return this;
  }

  onFail(fn: (message: string) => void): this {
    this.callbacks.set('fail', fn);
    return this;
  }

  onClose(fn: () => void): this {
    this.callbacks.set('close', fn);
    return this;
  }

  onShow(fn: () => void): this {
    this.callbacks.set('show', fn);
    return this;
  }

  onHide(fn: () => void): this {
    this.callbacks.set('hide', fn);
    return this;
  }

  onRefresh(fn: (type: CaptchaType, switched: boolean) => void): this {
    this.callbacks.set('refresh', fn);
    return this;
  }

  onReset(fn: () => void): this {
    this.callbacks.set('reset', fn);
    return this;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.clearTimers();
    // 终态：在途请求中止，之后的响应一律不再落 UI。
    this.rounds.dispose();
    this.adapter.detach();
    this.adapter.destroy();
    this.trigger.detach();
    this.dialog.dispose();
    this.guard.dispose();

    if (this.formErrorHandler) {
      document.removeEventListener(FORM_ERROR_EVENT, this.formErrorHandler);
      this.formErrorHandler = null;
    }

    // dispose 之后宿主注册的回调全部失效，迟到的定时器与 Promise 碰不到外部代码。
    this.callbacks.clear();
  }

  /** 是否已经不再接受这一轮的结果（dispose 或已被更新的轮次取代）。 */
  protected invalid(round: Round | null | undefined): boolean {
    return this.disposed || !this.rounds.isCurrent(round);
  }

  /**
   * 适配器在作答完成时调用：取答案、挂本轮 challenge_id、进入 submitting 并提交。
   * 状态机拒绝重复提交，因此交互层连点不会打出两次请求。
   */
  protected commit(): void {
    if (this.disposed) {
      return;
    }

    const round = this.rounds.active;

    if (!round) {
      return;
    }

    const answer = this.adapter.collectAnswer();

    if (!answer || !this.rounds.submitting(round)) {
      return;
    }

    this.submitter.submit(buildCheckPayload(answer, round.challengeId), round);
  }

  protected emitRefresh(): void {
    if (this.disposed) {
      return;
    }

    this.callbacks.emit('refresh', this.hooks.type, false);
  }

  protected handleSuccess(result: CheckResult, round: Round): void {
    if (this.invalid(round) || !this.rounds.settle(round, true)) {
      return;
    }

    this.tokens.grant(result.token);

    this.trigger.showSuccess();
    this.dialog.show(this.options.successText, true);

    this.guard.sync(this.getToken());

    this.clearSuccessTimer();
    this.successHideTimer = window.setTimeout(() => {
      this.successHideTimer = null;
      this.hide();
    }, SUCCESS_HIDE_MS);

    this.callbacks.emit('success', this.getToken());
  }

  protected handleFail(message: string, round: Round): void {
    if (this.invalid(round) || !this.rounds.settle(round, false)) {
      return;
    }

    this.tokens.revoke();
    this.guard.block();

    this.adapter.markFailures();
    this.dialog.shake();
    this.dialog.show(message, false);
    this.trigger.showFail();
    this.callbacks.emit('fail', message);

    this.clearFailTimer();
    this.failRefreshTimer = window.setTimeout(() => {
      this.failRefreshTimer = null;

      if (this.disposed) {
        return;
      }

      this.adapter.beforeRefresh();
      this.refresh();
    }, FAIL_REFRESH_MS);
  }

  private bindFormError(): void {
    if (this.formErrorHandler) {
      return;
    }

    this.formErrorHandler = (event) => {
      // 只复位本实例所属的表单：按 handleDom 选择器匹配会让同页其它实例跟着重来。
      if (!this.guard.owns(event.target)) {
        return;
      }

      try {
        this.reset();
      } catch (error) {
        console.error(`${this.hooks.logPrefix}: 表单失败复位异常`, error);
      }
    };

    document.addEventListener(FORM_ERROR_EVENT, this.formErrorHandler);
  }

  private clearTimers(): void {
    this.clearSuccessTimer();
    this.clearFailTimer();
  }

  private clearSuccessTimer(): void {
    if (this.successHideTimer !== null) {
      clearTimeout(this.successHideTimer);
      this.successHideTimer = null;
    }
  }

  private clearFailTimer(): void {
    if (this.failRefreshTimer !== null) {
      clearTimeout(this.failRefreshTimer);
      this.failRefreshTimer = null;
    }
  }
}
