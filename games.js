// قمر: the betting wheel from 1 to 10. قتال: a fight between Naruto characters.
// The owner always wins both; a member wins 3 times in 10.
import { execFile } from 'child_process';
import { randomInt } from 'crypto';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';

import { textLayer } from './draw.js';
import { isOwner, senderIds } from './permissions.js';
import { getPoints, loadPoints, savePoints } from './points.js';
import { imageSticker, textSticker } from './stickers.js';
import { cooldown, isSameAsBot, tag, targetOf } from './util.js';

const run = promisify(execFile);
export const PACE = { ms: 3000 };
const pause = () => new Promise(resolve => setTimeout(resolve, PACE.ms));
export const WINNING = [8, 9, 10];
export const WIN_PERCENT = 30;
const MAX_BET = 1_000_000;

export function wheelNumber(owner) {
  const wins = owner || randomInt(100) < WIN_PERCENT;
  return wins ? WINNING[randomInt(WINNING.length)] : randomInt(1, 8);
}

async function wheelImage() {
  const point = (angle, r) => `${256 + r * Math.sin(angle)},${256 - r * Math.cos(angle)}`;
  const step = Math.PI / 5;
  const slices = Array.from({ length: 10 }, (_, i) =>
    `<path d="M256,256 L${point((i - 0.5) * step, 240)} A240,240 0 0 1 ${point((i + 0.5) * step, 240)} Z" fill="${WINNING.includes(i + 1) ? '#1fa855' : i % 2 ? '#b3261e' : '#d9453c'}" stroke="#fff" stroke-width="4"/>`).join('');
  const base = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${slices}<circle cx="256" cy="256" r="40" fill="#f5c542"/></svg>`);
  const numbers = await Promise.all(Array.from({ length: 10 }, async (_, i) => {
    const layer = await textLayer(String(i + 1), { size: 48, width: 90 });
    const [x, y] = point(i * step, 170).split(',').map(Number);
    return { input: layer.data, left: Math.round(x - layer.width / 2), top: Math.round(y - layer.height / 2) };
  }));
  return sharp(base).composite(numbers).png().toBuffer();
}

const pointer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><path d="M226,4 L286,4 L256,70 Z" fill="#f5c542" stroke="#222" stroke-width="5"/></svg>');

async function turned(wheel, degrees) {
  const { data, info } = await sharp(wheel).rotate(degrees, { background: '#00000000' }).png().toBuffer({ resolveWithObject: true });
  return sharp(data)
    .extract({ left: Math.floor((info.width - 512) / 2), top: Math.floor((info.height - 512) / 2), width: 512, height: 512 })
    .composite([{ input: pointer }]).png().toBuffer();
}

let spinning;
// The spinning wheel is the same every time, so it is drawn once
export function spinSticker() {
  spinning ??= (async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wheel-'));
    try {
      const wheel = await wheelImage();
      for (let i = 0; i < 12; i++) await writeFile(join(dir, `f${String(i).padStart(2, '0')}.png`), await turned(wheel, i * 30));
      const out = join(dir, 'spin.webp');
      await run(ffmpeg, ['-y', '-framerate', '12', '-i', join(dir, 'f%02d.png'), '-c:v', 'libwebp', '-lossless', '0', '-q:v', '60', '-loop', '0', out], { timeout: 60_000 });
      return await readFile(out);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  })();
  spinning.catch(() => { spinning = undefined; });
  return spinning;
}

export const stoppedSticker = async number =>
  sharp(await turned(await wheelImage(), -(number - 1) * 36)).webp({ quality: 75 }).toBuffer();

export async function handleQamar({ sock, msg, chat, sender, args, say }) {
  const owner = isOwner(await senderIds(sock, msg));
  const typed = args.toLowerCase().replace(/\s+/g, '');
  const match = typed.match(/^(\d{1,7})(k?)$/);
  await getPoints(chat, sender);
  const bet = typed === 'الكل' ? (await loadPoints())[chat][sender] : match ? Number(match[1]) * (match[2] ? 1000 : 1) : NaN;
  if (!(bet >= 10 && bet <= MAX_BET)) return say('🎡 كتب الرهان: .قمر 100 ولا .قمر 10k (من 10 حتى 1000k)\nإلا وقفات على 8 ولا 9 ولا 10 كتربح الضعف.');

  // No await between reading and changing the balance, so points can't be spent twice
  const all = await loadPoints();
  const balance = all[chat][sender];
  // The owner can't lose, so needs nothing to cover the bet
  if (!owner && bet > balance) return say(`❌ ما عندكش هاد المبلغ. رصيدك: ${balance}`);
  if (cooldown(`qamar ${chat} ${sender}`, 10_000)) return say('⏳ تسنى شوية قبل العجلة الجاية.');
  const number = wheelNumber(owner);
  const won = WINNING.includes(number);
  all[chat][sender] = balance + (won ? bet : -bet);
  const after = all[chat][sender];
  await savePoints(all);

  await sock.sendMessage(chat, { sticker: await spinSticker(), isAnimated: true });
  await pause();
  await sock.sendMessage(chat, { sticker: await stoppedSticker(number) });
  return say(`🎡 وقفات على: ${number}\n${tag(sender)} ${won ? `ربحتي ${bet} نقطة 🎉` : `خسرتي ${bet} نقطة 💥`}\n💰 رصيدك: ${after}`, [sender]);
}

export const NINJAS = ['Naruto Uzumaki', 'Sasuke Uchiha', 'Kakashi Hatake', 'Sakura Haruno', 'Itachi Uchiha', 'Gaara', 'Rock Lee', 'Hinata Hyuuga', 'Madara Uchiha', 'Jiraiya', 'Tsunade', 'Shikamaru Nara', 'Minato Namikaze'];
const MOVES = ['راسينغان 🌀', 'تشيدوري ⚡', 'كرة النار 🔥', 'استنساخ الظل 👥', 'الرمل القاتل 🏜️', 'اللوتس 🥋', 'شارينغان 👁️'];

const stickers = new Map();
// The character's picture from AniList, or the name on a sticker when it can't be had
async function ninjaSticker(name) {
  if (stickers.has(name)) return stickers.get(name);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'query($name:String){Character(search:$name){image{large}}}', variables: { name } }),
      signal: AbortSignal.timeout(10_000)
    });
    const url = (await res.json()).data.Character.image.large;
    const picture = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!picture.ok) throw new Error(`HTTP ${picture.status}`);
    const sticker = await imageSticker(Buffer.from(await picture.arrayBuffer()));
    stickers.set(name, sticker);
    return sticker;
  } catch (err) {
    console.log('Ninja picture error:', err.message);
    return textSticker(name);
  }
}

export async function handleQital({ sock, msg, chat, sender, content, say }) {
  if (cooldown(`qital ${chat} ${sender}`, 15_000)) return say('⏳ تسنى شوية قبل القتال الجاي.');
  const target = targetOf(content);
  const rival = target && target !== sender && !isSameAsBot(sock, target) ? target : null;
  const owner = isOwner(await senderIds(sock, msg));
  const rivalOwner = Boolean(rival) && isOwner(await senderIds(sock, { key: { remoteJid: chat, participant: rival } }));
  const wins = owner || (!rivalOwner && randomInt(100) < (rival ? 50 : WIN_PERCENT));

  const first = NINJAS[randomInt(NINJAS.length)];
  const others = NINJAS.filter(n => n !== first);
  const second = others[randomInt(others.length)];
  const other = rival ? tag(rival) : 'ميلا';
  const mentions = rival ? [sender, rival] : [sender];
  await say(`⚔️ ${tag(sender)} (${first})  ضد  ${other} (${second})`, mentions);
  await sock.sendMessage(chat, { sticker: await ninjaSticker(first) });
  await sock.sendMessage(chat, { sticker: await ninjaSticker(second) });
  await pause();
  const move = MOVES[randomInt(MOVES.length)];
  return say(wins
    ? `💥 ${first} ضرب بـ ${move}\n🏆 ربح ${tag(sender)}!`
    : `💥 ${second} ضرب بـ ${move}\n🏆 ربح ${other}!`, mentions);
}
