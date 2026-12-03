/**
 * 校验令牌与通过标记的唯一存放处。
 *
 * 这里只是「前端缓存」：令牌由后端 `captchacheck` 成功时下发，宿主服务端仍必须
 * 用 `SecondaryToken::verify(token, type)` 二次校验。setCustomValidity / 本类的
 * passed 都只是用户体验，不是安全边界。
 */
export class TokenStore {
  token: string | null = null;
  passed = false;

  /** 本轮通过：记下令牌（backend_only 模式下可能没有令牌，只置通过标记）。 */
  grant(token: string | null): void {
    this.passed = true;

    if (token) {
      this.token = token;
    }
  }

  /** 本轮作废：清掉令牌与通过标记，表单守卫需要重新拦截。 */
  revoke(): void {
    this.token = null;
    this.passed = false;
  }
}
