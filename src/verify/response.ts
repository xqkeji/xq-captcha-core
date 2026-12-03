import { HttpError } from '../core/http';
import type { CheckResult } from '../core/types';

/** 兼容老后端直接返回纯文本的成功标记（需 legacyOkText 显式开启）。 */
const LEGACY_OK = new Set(['ok', '"ok"', 'true', '1']);

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function flag(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** 只有显式的成功码 / 成功状态才算数：`"200"` 字符串不认，避免宽松比较把失败读成通过。 */
function isOkSignal(node: Record<string, unknown>): boolean {
  return node.code === 200 || node.status === 'ok' || node.status === 'success';
}

/**
 * 规范化检验响应。除标准的 {success,token,message} 外，
 * 还接受 code=200 / status=ok|success，以及 xq-app-admin 的 {code,data} 信封。
 *
 * 判定优先级（安全口径，改动需谨慎）：
 * 1. 任一层给出布尔 `success` 就以它为准，数据层优先于信封顶层——
 *    后端把业务失败包成 `{code:200,data:{success:false}}` 时必须判失败，
 *    顶层 code 只表达「请求送到了」，不能替用户的作答翻案。
 * 2. 两层都没有显式 `success` 时，才退回 code / status 判定。
 * 3. 非 JSON 响应体默认一律判失败；只有 legacyOkText 打开才接受 `ok` / `true` / `1`
 *    这类历史纯文本（否则任何 echo 1 的端点都会被当成验证通过）。
 */
export function parseCheckResponse(
  body: string,
  fallbackMessage: string,
  legacyOkText = false,
): CheckResult {
  let parsed: unknown;

  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }

  const root = record(parsed);

  if (!root) {
    return {
      success: legacyOkText && LEGACY_OK.has(body.trim().toLowerCase()),
      token: null,
      message: fallbackMessage,
    };
  }

  // 信封结构里 token/message 在 data 层，扁平结构则直接在顶层；
  // 取值按「数据层优先、顶层兜底」逐项回落，不因选错层而丢令牌。
  const layer = record(root.data) ?? root;
  const success = flag(layer.success) ?? flag(root.success) ?? (isOkSignal(layer) || isOkSignal(root));

  return {
    success,
    token: text(layer.token) ?? text(root.token),
    message:
      text(layer.message) ?? text(layer.error) ?? text(root.message) ?? text(root.error) ?? fallbackMessage,
  };
}

/** 网络/服务器错误转成给用户看的文案。status：-1 超时、0 网络错误。 */
export function failureMessage(error: unknown, fallback: string): string {
  if (!(error instanceof HttpError)) {
    return fallback;
  }

  if (error.status === -1) {
    return '请求超时，请重试';
  }

  if (error.status === 0) {
    return '网络错误，请检查网络连接';
  }

  try {
    const data: unknown = JSON.parse(error.body);

    if (typeof data === 'object' && data !== null) {
      const record = data as Record<string, unknown>;
      const message = text(record.message) ?? text(record.error);

      if (message) {
        return message;
      }
    }
  } catch {
    /* 响应体不是 JSON，下面按纯文本截断 */
  }

  return error.body ? error.body.slice(0, 100) : fallback;
}