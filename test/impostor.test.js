// The impostor game against a fake socket: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { handleImpostor } from '../impostor.js';

// Winners' points are written under ./session, so work in an empty folder
before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'impostor-')));
  await mkdir('session');
});

function table(group) {
  const sent = [];
  const sock = { sendMessage: async (to, message) => { sent.push({ to, ...message }); } };
  const send = async (from, text, mention) => {
    sent.length = 0;
    const message = mention
      ? { extendedTextMessage: { text, contextInfo: { mentionedJid: [mention] } } }
      : { conversation: text };
    await handleImpostor(sock, { key: { remoteJid: group, participant: from }, message });
    return [...sent];
  };
  // Starts a game and says who the impostor is and what the word is
  const start = async (...players) => {
    await send(players[0], '.انشاء_لعبة');
    for (const player of players.slice(1)) await send(player, '.انضم');
    const out = await send(players[0], '.ابدا');
    const word = out.map(m => m.text.match(/الكلمة السرية: (.+)/)?.[1]).find(Boolean);
    const impostor = out.find(m => players.includes(m.to) && m.text.includes('أنت المحتال'))?.to;
    return { word, impostor, holder: players.find(p => p !== impostor), out };
  };
  return { send, start };
}

const reply = out => out.map(m => m.text).join('\n');

test('two players: the impostor wins by guessing the word', async () => {
  const { send, start } = table('a@g.us');
  const { word, impostor, holder } = await start('1@lid', '2@lid');
  assert.match(reply(await send(holder, `.خمن ${word}`)), /غير المحتال/);
  assert.match(reply(await send(impostor, '.صوت', holder)), /ما كاينش تصويت/);
  assert.match(reply(await send(impostor, `.خمن ${word.replace(/^ال/, '')}`)), /ربح/);
  assert.match(reply(await send(impostor, `.خمن ${word}`)), /ما كايناش لعبة/);
});

test('two players: three wrong guesses and the other player wins', async () => {
  const { send, start } = table('b@g.us');
  const { impostor, holder } = await start('1@lid', '2@lid');
  await send(impostor, '.خمن غلط');
  await send(impostor, '.خمن غلط');
  assert.match(reply(await send(impostor, '.خمن غلط')), new RegExp(`@${holder[0]} ربح`));
});

test('.لعبة محتال starts a game', async () => {
  for (const [i, text] of ['.لعبة محتال', '.لعبه المحتال', '.لعبة_محتال', '.انشاء_لعبة'].entries()) {
    const { send } = table(`s${i}@g.us`);
    assert.match(reply(await send('1@lid', text)), /صاوب لعبة/, text);
  }
  const { send } = table('s9@g.us');
  assert.equal(reply(await send('1@lid', '.لعبة أخرى')), '');
});

test('three players still vote, and one player is not enough', async () => {
  const { send, start } = table('c@g.us');
  await send('1@lid', '.انشاء_لعبة');
  assert.match(reply(await send('1@lid', '.ابدا')), /على الأقل 2/);
  await send('1@lid', '.انهاء');

  const { out, impostor } = await start('1@lid', '2@lid', '3@lid');
  assert.match(reply(out), /صوتو/);
  const others = ['1@lid', '2@lid', '3@lid'].filter(p => p !== impostor);
  await send(others[0], '.صوت', impostor);
  await send(others[1], '.صوت', impostor);
  assert.match(reply(await send(impostor, '.صوت', others[0])), /ربحتو/);
});
