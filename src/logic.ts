/**
 * 纯逻辑入口：内核（轮次、令牌、请求、解析、选项）——完全不碰 DOM / Bootstrap。
 * UI 层组件（Dom / CaptchaDialog / Trigger / FormGuard / Loading / CanvasSurface）
 * 只在主入口 `xq-captcha-core` 导出。
 */
export { Callbacks } from './core/callbacks';
export { DataClient } from './core/data-client';
export { AbortError, FetchTransport, HttpError, isAbortError } from './core/http';
export type { HttpMethod, Transport } from './core/http';
export { BASE_OPTIONS, createTransport, resolveOptions } from './core/options';
export type { BaseOptions, Copyright } from './core/options';
export { PointRecorder } from './core/points';
export { Round, RoundController } from './core/round';
export type { RoundPhase } from './core/round';
export { DEFAULT_BG, RoundState } from './core/state';
export { TokenStore } from './core/tokens';
export type {
  CallbackMap,
  CallbackName,
  CaptchaData,
  CaptchaType,
  CheckResult,
  Theme,
  TrackPoint,
} from './core/types';
export { failureMessage, parseCheckResponse } from './verify/response';
export { buildCheckPayload } from './verify/payload';
export { Submitter } from './verify/submitter';
export type { SubmitOutcome } from './verify/submitter';
