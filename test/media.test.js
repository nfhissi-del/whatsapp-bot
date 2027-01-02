// Welcome, goodbye, .اغنية and .صورة against a fake socket and fake web: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.OWNER_NUMBER = '212600574886';
process.env.PIXABAY_API_KEY = 'secret-key';
process.env.GEMINI_API_KEY = 'x';
process.env.YTDLP_PATH = '/no/yt-dlp';
process.env.APIFY_TOKEN = 'apify-secret';
let web = 'ok';
const asked = [];
let apify;
globalThis.fetch = async (url, options) => {
  asked.push(String(url));
  if (web === 'down') throw new Error('fetch failed');
  if (String(url).includes('api.apify.com')) {
    apify = options;
    const pins = web === 'empty' ? [] : [{ _type: 'info' }, { pin_id: '1', image_url: 'https://pin.test/1.jpg' }];
    return { ok: true, json: async () => pins };
  }
  if (String(url).includes('generativelanguage')) {
    return { ok: true, json: async () => ({ steps: [{ type: 'model_output', content: [{ text: 'sports car' }] }] }) };
  }
  const results = web === 'empty' ? [] : [{ trackName: 'Song', artistName: 'Artist', trackViewUrl: 'https://music.test/1', artworkUrl100: 'https://art.test/100x100.jpg', previewUrl: 'https://audio.test/a.m4a' }];
  const hits = web === 'empty' ? [] : [1, 2, 3, 4].map(n => ({ webformatURL: `https://img.test/${n}.jpg` }));
  return { ok: true, headers: new Headers(), json: async () => ({ results, hits }), arrayBuffer: async () => new ArrayBuffer(4) };
};

const { BATCH, handleParticipants } = await import('../group-events.js');
const { handleCommand } = await import('../commands.js');
BATCH.ms = 20;

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'media-')));
  await mkdir('session');
});

const GROUP = 'g@g.us';
const sent = [];
let photo = null;
const sock = {
  user: { id: '212700000000:3@s.whatsapp.net', lid: '99@lid' },
  groupMetadata: async () => ({ subject: 'الدرب', participants: [{ id: '1@lid', admin: 'admin' }, { id: '2@lid' }, { id: '3@lid' }] }),
  profilePictureUrl: async () => { if (!photo) throw new Error('not-authorized'); return photo; },
  sendMessage: async (chat, message) => { sent.push(message); }
};

const wait = () => new Promise(resolve => setTimeout(resolve, 300));
async function event(action, ids, author = 'admin@lid', group = GROUP) {
  sent.length = 0;
  handleParticipants(sock, { id: group, action, author, participants: ids.map(id => ({ id })) });
  await wait();
  return sent.map(m => m.text || m.caption || '').join('\n');
}
async function send(text, from = '1@lid', chat = GROUP) {
  sent.length = 0;
  asked.length = 0;
  await handleCommand(sock, { key: { remoteJid: chat, participant: chat.endsWith('@g.us') ? from : undefined }, message: { conversation: text } });
  return sent.map(m => m.text || m.caption || '').join('\n');
}

test('a newcomer is tagged and counted, with or without a photo', async () => {
  assert.match(await event('add', ['5@lid']), /@5[\s\S]*الدرب[\s\S]*رقم: 3/);
  assert.ok(sent[0].text && !sent[0].image);
  photo = 'https://pic.test/1';
  await event('remove', ['5@lid'], '5@lid');
  assert.ok(sent[0].image);
  photo = null;
});

test('many joins at once get one message', async () => {
  await event('add', ['5@lid', '6@lid', '7@lid']);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /@5 @6 @7/);
});

test('leaving and being removed read differently, the bot itself gets neither', async () => {
  assert.match(await event('remove', ['5@lid'], '5@lid'), /@5 خرج من المجموعة/);
  assert.match(await event('remove', ['5@lid']), /🚪 @5 تحيد/);
  // .kick and .ban remove through the bot, which makes it the author
  assert.match(await event('remove', ['5@lid'], '99@lid'), /🚪 @5 تحيد/);
  assert.equal(await event('remove', ['99@lid']), '');
});

test('a group the bot has never seen gets both messages with no command', async () => {
  photo = 'https://pic.test/1';
  assert.match(await event('add', ['5@lid'], 'a@lid', 'new@g.us'), /@5[\s\S]*الدرب[\s\S]*رقم: 3/);
  assert.ok(sent[0].image);
  assert.deepEqual(sent[0].mentions, ['5@lid']);
  assert.match(await event('remove', ['5@lid'], '5@lid', 'new@g.us'), /@5 خرج/);
  assert.ok(sent[0].image);
  assert.deepEqual(sent[0].mentions, ['5@lid']);
  photo = null;
});

test('admins switch each message off per group', async () => {
  assert.match(await send('.ترحيب إيقاف', '2@lid'), /غير للأدمين/);
  assert.match(await send('.ترحيب إيقاف'), /توقف/);
  assert.equal(await event('add', ['5@lid']), '');
  assert.match(await event('add', ['5@lid'], 'a@lid', 'other@g.us'), /مرحبا/);
  assert.match(await event('remove', ['5@lid']), /تحيد/);
  await send('.وداع ايقاف');
  assert.equal(await event('remove', ['5@lid']), '');
  await send('.ترحيب تشغيل');
  assert.match(await event('add', ['5@lid']), /مرحبا/);
});

test('.اغنية sends details, cover and clip, and explains failures', async () => {
  // With no downloader here, there is no full copy: it says so and sends no 30 second clip
  assert.match(await send('.أغنية سعد لمجرد'), /Song[\s\S]*Artist[\s\S]*كاملة[\s\S]*music\.test/);
  assert.ok(!sent.some(m => m.audio));
  web = 'empty';
  assert.match(await send('.اغنية xyz'), /ما لقيت والو/);
  web = 'down';
  assert.match(await send('.اغنية xyz'), /ما قدرتش/);
  web = 'ok';
});

test('.صورة sends one Pinterest image, with a cooldown per person', async () => {
  assert.equal(await send('.صورة رونالدو ريال مدريد'), 'رونالدو ريال مدريد');
  assert.equal(sent.filter(m => m.image).length, 1);
  assert.deepEqual(JSON.parse(apify.body), { searchQueries: ['رونالدو ريال مدريد'], maxItems: 5 });
  assert.equal(apify.headers.Authorization, 'Bearer apify-secret');
  assert.equal(asked[1], 'https://pin.test/1.jpg');
  assert.match(await send('.صورة قطة'), /تسنى \d+ ثانية/);
  assert.equal(asked.length, 0);
  assert.match(await send('.صورة', '2@lid'), /كتب شنو بغيتي/);
  web = 'empty';
  assert.match(await send('.صورة qqq', '2@lid'), /ما لقيت حتى صورة/);
  web = 'down';
  const reply = await send('.صورة www', '3@lid');
  assert.match(reply, /وقع مشكل/);
  assert.doesNotMatch(reply, /secret/);
  web = 'ok';
});

test('.صور sends three safe images, and explains failures', async () => {
  assert.match(await send('.صور سيارة رياضية'), /قلبت على: سيارة رياضية/);
  assert.equal(sent.filter(m => m.image).length, 3);
  assert.match(asked[1], /safesearch=true/);
  assert.match(asked[1], /q=sports\+car/);
  assert.match(await send('.صور porn'), /ما مسموحش/);
  assert.equal(asked.length, 0);
  web = 'empty';
  assert.match(await send('.صور qqq'), /ما لقيت حتى صورة/);
  web = 'down';
  const reply = await send('.صور www');
  assert.match(reply, /ما قدرتش/);
  assert.doesNotMatch(reply, /secret/);
  web = 'ok';
});
