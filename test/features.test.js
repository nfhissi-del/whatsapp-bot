// .ايموجي, shared points, .المالك and chatting with the bot, against a fake socket: npm test
import { test, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.OWNER_NUMBER = '212600574886';
process.env.GEMINI_API_KEY = 'secret-key';
const prompts = [];
let replies = [];
globalThis.fetch = async (url, options) => {
  if (!String(url).includes('generativelanguage')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
  prompts.push(JSON.parse(options.body).input);
  const status = replies.shift() ?? 200;
  if (status === 'network') throw new Error('socket hang up');
  return { ok: status === 200, status, headers: { get: () => null }, json: async () => ({ steps: [{ type: 'model_output', content: [{ text: 'AI answer' }] }] }) };
};

const { handleCommand } = await import('../commands.js');
const { handlePermissions, rememberOwnerName } = await import('../permissions.js');
const { handleModeration } = await import('../moderation.js');
const { handleImpostor } = await import('../impostor.js');
const { idle } = await import('../chat.js');
const { EMOJI_MS, PUZZLES, bare } = await import('../emoji.js');
const { getPoints, addPoints } = await import('../points.js');
const { RETRY_DELAYS, geminiReply } = await import('../gemini.js');
RETRY_DELAYS.splice(0, RETRY_DELAYS.length, 0, 0, 0);

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'feat-')));
  await mkdir('session');
});

const GROUP = 'any@g.us';
const sent = [];
let photo = 'https://example.test/me.jpg';
const sock = {
  user: { id: '212700000000:3@s.whatsapp.net', lid: '99@lid' },
  profilePictureUrl: async () => { if (!photo) throw new Error('item-not-found'); return photo; },
  sendMessage: async (chat, message) => { sent.push({ chat, ...message }); }
};

async function send(text, { from = '1@lid', chat = GROUP, name = 'Ali', context } = {}) {
  sent.length = 0;
  const msg = {
    key: { remoteJid: chat, participant: chat.endsWith('@g.us') ? from : undefined },
    pushName: name,
    message: context ? { extendedTextMessage: { text, contextInfo: context } } : { conversation: text }
  };
  await rememberOwnerName(sock, msg);
  if (!await handlePermissions(sock, msg) && !await handleModeration(sock, msg)) {
    await handleImpostor(sock, msg);
    await handleCommand(sock, msg);
  }
  await idle();
  return sent.map(m => m.text || m.caption || '').join('\n');
}

const answerIn = text => PUZZLES.find(p => text.split('\n').includes(p[0]))[1];

test('every listed answer is accepted, however it is spelled', () => {
  assert.equal(bare('البيتزا!'), bare('بيتزا'));
  assert.equal(bare('PIZZA'), 'pizza');
  assert.equal(new Set(PUZZLES.map(p => p[0])).size, PUZZLES.length);
});

test('the first right emoji answer wins 100 once', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const answer = answerIn(await send('.ايموجي'));
  assert.match(await send('.ايموجي'), /خدامة دابا/);
  assert.equal(await send('ما عرفتش'), '');
  assert.match(await send(answer), /\+100 نقطة، رصيدك: 1100/);
  assert.equal(await send(answer, { from: '2@lid' }), '');
  assert.equal(await getPoints(GROUP, '1@lid'), 1100);
  assert.match(await send('.نقاطي'), /1100/);
  assert.match(await send('.المتصدرين'), /👑 1\. @1 — 1100/);
  mock.timers.reset();
});

test('the answer is told after 10 seconds', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const answer = answerIn(await send('.إيموجي'));
  mock.timers.tick(EMOJI_MS);
  assert.match(sent.at(-1).text, new RegExp(`سالا الوقت! الجواب الصحيح: ${answer}`));
  assert.equal(await send(answer, { chat: GROUP }), '');
  mock.timers.reset();
});

test('the host of a prediction cannot pay himself', async () => {
  await send('.توقع شكون؟ | أ | ب', { from: '5@lid' });
  await send('.اختار 1', { from: '5@lid' });
  await send('.اختار 1', { from: '6@lid' });
  await send('.توقعسالي 1', { from: '5@lid' });
  assert.equal(await getPoints(GROUP, '5@lid'), 1000);
  assert.equal(await getPoints(GROUP, '6@lid'), 1010);
  await addPoints(GROUP, '6@lid', 5000);
  assert.match(await send('.ترتيب'), /👑 1\. @6 — 6010/);
});

test('.المالك sends the photo and name, or just the text', async () => {
  assert.match(await send('.المالك'), /السمية: ما معروفاش\nالنمرة: 212600574886/);
  assert.ok(sent[0].image);
  await send('سلام', { chat: '212600574886@s.whatsapp.net', name: 'Nabil' });
  photo = null;
  assert.equal(await send('.المالك'), '👑 مالك البوت\nالسمية: Nabil\nالنمرة: 212600574886');
  assert.ok(!sent[0].image);
});

test('in a group the bot answers only a mention or a reply to it', async () => {
  prompts.length = 0;
  assert.equal(await send('مشينا للبحر البارح'), '');
  assert.equal(prompts.length, 0);
  assert.equal(await send('@99 فين مشينا؟', { context: { mentionedJid: ['99@lid'] } }), 'AI answer');
  assert.match(prompts[0], /مشينا للبحر[\s\S]*فين مشينا/);
  assert.equal(await send('وعلاش؟', { context: { participant: '212700000000@s.whatsapp.net' } }), 'AI answer');
  assert.equal(await send('.حاجة', { context: { mentionedJid: ['99@lid'] } }), '');
  assert.equal(await send('ping', { chat: '3@lid' }), 'Pong! 🏓 البوت خدام.');
  assert.equal(await send('salam', { chat: '3@lid' }), 'AI answer');
});

test('Gemini failures are retried, then explained without details', async () => {
  replies = ['network', 503];
  assert.equal(await geminiReply('x', 'y'), 'AI answer');
  replies = [500, 500, 500, 500];
  assert.match(await geminiReply('x', 'y'), /^ما قدرتش نجاوب/);
  replies = [429, 429, 429, 429];
  assert.match(await geminiReply('x', 'y'), /ضغط/);
  prompts.length = 0;
  replies = [403];
  assert.doesNotMatch(await geminiReply('x', 'y'), /403|secret/);
  assert.equal(prompts.length, 1);
});

test('.صوت without a mention gets one answer, the voice one', async () => {
  assert.match(await send('.صوت'), /^كتب سؤالك/);
  assert.equal(sent.length, 1);
});

test('group-only commands say so in private', async () => {
  for (const command of ['.kick', '.groupinfo', '.انضم', '.لعبة محتال']) {
    assert.match(await send(command, { chat: '3@lid' }), /خاص(ة)? بالمجموعات/, command);
  }
});
