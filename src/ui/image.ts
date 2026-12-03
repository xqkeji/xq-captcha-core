/**
 * 解码后端下发的图片（data URI 或 URL）。
 *
 * 失败时抛出而不是返回 null：门面的 render 在 await 之后才画图和置 imgLoaded，
 * 抛错能让本轮直接判失败、遮罩转错误态，不会画出半张图。
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('验证码图片加载失败'));
    image.src = src;
  });
}
