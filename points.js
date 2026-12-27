// The one balance every game pays into and .سبين bets from. Every chat has its own.
import { readFile, rename, writeFile } from 'fs/promises';

// The name predates the other games; kept so saved points carry over
export const POINTS_FILE = './session/spin-points.json';
export const START_POINTS = 1000;

let loading;
let saving = Promise.resolve();

// { chat: { player: points } }. A damaged file is an error, never a fresh start over everyone's points
export function loadPoints() {
  loading ??= readFile(POINTS_FILE, 'utf8')
    .then(JSON.parse)
    .catch(err => {
      if (err.code === 'ENOENT') return {};
      loading = undefined;
      throw err;
    });
  return loading;
}

// One write at a time, written aside first so a restart can't leave half a file
export function savePoints(all) {
  saving = saving.then(async () => {
    await writeFile(`${POINTS_FILE}.tmp`, JSON.stringify(all));
    await rename(`${POINTS_FILE}.tmp`, POINTS_FILE);
  }).catch(err => console.log('Points save error:', err.message));
  return saving;
}

export async function getPoints(chat, player) {
  const all = await loadPoints();
  all[chat] ??= {};
  if (all[chat][player] === undefined) {
    all[chat][player] = START_POINTS;
    await savePoints(all);
  }
  return all[chat][player];
}

// Returns the new balance. Never throws, so a points problem can't stall a game
export async function addPoints(chat, player, amount) {
  try {
    await getPoints(chat, player);
    const all = await loadPoints();
    const balance = all[chat][player] += amount;
    await savePoints(all);
    return balance;
  } catch (err) {
    console.log('Points error:', err.message);
    return null;
  }
}

export async function showLeaderboard(chat, say) {
  const top = Object.entries((await loadPoints())[chat] ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  if (!top.length) return say('مازال ما لعب حتى واحد. جرب .ايموجي ولا .quiz ولا .سبين 100');
  const medals = ['👑', '🥈', '🥉'];
  const lines = top.map(([jid, n], i) => `${medals[i] ? `${medals[i]} ` : ''}${i + 1}. @${jid.split('@')[0]} — ${n} نقطة`);
  return say(`🏆 المتصدرين\n\n${lines.join('\n')}`, top.map(([jid]) => jid));
}
