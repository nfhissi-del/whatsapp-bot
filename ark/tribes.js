// Tribes and alliances. Each chat has its own. All of it is synchronous, like solo.js.
import { MINUTE, RES } from './data.js';
import {
  cleanName, costText, emptyBag, findKey, give, lootText, missing, norm, pay, waitText
} from './player.js';

export const REJOIN_MS = 60 * MINUTE;
export const MAX_ALLIES = 2;
const CREATE_COST = { wood: 30, stone: 20 };
export const MAX_TRIBE_LEVEL = 10;
export const MAX_WALLS = 10;

export const tag = jid => `@${jid.split('@')[0]}`;
export const tribeOf = (world, jid) => Object.values(world.tribes).find(t => t.members.includes(jid)) ?? null;
export const tribeByName = (world, name) => {
  const wanted = norm(cleanName(name, 30));
  return wanted ? Object.values(world.tribes).find(t => norm(t.name) === wanted) ?? null : null;
};
export const label = t => `${t.emblem} ${t.name}`;
export const isChief = (t, jid) => t.leader === jid || t.deputy === jid;
export const capacity = t => 10 + t.level * 2;
export const defensePoints = t => 50 + t.level * 20 + t.walls * 40;

// A war or a running tournament freezes who is in the tribe
export const busy = (world, t) => Boolean(world.war && [world.war.a.tribe, world.war.b.tribe].includes(t.id)) ||
  Boolean(world.tournament?.state === 'running' && world.tournament.teams.includes(t.id));

export function tribeXp(t, xp) {
  t.xp += xp;
  return xp;
}

function info(world, t) {
  const name = jid => world.players[jid]?.name ?? 'ناجي';
  const allies = t.allies.map(id => world.tribes[id]).filter(Boolean).map(label).join('، ') || '—';
  return `${t.emblem} *قبيلة ${t.name}*
👑 القائد: ${name(t.leader)}
🎖️ النائب: ${t.deputy ? name(t.deputy) : '—'}
👥 الأعضاء: ${t.members.length}/${capacity(t)}
⭐ المستوى ${t.level} (${t.xp} XP)
🏰 القاعدة المشتركة: دفاع ${defensePoints(t)} (سور ${t.walls})
⚔️ انتصارات ${t.wins} | هزائم ${t.losses}
🏆 بطولات ${t.championships}${t.titles.length ? `\n🎗️ ${t.titles.join(' ')}` : ''}
🤝 الحلفاء: ${allies}

📦 المخزن الجماعي:
${lootText(t.storage) || 'خاوي'}`;
}

const HELP = `🏕️ *أوامر القبيلة*
.ark tribe create الاسم 🔥
.ark tribe invite @عضو
.ark tribe join الاسم
.ark tribe accept @عضو | reject @عضو
.ark tribe members | leave | list
.ark tribe donate wood 20
.ark tribe withdraw wood 20
.ark tribe upgrade | walls
.ark tribe deputy @عضو | leader @عضو | kick @عضو
.ark tribe emblem 🐺 | disband
.ark alliance اسم_القبيلة`;

function addMember(world, t, jid) {
  t.members.push(jid);
  // Joining one tribe drops what was waiting in the others
  for (const other of Object.values(world.tribes)) {
    other.invites = other.invites.filter(x => x !== jid);
    other.requests = other.requests.filter(x => x !== jid);
  }
}

export function removeTribe(world, t) {
  delete world.tribes[t.id];
  for (const other of Object.values(world.tribes)) {
    other.allies = other.allies.filter(id => id !== t.id);
    other.allyRequests = other.allyRequests.filter(id => id !== t.id);
  }
  if (world.tournament) world.tournament.teams = world.tournament.teams.filter(id => id !== t.id);
}

export function tribeCommand(p, { world, jid, args, target, inGroup, now }) {
  const [action, ...rest] = args;
  const mine = tribeOf(world, jid);
  const text = rest.join(' ');
  if (!inGroup) return '🏕️ القبائل كتخدم غير فالمجموعات.';

  if (!action || action === 'info') {
    const other = action ? tribeByName(world, text) : null;
    return other ?? mine ? info(world, other ?? mine) : `🏕️ ما عندكش قبيلة.\n\n${HELP}`;
  }
  if (action === 'help') return HELP;
  if (action === 'list') {
    const all = Object.values(world.tribes);
    return all.length ? `🏕️ *قبائل المجموعة*\n${all.map(t => `${label(t)} — Lv${t.level}، ${t.members.length} عضو`).join('\n')}` : '🏕️ مازال ما كاين حتى قبيلة.';
  }

  if (action === 'create') {
    if (mine) return `❌ راك فقبيلة ${mine.name}. خرج منها اللول.`;
    const wait = p.leftTribeAt + REJOIN_MS - now;
    if (wait > 0) return `⏳ خرجتي من قبيلة قريب، تسنى ${waitText(wait)}.`;
    const last = rest.at(-1) ?? '';
    const emblem = /^\p{Extended_Pictographic}/u.test(last) && rest.length > 1 ? rest.pop() : '🔥';
    const name = cleanName(rest.join(' '));
    if (name.length < 2) return '🏕️ هكا: .ark tribe create الصقور 🦅';
    if (tribeByName(world, name)) return '❌ هاد السمية مأخودة.';
    const need = missing(p.inv, CREATE_COST);
    if (need) return `❌ تأسيس القبيلة ${costText(CREATE_COST)}. خاصك مازال: ${need}`;
    pay(p.inv, CREATE_COST);
    const t = {
      id: String(world.nextTribe++), name, emblem: [...emblem].slice(0, 4).join(''), leader: jid, deputy: null, members: [],
      invites: [], requests: [], storage: emptyBag(), level: 1, xp: 0, walls: 0, wins: 0, losses: 0,
      allies: [], allyRequests: [], titles: [], championships: 0, shieldUntil: 0, rewards: { day: '', n: 0 }, createdAt: now
    };
    world.tribes[t.id] = t;
    addMember(world, t, jid);
    return `🎉 *تأسست قبيلة ${label(t)}!*\n👑 القائد: ${p.name}\nعيط لصحابك: .ark tribe invite @عضو`;
  }

  if (action === 'join') {
    if (mine) return `❌ راك فقبيلة ${mine.name}. ما يمكنش تكون فجوج.`;
    const wait = p.leftTribeAt + REJOIN_MS - now;
    if (wait > 0) return `⏳ خرجتي من قبيلة قريب، تسنى ${waitText(wait)}.`;
    const invited = Object.values(world.tribes).filter(t => t.invites.includes(jid));
    const t = text ? tribeByName(world, text) : invited.length === 1 ? invited[0] : null;
    if (!t) return '🏕️ هكا: .ark tribe join اسم_القبيلة';
    if (t.members.length >= capacity(t)) return '❌ القبيلة عامرة.';
    if (busy(world, t)) return '⚔️ القبيلة فحرب دابا، جرب من بعد.';
    if (t.invites.includes(jid)) {
      addMember(world, t, jid);
      return `✅ ${p.name} دخل لقبيلة ${label(t)}!`;
    }
    if (!t.requests.includes(jid)) t.requests = [...t.requests, jid].slice(-20);
    return { text: `📩 طلب انضمام لـ ${label(t)} من ${tag(jid)}.\nالقائد/النائب: .ark tribe accept ${tag(jid)}`, mentions: [jid, t.leader] };
  }

  if (!mine) return '🏕️ ما عندكش قبيلة.';

  if (action === 'members') {
    const lines = mine.members.map((m, i) => `${i + 1}. ${m === mine.leader ? '👑' : m === mine.deputy ? '🎖️' : '🪖'} ${tag(m)} — ${world.players[m]?.name} (Lv${world.players[m]?.level ?? 1})`);
    const requests = isChief(mine, jid) && mine.requests.length ? `\n\n📩 طلبات:\n${mine.requests.map(tag).join('\n')}` : '';
    return { text: `${label(mine)} — ${mine.members.length}/${capacity(mine)}\n${lines.join('\n')}${requests}`, mentions: [...mine.members, ...mine.requests] };
  }

  if (action === 'leave') {
    if (busy(world, mine)) return '⚔️ ما تقدرش تخرج والقبيلة فحرب ولا بطولة.';
    mine.members = mine.members.filter(m => m !== jid);
    p.leftTribeAt = now;
    if (!mine.members.length) { removeTribe(world, mine); return `👋 خرجتي، و${mine.name} تحلات حيت ما بقى فيها حد.`; }
    if (mine.deputy === jid) mine.deputy = null;
    if (mine.leader === jid) {
      mine.leader = mine.deputy ?? mine.members[0];
      mine.deputy = null;
      return { text: `👋 خرجتي من ${mine.name}. القائد الجديد: ${tag(mine.leader)}`, mentions: [mine.leader] };
    }
    return `👋 خرجتي من قبيلة ${mine.name}.`;
  }

  if (action === 'donate') {
    const res = findKey(RES, rest[0]);
    const n = /^\d+$/.test(rest[1] ?? '') ? Number(rest[1]) : 0;
    if (!res || !n) return '📦 هكا: .ark tribe donate wood 20';
    if (!pay(p.inv, { [res]: n })) return `❌ عندك غير ${p.inv[res]}.`;
    mine.storage[res] += n;
    return `📦 عطيتي ${n} ${RES[res].icon} للقبيلة.`;
  }

  if (!isChief(mine, jid)) return '🔒 هاد الأمر غير للقائد والنائب.';

  if (action === 'withdraw') {
    const res = findKey(RES, rest[0]);
    const n = /^\d+$/.test(rest[1] ?? '') ? Number(rest[1]) : 0;
    if (!res || !n) return '📦 هكا: .ark tribe withdraw wood 20';
    if (busy(world, mine)) return '⚔️ المخزن مسدود وقت الحرب.';
    if (!pay(mine.storage, { [res]: n })) return `❌ فالمخزن غير ${mine.storage[res]}.`;
    give(p.inv, { [res]: n });
    return `📤 خرجتي ${n} ${RES[res].icon}.`;
  }

  if (action === 'invite') {
    if (!target) return '👥 منشن العضو: .ark tribe invite @عضو';
    if (tribeOf(world, target)) return '❌ هاد العضو فقبيلة أخرى.';
    if (mine.members.length >= capacity(mine)) return '❌ القبيلة عامرة. طورها.';
    if (mine.requests.includes(target)) { addMember(world, mine, target); return { text: `✅ ${tag(target)} دخل لـ ${label(mine)}!`, mentions: [target] }; }
    if (!mine.invites.includes(target)) mine.invites = [...mine.invites, target].slice(-30);
    return { text: `📨 ${tag(target)} معروض عليك تدخل لقبيلة ${label(mine)}.\nقبل: .ark tribe join ${mine.name}`, mentions: [target] };
  }

  if (action === 'accept' || action === 'reject') {
    const who = target ?? (mine.requests.length === 1 ? mine.requests[0] : null);
    if (!who || !mine.requests.includes(who)) return '📩 ما كاينش طلب من هاد العضو. شوف .ark tribe members';
    if (action === 'reject') {
      mine.requests = mine.requests.filter(x => x !== who);
      return { text: `🚫 ترفض طلب ${tag(who)}.`, mentions: [who] };
    }
    if (mine.members.length >= capacity(mine)) return '❌ القبيلة عامرة.';
    if (busy(world, mine)) return '⚔️ ما يمكنش تزيد أعضاء وقت الحرب.';
    addMember(world, mine, who);
    return { text: `✅ ${tag(who)} دخل لقبيلة ${label(mine)}!`, mentions: [who] };
  }

  if (action === 'upgrade') {
    if (mine.level >= MAX_TRIBE_LEVEL) return '🌟 القبيلة فأعلى مستوى.';
    const l = mine.level;
    const cost = { wood: 100 * l, stone: 80 * l, iron: 20 * l };
    if (l >= 4) cost.rare = 2 * l;
    const xp = 100 * l;
    if (mine.xp < xp) return `⭐ خاص ${xp} XP للقبيلة (عندكم ${mine.xp}). ربحو حروب.`;
    const need = missing(mine.storage, cost);
    if (need) return `❌ التطوير ${costText(cost)} من المخزن الجماعي. خاصكم: ${need}`;
    pay(mine.storage, cost);
    mine.xp -= xp;
    mine.level++;
    return `⬆️ ${label(mine)} طلعات للمستوى ${mine.level}!\n👥 السعة ${capacity(mine)} | 🛡️ ${defensePoints(mine)}`;
  }

  if (action === 'walls') {
    if (mine.walls >= MAX_WALLS) return '🧱 السور كامل.';
    const cost = { stone: 60 * (mine.walls + 1), wood: 30 * (mine.walls + 1) };
    const need = missing(mine.storage, cost);
    if (need) return `❌ السور ${costText(cost)} من المخزن الجماعي. خاصكم: ${need}`;
    pay(mine.storage, cost);
    mine.walls++;
    return `🧱 السور ولا ${mine.walls}. 🛡️ دفاع القبيلة: ${defensePoints(mine)}`;
  }

  if (mine.leader !== jid) return '🔒 هاد الأمر غير للقائد.';

  if (action === 'deputy' || action === 'leader' || action === 'kick') {
    if (!target || target === jid || !mine.members.includes(target)) return '👥 منشن عضو من قبيلتك.';
    if (action === 'kick') {
      if (busy(world, mine)) return '⚔️ ما يمكنش تطرد وقت الحرب.';
      mine.members = mine.members.filter(m => m !== target);
      if (mine.deputy === target) mine.deputy = null;
      return { text: `🚪 ${tag(target)} تحيد من ${mine.name}.`, mentions: [target] };
    }
    if (action === 'deputy') mine.deputy = target;
    else { mine.leader = target; if (mine.deputy === target) mine.deputy = jid; }
    return { text: `${action === 'deputy' ? '🎖️ النائب' : '👑 القائد'} الجديد: ${tag(target)}`, mentions: [target] };
  }

  if (action === 'emblem') {
    if (!/^\p{Extended_Pictographic}/u.test(text)) return '🎨 هكا: .ark tribe emblem 🐺';
    mine.emblem = [...text].slice(0, 4).join('').trim();
    return `🎨 الشعار الجديد: ${label(mine)}`;
  }

  if (action === 'disband') {
    if (busy(world, mine)) return '⚔️ ما يمكنش تحل القبيلة وقت الحرب.';
    if (text !== mine.name) return `⚠️ غتمسح القبيلة والمخزن. للتأكيد: .ark tribe disband ${mine.name}`;
    for (const m of mine.members) if (world.players[m]) world.players[m].leftTribeAt = now;
    removeTribe(world, mine);
    return `💥 تحلات قبيلة ${mine.name}.`;
  }
  return HELP;
}

export function alliance(p, { world, jid, args, inGroup }) {
  if (!inGroup) return '🤝 التحالفات كتخدم غير فالمجموعات.';
  const mine = tribeOf(world, jid);
  if (!mine) return '🏕️ ما عندكش قبيلة.';
  const [first, ...rest] = args;
  const allies = mine.allies.map(id => world.tribes[id]);
  if (!first) {
    const waiting = mine.allyRequests.map(id => world.tribes[id]).filter(Boolean);
    return `🤝 *حلفاء ${mine.name}*: ${allies.map(label).join('، ') || '—'}
📩 طلبات: ${waiting.map(label).join('، ') || '—'}

.ark alliance اسم_القبيلة — طلب
.ark alliance accept/reject/break اسم_القبيلة`;
  }
  if (!isChief(mine, jid)) return '🔒 التحالف كيقررو القائد والنائب.';
  const action = ['accept', 'reject', 'break'].includes(first) ? first : 'ask';
  const other = tribeByName(world, action === 'ask' ? args.join(' ') : rest.join(' '));
  if (!other || other === mine) return '❌ ما لقيتش هاد القبيلة. شوف .ark tribe list';
  if (world.war) return '⚔️ التحالفات موقوفة حتى تسالي الحرب.';

  if (action === 'break') {
    if (!mine.allies.includes(other.id)) return '❌ ماشي حليف.';
    mine.allies = mine.allies.filter(id => id !== other.id);
    other.allies = other.allies.filter(id => id !== mine.id);
    return `💔 تفسخ التحالف بين ${label(mine)} و ${label(other)}.`;
  }
  if (action === 'reject') {
    mine.allyRequests = mine.allyRequests.filter(id => id !== other.id);
    return `🚫 ترفض تحالف ${other.name}.`;
  }
  if (mine.allies.includes(other.id)) return '🤝 راكم حلفاء من قبل.';
  if (mine.allies.length >= MAX_ALLIES || other.allies.length >= MAX_ALLIES) return `❌ كل قبيلة عندها حتى ${MAX_ALLIES} حلفاء.`;
  if (action === 'accept' || mine.allyRequests.includes(other.id)) {
    if (!mine.allyRequests.includes(other.id)) return '❌ ما صيفطوش طلب.';
    mine.allyRequests = mine.allyRequests.filter(id => id !== other.id);
    other.allyRequests = other.allyRequests.filter(id => id !== mine.id);
    mine.allies.push(other.id);
    other.allies.push(mine.id);
    return `🤝 *تحالف جديد!* ${label(mine)} + ${label(other)}`;
  }
  if (!other.allyRequests.includes(mine.id)) other.allyRequests.push(mine.id);
  return { text: `📨 ${label(mine)} طلبات التحالف مع ${label(other)}.\n${tag(other.leader)}: .ark alliance accept ${mine.name}`, mentions: [other.leader] };
}
