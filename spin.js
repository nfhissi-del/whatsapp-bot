// لعبة Spin: .نقاطي و .سبين و .المتصدرين. Every chat has its own points and leaderboard.
import { randomInt } from 'crypto';
import { readFile, rename, writeFile } from 'fs/promises';

export const POINTS_FILE = './session/spin-points.json';
export const START_POINTS = 1000;
export const MIN_BET = 10;
export const COOLDOWN_MS = 10_000;

// The player gets back bet × multiplier. Weights are out of 1000; on average 98.5% of a bet returns
export const WHEEL = [
  { multiplier: 0, weight: 500, label: '💥 خسارة' },
  { multiplier: 1, weight: 200, label: '↩️ استرجعتي الرهان' },
  { multiplier: 2, weight: 200, label: '✨ ربح x2' },
  { multiplier: 3, weight: 70, label: '🔥 ربح x3' },
  { multiplier: 5, weight: 25, label: '💎 ربح x5' },
  { multiplier: 10, weight: 5, label: '🏆 الجائزة الكبرى x10' }
];
const TOTAL_WEIGHT = WHEEL.reduce((sum, slot) => sum + slot.weight, 0);

export function slotFor(roll) {
  for (const slot of WHEEL) {
    if (roll < slot.weight) return slot;
    roll -= slot.weight;
  }
}

const HELP = `🎰 لعبة Spin

كتب: .سبين <المبلغ>
مثال: .سبين 100

أقل رهان ${MIN_BET} نقاط، وبين كل سبين وسبين 10 ثواني.
العجلة تقدر تعطيك: خسارة، استرجاع الرهان، x2، x3، x5، ولا الجائزة الكبرى x10.
شحال عندك: .نقاطي`;

const lastSpin = new Map();
let loading;
let saving = Promise.resolve();

// { chat: { player: points } }. A damaged file is an error, never a fresh start over everyone's points
function loadPoints() {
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
function savePoints(all) {
  saving = saving.then(async () => {
    await writeFile(`${POINTS_FILE}.tmp`, JSON.stringify(all));
    await rename(`${POINTS_FILE}.tmp`, POINTS_FILE);
  }).catch(err => console.log('Spin save error:', err.message));
  return saving;
}

const tag = jid => `@${jid.split('@')[0]}`;

async function points(chat, player) {
  const all = await loadPoints();
  all[chat] ??= {};
  if (all[chat][player] === undefined) {
    all[chat][player] = START_POINTS;
    await savePoints(all);
  }
  return all[chat][player];
}

async function spin(chat, player, args, say) {
  if (!args) return say(HELP);
  if (!/^\d+$/.test(args)) return say(`❌ المبلغ خاصو يكون رقم موجب.\n\n${HELP}`);
  const bet = Number(args);
  if (bet < MIN_BET) return say(`❌ أقل رهان هو ${MIN_BET} نقاط.`);

  await points(chat, player);
  const all = await loadPoints();

  // No await from here to the new balance: two quick messages can't spend the same points
  const key = `${chat} ${player}`;
  const wait = COOLDOWN_MS - (Date.now() - (lastSpin.get(key) ?? -Infinity));
  if (wait > 0) return say(`⏳ تسنى ${Math.ceil(wait / 1000)} ثواني قبل السبين الجاي.`);
  const balance = all[chat][player];
  if (bet > balance) return say(`❌ ما عندكش هاد المبلغ. رصيدك: ${balance} نقطة.`);

  const { multiplier, label } = slotFor(randomInt(TOTAL_WEIGHT));
  const change = bet * multiplier - bet;
  all[chat][player] = balance + change;
  lastSpin.set(key, Date.now());
  const newBalance = all[chat][player];
  await savePoints(all);

  const outcome = change > 0 ? `ربحتي ${change} نقطة`
    : change < 0 ? `خسرتي ${-change} نقطة`
      : 'ما ربحتي ما خسرتي';
  return say(`🎰 كتدور العجلة...\n\n${label}\n${tag(player)} ${outcome}.\n💰 رصيدك الجديد: ${newBalance} نقطة`, [player]);
}

async function leaderboard(chat, say) {
  const top = Object.entries((await loadPoints())[chat] ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  if (!top.length) return say('مازال ما لعب حتى واحد. بدا بـ .سبين 100');
  const medals = ['👑', '🥈', '🥉'];
  const lines = top.map(([jid, n], i) => `${medals[i] ? `${medals[i]} ` : ''}${i + 1}. ${tag(jid)} — ${n} نقطة`);
  return say(`🏆 المتصدرين\n\n${lines.join('\n')}`, top.map(([jid]) => jid));
}

// Returns true when the message was one of the Spin commands. Never throws
export async function handleSpin(sock, msg, body, sender) {
  const [first] = body.split(/\s+/);
  const args = body.slice(first.length).trim();
  if (!['.نقاطي', '.سبين', '.المتصدرين'].includes(first)) return false;

  const chat = msg.key.remoteJid;
  const say = (text, mentions = []) => sock.sendMessage(chat, { text, mentions });
  try {
    if (first === '.سبين') await spin(chat, sender, args, say);
    else if (first === '.المتصدرين') await leaderboard(chat, say);
    else await say(`💰 ${tag(sender)} عندك ${await points(chat, sender)} نقطة.`, [sender]);
  } catch (err) {
    console.log('Spin error:', err.message);
    await say('وقع مشكل فاللعبة، عاود من بعد.').catch(e => console.log('Spin send error:', e.message));
  }
  return true;
}
