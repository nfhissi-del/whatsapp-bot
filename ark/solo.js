// What one survivor does: explore, tame, care for dinosaurs, build, craft, missions.
// Every action is synchronous: it checks and spends with nothing in between, so nothing is spent twice.
import { ACHIEVEMENTS, HOMES, ITEMS, MINUTE, MISSIONS, PARTS, REGIONS, RES, SKILLS, SKILL_MAX, SPECIES } from './data.js';
import {
  achievements, addXp, attackOf, baseCapacity, baseDefense, between, chance, cleanName, costText, defenseOf, die,
  dinoHp, dinoLabel, dinoPower, dinoReady, dinoSlots, dinoSpeed, findKey, give, lootText, maxEnergy, maxHp,
  missing, missionsOf, mountOf, pay, pick, powerOf, progress, stored, waitText, xpNeeded
} from './player.js';

export const EXPLORE_MS = MINUTE;
export const TAME_MS = 20_000;
export const JOB_MS = 30 * MINUTE;
export const ENCOUNTER_MS = 15 * MINUTE;
export const EAT_MS = 10_000;

const cooling = (p, key, ms, now) => {
  const left = (p.wait[key] || 0) - now;
  if (left > 0) return left;
  p.wait[key] = now + ms;
  return 0;
};

const bar = (value, max) => {
  const full = Math.max(0, Math.min(10, Math.round(value / max * 10)));
  return '▰'.repeat(full) + '▱'.repeat(10 - full);
};

// The dinosaur meant by a number from the list; with one dinosaur the number may be left out
function dinoArg(p, word) {
  if (!word) return p.dinos.length === 1 ? p.dinos[0] : mountOf(p);
  return /^\d+$/.test(word) ? p.dinos[Number(word) - 1] ?? null : p.dinos.find(d => d.name === word) ?? null;
}
const NO_DINO = '🦖 كتب رقم الديناصور من .ark dinos';

export function profile(p, { tribe }) {
  const skills = Object.entries(SKILLS).map(([k, s]) => `${s.icon} ${s.name} ${p.skills[k] || 0}`).join(' | ');
  const got = ACHIEVEMENTS.filter(a => p.achievements.includes(a.id)).map(a => `${a.icon} ${a.name}`).join('، ') || 'مازال والو';
  const mount = mountOf(p);
  return `👤 *${p.name}*${p.titles.length ? `\n🎗️ ${p.titles.join(' ')}` : ''}
⭐ المستوى ${p.level} — ${p.xp}/${xpNeeded(p.level)} XP
❤️ ${bar(p.hp, maxHp(p))} ${p.hp}/${maxHp(p)}
⚡ ${bar(p.energy, maxEnergy(p))} ${p.energy}/${maxEnergy(p)}
💪 القوة ${powerOf(p)} | ⚔️ ${attackOf(p, null)} | 🛡️ ${defenseOf(p, null)}
🏕️ القبيلة: ${tribe ? `${tribe.emblem} ${tribe.name}` : 'بلا قبيلة'}
🐾 راكب: ${mount ? dinoLabel(mount) : '—'}

🧠 المهارات (${p.points} نقطة)
${skills}

📊 استكشاف ${p.stats.explore} | ترويض ${p.stats.tame} | حروب ${p.stats.wars} | انتصارات ${p.stats.warWins}
🏅 ${got}`;
}

export function inventory(p) {
  const res = Object.entries(RES).map(([k, r]) => `${r.icon} ${r.name}: ${p.inv[k]}`).join('\n');
  const items = Object.entries(p.items).map(([k, n]) => `${ITEMS[k].icon} ${ITEMS[k].name}${ITEMS[k].once ? '' : ` ×${n}`}`).join('، ');
  return `🎒 *جرد ${p.name}*\n\n${res}\n\n🧰 ${items || 'ما عندك حتى أداة'}\n\n🍽️ .ark eat | 🧪 .ark heal`;
}

const regionList = p => Object.values(REGIONS).map((r, i) =>
  `${i + 1}. ${r.icon} ${r.name} — ⚡${r.energy}${p.level < r.level ? ` 🔒 مستوى ${r.level}` : ''}`).join('\n');

const EVENTS = [
  { text: '📦 لقيتي صندوق إمدادات طاح من السما!', loot: { wood: 20, stone: 15, iron: 5 } },
  { text: '🏛️ لقيتي أطلال قديمة فيها كنز!', loot: { rare: 3, iron: 8 } },
  { text: '☄️ نيزك طاح حداك!', loot: { rare: 5, stone: 20 } },
  { text: '🍯 لقيتي عش مليان أكل!', loot: { food: 20, meat: 10 } },
  { text: '🌪️ عاصفة قوية! عييتي بزاف.', energy: -10 },
  { text: '💧 لقيتي عين ماء سحرية!', energy: 25, hp: 25 }
];

export function explore(p, { args, now }) {
  const word = args[0];
  const key = findKey(REGIONS, word);
  if (!key) return `🗺️ *جزيرة TITAN*\n\n${regionList(p)}\n\nكتب: .ark explore 1`;
  const r = REGIONS[key];
  if (p.level < r.level) return `🔒 ${r.name} خاصها المستوى ${r.level}.`;
  let mount = mountOf(p);
  if (!dinoReady(mount)) mount = null;
  const flies = mount?.species === 'pteranodon';
  const energy = flies ? Math.ceil(r.energy / 2) : r.energy;
  if (p.energy < energy) return `⚡ ما عندكش الطاقة (خاصك ${energy}). كل .ark eat ولا ارتاح.`;
  const speedUp = mount ? Math.min(0.5, dinoSpeed(mount) / 60) : 0;
  const left = cooling(p, 'explore', Math.round(EXPLORE_MS * (1 - speedUp)), now);
  if (left) return `⏳ تسنى ${waitText(left)}.`;

  if (p.energy === maxEnergy(p)) p.energyAt = now;
  p.energy -= energy;
  const bonus = 1 + (p.skills.gather || 0) * 0.1;
  const tools = { wood: 'axe', stone: 'pickaxe', iron: 'pickaxe', fiber: 'sickle' };
  const loot = {};
  for (const [res, range] of Object.entries(r.loot)) {
    let n = between(range) * bonus;
    if (p.items[tools[res]]) n *= 1.5;
    if (mount && SPECIES[mount.species].gather.includes(res)) n += dinoPower(mount) / 2;
    loot[res] = Math.round(n);
  }
  if (chance(r.rare)) loot.rare = (loot.rare || 0) + between([1, 3]);
  give(p.inv, loot);
  const total = Object.values(loot).reduce((a, b) => a + b, 0);
  p.stats.explore++;
  p.stats.gathered += total;
  progress(p, 'explore', 1, now);
  progress(p, 'gather', total, now);

  let text = `${r.icon} *${r.name}*${mount ? ` — مع ${mount.name}` : ''}\n${lootText(loot)}\n✨ +${r.xp} XP${addXp(p, r.xp)}`;

  if (chance(12)) {
    const event = pick(EVENTS);
    text += `\n\n🎲 ${event.text}`;
    if (event.loot) { give(p.inv, event.loot); text += ` ${costText(event.loot)}`; }
    if (event.energy) p.energy = Math.max(0, Math.min(maxEnergy(p), p.energy + event.energy));
    if (event.hp) p.hp = Math.min(maxHp(p), p.hp + event.hp);
  }

  if (chance(r.risk)) {
    const guard = defenseOf(p, mount);
    const hurt = Math.max(1, Math.round(between(r.dmg) * 60 / (60 + guard) * (mount?.species === 'ankylosaurus' ? 0.6 : 1)));
    if (p.hp === maxHp(p)) p.hpAt = now;
    p.hp -= hurt;
    text += `\n\n🩸 تهجم عليك مخلوق: -${hurt} حياة (${Math.max(0, p.hp)}/${maxHp(p)})`;
    if (p.hp <= 0) return text + die(p) + achievements(p);
  }

  if (!p.encounter && chance(35)) {
    const species = pick(r.dinos);
    const level = between([1, Math.min(p.level + 2, 30)]);
    p.encounter = { species, level, progress: 0, until: now + ENCOUNTER_MS };
    const s = SPECIES[species];
    text += `\n\n👀 *بان ليك ${s.icon} ${s.name} (${s.ar}) Lv${level}!*\nكياكل ${RES[s.diet].icon} ${RES[s.diet].name}. روّضو: .ark tame`;
  }
  return text + achievements(p);
}

export function tame(p, { args, now }) {
  const e = p.encounter;
  if (!e) return '👀 ما كاين حتى ديناصور قدامك. استكشف: .ark explore';
  const s = SPECIES[e.species];
  if (args[0] === 'leave') { p.encounter = null; return `👋 خليتي ${s.name} يمشي.`; }
  if (p.dinos.length >= dinoSlots(p)) return `🛖 ما بقاش البلاصة (${dinoSlots(p)}). بني .ark build stable ولا طلق واحد: .ark dino release 1`;
  const food = Math.ceil((2 + e.level / 3) * s.tame);
  const cost = { [s.diet]: food };
  if (missing(p.inv, cost)) return `🍽️ خاصك ${costText(cost)} باش تطعمو.`;
  if (p.energy < 5) return '⚡ خاصك 5 ديال الطاقة.';
  const left = cooling(p, 'tame', TAME_MS, now);
  if (left) return `⏳ خليه يهدى ${waitText(left)}.`;
  pay(p.inv, cost);
  if (p.energy === maxEnergy(p)) p.energyAt = now;
  p.energy -= 5;

  let gain = between([22, 34]) + (p.skills.taming || 0) * 4;
  let trapped = '';
  if (p.items.trap) {
    gain += 20;
    if (--p.items.trap === 0) delete p.items.trap;
    trapped = '\n🪤 استعملتي فخ: تقدم زايد';
  }
  e.progress += Math.max(8, Math.round(gain / s.tame));
  e.until = now + ENCOUNTER_MS;

  if (e.progress >= 100) {
    const dino = { id: p.nextDino++, species: e.species, name: s.ar, level: e.level, satiety: 70, fedAt: now, job: null };
    p.dinos.push(dino);
    p.encounter = null;
    p.stats.tame++;
    progress(p, 'tame', 1, now);
    return `🎉 *نجح الترويض!* ${dinoLabel(dino)} ولا ديالك.${trapped}\n✏️ سميه: .ark dino name ${p.dinos.length} سمية\n✨ +${40 + e.level * 5} XP${addXp(p, 40 + e.level * 5)}${achievements(p)}`;
  }
  let text = `🤝 كتطعم ${s.icon} ${s.name}... (-${costText(cost)})${trapped}\n${bar(e.progress, 100)} ${e.progress}%`;
  if (chance(Math.round(8 * s.tame))) {
    if (chance(35)) { p.encounter = null; return `${text}\n💨 هرب! خاصك تقلب على واحد آخر.`; }
    const hurt = Math.max(3, Math.round(s.power * 60 / (60 + defenseOf(p, null))));
    if (p.hp === maxHp(p)) p.hpAt = now;
    p.hp -= hurt;
    text += `\n😡 عصب وضربك: -${hurt} حياة`;
    if (p.hp <= 0) return text + die(p);
  }
  return `${text}\nعاود: .ark tame`;
}

export function dinos(p, { now }) {
  if (!p.dinos.length) return '🦖 ما عندك حتى ديناصور. استكشف ومن بعد .ark tame';
  const lines = p.dinos.map((d, i) => {
    const s = SPECIES[d.species];
    const job = d.job ? `\n   ⛏️ فمهمة ${REGIONS[d.job.region].name}: ${d.job.until > now ? `باقي ${waitText(d.job.until - now)}` : 'رجع! .ark dino collect'}` : '';
    return `${i + 1}. ${dinoLabel(d)}${p.ride === d.id ? ' 🐾' : ''}
   ⚔️ ${dinoPower(d)} | 💨 ${dinoSpeed(d)} | ❤️ ${dinoHp(d)} | 🍽️ شبع ${d.satiety}%
   ✨ ${s.skill} — ${s.trait}${job}`;
  });
  return `🦖 *ديناصوراتك (${p.dinos.length}/${dinoSlots(p)})*\n\n${lines.join('\n\n')}\n
.ark feed 1 | .ark ride 1 | .ark dino upgrade 1
.ark dino send 1 forest | .ark dino collect
.ark dino name 1 سمية | .ark dino release 1`;
}

export function feed(p, { args, now }) {
  const d = dinoArg(p, args[0]);
  if (!d) return NO_DINO;
  if (d.satiety >= 95) return `😋 ${d.name} شبعان.`;
  const diet = SPECIES[d.species].diet;
  const cost = { [diet]: Math.min(p.inv[diet], Math.ceil((100 - d.satiety) / 10)) };
  if (!cost[diet]) return `🍽️ ${d.name} كياكل ${RES[diet].icon} ${RES[diet].name} وما عندكش.`;
  pay(p.inv, cost);
  d.satiety = Math.min(100, d.satiety + cost[diet] * 10);
  d.fedAt = now;
  // Paid with food, and only counted for a meal of some size, so crumbs can't finish the mission
  if (cost[diet] >= 3) progress(p, 'feed', 1, now);
  return `🍖 أكّلتي ${d.name} (-${costText(cost)})\n🍽️ شبع ${d.satiety}%`;
}

export function ride(p, { args }) {
  if (args[0] === 'off' || args[0] === '0') { p.ride = null; return '🚶 نزلتي على رجليك.'; }
  const d = dinoArg(p, args[0]);
  if (!d) return NO_DINO;
  if (!p.items.saddle) return '🪢 خاصك سرج: .ark craft saddle';
  if (d.job) return `⛏️ ${d.name} فمهمة دابا.`;
  p.ride = d.id;
  return `🐾 ركبتي على ${dinoLabel(d)}!\n${SPECIES[d.species].trait}${d.satiety < 20 ? '\n⚠️ جيعان: ماغاديش يعاون حتى ياكل.' : ''}`;
}

export function dino(p, { args, now }) {
  const [action, which, ...rest] = args;
  if (action === 'collect') return collect(p, now);
  if (!['upgrade', 'name', 'send', 'release'].includes(action)) return dinos(p, { now });
  const d = dinoArg(p, which);
  if (!d) return NO_DINO;
  if (action === 'name') {
    const name = cleanName(rest.join(' '), 16);
    if (name.length < 2) return '✏️ هكا: .ark dino name 1 رعد';
    d.name = name;
    return `✏️ دابا سميتو ${dinoLabel(d)}`;
  }
  if (d.job) return `⛏️ ${d.name} فمهمة، تسنى حتى يرجع.`;
  if (action === 'release') {
    p.dinos = p.dinos.filter(x => x !== d);
    if (p.ride === d.id) p.ride = null;
    return `👋 طلقتي ${d.name} يرجع للطبيعة.`;
  }
  if (action === 'send') {
    const key = findKey(REGIONS, rest[0]);
    if (!key) return `🗺️ فين تصيفطو؟ .ark dino send ${which} forest\n\n${regionList(p)}`;
    if (p.level < REGIONS[key].level) return `🔒 ${REGIONS[key].name} خاصها المستوى ${REGIONS[key].level}.`;
    if (d.satiety < 20) return `🍽️ ${d.name} جيعان، أكّلو اللول.`;
    d.job = { region: key, until: now + JOB_MS };
    if (p.ride === d.id) p.ride = null;
    return `⛏️ ${d.name} مشى لـ ${REGIONS[key].name}. غيرجع من بعد ${waitText(JOB_MS)} (.ark dino collect)`;
  }
  // upgrade
  if (d.level >= 30) return '🌟 وصل لأعلى مستوى.';
  if (d.level >= p.level + 3) return `🔒 خاص مستواك يطلع قبل (الحد ${p.level + 3}).`;
  const cost = { [SPECIES[d.species].diet]: d.level * 4, fiber: d.level * 3 };
  if (d.level >= 10) cost.rare = Math.floor(d.level / 5);
  const need = missing(p.inv, cost);
  if (need) return `❌ التطوير ${costText(cost)}. خاصك مازال: ${need}`;
  pay(p.inv, cost);
  d.level++;
  return `⬆️ ${dinoLabel(d)}\n⚔️ ${dinoPower(d)} | 💨 ${dinoSpeed(d)} | ❤️ ${dinoHp(d)}\n✨ +25 XP${addXp(p, 25)}`;
}

function collect(p, now) {
  const back = p.dinos.filter(d => d.job && d.job.until <= now);
  if (!back.length) return '⏳ حتى ديناصور ما رجع من المهمة.';
  const total = {};
  for (const d of back) {
    const region = REGIONS[d.job.region];
    for (const res of SPECIES[d.species].gather) {
      // Rare finds need a region that has them
      const n = res === 'rare' ? (chance(region.rare) ? between([1, 2]) : 0)
        : Math.round(between(region.loot[res] ?? [2, 5]) * (1 + dinoPower(d) / 20));
      total[res] = (total[res] || 0) + n;
    }
    d.job = null;
    d.satiety = Math.max(0, d.satiety - 20);
  }
  give(p.inv, total);
  const sum = Object.values(total).reduce((a, b) => a + b, 0);
  p.stats.gathered += sum;
  progress(p, 'gather', sum, now);
  return `📥 ${back.map(d => d.name).join('، ')} رجعو:\n${lootText(total)}${achievements(p)}`;
}

const buildList = p => {
  const next = HOMES[p.base.home + 1];
  const home = next ? `🔸 *${next.key}* ${next.icon} ${next.name} (مستوى ${next.level})\n   ${costText(next.cost)}` : '🏰 عندك أكبر قاعدة.';
  const parts = Object.entries(PARTS).map(([k, part]) => {
    const level = p.base[k];
    return level >= part.max ? `✅ ${part.icon} ${part.name} (كامل)` :
      `🔸 *${k}* ${part.icon} ${part.name} ${level}→${level + 1}\n   ${costText(partCost(k, level))} — ${part.use}`;
  });
  return `🏗️ *البناء*\n\n${home}\n${parts.join('\n')}\n\nكتب: .ark build ${next?.key ?? 'walls'}`;
};
const partCost = (k, level) => Object.fromEntries(Object.entries(PARTS[k].cost).map(([r, n]) => [r, n * (level + 1)]));

export function build(p, { args, now }) {
  const word = args[0];
  const next = HOMES[p.base.home + 1];
  const home = HOMES.find(h => h && (h.key === word || h.name === args.join(' ')));
  const part = findKey(PARTS, word);
  if (!home && !part) return buildList(p);
  let cost, name, icon;
  if (home) {
    if (home !== next) return HOMES.indexOf(home) <= p.base.home ? `${home.icon} مبني من قبل.` : `🔒 بني ${next.name} اللول.`;
    if (p.level < home.level) return `🔒 ${home.name} خاصها المستوى ${home.level}.`;
    ({ cost, name, icon } = home);
  } else {
    if (!p.base.home) return '🏠 بني منزل اللول: .ark build house';
    if (p.base[part] >= PARTS[part].max) return '✅ وصل لأعلى مستوى.';
    cost = partCost(part, p.base[part]);
    ({ name, icon } = PARTS[part]);
  }
  const need = missing(p.inv, cost);
  if (need) return `❌ خاصك مازال: ${need}`;
  pay(p.inv, cost);
  if (home) p.base.home++;
  else p.base[part]++;
  p.stats.built++;
  const xp = home ? 60 * p.base.home * p.base.home : 30;
  return `🏗️ تبنى ${icon} ${name}!\n🛡️ دفاع القاعدة: ${baseDefense(p)}\n✨ +${xp} XP${addXp(p, xp)}${achievements(p)}`;
}

export function base(p, { args }) {
  const [action, what, amount] = args;
  if (action === 'store' || action === 'take') {
    if (!p.base.home) return '🏠 خاصك قاعدة: .ark build house';
    const res = findKey(RES, what);
    const from = action === 'store' ? p.inv : p.base.stored;
    const n = amount === 'all' || amount === 'الكل' ? from[res] ?? 0 : /^\d+$/.test(amount ?? '') ? Number(amount) : 0;
    if (!res || n <= 0) return `📦 هكا: .ark base ${action} wood 20`;
    if (from[res] < n) return `❌ عندك غير ${from[res]}.`;
    if (action === 'store' && stored(p) + n > baseCapacity(p)) return `📦 المخزن عامر (${stored(p)}/${baseCapacity(p)}).`;
    pay(from, { [res]: n });
    give(action === 'store' ? p.base.stored : p.inv, { [res]: n });
    return `📦 ${action === 'store' ? 'خبيتي' : 'خرجتي'} ${n} ${RES[res].icon}`;
  }
  if (!p.base.home) return '🏕️ مازال ما عندكش قاعدة. بني منزل: .ark build house';
  const h = HOMES[p.base.home];
  return `${h.icon} *${h.name} ديال ${p.name}*
🛡️ الدفاع: ${baseDefense(p)}
📦 المخزن: ${stored(p)}/${baseCapacity(p)}
🧱 السور ${p.base.walls}/5 | 📦 المخازن ${p.base.storage}/5 | 🛖 الحظيرة ${p.base.stable}/5

${lootText(p.base.stored) || 'المخزن خاوي'}

.ark base store wood 20 | .ark base take wood 20`;
}

export function resources(p) {
  return `${inventory(p)}\n\n📦 فمخزن القاعدة:\n${lootText(p.base.stored) || '—'}`;
}

export function craft(p, { args, now }) {
  const key = findKey(ITEMS, args[0]) ?? findKey(ITEMS, args.join(' '));
  if (!key) {
    const list = Object.entries(ITEMS).map(([k, i]) => p.level < i.level ? `🔒 ${i.icon} ${i.name} — مستوى ${i.level}` :
      `${i.icon} *${k}* ${i.name}${i.once && p.items[k] ? ' ✅' : ''}\n   ${costText(i.cost)} — ${i.use}`);
    return `🔨 *الصناعة*\n\n${list.join('\n')}\n\nكتب: .ark craft axe`;
  }
  const item = ITEMS[key];
  if (p.level < item.level) return `🔒 ${item.name} خاصها المستوى ${item.level}.`;
  if (item.once && p.items[key]) return `${item.icon} عندك ${item.name} من قبل.`;
  if (!item.once && p.items[key] >= 10) return `${item.icon} عندك 10، ماتقدرش تزيد.`;
  const need = missing(p.inv, item.cost);
  if (need) return `❌ خاصك مازال: ${need}`;
  pay(p.inv, item.cost);
  p.items[key] = (p.items[key] || 0) + 1;
  p.stats.crafted++;
  // XP only for permanent gear, so crafting the same thing again and again gives nothing
  const xp = item.once ? 20 + item.level * 10 : 0;
  return `${item.icon} صنعتي ${item.name}! ${item.use}${xp ? `\n✨ +${xp} XP${addXp(p, xp)}` : ''}`;
}

export function eat(p, { now }) {
  if (p.energy >= maxEnergy(p) && p.hp >= maxHp(p)) return '😋 راك مزيان.';
  const food = p.inv.meat >= 2 ? { meat: 2 } : p.inv.food >= 4 ? { food: 4 } : null;
  if (!food) return '🍽️ خاصك 2 🍖 ولا 4 🫐.';
  const left = cooling(p, 'eat', EAT_MS, now);
  if (left) return `⏳ تسنى ${waitText(left)}.`;
  pay(p.inv, food);
  p.energy = Math.min(maxEnergy(p), p.energy + (food.meat ? 30 : 20));
  p.hp = Math.min(maxHp(p), p.hp + (food.meat ? 20 : 10));
  progress(p, 'feed', 1, now);
  return `🍽️ كليتي ${costText(food)}\n❤️ ${p.hp}/${maxHp(p)} | ⚡ ${p.energy}/${maxEnergy(p)}`;
}

export function heal(p) {
  if (!p.items.medkit) return '🧪 ما عندكش دواء: .ark craft medkit';
  if (p.hp >= maxHp(p)) return '❤️ صحتك كاملة.';
  if (--p.items.medkit === 0) delete p.items.medkit;
  p.hp = Math.min(maxHp(p), p.hp + 60);
  return `🧪 داويتي راسك: ❤️ ${p.hp}/${maxHp(p)}`;
}

export function skills(p, { args }) {
  const key = findKey(SKILLS, args[0]);
  if (!key) {
    const list = Object.entries(SKILLS).map(([k, s]) => `${s.icon} *${k}* ${s.name}: ${p.skills[k] || 0}/${SKILL_MAX} — ${s.use}`);
    return `🧠 *المهارات* (عندك ${p.points} نقطة)\n\n${list.join('\n')}\n\nكتب: .ark skill combat`;
  }
  if (!p.points) return '🧠 ما عندكش نقاط. طلع مستوى باش تربح وحدة.';
  if ((p.skills[key] || 0) >= SKILL_MAX) return '✅ هاد المهارة كاملة.';
  p.points--;
  p.skills[key] = (p.skills[key] || 0) + 1;
  return `${SKILLS[key].icon} ${SKILLS[key].name} ولات ${p.skills[key]}. باقي ${p.points} نقطة.`;
}

export function missions(p, { args, now }) {
  const all = missionsOf(p, now);
  if (args[0] === 'claim') {
    let text = '';
    for (const [kind, list] of Object.entries(MISSIONS)) {
      for (const m of list) {
        if (all[kind].claimed.includes(m.id) || (all[kind].progress[m.id] || 0) < m.goal) continue;
        all[kind].claimed.push(m.id);
        give(p.inv, m.loot);
        text += `\n✅ ${m.text}: +${m.xp} XP + ${costText(m.loot)}${addXp(p, m.xp)}`;
      }
    }
    return text ? `🎁 *الجوائز*${text}${achievements(p)}` : '🎁 ما كاين حتى جائزة جديدة دابا.';
  }
  const show = kind => MISSIONS[kind].map(m => {
    const done = Math.min(m.goal, all[kind].progress[m.id] || 0);
    const mark = all[kind].claimed.includes(m.id) ? '✅' : done >= m.goal ? '🎁' : '▫️';
    return `${mark} ${m.text} (${done}/${m.goal}) — ${m.xp} XP`;
  }).join('\n');
  return `📜 *المهام اليومية*\n${show('daily')}\n\n🗓️ *المهام الأسبوعية*\n${show('weekly')}\n\nخذ الجوائز: .ark missions claim`;
}

export function rename(p, { args }) {
  const name = cleanName(args.join(' '));
  if (name.length < 2) return '✏️ هكا: .ark name أسامة';
  p.name = name;
  return `✏️ دابا سميتك ${name}.`;
}
