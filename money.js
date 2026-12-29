// .يومي, the bank, gifts, stealing and loans. All of it lives in the points file, beside the
// wallets, so that every move of points is one atomic write and nothing is doubled or lost.
import { randomInt } from 'crypto';

import { getPoints, loadPoints, savePoints } from './points.js';
import { addRequest, registerRequest, requestProblem } from './requests.js';
import { isGroup, isSameAsBot, tag, targetOf } from './util.js';

const HOUR = 60 * 60_000;
export const DAILY_MS = 24 * HOUR;
export const STEAL_WAIT_MS = 10 * 60_000;
export const STEAL_MAX = 200;
export const STEAL_MIN = 10;
export const SHIELD_MS = 8 * HOUR;
export const LOAN_MAX = 1000;
export const DEBT_MAX = 2000;

const table = (all, name, chat) => ((all[name] ??= {})[chat] ??= {});

// Makes sure the players have wallets. No await may come between reading and saving after this
async function open(chat, ...players) {
  for (const player of players) await getPoints(chat, player);
  return loadPoints();
}

export async function balances(chat, player) {
  const all = await open(chat, player);
  return { wallet: all[chat][player], bank: table(all, '__bank', chat)[player] ?? 0 };
}

const left = ms => {
  const minutes = Math.ceil(ms / 60_000);
  return `${Math.floor(minutes / 60)} ساعة و ${minutes % 60} دقيقة`;
};

async function daily({ chat, sender, say }) {
  const all = await open(chat, sender);
  const claims = table(all, '__daily', chat);
  const last = claims[sender];
  const now = Date.now();
  if (last && now - last.at < DAILY_MS) {
    return say(`⏳ خديتي هديتك. باقي ليك ${left(DAILY_MS - (now - last.at))}.`);
  }
  const streak = last && now - last.at < 2 * DAILY_MS ? last.streak + 1 : 1;
  const gift = randomInt(100, 501);
  const bonus = Math.min(streak - 1, 7) * 25;
  claims[sender] = { at: now, streak };
  const wallet = all[chat][sender] += gift + bonus;
  await savePoints(all);
  return say(`🎁 ${tag(sender)} ربحتي ${gift} نقطة!${bonus ? `\n🔥 مكافأة ${streak} أيام متتالية: +${bonus}` : `\n📅 اليوم ${streak} فالسلسلة، رجع غدا باش تزيد المكافأة.`}\n💰 رصيدك: ${wallet}`, [sender]);
}

async function bank({ chat, sender, command, args, say }) {
  const all = await open(chat, sender);
  const banks = table(all, '__bank', chat);
  const wallet = all[chat][sender];
  const saved = banks[sender] ?? 0;
  if (command === '.بنك') {
    return say(`🏦 ${tag(sender)}\n💰 الجيب: ${wallet}\n🏦 البنك: ${saved}\n📊 المجموع: ${wallet + saved}`, [sender]);
  }
  const deposit = command === '.حط';
  const from = deposit ? wallet : saved;
  const amount = args === 'الكل' ? from : /^\d+$/.test(args) ? Number(args) : NaN;
  if (!Number.isSafeInteger(amount) || amount <= 0) return say(`❌ كتب مبلغ صحيح: ${command} 100 ولا ${command} الكل`);
  if (amount > from) return say(`❌ ما عندكش هاد المبلغ ${deposit ? 'فالجيب' : 'فالبنك'} (${from}).`);
  all[chat][sender] = wallet + (deposit ? -amount : amount);
  banks[sender] = saved + (deposit ? amount : -amount);
  await savePoints(all);
  return say(`✅ ${deposit ? 'حطيتي' : 'سحبتي'} ${amount} نقطة.\n💰 الجيب: ${all[chat][sender]}\n🏦 البنك: ${banks[sender]}`);
}

// The other player of .هدية, .سرقة, .سلف and .رجع, with the refusals they share
async function other({ sock, chat, sender, content, command, say }) {
  if (!isGroup(chat)) return void await say('هاد الأمر خاص بالمجموعات.');
  const target = targetOf(content);
  if (!target) return void await say(`منشن العضو ولا رد على رسالتو: ${command} @العضو`);
  if (target === sender) return void await say('ما يمكنش مع راسك.');
  if (isSameAsBot(sock, target)) return void await say('البوت ما داخلش فهاد اللعبة.');
  return target;
}

// The number typed after the mention
const amountIn = args => Number(args.replace(/@\d+/g, '').trim().match(/^\d+$/)?.[0] ?? NaN);

async function gift(ctx) {
  const { chat, sender, args, say } = ctx;
  const target = await other(ctx);
  if (!target) return;
  const amount = amountIn(args);
  if (!Number.isSafeInteger(amount) || amount <= 0) return say('كتب المبلغ: .هدية @العضو 100');
  const all = await open(chat, sender, target);
  if (amount > all[chat][sender]) return say(`❌ ما عندكش هاد المبلغ (${all[chat][sender]}).`);
  all[chat][sender] -= amount;
  all[chat][target] += amount;
  await savePoints(all);
  return say(`🎁 ${tag(sender)} عطى ${amount} نقطة لـ ${tag(target)}`, [sender, target]);
}

async function steal(ctx) {
  const { chat, sender, say } = ctx;
  const target = await other(ctx);
  if (!target) return;
  const all = await open(chat, sender, target);
  const tries = table(all, '__steals', chat);
  const now = Date.now();
  const wait = STEAL_WAIT_MS - (now - (tries[sender] ?? 0));
  if (wait > 0) return say(`⏳ تسنى ${Math.ceil(wait / 60_000)} دقيقة قبل السرقة الجاية.`);
  const shield = table(all, '__shields', chat)[target];
  const victim = all[chat][target];
  if (shield?.until > now) {
    tries[sender] = now;
    await savePoints(all);
    return say(`🛡️ ${tag(target)} عندو الحماية خدامة، السرقة فشلات!`, [target]);
  }
  if (victim < STEAL_MIN) return say(`${tag(target)} ما عندو ما يتسرق فالجيب.`, [target]);
  const amount = randomInt(STEAL_MIN, Math.min(STEAL_MAX, victim) + 1);
  tries[sender] = now;
  all[chat][target] -= amount;
  all[chat][sender] += amount;
  await savePoints(all);
  return say(`🥷 ${tag(sender)} سرق ${amount} نقطة من ${tag(target)}!\n💰 رصيد السارق: ${all[chat][sender]}`, [sender, target]);
}

async function shield({ chat, sender, say }) {
  const all = await open(chat, sender);
  const shields = table(all, '__shields', chat);
  const now = Date.now();
  const mine = shields[sender];
  if (mine?.until > now) return say(`🛡️ الحماية خدامة، باقي ليها ${left(mine.until - now)}.`);
  if (mine && now - mine.at < DAILY_MS) return say(`⏳ الحماية مرة فـ24 ساعة. باقي ${left(DAILY_MS - (now - mine.at))}.`);
  shields[sender] = { at: now, until: now + SHIELD_MS };
  await savePoints(all);
  return say('🛡️ تشعلات الحماية لمدة 8 سوايع، حتى واحد ما يقدر يسرقك.');
}

// debts[borrower][lender] = what is still owed
const owedBy = debts => Object.values(debts ?? {}).reduce((sum, n) => sum + n, 0);

async function loan(ctx) {
  const { sock, chat, sender, args, say } = ctx;
  const lender = await other(ctx);
  if (!lender) return;
  const amount = amountIn(args);
  if (!Number.isSafeInteger(amount) || amount <= 0) return say('كتب المبلغ: .سلف @العضو 100');
  if (amount > LOAN_MAX) return say(`❌ أقصى سلف هو ${LOAN_MAX} نقطة.`);
  const all = await open(chat, sender, lender);
  if (owedBy(table(all, '__debts', chat)[sender]) + amount > DEBT_MAX) return say(`❌ الديون ديالك ما خاصهاش تفوت ${DEBT_MAX}. رجع شوية الأول: .ديوني`);
  if (amount > all[chat][lender]) return say(`❌ ${tag(lender)} ما عندوش هاد المبلغ.`, [lender]);
  const problem = requestProblem('loan', chat, sender, lender);
  if (problem) return say(problem);
  addRequest(sock, { type: 'loan', chat, from: sender, to: lender, amount });
  return say(`💸 ${tag(lender)}، ${tag(sender)} طالب منك سلف ${amount} نقطة.\nكتب .قبول ولا .رفض (عندك 5 دقايق)`, [lender, sender]);
}

registerRequest('loan', {
  async accept({ chat, from, to, amount }, say) {
    const all = await open(chat, from, to);
    if (amount > all[chat][to]) return say('❌ ما بقاش عندك هاد المبلغ، تلغى السلف.');
    const debts = table(all, '__debts', chat);
    if (owedBy(debts[from]) + amount > DEBT_MAX) return say('❌ المستلف وصل لحد الديون، تلغى السلف.');
    all[chat][to] -= amount;
    all[chat][from] += amount;
    debts[from] ??= {};
    debts[from][to] = (debts[from][to] ?? 0) + amount;
    await savePoints(all);
    return say(`✅ ${tag(to)} سلف ${amount} نقطة لـ ${tag(from)}. تسجل الدين.`, [to, from]);
  },
  reject: ({ from }, say) => say(`${tag(from)} ما تقبلش السلف هاد المرة.`, [from])
});

async function myDebts({ chat, sender, say }) {
  if (!isGroup(chat)) return say('هاد الأمر خاص بالمجموعات.');
  const debts = table(await loadPoints(), '__debts', chat);
  const owe = Object.entries(debts[sender] ?? {});
  const owed = Object.entries(debts).filter(([, list]) => list[sender]).map(([who, list]) => [who, list[sender]]);
  if (!owe.length && !owed.length) return say('✅ ما عليك حتى دين، وما كيسالك حتى واحد.');
  const lines = [
    owe.length && `📕 خاصك ترجع:\n${owe.map(([who, n]) => `• ${tag(who)}: ${n}`).join('\n')}`,
    owed.length && `📗 كتسال:\n${owed.map(([who, n]) => `• ${tag(who)}: ${n}`).join('\n')}`
  ].filter(Boolean).join('\n\n');
  return say(lines, [...owe, ...owed].map(([who]) => who));
}

async function repay(ctx) {
  const { chat, sender, args, say } = ctx;
  const lender = await other(ctx);
  if (!lender) return;
  const all = await open(chat, sender, lender);
  const mine = table(all, '__debts', chat)[sender];
  const debt = mine?.[lender];
  if (!debt) return say(`ما عليك حتى دين لـ ${tag(lender)}.`, [lender]);
  const typed = args.replace(/@\d+/g, '').trim();
  const amount = typed === 'الكل' || !typed ? debt : amountIn(args);
  if (!Number.isSafeInteger(amount) || amount <= 0) return say('كتب: .رجع @العضو 100 ولا .رجع @العضو الكل');
  // Never more than is owed
  const paid = Math.min(amount, debt);
  if (paid > all[chat][sender]) return say(`❌ ما عندكش ${paid} فالجيب (${all[chat][sender]}).`);
  all[chat][sender] -= paid;
  all[chat][lender] += paid;
  if (debt === paid) delete mine[lender];
  else mine[lender] = debt - paid;
  await savePoints(all);
  return say(`✅ رجعتي ${paid} نقطة لـ ${tag(lender)}. ${debt === paid ? 'تسالا الدين.' : `باقي ${debt - paid}.`}`, [lender]);
}

export const MONEY_COMMANDS = {
  '.يومي': daily, '.بنك': bank, '.حط': bank, '.سحب': bank, '.هدية': gift,
  '.سرقة': steal, '.حماية': shield, '.سلف': loan, '.ديوني': myDebts, '.رجع': repay
};
