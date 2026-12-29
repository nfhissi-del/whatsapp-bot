// .زواج, .زواجي, .طلاق and .المزوجين. Every group has its own couples.
import { addRequest, registerRequest, requestProblem } from './requests.js';
import { saveStore, section } from './store.js';
import { isGroup, isSameAsBot, tag, targetOf } from './util.js';

const DAY_MS = 24 * 60 * 60_000;
export const dateText = at => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Casablanca' }).format(at);

export async function spouseOf(chat, member) {
  return (await section('marriages', chat)).data[member] ?? null;
}

async function propose({ sock, chat, sender, content, say }) {
  const target = targetOf(content);
  if (!target) return say('منشن العضو ولا رد على رسالتو: .زواج @العضو');
  if (target === sender) return say('ما تقدرش تتزوج راسك 😅');
  if (isSameAsBot(sock, target)) return say('البوت عازب وباغي يبقى هكا 😄');
  const { data } = await section('marriages', chat);
  if (data[sender]) return say('راك مزوج. خاصك .طلاق الأول.');
  if (data[target]) return say(`${tag(target)} مزوج من قبل.`, [target]);
  const problem = requestProblem('marriage', chat, sender, target);
  if (problem) return say(problem);
  addRequest(sock, { type: 'marriage', chat, from: sender, to: target });
  return say(`💍 ${tag(target)}، ${tag(sender)} طالب يدك للزواج!\nجاوب بـ .قبول ولا .رفض (عندك 5 دقايق)`, [target, sender]);
}

registerRequest('marriage', {
  async accept({ chat, from, to }, say) {
    const { all, data } = await section('marriages', chat);
    if (data[from] || data[to]) return say('❌ واحد فيكم تزوج من بعد الطلب.');
    const since = Date.now();
    data[from] = { partner: to, since };
    data[to] = { partner: from, since };
    await saveStore(all);
    return say(`🎉💍 مبروك! ${tag(from)} و ${tag(to)} تزوجو.\n📅 ${dateText(since)}`, [from, to]);
  },
  reject: ({ from }, say) => say(`${tag(from)}، ما كتابش هاد المرة. الخير فيما اختاره الله 🌷`, [from])
});

async function mine({ chat, sender, say }) {
  const marriage = await spouseOf(chat, sender);
  if (!marriage) return say('مازال عازب. جرب .زواج @العضو');
  const days = Math.floor((Date.now() - marriage.since) / DAY_MS);
  return say(`💑 ${tag(sender)} مزوج مع ${tag(marriage.partner)}\n📅 من ${dateText(marriage.since)} (${days} يوم)`, [sender, marriage.partner]);
}

async function divorce({ chat, sender, say }) {
  const { all, data } = await section('marriages', chat);
  const marriage = data[sender];
  if (!marriage) return say('ما راكش مزوج.');
  delete data[sender];
  delete data[marriage.partner];
  await saveStore(all);
  return say(`💔 ${tag(sender)} طلق ${tag(marriage.partner)}.`, [sender, marriage.partner]);
}

async function couples({ chat, say }) {
  const { data } = await section('marriages', chat);
  const seen = new Set();
  const list = [];
  for (const [member, { partner, since }] of Object.entries(data)) {
    if (seen.has(member)) continue;
    seen.add(partner);
    list.push({ member, partner, since });
  }
  if (!list.length) return say('ما كاين حتى زواج فهاد المجموعة.');
  return say(`💞 المزوجين:\n\n${list.map((c, i) => `${i + 1}. ${tag(c.member)} ❤️ ${tag(c.partner)} (${dateText(c.since)})`).join('\n')}`,
    list.flatMap(c => [c.member, c.partner]));
}

const groupOnly = handler => ctx => isGroup(ctx.chat) ? handler(ctx) : ctx.say('هاد الأمر خاص بالمجموعات.');

export const MARRIAGE_COMMANDS = {
  '.زواج': groupOnly(propose), '.زواجي': groupOnly(mine),
  '.طلاق': groupOnly(divorce), '.المزوجين': groupOnly(couples)
};
