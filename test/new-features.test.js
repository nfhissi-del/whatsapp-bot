// The newer group commands, against a fake socket: npm test
import { test, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import { mkdtemp, mkdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';

process.env.OWNER_NUMBER = '212600574886';
delete process.env.GEMINI_API_KEY;
globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });

const { handleCommand } = await import('../commands.js');
const { handleImpostor } = await import('../impostor.js');
const { guardMessage, clearSpam } = await import('../protection.js');
const { textSticker, imageSticker, handleSticker, animated } = await import('../stickers.js');
const { drawCard } = await import('../card.js');
const { getPoints } = await import('../points.js');
const { resetCooldowns } = await import('../util.js');
const { clearRequests, REQUEST_MS } = await import('../requests.js');
const { luckOf, matchOf } = await import('../fun.js');
const { DAILY_MS } = await import('../money.js');

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'new-')));
  await mkdir('session');
});
beforeEach(() => { resetCooldowns(); clearRequests(); clearSpam(); });

const GROUP = 'new@g.us';
const sent = [];
const removed = [];
const participants = [
  { id: '1@lid' }, { id: '2@lid' }, { id: '3@lid' }, { id: '4@lid' },
  { id: '5@lid', admin: 'admin' }, { id: '99@lid', admin: 'admin' }
];
const sock = {
  user: { id: '212700000000:3@s.whatsapp.net', lid: '99@lid' },
  profilePictureUrl: async () => { throw new Error('item-not-found'); },
  groupMetadata: async () => ({ participants }),
  groupParticipantsUpdate: async (group, ids) => { removed.push(...ids); return [{ status: '200' }]; },
  sendMessage: async (chat, message) => { sent.push({ chat, ...message }); }
};

const message = (text, from, mention) => ({
  key: { remoteJid: GROUP, participant: from, id: 'x' },
  pushName: 'Ali',
  message: mention ? { extendedTextMessage: { text, contextInfo: { mentionedJid: [mention] } } } : { conversation: text }
});
const output = () => sent.map(m => m.text || m.caption || '').join('\n');

async function send(text, from = '1@lid', mention) {
  resetCooldowns();
  sent.length = 0;
  const msg = message(text, from, mention);
  await handleImpostor(sock, msg);
  await handleCommand(sock, msg);
  return output();
}

test('daily gift once a day, with a bonus on consecutive days', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  assert.match(await send('.يومي'), /ربحتي \d+ نقطة/);
  assert.match(await send('.يومي'), /باقي ليك 24 ساعة و 0 دقيقة/);
  mock.timers.tick(DAILY_MS);
  assert.match(await send('.يومي'), /مكافأة 2 أيام متتالية: \+25/);
  mock.timers.tick(3 * DAILY_MS);
  assert.match(await send('.يومي'), /اليوم 1 فالسلسلة/);
  mock.timers.reset();
});

test('the bank keeps points, refusing bad amounts', async () => {
  const start = await getPoints(GROUP, '2@lid');
  assert.match(await send('.حط 100', '2@lid'), /حطيتي 100/);
  for (const bad of ['.حط 0', '.حط -5', '.سحب abc']) assert.match(await send(bad, '2@lid'), /مبلغ صحيح/);
  assert.match(await send('.سحب 101', '2@lid'), /ما عندكش/);
  assert.match(await send('.حط الكل', '2@lid'), new RegExp(`البنك: ${start}`));
  assert.match(await send('.سرقة', '1@lid', '2@lid'), /ما عندو ما يتسرق/);
  assert.match(await send('.سحب الكل', '2@lid'), new RegExp(`الجيب: ${start}`));
});

test('gifts, loans and repayment move exactly what was asked', async () => {
  const [a, b] = [await getPoints(GROUP, '3@lid'), await getPoints(GROUP, '4@lid')];
  await send('.هدية @4 100', '3@lid', '4@lid');
  assert.deepEqual([await getPoints(GROUP, '3@lid'), await getPoints(GROUP, '4@lid')], [a - 100, b + 100]);
  assert.match(await send('.هدية @3 100', '3@lid', '3@lid'), /راسك/);
  assert.match(await send('.هدية @99 100', '3@lid', '99@lid'), /البوت/);
  assert.match(await send('.سلف @4 200', '3@lid', '4@lid'), /طالب منك سلف 200/);
  assert.match(await send('.قبول', '3@lid'), /ما عندك حتى طلب/);
  assert.match(await send('.قبول', '4@lid'), /تسجل الدين/);
  assert.match(await send('.ديوني', '3@lid'), /@4: 200/);
  assert.match(await send('.رجع @4 50', '3@lid', '4@lid'), /باقي 150/);
  assert.match(await send('.رجع @4 الكل', '3@lid', '4@lid'), /تسالا الدين/);
  assert.equal(await getPoints(GROUP, '3@lid'), a - 100);
});

test('marriage: propose, one request at a time, accept, list, divorce', async () => {
  assert.match(await send('.زواج @1', '1@lid', '1@lid'), /راسك/);
  assert.match(await send('.زواج @99', '1@lid', '99@lid'), /البوت/);
  assert.match(await send('.زواج @2', '1@lid', '2@lid'), /طالب يدك/);
  assert.match(await send('.سلف @2 10', '3@lid', '2@lid'), /كيتسنى الجواب/);
  assert.match(await send('.قبول', '2@lid'), /تزوجو/);
  assert.match(await send('.زواجي'), /@2.*\n.*\(0 يوم\)/);
  assert.match(await send('.المزوجين', '3@lid'), /@1 ❤️ @2/);
  assert.match(await send('.زواج @1', '3@lid', '1@lid'), /مزوج من قبل/);
  assert.match(await send('.طلاق', '2@lid'), /@2 طلق @1/);
  assert.match(await send('.زواجي'), /عازب/);
});

test('an unanswered request expires after 5 minutes; a refusal is gentle', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  await send('.زواج @4', '3@lid', '4@lid');
  sent.length = 0;
  mock.timers.tick(REQUEST_MS);
  assert.match(output(), /سالا الوقت/);
  assert.match(await send('.قبول', '4@lid'), /ما عندك حتى طلب/);
  await send('.زواج @4', '3@lid', '4@lid');
  assert.match(await send('.رفض', '4@lid'), /ما كتابش/);
  mock.timers.reset();
});

test('protection removes links, warns, and removes at the third warning', async () => {
  const guard = async (text, from) => { sent.length = 0; return guardMessage(sock, message(text, from)); };
  assert.equal(await guard('https://spam.example.com', '1@lid'), false);
  assert.match(await send('.حمايةالمجموعة تشغيل', '1@lid'), /غير للأدمين/);
  assert.match(await send('.حماية المجموعة تشغيل', '5@lid'), /تشعلات الحماية/);
  assert.equal(await guard('https://spam.example.com', '5@lid'), false);
  assert.equal(await guard('.حمل https://vm.tiktok.com/abc', '4@lid'), false);
  assert.equal(await guard('شوف https://spam.example.com', '4@lid'), true);
  assert.match(output(), /الإنذار 1\/3/);
  assert.match(await send('.تحذير @4', '5@lid', '4@lid'), /2\/3/);
  assert.match(await send('.تحذيراتي', '4@lid'), /2 من 3/);
  for (let i = 0; i < 4; i++) assert.equal(await guard('سبام', '3@lid'), false);
  assert.equal(await guard('سبام', '3@lid'), true);
  assert.deepEqual(removed, []);
  assert.equal(await guard('www.bad.com', '4@lid'), true);
  assert.deepEqual(removed, ['4@lid']);
  assert.match(await send('.تحذير @5', '5@lid', '5@lid'), /ما يمكنش/);
  assert.match(await send('.حمايةالمجموعة إيقاف', '5@lid'), /توقفات/);
});

test('luck is fixed for the day and matching is symmetric', async () => {
  assert.equal(await send('.حظي'), await send('.حظي'));
  assert.ok(luckOf(GROUP, '1@lid').percent <= 100);
  assert.equal(matchOf(GROUP, '1@lid', '2@lid'), matchOf(GROUP, '2@lid', '1@lid'));
  assert.match(await send('.شخصيتي'), /للضحك/);
  assert.match(await send('.حظنا @2', '1@lid', '2@lid'), /التوافق/);
});

test('.صوت asks the assistant, but a mention stays a game vote', async () => {
  assert.match(await send('.صوت @2', '1@lid', '2@lid'), /ما كايناش لعبة/);
  assert.match(await send('.صوت تشغيل'), /بالصوت/);
  assert.match(await send('.صوت إيقاف'), /بالكتابة/);
});

test('the menu keeps every category', async () => {
  const menu = await send('.menu');
  for (const word of ['أدوات', 'نقاط', 'زواج', 'مجموعة', 'معلومات', 'ترفيه', '.سبين', '.quiz', '.sticker', '.ملصق', '.سلف', '.طقس']) assert.ok(menu.includes(word), word);
});

test('stickers from text and from a photo', async () => {
  for (const sticker of [await textSticker('صباح الخير'), await imageSticker(await sharp({ create: { width: 300, height: 200, channels: 3, background: 'red' } }).jpeg().toBuffer())]) {
    const { format, width, height } = await sharp(sticker).metadata();
    assert.deepEqual([format, width, height], ['webp', 512, 512]);
  }
  sent.length = 0;
  await handleSticker({ sock, chat: GROUP, sender: '1@lid', command: '.ملصق', args: '', content: { conversation: '.ملصق' }, say: async text => sent.push({ text }) });
  assert.match(output(), /رد على تصويرة وكتب .ملصق/);

});

test('the card is a picture, with or without a profile photo', async () => {
  const card = await drawCard({ photo: null, name: 'Nabil', level: 2, xp: 150, points: 1000, bank: 50, rank: 1, of: 4, spouse: { name: 'Sara', since: '29/12/2026' } });
  assert.equal((await sharp(card).metadata()).width, 900);
  sent.length = 0;
  await send('.بطاقتي');
  assert.ok(sent.some(m => m.image));
});

test('a short video becomes an animated sticker within the size limit', async () => {
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15', '-pix_fmt', 'yuv420p', 'clip.mp4']);
  const sticker = await animated(await readFile('clip.mp4'));
  const { format, pages } = await sharp(sticker, { animated: true }).metadata();
  assert.equal(format, 'webp');
  assert.ok(pages > 1 && sticker.length <= 1000 * 1024);
});
