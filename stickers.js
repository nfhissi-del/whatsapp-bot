// .ملصق turns a photo or a short video into a sticker; .ملصقنص draws one from text.
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import { downloadMediaMessage, normalizeMessageContent } from '@whiskeysockets/baileys';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';

import { drawable, textLayer } from './draw.js';
import { contextOf, cooldown } from './util.js';

const run = promisify(execFile);
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_VIDEO = 16 * 1024 * 1024;
const MAX_STICKER = 1000 * 1024;
const MAX_SECONDS = 6;

export async function animated(video) {
  const dir = await mkdtemp(join(tmpdir(), 'sticker-'));
  try {
    const input = join(dir, 'in');
    const output = join(dir, 'out.webp');
    await writeFile(input, video);
    // Each try is smaller, until WhatsApp's size limit is met
    for (const [fps, quality, seconds] of [[15, 60, MAX_SECONDS], [10, 40, MAX_SECONDS], [8, 25, 4]]) {
      await run(ffmpeg, ['-y', '-t', String(seconds), '-i', input, '-an', '-vf',
        `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
        '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(quality), '-loop', '0', output], { timeout: 60_000 });
      const sticker = await readFile(output);
      if (sticker.length <= MAX_STICKER) return sticker;
    }
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export const imageSticker = image => sharp(image)
  .rotate()
  .resize(512, 512, { fit: 'contain', background: '#00000000' })
  .webp({ quality: 70 })
  .toBuffer();

export async function textSticker(text) {
  const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7b2ff7"/><stop offset="1" stop-color="#f107a3"/>
    </linearGradient></defs>
    <rect x="6" y="6" width="500" height="500" rx="70" fill="url(#g)" stroke="#ffffff" stroke-width="10"/></svg>`);
  const words = await textLayer(text, { size: 72, width: 430, height: 430 });
  return sharp(background).composite([{ input: words.data, gravity: 'centre' }]).webp({ quality: 85 }).toBuffer();
}

export async function handleSticker({ sock, chat, sender, command, args, content, msg, say }) {
  if (command === '.ملصقنص') {
    if (!drawable(args)) return say('كتب النص (بلا ايموجي): .ملصقنص صباح الخير');
    if (cooldown(`sticker ${chat} ${sender}`, 5000)) return say('⏳ تسنى شوية.');
    return sock.sendMessage(chat, { sticker: await textSticker(drawable(args).slice(0, 150)) });
  }

  // The media is either this message or the one it replies to
  const own = content.imageMessage || content.videoMessage;
  const source = own ? content : normalizeMessageContent(contextOf(content)?.quotedMessage);
  const media = source?.imageMessage || source?.videoMessage;
  if (!media) return say('رد على تصويرة وكتب .ملصق');
  const video = Boolean(source.videoMessage);
  if (Number(media.fileLength) > (video ? MAX_VIDEO : MAX_IMAGE)) return say('الملف كبير بزاف.');
  if (video && Number(media.seconds) > 15) return say('الفيديو طويل، صيفط واحد قصير (أقل من 15 ثانية).');
  if (cooldown(`sticker ${chat} ${sender}`, 5000)) return say('⏳ تسنى شوية.');

  const data = await downloadMediaMessage({ key: msg.key, message: source }, 'buffer', {},
    { reuploadRequest: sock.updateMediaMessage, logger: sock.logger });
  const sticker = video ? await animated(data) : await imageSticker(data);
  if (!sticker) return say('هاد الفيديو ثقيل بزاف على ملصق متحرك، جرب واحد أقصر.');
  return sock.sendMessage(chat, { sticker, isAnimated: video });
}
