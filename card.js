// .بطاقتي and .بطاقة draw a member's card. Names and XP are learnt from what members write.
import sharp from 'sharp';

import { photoOf } from './avatar.js';
import { drawable, textLayer } from './draw.js';
import { loadPoints } from './points.js';
import { dateText, spouseOf } from './marriage.js';
import { balances } from './money.js';
import { saveStore, section } from './store.js';
import { cooldown, isGroup, targetOf } from './util.js';

export const XP_EVERY_MS = 60_000;
export const XP_STEP = 10;
export const levelFor = xp => Math.floor(Math.sqrt(xp / 100)) + 1;
const floorXp = level => (level - 1) ** 2 * 100;

// One message a minute earns XP, so flooding a chat earns nothing
export async function noteActivity(chat, member, name) {
  const { all, data } = await section('profiles', chat);
  const profile = data[member] ??= { xp: 0, at: 0 };
  const now = Date.now();
  const earns = now - profile.at >= XP_EVERY_MS;
  const renamed = name && name !== profile.name;
  if (name) profile.name = name.slice(0, 40);
  if (earns) {
    profile.xp += XP_STEP;
    profile.at = now;
  }
  if (earns || renamed) await saveStore(all);
}

// Place among the chat's players by everything they have, wallet and bank
async function rankOf(chat, member) {
  const all = await loadPoints();
  const totals = Object.entries(all[chat] ?? {}).map(([who, n]) => [who, n + (all.__bank?.[chat]?.[who] ?? 0)]);
  totals.sort((a, b) => b[1] - a[1]);
  return { rank: totals.findIndex(([who]) => who === member) + 1, of: totals.length };
}

const circle = photo => sharp(photo).resize(260, 260)
  .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260"><circle cx="130" cy="130" r="130"/></svg>'), blend: 'dest-in' }])
  .png().toBuffer();

export async function drawCard({ photo, name, level, xp, points, bank, rank, of, spouse }) {
  const progress = (xp - floorXp(level)) / (floorXp(level + 1) - floorXp(level));
  const rows = [['المستوى', level], ['XP', `${xp} / ${floorXp(level + 1)}`], ['النقاط', points], ['فالبنك', bank], ['الرتبة', `${rank} من ${of}`]];
  const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="560">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f2027"/><stop offset="1" stop-color="#2c5364"/></linearGradient></defs>
    <rect width="900" height="560" rx="36" fill="url(#g)"/>
    <rect x="14" y="14" width="872" height="532" rx="28" fill="none" stroke="#25d366" stroke-width="4"/>
    <circle cx="180" cy="200" r="142" fill="#25d366"/>
    <rect x="50" y="490" width="800" height="22" rx="11" fill="#ffffff" fill-opacity="0.18"/>
    <rect x="50" y="490" width="${Math.max(22, Math.round(800 * progress))}" height="22" rx="11" fill="#25d366"/>
    ${rows.map((_, i) => `<rect x="360" y="${130 + i * 68}" width="500" height="56" rx="14" fill="#ffffff" fill-opacity="0.08"/>`).join('')}
  </svg>`);

  const layers = [];
  const put = async (text, x, y, options, anchor = 'centre') => {
    const layer = await textLayer(String(text), options);
    const left = anchor === 'right' ? x - layer.width : anchor === 'left' ? x : x - Math.round(layer.width / 2);
    layers.push({ input: layer.data, left, top: Math.round(y - layer.height / 2) });
  };

  if (photo) {
    layers.push({ input: await circle(photo), left: 50, top: 70 });
  } else {
    layers.push({ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260"><circle cx="130" cy="130" r="130" fill="#54656f"/></svg>'), left: 50, top: 70 });
    await put([...name][0] || '؟', 180, 200, { size: 130, width: 200, height: 200 });
  }
  await put(name, 610, 74, { size: 46, width: 500, height: 80 });
  for (const [i, [label, value]] of rows.entries()) {
    await put(label, 840, 158 + i * 68, { size: 30, color: '#9fe8bd', width: 200 }, 'right');
    await put(value, 380, 158 + i * 68, { size: 30, width: 270 }, 'left');
  }
  if (spouse) await put(`مزوج مع ${spouse.name} من ${spouse.since}`, 180, 420, { size: 22, color: '#ffd1dc', width: 290, height: 90 });
  return sharp(background).composite(layers).png().toBuffer();
}

export async function handleCard({ sock, msg, chat, sender, command, content, say }) {
  const member = command === '.بطاقتي' ? sender : targetOf(content);
  if (!member) return say('منشن العضو ولا رد على رسالتو: .بطاقة @العضو');
  const wait = cooldown(`card ${sender}`, 10_000);
  if (wait) return say(`⏳ تسنى ${wait} ثانية.`);

  const profiles = (await section('profiles', chat)).data;
  const nameOf = who => drawable(profiles[who]?.name ?? '') || (who === sender && drawable(msg.pushName ?? '')) || who.split('@')[0].slice(-6);
  const xp = profiles[member]?.xp ?? 0;
  const { wallet, bank } = await balances(chat, member);
  const marriage = isGroup(chat) ? await spouseOf(chat, member) : null;
  const card = await drawCard({
    photo: await photoOf(sock, { id: member }),
    name: nameOf(member), level: levelFor(xp), xp, points: wallet, bank,
    ...await rankOf(chat, member),
    spouse: marriage && { name: nameOf(marriage.partner), since: dateText(marriage.since) }
  });
  return sock.sendMessage(chat, { image: card, caption: `🪪 بطاقة @${member.split('@')[0]}`, mentions: [member] });
}
