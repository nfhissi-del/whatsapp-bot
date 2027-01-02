// Runs moderation against a fake socket: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { handleModeration } from '../moderation.js';
import { isInsult } from '../profanity.js';

// Warnings are written under ./session, so work in an empty folder
// Member 4 is the owner, member 5 a bot admin, member 1 only a group admin
process.env.OWNER_NUMBER = '212600574886';
before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'bot-')));
  await mkdir('session');
  await writeFile('session/bot-settings.json', JSON.stringify({ admins: [['5@lid']] }));
});

const GROUP = 'g@g.us';
const BOT = '212600000000@s.whatsapp.net';

function fake({ botAdmin = true, subject = 'مجموعة نبيل' } = {}) {
  const sent = [];
  const calls = [];
  const sock = {
    user: { id: '212600000000:3@s.whatsapp.net', lid: '99@lid' },
    groupMetadata: async () => ({
      subject,
      participants: [
        { id: '99@lid', phoneNumber: BOT, admin: botAdmin ? 'admin' : null },
        { id: '1@lid', admin: 'superadmin' },
        { id: '2@lid', admin: null },
        { id: '3@lid', admin: null },
        { id: '4@lid', phoneNumber: '212600574886@s.whatsapp.net', admin: null },
        { id: '5@lid', admin: null }
      ]
    }),
    groupParticipantsUpdate: async (...args) => { calls.push(args); return [{ status: '200' }]; },
    groupSettingUpdate: async (...args) => { calls.push(args); },
    sendMessage: async (to, message) => { sent.push(message); }
  };
  const send = async (from, text, context, fromMe = false) => {
    sent.length = 0;
    calls.length = 0;
    const message = context
      ? { extendedTextMessage: { text, contextInfo: context } }
      : { conversation: text };
    const handled = await handleModeration(sock, { key: { remoteJid: GROUP, participant: from, fromMe }, message });
    return { handled, text: sent.map(m => m.text || '').join('\n'), sent: [...sent], calls: [...calls] };
  };
  return send;
}

const at = jid => ({ mentionedJid: [jid] });

test('clear insults are found, ordinary talk is not', () => {
  for (const text of ['يا حمار', 'ولد القحبة', 'وَلْد القحـــبه', 'you BITCH!', 'fuuuck you', 'enculé', 'a ya 9a7ba']) {
    assert.ok(isInsult(text), text);
  }
  for (const text of ['شريت حمار', 'الكلب ديالي مريض', 'ما متافقش معاك', 'رأيك غالط', 'الزبدة', 'الحيوان', 'class assignment', 'نكملو من بعد']) {
    assert.ok(!isInsult(text), text);
  }
});

test('insults warn a member and the third one asks the admins, without kicking', async () => {
  const send = fake();
  assert.match((await send('2@lid', 'يا حمار')).text, /عدد الإنذارات: 1/);
  assert.doesNotMatch((await send('2@lid', 'يا حمار')).text, /كنقترح/);
  const third = await send('2@lid', 'يا حمار');
  assert.match(third.text, /كنقترح الطرد/);
  assert.ok(third.sent[0].mentions.includes('4@lid') && third.sent[0].mentions.includes('5@lid'));
  assert.ok(!third.sent[0].mentions.includes('1@lid'));
  assert.deepEqual(third.calls, []);
  assert.match((await send('5@lid', '.warnings', at('2@lid'))).text, /عندو 3/);
  await send('5@lid', '.unwarn', at('2@lid'));
  assert.match((await send('5@lid', '.warnings')).text, /ما كاين/);
});

test('admins and the owner are not warned, in any group', async () => {
  assert.equal((await fake()('1@lid', 'يا حمار')).text, '');
  assert.equal((await fake()('99@lid', 'يا حمار', null, true)).text, '');
  assert.match((await fake({ subject: 'أصحاب' })('2@lid', 'يا حمار')).text, /عدد الإنذارات/);
});

test('members and group admins cannot use admin commands', async () => {
  const send = fake();
  assert.match((await send('1@lid', '.kick', at('3@lid'))).text, /غير للمالك وأدمن البوت/);
  assert.deepEqual((await send('1@lid', '.mute')).calls, []);
  for (const command of ['.kick', '.ban', '.warn', '.unwarn', '.warnings', '.mute', '.unmute', '.delete']) {
    const result = await send('2@lid', command, at('3@lid'));
    assert.match(result.text, /غير للمالك وأدمن البوت/, command);
    assert.deepEqual(result.calls, []);
  }
});

test('kick and ban remove a member but never an admin or the owner', async () => {
  const send = fake();
  for (const command of ['.kick', '.ban']) {
    const result = await send('5@lid', command, { participant: '3@lid', stanzaId: 'x' });
    assert.deepEqual(result.calls, [[GROUP, ['3@lid'], 'remove']]);
  }
  for (const target of ['1@lid', '4@lid', '5@lid', BOT]) {
    assert.deepEqual((await send('5@lid', '.kick', at(target))).calls, []);
  }
});

test('mute, unmute and delete', async () => {
  const send = fake();
  assert.deepEqual((await send('5@lid', '.mute')).calls, [[GROUP, 'announcement']]);
  assert.deepEqual((await send('5@lid', '.unmute')).calls, [[GROUP, 'not_announcement']]);
  const { sent } = await send('5@lid', '.delete', { participant: '2@lid', stanzaId: 'x' });
  assert.deepEqual(sent[0].delete, { remoteJid: GROUP, id: 'x', participant: '2@lid', fromMe: false });
  assert.match((await fake({ botAdmin: false })('5@lid', '.mute')).text, /خاص البوت يكون مشرف/);
});

test('the owner may act on group admins and bot admins, never on himself or the bot', async () => {
  const send = fake();
  for (const target of ['1@lid', '5@lid']) {
    assert.equal((await send('4@lid', '.kick', at(target))).calls.length, 1, target);
  }
  for (const target of ['4@lid', BOT]) {
    assert.deepEqual((await send('4@lid', '.kick', at(target))).calls, []);
  }
});

test('the bot number is not an admin unless it is the owner or was added', async () => {
  const result = await fake()('99@lid', '.kick', at('3@lid'), true);
  assert.deepEqual(result.calls, []);
});

test('admins and groupinfo are open to members', async () => {
  const send = fake();
  assert.match((await send('2@lid', '.groupadmins')).text, /@1/);
  assert.match((await send('2@lid', '.groupinfo')).text, /الأعضاء: 6/);
});

test('a damaged warnings file is never written over', async () => {
  const { writeFile, readFile } = await import('fs/promises');
  await writeFile('session/warnings.json', '{broken');
  const fresh = await import('../moderation.js?damaged');
  await assert.rejects(fresh.addWarning('g@g.us', '1@lid'));
  assert.equal(await readFile('session/warnings.json', 'utf8'), '{broken');
});
