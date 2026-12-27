// The prediction game against a fake socket: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { handlePrediction } from '../prediction.js';

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'predict-')));
  await mkdir('session');
});

const sent = [];
const sock = { sendMessage: async (to, message) => { sent.push(message.text); } };
const send = async (handle, sender, text) => {
  sent.length = 0;
  await handle(sock, { key: { remoteJid: 'g@g.us' } }, text, sender);
  return sent.join('\n');
};

test('points are still there after a restart', async () => {
  await send(handlePrediction, '1@lid', '.توقع شكون يربح؟ | أ | ب');
  await send(handlePrediction, '2@lid', '.اختار 1');
  await send(handlePrediction, '1@lid', '.توقعسالي 1');
  const fresh = await import('../prediction.js?restart');
  assert.match(await send(fresh.handlePrediction, '2@lid', '.ترتيب'), /@2 — 10/);
});
