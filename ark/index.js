// TITAN ARK: the ".ark" command. A game of its own: its data, rules and timers live in this folder.
import { contextOf, isGroup, targetOf } from '../util.js';
import { isBotAdmin, isOwner, senderIds } from '../permissions.js';
import { RES } from './data.js';
import {
  addXp, findKey, newPlayer, passTime, powerOf
} from './player.js';
import * as solo from './solo.js';
import { loadArk, saveArk, worldOf } from './state.js';
import { alliance, label, removeTribe, tag, tribeCommand, tribeOf } from './tribes.js';
import { stopWar, tickWar, tournamentCommand, warCommand } from './war.js';

const HELP = `🦖 *TITAN ARK — Survival World*

👤 .ark profile | inventory | name <سمية>
🗺️ .ark explore 1..6
📜 .ark missions | claim
🧠 .ark skills
🍽️ .ark eat | heal

🦖 *الديناصورات*
.ark dinos | tame | feed 1 | ride 1
.ark dino upgrade 1 | name | send | collect

🏗️ *البناء والصناعة*
.ark build | craft | base | resources

🏕️ *القبائل*
.ark tribe (create, invite, join, leave, members, upgrade...)
.ark alliance

⚔️ *الحروب*
.ark war (declare, accept, status, attack, defend)

🏆 *البطولات*
.ark tournament | ranking | leaderboard

🛠️ للمشرفين: .ark admin`;

const STORY = `🌴 *فقتي فجزيرة غامضة...*
أصوات ديناصورات من بعيد، وما عندك والو من غير يديك. جمع، روّض، بني، كوّن قبيلة وسيطر على الجزيرة!
بدا بـ: .ark explore 1`;

const SOLO = {
  profile: solo.profile, me: solo.profile, inventory: solo.inventory, inv: solo.inventory, explore: solo.explore,
  tame: solo.tame, dinos: solo.dinos, dino: solo.dino, feed: solo.feed, ride: solo.ride, build: solo.build,
  base: solo.base, resources: solo.resources, craft: solo.craft, missions: solo.missions, eat: solo.eat,
  heal: solo.heal, skill: solo.skills, skills: solo.skills, name: solo.rename
};
const SOCIAL = { tribe: tribeCommand, alliance, war: warCommand, tournament: tournamentCommand };

const top = (entries, value, show, n = 5) => {
  const list = entries.map(e => [e, value(e)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
  return list.map(([e, v], i) => `${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} ${show(e)} — ${v}`).join('\n') || '—';
};

function leaderboard(world) {
  const players = Object.values(world.players);
  const name = p => p.name;
  return `🏆 *ترتيب اللاعبين*
💪 *أقوى لاعب*
${top(players, powerOf, name)}

⭐ *أعلى مستوى*
${top(players, p => p.level, name)}

🦖 *أفضل مروض*
${top(players, p => p.stats.tame, name, 3)}

⚔️ *أكثر مشاركة فالحروب*
${top(players, p => p.stats.wars, name, 3)}`;
}

function ranking(world) {
  const tribes = Object.values(world.tribes);
  const members = t => t.members.map(m => world.players[m]).filter(Boolean);
  const leader = t => world.players[t.leader]?.name ?? '—';
  return `🏕️ *ترتيب القبائل*
💪 *أقوى قبيلة*
${top(tribes, t => members(t).reduce((s, p) => s + powerOf(p), 0) + t.level * 50, label)}

🏆 *أكثر انتصارات*
${top(tribes, t => t.wins, label)}

👑 *أفضل قائد* (انتصارات ×3 + بطولات ×10)
${top(tribes, t => t.wins * 3 + t.championships * 10, t => `${leader(t)} (${t.name})`, 3)}

🏝️ *أبطال البطولات*
${world.champions.slice(-5).reverse().map(c => `${c.week}: ${c.name}`).join('\n') || '—'}`;
}

const ADMIN_HELP = `🛠️ *إدارة TITAN ARK*
.ark admin on | off — تشغيل/إيقاف اللعبة فالمجموعة
.ark admin endwar — وقف الحرب
.ark tournament start — بدا البطولة
للمالك وأدمن البوت:
.ark admin give @عضو wood 100
.ark admin reset @عضو`;

// staff: the bot's owner and admins. admin: staff or an admin of this group
function adminCommand(world, { args, target, staff, admin, now, out }) {
  if (!admin) return '🔒 غير لمشرفي المجموعة.';
  const [action, ...rest] = args;
  if (action === 'on' || action === 'off') {
    world.off = action === 'off';
    return world.off ? '⏸️ TITAN ARK توقفات فهاد المجموعة.' : '▶️ TITAN ARK خدامة.';
  }
  if (action === 'endwar') return stopWar(world, now, out);
  if (action !== 'give' && action !== 'reset') return ADMIN_HELP;
  // Resources and deletion are not a group admin's to decide: they would decide who wins
  if (!staff) return '🔒 غير لمالك البوت وأدمن البوت.';
  const player = target && world.players[target];
  if (!player) return '👤 منشن لاعب عندو شخصية.';
  if (action === 'reset') {
    if (world.war || world.tournament?.state === 'running') return '⚔️ تسنى الحرب ولا البطولة تسالي.';
    const tribe = tribeOf(world, target);
    if (tribe) {
      tribe.members = tribe.members.filter(m => m !== target);
      if (tribe.deputy === target) tribe.deputy = null;
      if (!tribe.members.length) removeTribe(world, tribe);
      else if (tribe.leader === target) { tribe.leader = tribe.deputy ?? tribe.members[0]; tribe.deputy = null; }
    }
    delete world.players[target];
    return { text: `🧹 تمسحات شخصية ${tag(target)}.`, mentions: [target] };
  }
  // rest[0] is the mention itself
  const words = rest.filter(w => !w.startsWith('@'));
  const n = /^\d{1,6}$/.test(words[1] ?? '') ? Number(words[1]) : 0;
  if (!n) return ADMIN_HELP;
  if (words[0] === 'xp') return { text: `🎁 +${n} XP لـ ${tag(target)}${addXp(player, Math.min(n, 5000))}`, mentions: [target] };
  const res = findKey(RES, words[0]);
  if (!res) return ADMIN_HELP;
  player.inv[res] += n;
  return { text: `🎁 ${tag(target)} خدا ${n} ${RES[res].icon}`, mentions: [target] };
}

// ---------- Timers ----------

let socket;
const timers = new Map();

async function send(chat, messages) {
  for (const m of messages) {
    await socket.sendMessage(chat, { text: m.text, mentions: m.mentions ?? [] })
      .catch(err => console.log('TITAN ARK send error:', err.message));
  }
}

// Wakes the chat when its war needs it: a turn that ran out, a lobby that closes
function schedule(chat, at) {
  clearTimeout(timers.get(chat));
  timers.delete(chat);
  if (!at) return;
  const timer = setTimeout(async () => {
    try {
      const db = await loadArk();
      const out = [];
      const next = tickWar(worldOf(db, chat), Date.now(), out);
      await saveArk(db);
      schedule(chat, next);
      await send(chat, out);
    } catch (err) {
      console.log('TITAN ARK timer error:', err.message);
    }
  }, Math.max(100, at - Date.now()));
  timer.unref?.();
  timers.set(chat, timer);
}

// After a restart or a reconnect, wars that were running go on
export async function resumeArk(sock) {
  socket = sock;
  const db = await loadArk();
  for (const [chat, world] of Object.entries(db.worlds)) if (world.war) schedule(chat, Date.now() + 5000);
}

export function stopTimers() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

// A group admin, by either of the ids WhatsApp uses for one person
async function groupAdmin(sock, chat, ids) {
  try {
    const { participants } = await sock.groupMetadata(chat);
    return participants.some(m => m.admin && [m.id, m.lid, m.phoneNumber].some(id => id && ids.includes(id)));
  } catch (err) {
    console.log('TITAN ARK group info error:', err.message);
    return false;
  }
}

export async function handleArk({ sock, msg, content, chat, sender, args, say }) {
  socket = sock;
  const words = args.split(/\s+/).filter(Boolean);
  const command = (words.shift() ?? '').toLowerCase();
  // Sub-commands are English words, typed in any case
  if (words.length && command !== 'name') words[0] = words[0].toLowerCase();
  const jid = sender.replace(/:\d+(?=@)/, '');
  const inGroup = isGroup(chat);
  let target = contextOf(content) ? targetOf(content) : null;

  if (!command || command === 'help' || command === 'menu') return say(HELP);

  // Anything that needs WhatsApp is asked before the game's data is touched
  let staff = false;
  let admin = false;
  if (command === 'admin' || (command === 'tournament' && words[0] === 'start')) {
    const ids = await senderIds(sock, msg);
    staff = isOwner(ids) || await isBotAdmin(ids);
    admin = staff || (inGroup && await groupAdmin(sock, chat, ids));
  }
  if (target && inGroup && command === 'tribe' && words[0] === 'invite') {
    const { participants } = await sock.groupMetadata(chat);
    if (!participants.some(m => [m.id, m.lid, m.phoneNumber].includes(target))) return say('❌ هاد العضو ماشي فالمجموعة.');
    if ([sock.user?.id, sock.user?.lid].some(id => id?.replace(/:\d+(?=@)/, '') === target)) return say('🤖 أنا غير الحكم.');
  }

  const db = await loadArk();
  // From here to the save nothing waits, so two messages at once can't spend the same thing twice
  const now = Date.now();
  const world = worldOf(db, chat);
  if (world.off && command !== 'admin') return say('⏸️ TITAN ARK موقفة فهاد المجموعة.');
  const out = [];
  // A turn that ran out is settled before this message is read
  tickWar(world, now, out);

  const known = ['leaderboard', 'ranking', 'admin'].includes(command) || Object.hasOwn(SOLO, command) || Object.hasOwn(SOCIAL, command) || command === 'start';
  let reply;
  if (!known) {
    reply = '❓ أمر ما معروفش. كتب .ark help';
  } else if (command === 'leaderboard') {
    reply = leaderboard(world);
  } else if (command === 'ranking') {
    reply = ranking(world);
  } else if (command === 'admin') {
    reply = adminCommand(world, { args: words, target, staff, admin, now, out });
  } else {
    let p = world.players[jid];
    if (!p) {
      p = world.players[jid] = newPlayer(command === 'start' && words.length ? words.join(' ') : msg.pushName, now);
      out.push({ text: STORY });
    }
    passTime(p, now);
    if (command === 'start') reply = solo.profile(p, { tribe: tribeOf(world, jid) });
    else {
      const run = Object.hasOwn(SOLO, command) ? SOLO[command] : SOCIAL[command];
      reply = run(p, { world, jid, args: words, target, inGroup, now, out, admin, tribe: tribeOf(world, jid) });
    }
  }
  if (reply) out.unshift(typeof reply === 'string' ? { text: reply } : reply);
  // The story of a new survivor reads before the first result
  const story = out.findIndex(m => m.text === STORY);
  if (story > 0) out.unshift(...out.splice(story, 1));

  const next = tickWar(world, now, out);
  await saveArk(db);
  schedule(chat, next);
  await send(chat, out);
}
