// Text drawn with the bundled Cairo font, so Arabic is shaped the same on every server.
import { fileURLToPath } from 'url';
import sharp from 'sharp';

export const FONT_FILE = fileURLToPath(new URL('./fonts/Cairo.ttf', import.meta.url));

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The server has no emoji font, so emoji would be drawn as empty boxes
export const drawable = text => text.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D\u20E3]/gu, '').trim();

// A transparent PNG of the text, no bigger than width × height
export async function textLayer(text, { size = 40, color = '#ffffff', width = 400, height, bold = true } = {}) {
  const image = await sharp({
    text: {
      text: `<span foreground="${color}">${escape(text)}</span>`,
      font: `Cairo ${bold ? 'Bold ' : ''}${size}`,
      fontfile: FONT_FILE,
      width,
      align: 'centre',
      wrap: 'word-char',
      rgba: true,
      dpi: 72
    }
  }).png().toBuffer({ resolveWithObject: true });
  const { info } = image;
  if (info.width <= width && (!height || info.height <= height)) {
    return { data: image.data, width: info.width, height: info.height };
  }
  const fitted = await sharp(image.data)
    .resize({ width, height: height ?? info.height, fit: 'inside' })
    .png().toBuffer({ resolveWithObject: true });
  return { data: fitted.data, width: fitted.info.width, height: fitted.info.height };
}
