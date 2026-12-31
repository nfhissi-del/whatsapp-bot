// .حمل sends a public TikTok, Instagram or YouTube Shorts video; .حملصوت sends its sound.
// yt-dlp does the work (no cookies or accounts, so private posts can't be had);
// TikTok has a second source.
import { execFile } from 'child_process';
import { createHash } from 'crypto';
import { chmod, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import ffmpeg from 'ffmpeg-static';

import { cooldown } from './util.js';

const run = promisify(execFile);
const MB = 1024 * 1024;
export const MAX_VIDEO = 60 * MB;   // sent as a video
export const MAX_FILE = 95 * MB;    // sent as a document
const MAX_SECONDS = 20 * 60;
const MAX_ACTIVE = 2;
const WAIT_MS = 30_000;
const RELEASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const BINARY = process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
const REFRESH_MS = 24 * 60 * 60_000;

// Only these sites: the bot must not fetch any address a chat gives it
export function siteOf(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.port || url.username || url.password) return null;
  const host = url.hostname.replace(/^(www|m)\./, '');
  if (['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'].includes(host)) return 'tiktok';
  if (host === 'instagram.com' && /^\/([\w.]+\/)?(reel|reels|p|tv)\//.test(url.pathname)) return 'instagram';
  if ((host === 'youtube.com' && url.pathname.startsWith('/shorts/')) || host === 'youtu.be') return 'youtube';
  return null;
}

let binary;
// The released program, checked against its published hash; a new one each day, as sites change often
export function ytdlp() {
  if (process.env.YTDLP_PATH) return Promise.resolve(process.env.YTDLP_PATH);
  if (binary && Date.now() - binary.at < REFRESH_MS) return binary.path;
  const path = (async () => {
    const target = join(tmpdir(), 'yt-dlp');
    const get = async name => {
      const res = await fetch(`${RELEASE}/${name}`, { signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`yt-dlp download: HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    };
    const [program, sums] = await Promise.all([get(BINARY), get('SHA2-256SUMS')]);
    const expected = sums.toString().split('\n').map(line => line.split(/\s+/)).find(l => l[1] === BINARY)?.[0];
    if (createHash('sha256').update(program).digest('hex') !== expected) throw new Error('yt-dlp hash mismatch');
    await writeFile(`${target}.tmp`, program);
    await chmod(`${target}.tmp`, 0o755);
    await rename(`${target}.tmp`, target);
    return target;
  })();
  binary = { at: Date.now(), path };
  path.catch(() => { binary = undefined; });
  return path;
}

async function viaYtdlp(link, site, audio, dir, height) {
  const format = audio
    ? ['-f', 'ba/b', '-x', '--audio-format', 'm4a']
    : ['-f', `bv*[height<=${height}]+ba/b[height<=${height}]/bv*+ba/b`, '-S', 'vcodec:h264,res,acodec:aac', '--merge-output-format', 'mp4'];
  const { stdout } = await run(await ytdlp(), [
    '--ignore-config', '--no-playlist', '--no-warnings', '--no-cache-dir',
    '--js-runtimes', `node:${process.execPath}`,
    '--ffmpeg-location', ffmpeg,
    '--max-filesize', String(MAX_FILE),
    '--match-filter', `duration<=?${MAX_SECONDS}`,
    '--print', 'after_move:%(.{title,uploader,channel})j', '--no-simulate',
    ...format, '-o', join(dir, 'media.%(ext)s'), '--', link
  ], { timeout: 180_000, maxBuffer: 4 * MB });
  const name = (await readdir(dir)).find(f => f.startsWith('media.') && !f.endsWith('.part'));
  if (!name) throw new Error('yt-dlp saved no file (too big or too long)');
  const info = JSON.parse(stdout.trim().split('\n').pop() || '{}');
  return { path: join(dir, name), title: info.title, author: info.uploader || info.channel };
}

async function viaTikwm(link, site, audio, dir) {
  const api = await fetch(`https://www.tikwm.com/api/?${new URLSearchParams({ url: link })}`, { signal: AbortSignal.timeout(20_000) });
  const { code, msg, data } = await api.json();
  const source = audio ? data?.music : data?.play; // "play" has no watermark
  if (code !== 0 || !source) throw new Error(`tikwm: ${msg || 'no video'}`);
  const res = await fetch(new URL(source, 'https://www.tikwm.com'), { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`tikwm file: HTTP ${res.status}`);
  if (Number(res.headers.get('content-length')) > MAX_FILE) throw new Error('tikwm file is too big');
  const raw = join(dir, 'raw');
  await writeFile(raw, Buffer.from(await res.arrayBuffer()));
  let path = join(dir, audio ? 'media.m4a' : 'media.mp4');
  if (audio) await run(ffmpeg, ['-y', '-i', raw, '-vn', '-c:a', 'aac', '-b:a', '128k', path], { timeout: 90_000 });
  else await rename(raw, path);
  return { path, title: data.title, author: data.author?.nickname || data.author?.unique_id };
}

// Each way is tried in turn; the last error is thrown when all fail
export async function fetchMedia(link, site, audio, dir, height = 720) {
  const ways = site === 'tiktok' ? [viaTikwm, viaYtdlp] : [viaYtdlp, viaYtdlp];
  let failure;
  for (const [i, way] of ways.entries()) {
    try {
      const media = await way(link, site, audio, dir, i && site !== 'tiktok' ? 480 : height);
      // Some servers answer a refusal with a few junk bytes and a success status
      if ((await stat(media.path)).size < 10_000) throw new Error('the site sent an empty file');
      return media;
    } catch (err) {
      failure = err;
      for (const f of await readdir(dir)) await rm(join(dir, f), { force: true });
      console.log(`Download error (${site}, try ${i + 1}):`, String(err.stderr || err.message).trim().slice(-500));
    }
  }
  throw failure;
}

let active = 0;

export async function handleDownload({ sock, chat, sender, command, args, content, say }) {
  const audio = command === '.حملصوت';
  const quoted = content.extendedTextMessage?.contextInfo?.quotedMessage;
  const text = args || quoted?.conversation || quoted?.extendedTextMessage?.text || '';
  const link = text.match(/https?:\/\/\S+/)?.[0];
  const site = link && siteOf(link);
  if (!site) return say(`كتب رابط من TikTok ولا Instagram ولا YouTube Shorts:\n${command} https://...`);
  if (active >= MAX_ACTIVE) return say('⏳ كاين تحميل خدام، تسنى شوية.');
  const wait = cooldown(`download ${sender}`, WAIT_MS);
  if (wait) return say(`⏳ تسنى ${wait} ثانية قبل التحميل الجاي.`);

  active++;
  const dir = await mkdtemp(join(tmpdir(), 'dl-'));
  try {
    await say('⏳ كنحمل...');
    let media = await fetchMedia(link, site, audio, dir);
    let size = (await stat(media.path)).size;
    let note = '';
    if (!audio && size > MAX_VIDEO) {
      // A smaller copy first; the original as a file when that can't be made
      const small = join(dir, 'small.mp4');
      try {
        await run(ffmpeg, ['-y', '-i', media.path, '-vf', "scale=-2:'min(480,ih)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-c:a', 'aac', '-b:a', '96k', small], { timeout: 180_000 });
        if ((await stat(small)).size <= MAX_VIDEO) {
          media = { ...media, path: small };
          size = (await stat(small)).size;
          note = '\nℹ️ الفيديو كان كبير، نقصت ليه الجودة.';
        }
      } catch (err) {
        console.log('Shrink error:', err.message);
      }
    }
    if (size > MAX_FILE) return say('هاد الملف كبير بزاف على واتساب.');
    const caption = [media.title && `🎬 ${String(media.title).slice(0, 300)}`, media.author && `👤 ${media.author}`]
      .filter(Boolean).join('\n') + note;
    const data = await readFile(media.path);
    if (audio) {
      await sock.sendMessage(chat, { audio: data, mimetype: 'audio/mp4' });
      if (caption) await say(caption);
    } else if (size > MAX_VIDEO) {
      await sock.sendMessage(chat, { document: data, mimetype: 'video/mp4', fileName: 'video.mp4', caption: `${caption}\nℹ️ الفيديو كبير، صيفطتو كملف.` });
    } else {
      await sock.sendMessage(chat, { video: data, mimetype: 'video/mp4', caption });
    }
  } catch (err) {
    console.log('Download failed:', err.message.slice(0, 300));
    return say('ما قدرتش نحمل هاد الرابط. تأكد بلي الفيديو عمومي وماشي طويل بزاف.');
  } finally {
    active--;
    await rm(dir, { recursive: true, force: true });
  }
}
