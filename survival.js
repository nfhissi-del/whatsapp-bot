// لعبة البقاء (المرحلة 1): .بداية .جمع .صنع .صيد .كل .بقائي والموت. Every chat is its own island.
import { randomInt } from 'crypto';
import { readFile, rename, writeFile } from 'fs/promises';

export const SURVIVAL_FILE = './session/survival.json';
export const GATHER_MS = 5 * 60_000;
export const HUNT_MS = 3 * 60_000;
export const HUNGER_MS = 6 * 60_000; // +1 جوع، يعني 100 فـ10 سوايع

const NAMES = { wood: '🪵 خشب', stone: '🪨 حجر', berries: '🫐 توت', meat: '🍖 لحم' };
export const ITEMS = {
  'رمح': { icon: '🗡️', cost: { wood: 10, stone: 5 }, use: 'لحم كثر وجروح قل فالصيد' },
  'درع': { icon: '🛡️', cost: { wood: 15, stone: 10 }, use: 'كينقص الجرح بالنص' },
  'دار': { icon: '🏠', cost: { wood: 40, stone: 25 }, use: 'كتخبي الموارد من الهجوم (المرحلة 3)' },
  'فخ': { icon: '🪤', cost: { wood: 12, stone: 4 }, use: 'كيسهل الترويض (المرحلة 2)' }
};

let loading;
let saving = Promise.resolve();

// A damaged file is an error, never a fresh start over everyone's characters
function load() {
  loading ??= readFile(SURVIVAL_FILE, 'utf8')
    .then(JSON.parse)
    .catch(err => {
      if (err.code === 'ENOENT') return {};
      loading = undefined;
      throw err;
    });
  return loading;
}

function save(all) {
  saving = saving.then(async () => {
    await writeFile(`${SURVIVAL_FILE}.tmp`, JSON.stringify(all));
    await rename(`${SURVIVAL_FILE}.tmp`, SURVIVAL_FILE);
  }).catch(err => console.log('Survival save error:', err.message));
  return saving;
}

// Level n needs 100 × n XP to reach the next one
function addXp(p, xp) {
  p.xp += xp;
  let up = '';
  while (p.xp >= p.level * 100) {
    p.xp -= p.level * 100;
    p.level++;
    up = `\n⭐ طلعتي للمستوى ${p.level}!`;
  }
  return up;
}

function die(p, now) {
  for (const key of Object.keys(NAMES)) p.inv[key] = Math.floor(p.inv[key] / 2);
  p.health = 100;
  p.hunger = 0;
  p.clock = now;
}

// Applies the hunger of the time that passed. Returns true if the character starved
export function passTime(p, now) {
  const ticks = Math.floor((now - p.clock) / HUNGER_MS);
  if (ticks <= 0) return false;
  p.clock += ticks * HUNGER_MS;
  const starving = Math.max(0, ticks - (100 - p.hunger));
  p.hunger = Math.min(100, p.hunger + ticks);
  p.health -= starving;
  if (p.health > 0) return false;
  die(p, now);
  return true;
}

const bag = p => Object.entries(NAMES).map(([key, name]) => `${name}: ${p.inv[key]}`).join('\n');
const bars = p => `❤️ الصحة: ${p.health}/100\n🍽️ الجوع: ${p.hunger}/100`;
const costText = cost => Object.entries(cost).map(([key, n]) => `${n} ${NAMES[key]}`).join(' + ');
const minutes = ms => `${Math.ceil(ms / 60_000)} دقيقة`;
const DEATH = '💀 متّي! رجعتي للحياة وخسرتي نص الموارد. المستوى والأغراض بقاو ليك.';

// Each action changes the character and returns the reply. No await inside, so nothing is spent twice
const ACTIONS = {
  '.جمع'(p, args, now) {
    const wait = p.gatheredAt + GATHER_MS - now;
    if (wait > 0) return `⏳ تعبتي، تسنى ${minutes(wait)}.`;
    p.gatheredAt = now;
    const found = { wood: randomInt(5, 11), stone: randomInt(3, 8), berries: randomInt(3, 7) };
    for (const [key, n] of Object.entries(found)) p.inv[key] += n;
    return `🌴 جمعتي:\n${costText(found)}\n✨ +10 XP${addXp(p, 10)}`;
  },

  '.صنع'(p, args) {
    const name = args.replace(/^ال/, '');
    const item = Object.hasOwn(ITEMS, name) ? ITEMS[name] : null;
    if (!item) {
      const list = Object.entries(ITEMS).map(([n, i]) =>
        `${i.icon} *${n}*${p.items.includes(n) ? ' ✅' : ''}\n${costText(i.cost)}\n${i.use}`).join('\n\n');
      return `🔨 شنو تقدر تصنع:\n\n${list}\n\nكتب مثلا: .صنع رمح`;
    }
    if (p.items.includes(name)) return `${item.icon} عندك ${name} من قبل.`;
    const missing = Object.entries(item.cost).filter(([key, n]) => p.inv[key] < n)
      .map(([key, n]) => `${n - p.inv[key]} ${NAMES[key]}`);
    if (missing.length) return `❌ خاصك مازال: ${missing.join(' + ')}`;
    for (const [key, n] of Object.entries(item.cost)) p.inv[key] -= n;
    p.items.push(name);
    return `${item.icon} صنعتي ${name}! ${item.use}\n✨ +20 XP${addXp(p, 20)}`;
  },

  '.صيد'(p, args, now) {
    const wait = p.huntedAt + HUNT_MS - now;
    if (wait > 0) return `⏳ الفريسة هربات، تسنى ${minutes(wait)}.`;
    p.huntedAt = now;
    const spear = p.items.includes('رمح');
    const meat = randomInt(1, 4) + (spear ? 2 : 0);
    const xp = randomInt(15, 26);
    p.inv.meat += meat;
    let text = `🏹 صيدتي ${meat} ${NAMES.meat}\n✨ +${xp} XP${addXp(p, xp)}`;
    if (randomInt(100) < (spear ? 25 : 50)) {
      let hurt = randomInt(10, 31);
      if (p.items.includes('درع')) hurt = Math.ceil(hurt / 2);
      p.health -= hurt;
      text += `\n🩸 تجرحتي: -${hurt} صحة`;
      if (p.health <= 0) {
        die(p, now);
        text += `\n${DEATH}`;
      }
    }
    return `${text}\n\n${bars(p)}`;
  },

  '.كل'(p) {
    if (p.hunger === 0 && p.health === 100) return '😋 راك شبعان وصحتك كاملة.';
    let eaten;
    if (p.inv.meat > 0) {
      p.inv.meat--;
      p.hunger = Math.max(0, p.hunger - 40);
      p.health = Math.min(100, p.health + 20);
      eaten = `1 ${NAMES.meat}`;
    } else if (p.inv.berries >= 5) {
      p.inv.berries -= 5;
      p.hunger = Math.max(0, p.hunger - 15);
      p.health = Math.min(100, p.health + 5);
      eaten = `5 ${NAMES.berries}`;
    } else return '❌ ما عندك ما تاكل. جرب .صيد ولا .جمع (خاصك لحم ولا 5 توت).';
    return `🍽️ كليتي ${eaten}\n\n${bars(p)}`;
  },

  '.بقائي'(p) {
    const items = p.items.map(n => `${ITEMS[n].icon} ${n}`).join('، ') || 'والو';
    return `⭐ المستوى ${p.level} (${p.xp}/${p.level * 100} XP)\n${bars(p)}\n\n🎒 ${bag(p)}\n🧰 ${items}`;
  }
};

export const SURVIVAL_NAMES = ['.بداية', ...Object.keys(ACTIONS)];

export async function handleSurvival({ chat, sender, command, args, say }) {
  const all = await load();
  const island = all[chat] ??= {};
  const now = Date.now();
  let player = island[sender];

  if (command === '.بداية') {
    if (player) return say(`🏝️ عندك شخصية من قبل: ${player.name}. شوفها بـ .بقائي`);
    const name = args.replace(/\s+/g, ' ').trim();
    if (!/^[\p{L}\p{M}\p{N} _-]{2,20}$/u.test(name)) return say('كتب سمية من 2 تال 20 حرف: .بداية سبع');
    const same = n => n.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
    if (Object.values(island).some(p => same(p.name) === same(name))) return say('❌ هاد السمية ديجا خداها شي واحد.');
    island[sender] = {
      name, level: 1, xp: 0, health: 100, hunger: 0, clock: now, gatheredAt: 0, huntedAt: 0,
      inv: { wood: 0, stone: 0, berries: 0, meat: 0 }, items: []
    };
    await save(all);
    return say(`🏝️🦖 فقتي يا ${name} فجزيرة عامرة ديناصورات، وما عندك والو!\n\n❤️ 100  🍽️ 0  ⭐ 1\n\nبدا بـ .جمع`);
  }

  if (!player) return say('🏝️ مازال ما عندك شخصية. كتب: .بداية سمية');
  const starved = passTime(player, now);
  const reply = ACTIONS[command](player, args, now);
  const text = `🧍 *${player.name}*\n${starved ? `🥀 قتلك الجوع!\n${DEATH}\n\n` : ''}${reply}`;
  await save(all);
  return say(text);
}
