/**
 * HTTP 传输层。status 沿用上游语义：-1 超时、0 网络错误、其余为 HTTP 状态码。
 * 抽成接口是为了让演示页能注入本地模拟后端，组件本身不关心请求怎么发出。
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`captcha request failed: ${status}`);
    this.name = 'HttpError';
  }
}

/** 请求被调用方主动中止（换图 / 关闭弹窗 / dispose），不代表任何用户可见的错误。 */
export class AbortError extends Error {
  constructor(message = 'captcha request aborted') {
    super(message);
    this.name = 'AbortError';
  }
}

/** AbortController.abort() 在浏览器里抛 DOMException，在 Node 里抛 AbortError。 */
export function isAbortError(error: unknown): boolean {
  return (
    error instanceof AbortError ||
    (typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError')
  );
}

export type HttpMethod = 'GET' | 'POST';

export interface Transport {
  /**
   * 2xx 时 resolve 响应文本，其余情况 reject HttpError，被中止则 reject AbortError。
   * data 允许任意可 JSON 序列化的值（如点选坐标数组），不再限定为字符串。
   * signal 让上一轮的请求在换图 / dispose 时真正取消，而不是等响应回来再丢弃。
   */
  request(
    method: HttpMethod,
    url: string,
    data?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<string>;
}

export class FetchTransport implements Transport {
  constructor(private readonly timeout: number) {}

  async request(
    method: HttpMethod,
    url: string,
    data?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<string> {
    if (signal?.aborted) {
      throw new AbortError();
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    const onExternalAbort = (): void => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    let target = url;
    let body: string | undefined;

    if (data) {
      if (method === 'GET') {
        // GET 没有请求体，参数仍拼到 query；非字符串值转成字符串。
        const params = new URLSearchParams(
          Object.entries(data).map(([key, value]) => [key, String(value)]),
        ).toString();
        target += (url.includes('?') ? '&' : '?') + params;
      } else {
        // POST 走 JSON 请求体，直接传数组/对象（如 points、track）。
        body = JSON.stringify(data);
      }
    }

    const headers: Record<string, string> = { Accept: 'application/json, text/plain, */*' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await fetch(target, {
        method,
        body,
        headers,
        signal: controller.signal,
        // 验证码答案存在 PHP 会话里，必须带上同源 Cookie。
        credentials: 'same-origin',
      });
      const text = await response.text();

      if (!response.ok) {
        if (signal?.aborted) {
          throw new AbortError();
        }
        throw new HttpError(response.status, text);
      }

      return text;
    } catch (error) {
      if (error instanceof HttpError || error instanceof AbortError) {
        throw error;
      }
      // 外部中止优先于超时判定，否则换图会被误报成「请求超时，请重试」。
      if (signal?.aborted) {
        throw new AbortError();
      }
      throw new HttpError(controller.signal.aborted ? -1 : 0, '');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}
