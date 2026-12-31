// Mila's rules: the owner's dotless commands and luck, against a fake socket: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';

process.env.OWNER_NUMBER = '212600574886';
globalThis.fetch = async () => { throw new Error('offline'); };

const { commandRule, persona } = await import('../mila.js');
const { handleCommand } = await import('../commands.js');
const { PACE, WINNING, wheelNumber, spinSticker, stoppedSticker } = await import('../games.js');
const { getPoints } = await import('../points.js');
const { resetCooldowns } = await import('../util.js');
const { rank } = await import('../song.js');
const { sahih } = await import('../islam.js');
PACE.ms = 0;

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'mila-')));
  await mkdir('session');
});

const OWNER = '212600574886@s.whatsapp.net';
const GROUP = 'mila@g.us';
const sent = [];
const sock = { user: { id: '212700000000:3@s.whatsapp.net', lid: '99@lid' }, sendMessage: async (chat, m) => { sent.push(m); } };
const message = (text, from) => ({ key: { remoteJid: GROUP, participant: from }, message: { conversation: text } });

async function send(text, from) {
  resetCooldowns();
  sent.length = 0;
  const msg = message(text, from);
  if (await commandRule(sock, msg)) await handleCommand(sock, msg);
  return sent.map(m => m.text || '').join('\n');
}

test('only the owner may leave out the dot', async () => {
  for (const text of ['قمر 10k', 'قتال', 'قرآن', 'حديث', 'أغنية', 'ping']) {
    assert.equal(await commandRule(sock, message(text, '1@lid')), false, text);
    const msg = message(text, OWNER);
    assert.equal(await commandRule(sock, msg), true);
    assert.equal(msg.message.conversation, `.${text}`);
  }
  // Ordinary talk and dotted commands pass untouched
  for (const text of ['.قتال', 'سلام ميلا', 'صورة ديالك زوينة', '2']) assert.equal(await commandRule(sock, message(text, '1@lid')), true, text);
  assert.match(await send('ping', OWNER), /Pong/);
  assert.match(await send('.ping', '1@lid'), /Pong/);
});

test('the owner always wins and members win 3 times in 10', async () => {
  let wins = 0;
  for (let i = 0; i < 4000; i++) {
    assert.ok(WINNING.includes(wheelNumber(true)));
    if (WINNING.includes(wheelNumber(false))) wins++;
  }
  assert.ok(wins > 1050 && wins < 1350, String(wins));
  assert.match(await send('قمر 10k', OWNER), /ربحتي 10000/);
  assert.equal(await getPoints(GROUP, OWNER), 11000);
  assert.match(await send('.قمر 10k', '1@lid'), /ما عندكش/);
  assert.match(await send('.قمر 100', '1@lid'), /وقفات على: \d+/);
  assert.ok([900, 1100].includes(await getPoints(GROUP, '1@lid')));
  assert.match(await send('حظي', OWNER), /100%/);
  assert.match(await send('قتال', OWNER), /ربح @212600574886!/);
  assert.equal(sent.filter(m => m.sticker).length, 2);
});

test('the wheel is drawn, spinning and stopped', async () => {
  const spin = await sharp(await spinSticker(), { animated: true }).metadata();
  assert.ok(spin.pages > 1);
  assert.equal((await sharp(await stoppedSticker(9)).metadata()).width, 512);
});

test('the persona gives romance to the owner only', () => {
  assert.match(persona(true), /رومانسي خفيف/);
  assert.match(persona(false), /أنا كنبغي غير الأدمين ديالي/);
});

test('a song must be whole, the right one and not a remix', () => {
  const song = { artistName: 'Saad Lamjarred', trackName: 'Lm3allem', trackTimeMillis: 238000 };
  const track = (title, duration) => ({ title, duration, uploader: 'x' });
  const found = rank([track('Saad Lamjarred - Lm3allem', 30), track('Saad Lamjarred Lm3allem Remix', 240), track('Saad Lamjarred - Ghaltana', 237), track('Saad Lamjarred - LM3ALLEM', 238)], 'saad lamjarred lm3allem', song);
  assert.deepEqual(found.map(t => t.title), ['Saad Lamjarred - LM3ALLEM']);
});

test('only Bukhari and Muslim hadiths are kept', () => {
  assert.ok(sahih('... [رَوَاهُ مُسْلِمٌ]'));
  assert.ok(sahih('... . رَوَاهُ الْبُخَارِيُّ [رقم:13]، وَمُسْلِمٌ'));
  assert.ok(!sahih('... حَدِيثٌ حَسَنٌ، رَوَاهُ التِّرْمِذِيُّ'));
});
