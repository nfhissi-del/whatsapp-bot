// The survivor: character, resources, XP, dinosaurs' stats and the numbers used in battle.
import { ACHIEVEMENTS, HOMES, ITEMS, MINUTE, MISSIONS, RES, SPECIES } from './data.js';

export const ENERGY_MS = 2 * MINUTE; // +1 طاقة
export const HP_MS = 3 * MINUTE; // +1 حياة
export const SATIETY_MS = 6 * MINUTE; // -1 شبع

export const norm = text => text.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ئ/g, 'ي');
export const pick = list => list[Math.floor(Math.random() * list.length)];
export const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
export const chance = percent => Math.random() * 100 < percent;
export const costText = cost => Object.entries(cost).map(([k, n]) => `${n} ${RES[k].icon}`).join(' + ');
export const lootText = loot => Object.entries(loot).filter(([, n]) => n > 0).map(([k, n]) => `${RES[k].icon} ${RES[k].name}: ${n}`).join('\n');
export const waitText = ms => ms < MINUTE ? `${Math.ceil(ms / 1000)} ثانية` : `${Math.ceil(ms / MINUTE)} دقيقة`;
export const emptyBag = () => Object.fromEntries(Object.keys(RES).map(k => [k, 0]));

// A key of the table, written in English or Arabic, or picked by its number in the list
export function findKey(table, word) {
  if (!word) return null;
  const keys = Object.keys(table);
  if (/^\d+$/.test(word)) return keys[Number(word) - 1] ?? null;
  const w = norm(word).replace(/^ال/, '');
  return keys.find(k => k === w || [table[k].name, table[k].ar].flat().filter(Boolean)
    .some(n => norm(n).replace(/^ال/, '') === w)) ?? null;
}

// Names are shown to the whole group: short, one line, no mentions or formatting marks
export function cleanName(text, max = 20) {
  const name = String(text ?? '').replace(/[@*_~`\n\r\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  return [...name].slice(0, max).join('').trim();
}

export function newPlayer(name, now) {
  return {
    name: cleanName(name) || 'ناجي', level: 1, xp: 0, hp: 100, energy: 100, points: 0,
    inv: { ...emptyBag(), wood: 20, stone: 10, fiber: 10, food: 15, meat: 5 },
    items: {}, skills: {}, achievements: [], titles: [],
    stats: { explore: 0, tame: 0, gathered: 0, wars: 0, warWins: 0, damage: 0, crafted: 0, built: 0, champion: 0 },
    dinos: [], nextDino: 1, ride: null, encounter: null,
    base: { home: 0, storage: 0, walls: 0, stable: 0, stored: emptyBag() },
    missions: {}, wait: {}, hpAt: now, energyAt: now, leftTribeAt: 0, createdAt: now
  };
}

export const maxHp = p => 100 + (p.level - 1) * 10;
export const maxEnergy = p => 100 + (p.skills.stamina || 0) * 15;

// Applies the time that passed: rest restores the survivor, dinosaurs get hungry
export function passTime(p, now) {
  for (const [field, at, step, max] of [['hp', 'hpAt', HP_MS, maxHp(p)], ['energy', 'energyAt', ENERGY_MS, maxEnergy(p)]]) {
    const ticks = Math.floor((now - p[at]) / step);
    if (ticks <= 0) continue;
    p[at] += ticks * step;
    p[field] = Math.min(max, p[field] + ticks);
  }
  for (const d of p.dinos) {
    const ticks = Math.floor((now - d.fedAt) / SATIETY_MS);
    if (ticks <= 0) continue;
    d.fedAt += ticks * SATIETY_MS;
    d.satiety = Math.max(0, d.satiety - ticks);
  }
  if (p.encounter && p.encounter.until <= now) p.encounter = null;
}

export const xpNeeded = level => level * 100;

export function addXp(p, xp) {
  p.xp += xp;
  let up = '';
  while (p.xp >= xpNeeded(p.level)) {
    p.xp -= xpNeeded(p.level);
    p.level++;
    p.points++;
    p.hp = maxHp(p);
    p.energy = maxEnergy(p);
    const unlocked = Object.values(ITEMS).filter(i => i.level === p.level).map(i => `${i.icon} ${i.name}`);
    up += `\n🎉 طلعتي للمستوى ${p.level}! (+1 نقطة مهارة)${unlocked.length ? `\n🔓 تحلّو: ${unlocked.join('، ')}` : ''}`;
  }
  return up;
}

export const missing = (bag, cost) => Object.entries(cost).filter(([k, n]) => (bag[k] || 0) < n)
  .map(([k, n]) => `${n - (bag[k] || 0)} ${RES[k].icon} ${RES[k].name}`).join(' + ');

// Takes the whole cost or nothing
export function pay(bag, cost) {
  if (missing(bag, cost)) return false;
  for (const [k, n] of Object.entries(cost)) bag[k] -= n;
  return true;
}

export const give = (bag, loot) => { for (const [k, n] of Object.entries(loot)) bag[k] = (bag[k] || 0) + n; };

const today = now => new Date(now).toISOString().slice(0, 10);
// The date of the Monday that starts the week
export function weekOf(now) {
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}

export function missionsOf(p, now) {
  for (const [kind, period] of [['daily', today(now)], ['weekly', weekOf(now)]]) {
    if (p.missions[kind]?.period !== period) p.missions[kind] = { period, progress: {}, claimed: [] };
  }
  return p.missions;
}

export function progress(p, id, n, now) {
  const missions = missionsOf(p, now);
  for (const kind of Object.keys(MISSIONS)) missions[kind].progress[id] = (missions[kind].progress[id] || 0) + n;
}

// Each achievement is paid once
export function achievements(p) {
  let text = '';
  for (const a of ACHIEVEMENTS) {
    if (p.achievements.includes(a.id) || !a.test(p)) continue;
    p.achievements.push(a.id);
    text += `\n🏅 إنجاز جديد: ${a.icon} ${a.name} (+${a.xp} XP)${addXp(p, a.xp)}`;
  }
  return text;
}

export const dinoSlots = p => 3 + p.base.stable * 2;
export const dinoPower = d => Math.round(SPECIES[d.species].power * (1 + (d.level - 1) * 0.12));
export const dinoSpeed = d => Math.round(SPECIES[d.species].speed * (1 + (d.level - 1) * 0.05));
export const dinoHp = d => Math.round(SPECIES[d.species].hp * (1 + (d.level - 1) * 0.1));
export const dinoLabel = d => `${SPECIES[d.species].icon} ${d.name} (${SPECIES[d.species].name} Lv${d.level})`;
// A hungry dinosaur or one out on a job helps with nothing
export const dinoReady = d => Boolean(d) && d.satiety >= 20 && !d.job;
export const dinoById = (p, id) => p.dinos.find(d => d.id === id) ?? null;
export const mountOf = p => dinoById(p, p.ride);

const weapon = p => Math.max(0, ...Object.keys(p.items).map(k => ITEMS[k]?.attack || 0));
export const attackOf = (p, dino) => 10 + p.level * 2 + (p.skills.combat || 0) * 3 + weapon(p) + (dino ? dinoPower(dino) : 0);
export const defenseOf = (p, dino) => p.level + (p.skills.defense || 0) * 3 + (p.items.armor ? ITEMS.armor.defense : 0) +
  (dino ? Math.round(dinoPower(dino) / 3) : 0);
export const powerOf = p => attackOf(p, null) + defenseOf(p, null) + p.dinos.reduce((sum, d) => sum + dinoPower(d), 0);

export const baseDefense = p => p.base.home ? HOMES[p.base.home].defense + p.base.walls * 25 : 0;
export const baseCapacity = p => p.base.home ? HOMES[p.base.home].capacity + p.base.storage * 200 : 0;
export const stored = p => Object.values(p.base.stored).reduce((a, b) => a + b, 0);

// A fallen survivor wakes up with part of the bag gone; what is stored at the base is safe
export function die(p) {
  for (const k of Object.keys(p.inv)) p.inv[k] -= Math.floor(p.inv[k] * 0.3);
  p.hp = Math.ceil(maxHp(p) / 2);
  p.encounter = null;
  return '\n💀 طحتي! فقتي فالشاطئ وضاع ليك 30% من الموارد لي فالجرد (لي فمخزن القاعدة بقاو).';
}
