// .quiz: endless rounds of timed questions. Every chat has its own game.
import { randomInt } from 'crypto';

import { addPoints, showLeaderboard } from './points.js';
import { QUESTIONS } from './questions.js';

export const ROUND_SIZE = 10;
export const ANSWER_MS = 10_000;
const RETRY_MS = 5_000;
export const QUIZ_POINTS = 100;

const games = new Map();
const decks = new Map(); // per chat, so a new game doesn't start with the same questions
let sock;

// The socket is replaced on every reconnect, and running games must use the new one
export const useSocket = socket => { sock = socket; };

const tag = jid => `@${jid.split('@')[0]}`;

async function say(chat, text, mentions = []) {
  try {
    await sock.sendMessage(chat, { text, mentions });
    return true;
  } catch (err) {
    console.log('Quiz send error:', err.message);
    return false;
  }
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// A question comes back only after all the others were asked
function draw(chat) {
  let deck = decks.get(chat);
  if (!deck?.left.length) {
    const recent = deck?.recent ?? [];
    const fresh = shuffle(QUESTIONS.filter(q => !recent.includes(q)));
    // The last ones asked go to the bottom of the pile; questions are taken from the top
    deck = { left: [...shuffle([...recent]), ...fresh], recent };
    decks.set(chat, deck);
  }
  const question = deck.left.pop();
  deck.recent = [...deck.recent, question].slice(-ROUND_SIZE);
  return question;
}

function ranking(scores) {
  const board = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (!board.length) return { text: 'ما ربح حتى واحد شي نقطة.', mentions: [] };
  return {
    text: board.map(([jid, n], i) => `${i + 1}. ${tag(jid)}: ${n}`).join('\n'),
    mentions: board.map(([jid]) => jid)
  };
}

// .score is the same balance as .المتصدرين
export const showTotals = chat => showLeaderboard(chat, (text, mentions) => say(chat, text, mentions))
  .catch(err => console.log('Scores error:', err.message));

const running = (chat, game) => games.get(chat) === game;

async function ask(chat, game) {
  if (!running(chat, game)) return;

  // Kept until it has been sent, so a failed send doesn't lose it
  game.next ??= draw(chat);
  const [title, ...choices] = game.next;
  const right = choices[0];
  shuffle(choices);
  const question = { right, answer: String(choices.indexOf(right) + 1), tried: new Set() };
  // Open before sending: an answer can arrive before the send is confirmed
  game.open = question;

  const list = choices.map((choice, i) => `${i + 1}. ${choice}`).join('\n');
  const sent = await say(chat,
    `❓ الجولة ${game.round} - السؤال ${game.number}/${ROUND_SIZE}\n${title}\n\n${list}\n\n⏱️ عندكم 10 ثواني، جاوبو بالرقم.`);
  // Answered or stopped while sending: whoever did that carries on
  if (!running(chat, game) || game.open !== question) return;

  if (!sent) {
    game.open = null;
    game.timer = setTimeout(() => ask(chat, game), RETRY_MS);
    return;
  }
  game.next = null;
  game.timer = setTimeout(() => {
    close(game);
    advance(chat, game, `⌛ سالا الوقت! الجواب الصحيح: ${question.answer}. ${right}`);
  }, ANSWER_MS);
}

// Must run before any await: it is what stops a question from being finished twice
function close(game) {
  clearTimeout(game.timer);
  game.open = null;
  game.next = null;
}

async function advance(chat, game, result, mentions = []) {
  await say(chat, result, mentions);
  if (!running(chat, game)) return;

  if (game.number === ROUND_SIZE) {
    const board = ranking(game.scores);
    await say(chat, `📊 سالات الجولة ${game.round}\n\n${board.text}\n\nالجولة الجاية بدات. باش توقفو: .quizstop`, board.mentions);
    game.round++;
    game.number = 0;
  }
  game.number++;
  await ask(chat, game);
}

export async function startQuiz(chat) {
  if (games.has(chat)) return say(chat, 'المسابقة خدامة دابا. باش توقفها: .quizstop');
  const game = { round: 1, number: 1, scores: {}, open: null };
  games.set(chat, game);
  await ask(chat, game);
}

export async function stopQuiz(chat) {
  const game = games.get(chat);
  if (!game) return say(chat, 'ما كايناش مسابقة خدامة.');
  close(game);
  games.delete(chat);
  const board = ranking(game.scores);
  await say(chat, `🛑 سالات المسابقة.\n\n${board.text}`, board.mentions);
}

// One try per player for each question; the first right answer takes the point
export const quizOpen = chat => Boolean(games.get(chat)?.open);

export async function answerQuiz(chat, player, answer) {
  const game = games.get(chat);
  const question = game?.open;
  if (!question || question.tried.has(player)) return;
  question.tried.add(player);
  if (answer !== question.answer) return;

  close(game);
  const points = game.scores[player] = (game.scores[player] || 0) + 1;
  const balance = await addPoints(chat, player, QUIZ_POINTS);
  const saved = balance === null ? '' : ` +${QUIZ_POINTS} نقطة، رصيدك: ${balance}.`;
  await advance(chat, game, `✅ صحيح ${tag(player)}! عندك ${points} فهاد المسابقة.${saved}`, [player]);
}
