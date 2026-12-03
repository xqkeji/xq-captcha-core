import { isAbortError, type Transport } from '../core/http';
import type { BaseOptions } from '../core/options';
import type { Round } from '../core/round';
import type { CheckResult } from '../core/types';
import { failureMessage, parseCheckResponse } from './response';

export interface SubmitOutcome {
  onSuccess(result: CheckResult, round: Round): void;
  onFailure(message: string, round: Round): void;
}

/**
 * 校验结果上报。答案由各类型的适配器在作答完成时交出，round 提供本轮的
 * challenge_id（由内核拼进载荷）与 AbortSignal（换图 / 关闭 / dispose 时取消）。
 */
export class Submitter {
  constructor(
    private readonly options: BaseOptions,
    private readonly transport: Transport,
    private readonly outcome: SubmitOutcome,
  ) {}

  submit(data: Record<string, unknown>, round: Round): void {
    this.transport
      .request('POST', this.options.checkUrl, data, round.signal)
      .then((body) => {
        const result = parseCheckResponse(
          body,
          this.options.failText,
          this.options.legacyOkText,
        );

        // 业务校验失败（HTTP 200 但 success=false）必须走失败分支，
        // 否则会把错误的点选/滑动判为通过并放行表单守卫。
        if (result.success) {
          this.outcome.onSuccess(result, round);
        } else {
          this.outcome.onFailure(result.message || this.options.failText, round);
        }
      })
      .catch((error: unknown) => {
        // 本轮已被中止：请求作废，不能给用户报「网络错误」，也不能判失败换图。
        if (isAbortError(error) || round.aborted) {
          return;
        }

        this.outcome.onFailure(failureMessage(error, this.options.failText), round);
      });
  }
}
