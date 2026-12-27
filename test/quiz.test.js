// Runs the quiz against a fake socket and a fake clock: npm test
import { test, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { QUESTIONS } from '../questions.js';
import { ANSWER_MS, answerQuiz, showTotals, startQuiz, stopQuiz, useSocket } from '../quiz.js';

before(async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'quiz-')));
  await mkdir('session');
});

const sent = [];
let failing = false;
useSocket({
  sendMessage: async (chat, message) => {
    if (failing) throw new Error('offline');
    sent.push({ chat, ...message });
  }
});

const texts = chat => sent.filter(m => m.chat === chat).map(m => m.text);
const questions = chat => texts(chat).filter(t => t.startsWith('❓'));
const settle = () => new Promise(resolve => setImmediate(resolve));
const tick = async ms => { mock.timers.tick(ms); await settle(); await settle(); };

// The right and a wrong number for the question now open in a chat
function answers(chat) {
  const lines = questions(chat).at(-1).split('\n');
  const [right] = QUESTIONS.find(q => q[0] === lines[1]).slice(1);
  const number = lines.find(line => /^[1-4]\. /.test(line) && line.slice(3) === right)[0];
  return { number, wrong: number === '1' ? '2' : '1' };
}

test('questions do not repeat and the bank covers several rounds', () => {
  assert.equal(new Set(QUESTIONS.map(q => q[0])).size, QUESTIONS.length);
  assert.ok(QUESTIONS.length >= 50);
  for (const q of QUESTIONS) assert.equal(new Set(q.slice(1)).size, 4, q[0]);
});

test('rounds of ten, timeouts, one winner per question, and scores until stopped', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  await startQuiz('a');
  await startQuiz('a'); // already running: no second question
  assert.equal(questions('a').length, 1);

  // First right answer wins, a second one for the same question is ignored
  const { number, wrong } = answers('a');
  await answerQuiz('a', '1@lid', wrong);
  await answerQuiz('a', '1@lid', number); // one try each
  assert.equal(questions('a').length, 1);
  await Promise.all([answerQuiz('a', '2@lid', number), answerQuiz('a', '3@lid', number)]);
  assert.equal(questions('a').length, 2);
  assert.equal(texts('a').filter(t => t.startsWith('✅')).length, 1);

  // The answered question's timer is gone
  await tick(ANSWER_MS - 1);
  assert.equal(questions('a').length, 2);
  await tick(1);
  assert.match(texts('a').at(-2), /سالا الوقت! الجواب الصحيح/);
  assert.equal(questions('a').length, 3);

  for (let i = 3; i <= 10; i++) await tick(ANSWER_MS);
  const board = texts('a').at(-2);
  assert.match(board, /سالات الجولة 1[\s\S]*@2: 1/);
  assert.match(questions('a').at(-1), /الجولة 2 - السؤال 1\/10/);

  // Points carry over to the next round
  await answerQuiz('a', '2@lid', answers('a').number);
  assert.match(texts('a').at(-2), /عندك 2/);

  // Twenty questions, none twice
  const titles = questions('a').map(t => t.split('\n')[1]);
  assert.equal(new Set(titles).size, titles.length);

  await stopQuiz('a');
  assert.match(texts('a').at(-1), /سالات المسابقة[\s\S]*@2: 2/);
  const count = sent.length;
  await tick(ANSWER_MS * 5);
  assert.equal(sent.length, count);
  // Two right answers at 100 each, on top of the starting 1000
  await showTotals('a');
  assert.match(texts('a').at(-1), /@2 — 1200/);
  mock.timers.reset();
});

test('each chat has its own game', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  await startQuiz('b');
  await tick(ANSWER_MS / 2);
  await startQuiz('c');
  await answerQuiz('b', '1@lid', answers('b').number);
  assert.equal(questions('b').length, 2);
  assert.equal(questions('c').length, 1);
  await stopQuiz('b');
  await tick(ANSWER_MS);
  assert.equal(questions('b').length, 2);
  assert.equal(questions('c').length, 2);
  await stopQuiz('c');
  mock.timers.reset();
});

test('a question that could not be sent is sent again, not skipped', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  failing = true;
  await startQuiz('d');
  await tick(5000);
  failing = false;
  await tick(5000);
  assert.equal(questions('d').length, 1);
  assert.match(questions('d')[0], /السؤال 1\/10/);
  await stopQuiz('d');
  mock.timers.reset();
});
