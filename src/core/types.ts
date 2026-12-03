/**
 * 领域类型。与 xq-app-admin 后端返回的字段一一对应。
 */

/**
 * 验证码类型标识。内置 'slide' / 'click'，同时允许接入方自定义新类型
 * （只要后端 `captchadata` 下发的 `type` 与适配器声明的 `expectedType` 一致）。
 * `(string & {})` 保留字面量自动补全，又不会把类型收窄成封闭联合。
 */
export type CaptchaType = 'slide' | 'click' | (string & {});

export type Theme = 'auto' | 'light' | 'dark';

/**
 * 坐标 + 时间点的统一形状：后端两个载荷（滑动的 `track`、点选的 `points`）字段完全一致，
 * 差别只在语义（拖动轨迹采样 vs 一次点击），因此只声明一次。
 */
export interface TrackPoint {
  x: number;
  y: number;
  t: number;
}

/** 生成接口（dataUrl）返回。 */
export interface CaptchaData {
  success: boolean;
  type: CaptchaType | null;
  image_base64: string;
  bg_width: number;
  bg_height: number;
  mark_width?: number;
  mark_height?: number;
  pos_y?: number;
  char_count?: number;
  hint?: string;
  message?: string;
  /**
   * 本轮图片的挑战标识。服务端按它保存答案，校验时带回即可只比对这一轮；
   * 不传时服务端退回「按会话存一份」的旧路径。
   */
  challenge_id?: string;
  /**
   * 类型专有字段的扩展位：内核只声明三种东西共有的契约（图片、画布尺寸、挑战标识），
   * 新类型的自有字段（如旋转角度）由它自己的适配器读，接入不需要改 core。
   */
  [extra: string]: unknown;
}

/** 检验接口（checkUrl）返回的规范化结果。 */
export interface CheckResult {
  success: boolean;
  token: string | null;
  message: string;
}

export interface CallbackMap {
  success: (token: string | null) => void;
  fail: (message: string) => void;
  close: () => void;
  show: () => void;
  hide: () => void;
  refresh: (type: CaptchaType, switched: boolean) => void;
  reset: () => void;
}

export type CallbackName = keyof CallbackMap;