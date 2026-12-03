import type { CaptchaType } from './types';

/**
 * 一轮验证（一次出图 + 一次校验）的生命周期阶段。
 *
 * idle      还没出图
 * loading   已发起出图请求，图片未就绪
 * ready     拿到 challenge_id 且图片可用，接受作答
 * submitting 答案已提交，等待校验响应
 * passed    本轮通过（令牌已下发）
 * failed    本轮作废（校验失败 / 出图失败）
 * disposed  组件已销毁，终态，任何阶段都不得再流转
 */
export type RoundPhase =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'submitting'
  | 'passed'
  | 'failed'
  | 'disposed';

/** 显式流转表：表里没有的跳转一律抛错，避免状态靠调用顺序“碰巧”成立。 */
const ALLOWED: Record<RoundPhase, RoundPhase[]> = {
  idle: ['loading', 'idle', 'disposed'],
  loading: ['ready', 'failed', 'loading', 'idle', 'disposed'],
  ready: ['submitting', 'loading', 'idle', 'failed', 'disposed'],
  submitting: ['passed', 'failed', 'loading', 'idle', 'disposed'],
  passed: ['loading', 'idle', 'disposed'],
  failed: ['loading', 'idle', 'disposed'],
  disposed: [],
};

/**
 * 一轮验证的身份：序号 + 服务端 challenge_id + 可中止的请求信号。
 *
 * `roundId` 是贯穿出图与校验的唯一标识。后端未下发 challenge_id（旧路径）时
 * 退回本地 `type#seq`，用于判定「这个响应属于哪一轮」，不会写进校验载荷。
 */
export class Round {
  challengeId: string | null = null;
  /** 本轮是否已经落定（passed/failed），用于让迟到的重复响应变成无操作。 */
  settled = false;

  constructor(
    readonly seq: number,
    readonly type: CaptchaType,
    private readonly controller: AbortController = new AbortController(),
  ) {}

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get aborted(): boolean {
    return this.controller.signal.aborted;
  }

  get roundId(): string {
    return this.challengeId ?? `${this.type}#${this.seq}`;
  }

  abort(): void {
    if (!this.controller.signal.aborted) {
      this.controller.abort();
    }
  }
}

/**
 * 轮次控制器（纯内核，不认识 DOM）：谁是目前有效的一轮、能往哪个阶段走、
 * 换图 / 关闭 / dispose 时把上一轮的请求中止掉。
 */
export class RoundController {
  private round: Round | null = null;
  private seq = 0;
  private current: RoundPhase = 'idle';

  constructor(
    private readonly type: CaptchaType,
    private readonly onAbort?: (round: Round) => void,
  ) {}

  get phase(): RoundPhase {
    return this.current;
  }

  get disposed(): boolean {
    return this.current === 'disposed';
  }

  get active(): Round | null {
    return this.round;
  }

  /** 当前有效轮次的 roundId；还没出图时为 null。 */
  get roundId(): string | null {
    return this.round?.roundId ?? null;
  }

  /** 这个轮次是否仍然是当前轮（旧轮的结果一律作废）。 */
  isCurrent(round: Round | null | undefined): round is Round {
    return Boolean(round) && round === this.round;
  }

  /**
   * 开启新一轮：先中止上一轮在途请求，再进入 loading。
   * 已 dispose 则抛错——销毁后的组件不允许再发起任何请求。
   */
  begin(): Round {
    this.assertAlive();

    const previous = this.round;

    if (previous && !previous.aborted) {
      previous.abort();
      this.onAbort?.(previous);
    }

    this.to('loading');
    this.seq += 1;
    this.round = new Round(this.seq, this.type);

    return this.round;
  }

  /** 出图成功：记下服务端 challenge_id，本轮进入可作答状态。 */
  ready(round: Round, challengeId: string | null): boolean {
    if (!this.isCurrent(round) || round.settled) {
      return false;
    }

    round.challengeId = challengeId;
    this.to('ready');

    return true;
  }

  /**
   * 提交答案。只有 ready 轮次接受；连点（已在 submitting）返回 false 静默拒绝，
   * 其余阶段属于逻辑错误，抛错。
   */
  submitting(round: Round): boolean {
    if (!this.isCurrent(round) || round.settled) {
      return false;
    }

    if (this.current === 'submitting') {
      return false;
    }

    this.to('submitting');

    return true;
  }

  /** 落定本轮结果。 */
  settle(round: Round, ok: boolean): boolean {
    if (!this.isCurrent(round) || round.settled) {
      return false;
    }

    this.to(ok ? 'passed' : 'failed');
    round.settled = true;

    return true;
  }

  /** 出图 / 图片加载失败：本轮作废，等下一次 refresh。 */
  fail(round: Round): boolean {
    if (!this.isCurrent(round) || round.settled) {
      return false;
    }

    this.to('failed');
    round.settled = true;

    return true;
  }

  /** 回到未出图状态并中止在途请求（hide / reset 前调用）。 */
  idle(): void {
    if (this.disposed) {
      return;
    }

    if (this.round && !this.round.aborted) {
      this.round.abort();
      this.onAbort?.(this.round);
    }

    this.to('idle');
  }

  /** 终态：中止在途请求，之后 begin/ready/settle 一律失效。 */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    if (this.round && !this.round.aborted) {
      this.round.abort();
      this.onAbort?.(this.round);
    }

    this.round = null;
    this.to('disposed');
  }

  private assertAlive(): void {
    if (this.disposed) {
      throw new Error(`captcha round controller is disposed (phase=${this.current})`);
    }
  }

  private to(next: RoundPhase): void {
    if (!ALLOWED[this.current].includes(next)) {
      throw new Error(`illegal captcha round transition: ${this.current} -> ${next}`);
    }

    this.current = next;
  }
}
