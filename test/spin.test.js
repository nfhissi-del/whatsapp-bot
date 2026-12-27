// Runs Spin against a fake socket and a fake clock: npm test
import { test, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { COOLDOWN_MS, POINTS_FILE, WHEEL, handleSpin, slotFor } from '../spin.js';

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'spin-')));
  await mkdir('session');
  mock.timers.enable({ apis: ['Date'] });
});

const sent = [];
const sock = { sendMessage: async (chat, message) => sent.push(message.text) };
const send = async (body, player = '1@lid', chat = 'g@g.us') => {
  await handleSpin(sock, { key: { remoteJid: chat } }, body, player);
  return sent.at(-1);
};
const saved = async () => JSON.parse(await readFile(POINTS_FILE, 'utf8'))['g@g.us'];

test('a new player starts with 1000', async () => {
  assert.match(await send('.نقاطي'), /1000/);
  assert.equal((await saved())['1@lid'], 1000);
});

test('bad bets change nothing', async () => {
  for (const bet of ['', ' abc', ' -50', ' 0', ' 9', ' 1001', ' 10.5', ' 100 x']) await send(`.سبين${bet}`);
  assert.equal((await saved())['1@lid'], 1000);
});

test('the wheel has the stated odds', () => {
  const counts = new Map();
  for (let roll = 0; roll < 1000; roll++) {
    const { multiplier } = slotFor(roll);
    counts.set(multiplier, (counts.get(multiplier) || 0) + 1);
  }
  assert.deepEqual([...counts], WHEEL.map(s => [s.multiplier, s.weight]));
});

test('a spin is saved and the next one waits 10 seconds', async () => {
  const reply = await send('.سبين 100');
  const balance = (await saved())['1@lid'];
  assert.ok([900, 1000, 1100, 1200, 1400, 1900].includes(balance));
  assert.match(reply, new RegExp(`كتدور العجلة[\\s\\S]*${balance}`));
  assert.match(await send('.سبين 100'), /تسنى/);
  mock.timers.tick(COOLDOWN_MS);
  assert.match(await send('.سبين 100'), /كتدور العجلة/);
});

test('two messages at once make one spin', async () => {
  const before = sent.length;
  await Promise.all([send('.سبين 1000', '2@lid'), send('.سبين 1000', '2@lid')]);
  const replies = sent.slice(before);
  assert.equal(replies.filter(t => t.includes('كتدور')).length, 1);
});

test('the leaderboard shows ten players, best first', async () => {
  for (let i = 3; i <= 14; i++) await send('.نقاطي', `${i}@lid`);
  const lines = (await send('.المتصدرين')).split('\n').slice(2);
  assert.equal(lines.length, 10);
  assert.ok(lines[0].startsWith('👑 1.'));
  assert.ok(lines[3].startsWith('4.'));
  const points = lines.map(l => Number(l.match(/— (\d+)/)[1]));
  assert.deepEqual(points, [...points].sort((a, b) => b - a));
});
