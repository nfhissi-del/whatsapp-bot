// Owner, bot admins, .botlock and .aiopen, against a fake socket: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.OWNER_NUMBER = '212600574886';
process.env.GEMINI_API_KEY = 'x';
globalThis.fetch = async () => ({
  ok: true,
  json: async () => ({ steps: [{ type: 'model_output', content: [{ text: 'AI answer' }] }] })
});

const { handlePermissions } = await import('../permissions.js');
const { handleModeration } = await import('../moderation.js');
const { handleCommand } = await import('../commands.js');

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'perm-')));
  await mkdir('session');
});

const GROUP = 'g@g.us';
const OWNER = '212600574886@s.whatsapp.net';
const MEMBER = '212611111111@s.whatsapp.net';
const sent = [];
const calls = [];
const lids = { '1@lid': '212600574886:0@s.whatsapp.net', '2@lid': MEMBER };
const sock = {
  user: { id: '212700000000:3@s.whatsapp.net', lid: '99@lid' },
  signalRepository: { lidMapping: {
    getPNForLID: async lid => lids[lid] || null,
    getLIDForPN: async pn => Object.keys(lids).find(lid => lids[lid].replace(':0', '') === pn) || null
  } },
  groupMetadata: async () => ({
    subject: 'مجموعة نبيل',
    participants: [
      { id: '99@lid', admin: 'admin' },
      { id: '1@lid', admin: null },
      { id: '2@lid', admin: null },
      { id: '3@lid', admin: 'superadmin' },
      { id: '4@lid', admin: null }
    ]
  }),
  groupParticipantsUpdate: async (...args) => { calls.push(args); return [{ status: '200' }]; },
  groupSettingUpdate: async (...args) => { calls.push(args); },
  sendMessage: async (to, message) => { sent.push(message); }
};

// Goes through the handlers in the order index.js uses
async function send(from, text, { mention, chat = GROUP, fromMe = false, key = {} } = {}) {
  sent.length = 0;
  calls.length = 0;
  const message = mention
    ? { extendedTextMessage: { text, contextInfo: { mentionedJid: [mention] } } }
    : { conversation: text };
  const msg = { key: { remoteJid: chat, participant: chat === GROUP ? from : undefined, fromMe, ...key }, message };
  if (!await handlePermissions(sock, msg) && !await handleModeration(sock, msg)) {
    await handleCommand(sock, msg);
  }
  return sent.map(m => m.text || '').join('\n');
}

const OWNER_ONLY = ['.addadmin', '.removeadmin', '.admins', '.botlock', '.botunlock', '.aiopen', '.aiclose'];

test('only OWNER_NUMBER can use owner commands', async () => {
  // a member, a group superadmin, and the bot's own number
  for (const [from, options] of [['2@lid', {}], ['3@lid', {}], ['99@lid', { fromMe: true }]]) {
    for (const command of OWNER_ONLY) {
      assert.match(await send(from, command, { mention: '2@lid', ...options }), /غير لمالك البوت/, command);
    }
  }
  assert.match(await send('1@lid', '.admins'), /ما كاين حتى أدمن/);
  assert.match(await send('2@lid', '.owner'), /@212600574886/);
  // the bot writing to the owner's private chat is not the owner
  assert.match(await send(null, '.botlock', { chat: OWNER, fromMe: true }), /غير لمالك البوت/);
  // the owner writing privately, by phone id or by hidden id with its phone id alongside
  assert.match(await send(null, '.admins', { chat: OWNER }), /ما كاين/);
  assert.match(await send(null, '.admins', { chat: '77@lid', key: { remoteJidAlt: OWNER } }), /ما كاين/);
});

test('a group admin gets no rights until the owner adds him', async () => {
  assert.match(await send('3@lid', '.mute'), /غير للمالك وأدمن البوت/);
  assert.deepEqual(calls, []);
  await send('1@lid', '.addadmin', { mention: '3@lid' });
  await send('3@lid', '.mute');
  assert.equal(calls.length, 1);
  await send('1@lid', '.removeadmin', { mention: '3@lid' });
  await send('3@lid', '.mute');
  assert.deepEqual(calls, []);
});

test('an admin added by number is recognised by the hidden id, and saved to disk', async () => {
  assert.match(await send(null, '.addadmin 0611111111', { chat: OWNER }), /ولا أدمن/);
  const saved = JSON.parse(await readFile('session/bot-settings.json', 'utf8'));
  assert.deepEqual(saved.admins, [[MEMBER, '2@lid']]);
  await send('2@lid', '.kick', { mention: '4@lid' });
  assert.equal(calls.length, 1);
  assert.match(await send('1@lid', '.admins'), /@212611111111/);
  // a bot admin still can't manage admins, or touch the owner
  assert.match(await send('2@lid', '.addadmin', { mention: '4@lid' }), /غير لمالك البوت/);
  await send('2@lid', '.kick', { mention: '1@lid' });
  assert.deepEqual(calls, []);

  // a restart reads the same list
  const fresh = await import('../permissions.js?restart');
  assert.ok(await fresh.isBotAdmin(['2@lid']));
});

test('.botlock leaves admin commands to the owner alone', async () => {
  await send('1@lid', '.botlock');
  for (const command of ['.kick', '.ban', '.warn', '.unwarn', '.warnings', '.mute', '.unmute', '.delete']) {
    assert.match(await send('2@lid', command, { mention: '4@lid' }), /مقفولة/, command);
    assert.deepEqual(calls, []);
  }
  await send('1@lid', '.mute');
  assert.equal(calls.length, 1);
  await send('1@lid', '.botunlock');
  await send('2@lid', '.mute');
  assert.equal(calls.length, 1);
});

test('.ai is the owner\'s until .aiopen', async () => {
  assert.equal(await send('2@lid', '.ai سلام'), '');
  assert.equal(await send('99@lid', '.ai سلام', { fromMe: true }), '');
  assert.equal(await send('1@lid', '.ai سلام'), 'AI answer');
  await send('1@lid', '.aiopen');
  assert.equal(await send('4@lid', '.ai سلام'), 'AI answer');
  await send('1@lid', '.aiclose');
  assert.equal(await send('4@lid', '.ai سلام'), '');
});

test('without OWNER_NUMBER nobody is the owner', async () => {
  delete process.env.OWNER_NUMBER;
  assert.match(await send('1@lid', '.botlock'), /غير لمالك البوت/);
  process.env.OWNER_NUMBER = '212600574886';
});
