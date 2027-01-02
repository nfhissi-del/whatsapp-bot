// Turn-based tribe wars and the weekly knockout tournament, which is a series of those wars.
// One war at a time per chat, so ".ark war attack" can only mean one thing.
// Everything is synchronous; messages are pushed to `out` and sent after the change is saved.
import { MINUTE, SPECIES } from './data.js';
import {
  achievements, addXp, attackOf, between, chance, costText, defenseOf, dinoHp, dinoLabel, dinoReady, dinoSpeed,
  give, maxHp, mountOf, progress, waitText, weekOf
} from './player.js';
import { defensePoints, isChief, label, tag, tribeByName, tribeOf, tribeXp } from './tribes.js';

export const PENDING_MS = 10 * MINUTE;
export const LOBBY_MS = 2 * MINUTE;
export const TURN_MS = 90_000;
export const PAIR_MS = 60 * MINUTE;
export const SHIELD_MS = 30 * MINUTE;
export const MAX_FIGHTERS = 5;
export const MAX_HELPERS = 2;
const SKILL_WAIT = 2; // own turns to wait after a special skill
const REWARDED_PER_DAY = 5;
const LOOT = 0.15;

const other = side => side === 'a' ? 'b' : 'a';
const push = (out, text, mentions = []) => out.push({ text, mentions });
const sides = war => [war.a, war.b];
const alive = side => side.fighters.filter(f => f.hp > 0);
const everyone = war => sides(war).flatMap(s => s.fighters);
export const fighterOf = (war, jid) => everyone(war).find(f => f.jid === jid) ?? null;
const pairKey = (x, y) => [x, y].sort().join(':');
const bar = (v, max) => '▰'.repeat(Math.max(0, Math.ceil(v / max * 8))) + '▱'.repeat(8 - Math.max(0, Math.ceil(v / max * 8)));

function newSide(world, id) {
  const t = world.tribes[id];
  const wall = defensePoints(t);
  return { tribe: id, name: label(t), fighters: [], wall, wallMax: wall, score: 0, dealt: 0, help: false };
}

// The fighter's numbers are fixed when joining: nothing done later changes a battle
function enlist(world, war, sideKey, jid, dinoWord, helper = false) {
  const p = world.players[jid];
  let dino = mountOf(p);
  if (dinoWord) dino = /^\d+$/.test(dinoWord) ? p.dinos[Number(dinoWord) - 1] : null;
  if (!dinoReady(dino)) dino = null;
  const hp = maxHp(p) + (dino ? dinoHp(dino) : 0);
  war[sideKey].fighters.push({
    jid, side: sideKey, name: p.name, hp, max: hp, attack: attackOf(p, dino), defense: defenseOf(p, dino),
    speed: 10 + (dino ? dinoSpeed(dino) : 0), dino: dino ? { species: dino.species, label: dinoLabel(dino) } : null,
    skillWait: 0, guard: false, missed: 0, out: false, acted: false, helper
  });
  return war[sideKey].fighters.at(-1);
}

export function board(war, now) {
  const show = (s, n) => `${s.name}  |  🏅 ${s.score}\n🧱 السور ${s.wall}/${s.wallMax}\n` + (s.fighters.map((f, i) =>
    `${n ? `${i + 1}. ` : ''}${f.hp > 0 ? '' : '💀 '}${f.name}${f.helper ? ' 🤝' : ''}${f.dino ? ` + ${SPECIES[f.dino.species].icon}` : ''} ${bar(f.hp, f.max)} ${Math.max(0, f.hp)}`).join('\n') || 'حتى محارب');
  const time = war.state === 'fight' ? `\n⏱️ باقي ${waitText(Math.max(0, war.endsAt - now))}` : '';
  return `⚔️ *${war.match ? `البطولة — ${war.match}` : 'حرب القبائل'}*${time}\n\n${show(war.a, true)}\n\n🆚\n\n${show(war.b, true)}`;
}

function openLobby(war, now) {
  war.state = 'lobby';
  war.deadline = now + LOBBY_MS;
}

// Fastest first, one side after the other
function turnOrder(war) {
  const lines = sides(war).map(s => [...s.fighters].sort((x, y) => y.speed - x.speed));
  if ((lines[1][0]?.speed ?? 0) > (lines[0][0]?.speed ?? 0)) lines.reverse();
  const order = [];
  for (let i = 0; i < Math.max(lines[0].length, lines[1].length); i++) for (const line of lines) if (line[i]) order.push(line[i].jid);
  return order;
}

function begin(world, now, out) {
  const war = world.war;
  // A side with nobody loses by forfeit
  if (!war.a.fighters.length || !war.b.fighters.length) {
    const winner = war.a.fighters.length ? 'a' : war.b.fighters.length ? 'b' : null;
    return finish(world, winner, now, out, 'forfeit');
  }
  war.state = 'fight';
  war.endsAt = now + war.minutes * MINUTE;
  for (const f of everyone(war)) {
    const p = world.players[f.jid];
    p.stats.wars++;
    progress(p, 'war', 1, now);
  }
  war.order = turnOrder(war);
  war.turn = -1;
  push(out, `📣 *بدات المعركة!*\n\n${board(war, now)}`);
  nextTurn(world, now, out);
}

function nextTurn(world, now, out) {
  const war = world.war;
  for (const key of ['a', 'b']) if (!alive(war[key]).some(f => !f.out)) return finish(world, other(key), now, out, 'ko');
  if (now >= war.endsAt) return finish(world, byScore(war), now, out, 'time');
  let f;
  do {
    war.turn = (war.turn + 1) % war.order.length;
    f = fighterOf(war, war.order[war.turn]);
  } while (f.hp <= 0 || f.out);
  f.guard = false;
  if (f.skillWait) f.skillWait--;
  war.deadline = now + TURN_MS;
  const targets = war[other(f.side)].fighters.map((e, i) => e.hp > 0 ? `${i + 1}. ${e.name} (${e.hp})` : null).filter(Boolean);
  push(out, `🎯 دورك ${tag(f.jid)} (${TURN_MS / 1000} ثانية)
.ark war attack 1 | .ark war skill 1 | .ark war defend
الأعداء: ${targets.join(' | ')}`, [f.jid]);
}

const byScore = war => war.a.score > war.b.score ? 'a' : war.b.score > war.a.score ? 'b' : null;

function hit(war, attacker, target, mult) {
  const enemy = war[target.side];
  let damage = Math.round(attacker.attack * mult * between([85, 115]) / 100 * 60 / (60 + target.defense));
  if (target.guard) damage = Math.round(damage / 2);
  damage = Math.max(3, damage);
  // The tribe's wall takes half of every blow until it falls
  const absorbed = Math.min(enemy.wall, Math.floor(damage / 2));
  enemy.wall -= absorbed;
  const real = Math.min(target.hp, damage - absorbed);
  target.hp -= real;
  const mine = war[attacker.side];
  mine.score += real + absorbed;
  mine.dealt += real + absorbed;
  let text = `${real} ضرر${absorbed ? ` (🧱 السور شد ${absorbed})` : ''}`;
  if (target.hp <= 0) {
    mine.score += 50;
    text += `\n💀 ${target.name} طاح! (+50)`;
  }
  return { text, total: real + absorbed };
}

function act(world, jid, move, targetWord, now, out) {
  const war = world.war;
  const f = fighterOf(war, jid);
  if (!f) return push(out, '👀 ماشي مشارك فهاد الحرب.');
  if (war.order[war.turn] !== jid) return push(out, `⏳ ماشي دورك. دور ${fighterOf(war, war.order[war.turn]).name}.`);
  const p = world.players[jid];
  let text;
  if (move === 'defend') {
    f.guard = true;
    const regen = Math.min(f.max - f.hp, Math.round(f.max * 0.05));
    f.hp += regen;
    const side = war[f.side];
    const repair = Math.min(side.wallMax - side.wall, 10 + (p.skills.defense || 0) * 3);
    side.wall += repair;
    text = `🛡️ ${f.name} خدا وضعية الدفاع (+${regen} حياة، +${repair} سور)`;
  } else {
    const enemies = war[other(f.side)].fighters;
    const living = enemies.filter(e => e.hp > 0);
    const target = targetWord ? enemies[Number(targetWord) - 1] : living.length === 1 ? living[0] : null;
    if (!target || target.hp <= 0) return push(out, `🎯 اختار العدو برقمو: ${living.map(e => `${enemies.indexOf(e) + 1}. ${e.name}`).join(' | ')}`);
    let mult = 1;
    let name = '⚔️ هجم على';
    if (move === 'skill') {
      if (f.skillWait) return push(out, `⏳ المهارة كتعاود من بعد ${f.skillWait} دور. استعمل attack ولا defend.`);
      f.skillWait = SKILL_WAIT + 1;
      const s = f.dino && SPECIES[f.dino.species];
      mult = s ? s.mult : 1.4;
      name = `✨ استعمل *${s ? s.skill : 'ضربة الناجي'}* على`;
    }
    const critical = chance(10);
    const result = hit(war, f, target, critical ? mult * 1.5 : mult);
    p.stats.damage += result.total;
    text = `${f.name} ${name} ${target.name}${critical ? ' 💥 ضربة حرجة!' : ''}\n${result.text}`;
  }
  f.acted = true;
  f.missed = 0;
  push(out, text);
  nextTurn(world, now, out);
}

const today = now => new Date(now).toISOString().slice(0, 10);
const TITLES = [[1, '🗡️ المحاربون'], [5, '🔥 الفاتحون'], [10, '👑 أسياد الجزيرة']];

function finish(world, winnerKey, now, out, why) {
  const war = world.war;
  world.war = null;
  const winner = winnerKey ? world.tribes[war[winnerKey].tribe] : null;
  const loser = winnerKey ? world.tribes[war[other(winnerKey)].tribe] : null;
  const reason = { ko: 'طاحو جميع الأعداء', time: 'سالا الوقت', forfeit: 'ما حضرش الخصم', admin: 'وقفها المشرف', surrender: 'استسلام' }[why];
  let text = `🏁 *سالات الحرب!* (${reason})\n${war.a.name} ${war.a.score} - ${war.b.score} ${war.b.name}\n`;

  if (why === 'admin') {
    push(out, `${text}بلا جوائز.`);
    if (war.match) matchOver(world, war, null, now, out);
    return;
  }
  world.pairs[pairKey(war.a.tribe, war.b.tribe)] = now + PAIR_MS;

  if (!winner) {
    push(out, `${text}🤝 تعادل!`);
  } else {
    winner.wins++;
    loser.losses++;
    if (!war.match) loser.shieldUntil = now + SHIELD_MS;
    // Rewards need a real fight, and are limited each day, so friendly tribes can't farm them
    if (winner.rewards.day !== today(now)) winner.rewards = { day: today(now), n: 0 };
    const real = war[other(winnerKey)].dealt > 0 && winner.rewards.n < REWARDED_PER_DAY;
    text += `\n🏆 الفائز: *${label(winner)}*`;
    for (const [wins, title] of TITLES) {
      if (winner.wins >= wins && !winner.titles.includes(title)) { winner.titles.push(title); text += `\n🎗️ لقب جديد: ${title}`; }
    }
    if (real) {
      winner.rewards.n++;
      tribeXp(winner, 150);
      tribeXp(loser, 40);
      const loot = {};
      // A tournament match takes nothing from the loser's storage
      if (!war.match) {
        for (const [res, n] of Object.entries(loser.storage)) {
          const taken = Math.floor(n * LOOT);
          if (taken) { loot[res] = taken; loser.storage[res] -= taken; }
        }
      }
      give(winner.storage, loot);
      const prize = { iron: 20, rare: 2 };
      give(winner.storage, prize);
      text += `\n🎁 للمخزن: ${costText(prize)}${Object.keys(loot).length ? `\n💰 غنيمة من ${loser.name}: ${costText(loot)}` : ''}`;
    } else {
      text += '\nبلا جوائز (ما كانش قتال حقيقي ولا وصلتو لحد اليوم).';
    }
    for (const f of everyone(war)) {
      const p = world.players[f.jid];
      if (!p || !f.acted) continue;
      const won = f.side === winnerKey;
      if (won) p.stats.warWins++;
      if (real) { const up = addXp(p, won ? 150 : 40); if (up) text += `\n${p.name}:${up}`; }
      const extra = achievements(p);
      if (extra) text += `\n${p.name}:${extra}`;
    }
    if (real) text += '\n✨ المشاركين: الفايزين +150 XP، الخاسرين +40 XP';
    push(out, text);
  }
  if (war.match) matchOver(world, war, winner?.id ?? null, now, out);
}

// Moves a war along when its time is up. Returns the next moment something will happen, or null
export function tickWar(world, now, out) {
  const war = world.war;
  if (war && war.deadline <= now) {
    if (war.state === 'pending') {
      world.war = null;
      push(out, `⌛ ${war.b.name} ما جاوبوش على التحدي. تلغات الحرب.`);
    } else if (war.state === 'lobby') {
      begin(world, now, out);
    } else {
      // One missed turn at a time, so a restart does not play the whole war by itself
      const f = fighterOf(war, war.order[war.turn]);
      f.missed++;
      f.guard = true;
      if (f.missed >= 2) { f.out = true; push(out, `⌛ ${f.name} غاب على دورين وخرج من المعركة.`); }
      else push(out, `⌛ ${f.name} فات دورو (دفاع أوتوماتيكي).`);
      nextTurn(world, now, out);
    }
  } else if (war?.state === 'fight' && war.endsAt <= now) {
    finish(world, byScore(war), now, out, 'time');
  }
  const next = world.war;
  if (!next) return null;
  return next.state === 'fight' ? Math.min(next.deadline, next.endsAt) : next.deadline;
}

const HELP = `⚔️ *حروب القبائل*
.ark war declare القبيلة 15 — تحدي (المدة 5-60 دقيقة)
.ark war accept | reject
.ark war join [رقم الديناصور]
.ark war start — بدا دابا
.ark war attack 1 | skill 1 | defend
.ark war status | help | surrender

📜 القواعد: حتى ${MAX_FIGHTERS} محاربين لكل قبيلة + ${MAX_HELPERS} من الحلفاء، ${TURN_MS / 1000} ثانية لكل دور، السور كيشد نص الضربة. الفوز: طيحو الأعداء كاملين ولا أكبر نقاط فالوقت. الغنيمة ${LOOT * 100}% من مخزن الخاسر.`;

export function warCommand(p, { world, jid, args, now, inGroup, out }) {
  if (!inGroup) return '⚔️ الحروب كتخدم غير فالمجموعات.';
  const [action, ...rest] = args;
  const war = world.war;
  const mine = tribeOf(world, jid);

  if (!action || action === 'rules') return war ? board(war, now) : HELP;
  if (action === 'status') return war ? board(war, now) : '🕊️ ما كاين حتى حرب دابا.';

  if (action === 'declare') {
    if (!mine || !isChief(mine, jid)) return '🔒 إعلان الحرب للقائد والنائب.';
    if (war) return '⚔️ كاينة حرب دابا فالمجموعة، تسناو تسالي.';
    if (world.tournament?.state === 'running') return '🏆 البطولة خدامة، ما كاين حروب حتى تسالي.';
    const minutes = /^\d+$/.test(rest.at(-1) ?? '') ? Number(rest.pop()) : 15;
    if (minutes < 5 || minutes > 60) return '⏱️ المدة من 5 حتى 60 دقيقة.';
    const enemy = tribeByName(world, rest.join(' '));
    if (!enemy || enemy === mine) return '❌ هكا: .ark war declare اسم_القبيلة 15';
    if (mine.allies.includes(enemy.id)) return '🤝 ما تقدرش تحارب حليف.';
    if (enemy.shieldUntil > now) return `🛡️ ${enemy.name} عندها حماية ${waitText(enemy.shieldUntil - now)}.`;
    const pair = world.pairs[pairKey(mine.id, enemy.id)] - now;
    if (pair > 0) return `⏳ تحاربتو قريب، تسناو ${waitText(pair)}.`;
    // Declaring a war gives up the tribe's own shield
    mine.shieldUntil = 0;
    world.war = { state: 'pending', deadline: now + PENDING_MS, minutes, a: newSide(world, mine.id), b: newSide(world, enemy.id), match: null };
    enlist(world, world.war, 'a', jid);
    return {
      text: `📢 *إعلان حرب!* ⚔️\n${label(mine)} كتتحدى ${label(enemy)}\n⏱️ المدة: ${minutes} دقيقة | 🧱 ${world.war.a.wall} ضد ${world.war.b.wall}\n💰 الغنيمة: ${LOOT * 100}% من مخزن الخاسر\n\n${tag(enemy.leader)} عندك ${PENDING_MS / MINUTE} دقايق: .ark war accept ولا .ark war reject`,
      mentions: [enemy.leader, ...(enemy.deputy ? [enemy.deputy] : [])]
    };
  }

  if (!war) return '🕊️ ما كاين حتى حرب دابا.';

  if (action === 'accept' || action === 'reject') {
    if (war.state !== 'pending') return '❌ ما كاين حتى تحدي كيتسنى.';
    const enemy = world.tribes[war.b.tribe];
    if (!isChief(enemy, jid)) return '🔒 غير قائد ولا نائب القبيلة لي تحدّات.';
    if (action === 'reject') { world.war = null; return `🚫 ${war.b.name} رفضو التحدي.`; }
    openLobby(war, now);
    enlist(world, war, 'b', jid);
    return `🔥 *${war.b.name} قبلو التحدي!*\nعندكم ${LOBBY_MS / MINUTE} دقايق: .ark war join [رقم الديناصور]\nولا القائد يبدا دابا: .ark war start`;
  }

  if (action === 'join') {
    if (war.state !== 'lobby') return '❌ التسجيل فالحرب مسدود.';
    if (fighterOf(war, jid)) return '✅ راك مسجل.';
    if (!mine) return '🏕️ خاصك تكون فقبيلة.';
    let key = ['a', 'b'].find(k => war[k].tribe === mine.id);
    let helper = false;
    if (!key) {
      const called = ['a', 'b'].filter(k => war[k].help && world.tribes[war[k].tribe].allies.includes(mine.id));
      if (called.length !== 1) return '❌ قبيلتك ماشي فهاد الحرب وما عيطو ليكم كحلفاء.';
      key = called[0];
      helper = true;
    }
    const count = war[key].fighters.filter(f => f.helper === helper).length;
    if (count >= (helper ? MAX_HELPERS : MAX_FIGHTERS)) return '❌ البلايص عامرة.';
    const f = enlist(world, war, key, jid, rest[0], helper);
    return `🪖 ${f.name} دخل مع ${war[key].name}${f.dino ? ` ومعاه ${f.dino.label}` : ''}\n❤️ ${f.hp} | ⚔️ ${f.attack} | 🛡️ ${f.defense}`;
  }

  const key = mine && ['a', 'b'].find(k => war[k].tribe === mine.id);

  if (action === 'help') {
    if (!key || !isChief(mine, jid)) return '🔒 طلب المساعدة للقائد والنائب ديال قبيلة فالحرب.';
    if (war.match) return '🏆 ما كاين حلفاء فالبطولة.';
    if (war.state !== 'lobby') return '❌ المساعدة كتطلب فمرحلة التسجيل.';
    const allies = mine.allies.map(id => world.tribes[id]);
    if (!allies.length) return '🤝 ما عندكمش حلفاء.';
    war[key].help = true;
    return { text: `🆘 ${label(mine)} كتطلب المساعدة من ${allies.map(label).join('، ')}!\n.ark war join`, mentions: allies.flatMap(t => t.members) };
  }

  if (action === 'start') {
    if (war.state !== 'lobby' || !key || !isChief(mine, jid)) return '🔒 غير قائد ولا نائب فمرحلة التسجيل.';
    if (!war.a.fighters.length || !war.b.fighters.length) return '❌ خاص محارب واحد على الأقل من كل جهة.';
    // The other side keeps its time to join
    war.ready = [...new Set([...(war.ready ?? []), key])];
    if (war.ready.length < 2) return `✅ ${mine.name} واجدين. كنتسناو الخصم: .ark war start`;
    return begin(world, now, out);
  }

  if (action === 'surrender') {
    if (!key || !isChief(mine, jid)) return '🔒 غير القائد ولا النائب.';
    if (war.state !== 'fight') return '❌ المعركة مازال ما بداتش.';
    // Rewards still need the surrendering side to have struck at least once
    return finish(world, other(key), now, out, 'surrender');
  }

  if (['attack', 'skill', 'defend'].includes(action)) {
    if (war.state !== 'fight') return '❌ المعركة مازال ما بداتش. الهجوم غير وسط الحرب.';
    return act(world, jid, action, rest[0], now, out);
  }
  return HELP;
}

export function stopWar(world, now, out) {
  if (!world.war) return '🕊️ ما كاين حتى حرب.';
  finish(world, null, now, out, 'admin');
}

// ---------- Tournament ----------

const roundName = n => n <= 2 ? 'النهائي' : n <= 4 ? 'نصف النهائي' : 'ربع النهائي';

function openMatch(world, now, out) {
  const t = world.tournament;
  // A team without an opponent passes straight on
  while (t.queue.length === 1 || (t.queue.length === 0 && t.winners.length > 1)) {
    if (t.queue.length === 1) t.winners.push(t.queue.shift());
    else { t.queue = t.winners; t.winners = []; }
  }
  if (!t.queue.length) return champion(world, t.winners[0], now, out);
  const [x, y] = t.queue.splice(0, 2);
  const match = roundName(t.queue.length + t.winners.length * 2 + 2);
  world.war = { state: 'lobby', deadline: now + LOBBY_MS, minutes: 10, a: newSide(world, x), b: newSide(world, y), match };
  const a = world.tribes[x];
  const b = world.tribes[y];
  push(out, `🏆 *${match}*: ${label(a)} 🆚 ${label(b)}\nعندكم ${LOBBY_MS / MINUTE} دقايق: .ark war join [رقم الديناصور]`,
    [...a.members, ...b.members]);
}

function matchOver(world, war, winnerId, now, out) {
  const t = world.tournament;
  if (!t || t.state !== 'running') return;
  // A draw or a stopped match: the higher scorer, then the higher tribe level, goes on
  const rank = id => [war.a.tribe === id ? war.a.score : war.b.score, world.tribes[id].level, world.tribes[id].wins];
  const pair = [war.a.tribe, war.b.tribe].sort((x, y) => {
    const [i, j] = [rank(x), rank(y)];
    return j[0] - i[0] || j[1] - i[1] || j[2] - i[2];
  });
  t.winners.push(winnerId ?? pair[0]);
  if (war.a.dealt + war.b.dealt > 0) t.fought = true;
  openMatch(world, now, out);
}

function champion(world, id, now, out) {
  const t = world.tribes[id];
  world.tournament.state = 'done';
  // Nobody fought a single match: no champion and no prizes
  if (!world.tournament.fought) return push(out, '🏆 سالات البطولة بلا حتى قتال: ما كاين لا بطل لا جوائز.');
  world.tournament.champion = id;
  t.championships++;
  if (!t.titles.includes('🏝️ بطل الجزيرة')) t.titles.push('🏝️ بطل الجزيرة');
  const prize = { wood: 300, stone: 300, iron: 100, rare: 15 };
  give(t.storage, prize);
  tribeXp(t, 500);
  let extra = '';
  for (const jid of t.members) {
    const p = world.players[jid];
    p.stats.champion++;
    if (!p.titles.includes('🏝️ بطل الجزيرة')) p.titles.push('🏝️ بطل الجزيرة');
    const up = addXp(p, 300);
    if (up) extra += `\n${p.name}:${up}`;
  }
  world.champions = [...world.champions, { week: world.tournament.week, name: label(t) }].slice(-20);
  push(out, `🎆🏆 *بطل الجزيرة: ${label(t)}* 🏆🎆\n🎁 للمخزن: ${costText(prize)}\n✨ +300 XP لكل عضو${extra}`, t.members);
}

export function tournamentCommand(p, { world, jid, args, now, inGroup, out, admin }) {
  if (!inGroup) return '🏆 البطولة كتخدم غير فالمجموعات.';
  const week = weekOf(now);
  if (world.tournament?.state !== 'running' && world.tournament?.week !== week) {
    world.tournament = { week, state: 'open', teams: [], queue: [], winners: [], champion: null };
  }
  const t = world.tournament;
  const [action] = args;
  const names = ids => ids.map(id => world.tribes[id]).filter(Boolean).map(label).join('\n') || '—';

  if (action === 'register') {
    const mine = tribeOf(world, jid);
    if (!mine || !isChief(mine, jid)) return '🔒 التسجيل للقائد والنائب.';
    if (t.state !== 'open') return '❌ التسجيل سالا لهاد الأسبوع.';
    if (t.teams.includes(mine.id)) return '✅ قبيلتك مسجلة.';
    if (t.teams.length >= 8) return '❌ البطولة عامرة (8).';
    t.teams.push(mine.id);
    return `📝 ${label(mine)} تسجلات فبطولة الأسبوع (${t.teams.length}/8).`;
  }
  if (action === 'start') {
    if (!admin) return '🔒 بدا البطولة غير لمشرف المجموعة.';
    if (t.state !== 'open') return '❌ البطولة ديال هاد الأسبوع بدات ولا سالات.';
    if (world.war) return '⚔️ تسناو الحرب تسالي.';
    if (t.teams.length < 2) return '❌ خاص على الأقل جوج قبائل مسجلين.';
    t.state = 'running';
    t.queue = [...t.teams].sort(() => Math.random() - 0.5);
    t.winners = [];
    push(out, `🏆 *انطلقت بطولة الأسبوع!* (خروج المغلوب)\n${names(t.queue)}`);
    return openMatch(world, now, out);
  }
  const state = { open: 'التسجيل مفتوح', running: 'خدامة', done: 'سالات' }[t.state];
  const history = world.champions.slice(-5).reverse().map(c => `${c.week}: ${c.name}`).join('\n');
  return `🏆 *البطولة الأسبوعية* (${t.week})
الحالة: ${state}
القبائل:
${names(t.teams)}${t.champion ? `\n👑 البطل: ${names([t.champion])}` : ''}

.ark tournament register — تسجيل القبيلة
.ark tournament start — للمشرف${history ? `\n\n📜 الأبطال:\n${history}` : ''}`;
}
