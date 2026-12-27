// Welcome and goodbye messages, and the per-group switches for them.
import { readFile, rename, writeFile } from 'fs/promises';
import { areJidsSameUser } from '@whiskeysockets/baileys';

import { photoOf, stickerFrom } from './avatar.js';
import { removedByCommand } from './moderation.js';
import { allIds, loadSettings, roleOf, senderIds } from './permissions.js';

const FILE = './session/group-settings.json';
// Joins and departures this close together are answered with one message
export const BATCH = { ms: 4000 };
const MAX_TAGS = 20;

let settings;
async function load() {
  if (!settings) {
    try {
      settings = JSON.parse(await readFile(FILE, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') console.log('Group settings error:', err.message);
      settings = {};
    }
  }
  return settings;
}
// Both are on until a group turns them off
const enabled = async (group, kind) => (await load())[group]?.[kind] !== false;

async function setEnabled(group, kind, value) {
  const all = await load();
  all[group] = { ...all[group], [kind]: value };
  await writeFile(`${FILE}.tmp`, JSON.stringify(all));
  await rename(`${FILE}.tmp`, FILE);
}

const tag = jid => `@${jid.split('@')[0]}`;
const tags = members => members.slice(0, MAX_TAGS).map(m => tag(m.id)).join(' ') +
  (members.length > MAX_TAGS ? ` و ${members.length - MAX_TAGS} آخرين` : '');
const idsOf = member => [member.id, member.phoneNumber, member.lid].filter(Boolean);

async function welcome(sock, group, members) {
  if (!await enabled(group, 'welcome')) return;
  const { subject, participants } = await sock.groupMetadata(group);
  const mentions = members.slice(0, MAX_TAGS).map(m => m.id);
  const footer = 'قرا القوانين (.rules) واستمتع معانا ❤️';

  // A crowd gets one short message: no photos or stickers
  if (members.length > 1) {
    const text = `👋 مرحبا بيكم ${tags(members)}\nمرحبا بيكم في مجموعة: ${subject}\nدابا المجموعة فيها ${participants.length} عضو.\n${footer}`;
    return sock.sendMessage(group, { text, mentions });
  }

  const text = `👋 مرحبا بيك ${tag(members[0].id)}\nمرحبا بيك في مجموعة: ${subject}\nنتا العضو رقم: ${participants.length}\n${footer}`;
  const photo = await photoOf(sock, members[0]);
  await sendWithPhoto(sock, group, photo, text, mentions);
  console.log('Welcome sent');
  // The text is already out, so a failed sticker costs nothing else
  try {
    await sock.sendMessage(group, { sticker: await stickerFrom(photo), isAnimated: true });
  } catch (err) {
    console.log('Sticker error:', err.message);
  }
}

async function sendWithPhoto(sock, group, photo, text, mentions) {
  if (photo) {
    try {
      return await sock.sendMessage(group, { image: photo, caption: text, mentions });
    } catch (err) {
      console.log('Photo send error:', err.message);
    }
  }
  return sock.sendMessage(group, { text, mentions });
}

async function goodbye(sock, group, members, removed) {
  if (!await enabled(group, 'goodbye')) return;
  const mentions = members.slice(0, MAX_TAGS).map(m => m.id);
  const text = removed
    ? `🚪 ${tags(members)} تحيد من المجموعة`
    : `👋 ${tags(members)} خرج من المجموعة، الله يسهل عليه`;
  const photo = members.length === 1 ? await photoOf(sock, members[0]) : null;
  await sendWithPhoto(sock, group, photo, text, mentions);
  console.log('Goodbye sent');
}

const batches = new Map();

function queue(sock, group, kind, members) {
  const key = `${group} ${kind}`;
  let batch = batches.get(key);
  if (!batch) {
    batch = { members: [] };
    batches.set(key, batch);
    setTimeout(() => {
      batches.delete(key);
      // The newest socket, in case of a reconnect while waiting
      const send = kind === 'welcome'
        ? welcome(batch.sock, group, batch.members)
        : goodbye(batch.sock, group, batch.members, kind === 'removed');
      send.catch(err => console.log('Welcome error:', err.message));
    }, BATCH.ms);
  }
  batch.sock = sock;
  batch.members.push(...members);
}

export function handleParticipants(sock, { id: group, participants, action, author, authorPn }) {
  if (action !== 'add' && action !== 'remove') return;
  const members = participants.map(p => typeof p === 'string' ? { id: p } : p);
  const isBot = member => idsOf(member).some(id =>
    areJidsSameUser(id, sock.user?.id) || areJidsSameUser(id, sock.user?.lid));
  // The bot itself joining or leaving needs no greeting
  if (members.some(isBot) && action === 'remove') return;
  const others = members.filter(m => !isBot(m));

  if (action === 'add') {
    if (others.length) queue(sock, group, 'welcome', others);
    return;
  }
  for (const member of others) {
    // .kick and .ban have already said so
    if (removedByCommand.delete(member.id)) continue;
    const left = [author, authorPn].some(a => a && idsOf(member).some(id => areJidsSameUser(a, id)));
    queue(sock, group, left || !author ? 'left' : 'removed', [member]);
  }
}

const KINDS = { '.ترحيب': ['welcome', 'الترحيب'], '.وداع': ['goodbye', 'الوداع'] };

// Returns true when the message was .ترحيب or .وداع
export async function handleGroupSettings(sock, msg, command, args, say) {
  if (!KINDS[command]) return false;
  const [kind, label] = KINDS[command];
  const group = msg.key.remoteJid;
  if (!group.endsWith('@g.us')) {
    await say('هاد الأمر خاص بالمجموعات.');
    return true;
  }

  const ids = await senderIds(sock, msg);
  const { participants } = await sock.groupMetadata(group);
  const sender = participants.find(p => idsOf(p).some(id => ids.some(other => areJidsSameUser(id, other))));
  const role = await roleOf(await allIds(sock, [...ids, ...(sender ? idsOf(sender) : [])]));
  const locked = (await loadSettings()).locked;
  if (role !== 'owner' && (locked || (role !== 'admin' && !sender?.admin))) {
    await say(locked ? '🔒 أوامر الإدارة مقفولة، غير المالك يستعملها.' : 'هاد الأمر غير للأدمين.');
    return true;
  }

  const action = args.replace(/[أإآ]/g, 'ا');
  if (action !== 'تشغيل' && action !== 'ايقاف') {
    await say(`${label} دابا: ${await enabled(group, kind) ? 'خدام ✅' : 'واقف ⛔'}\nكتب: ${command} تشغيل ولا ${command} إيقاف`);
    return true;
  }
  try {
    await setEnabled(group, kind, action === 'تشغيل');
    await say(action === 'تشغيل' ? `✅ ${label} تشغل فهاد المجموعة.` : `⛔ ${label} توقف فهاد المجموعة.`);
  } catch (err) {
    console.log('Group settings error:', err.message);
    await say('ما قدرتش نسجل الإعداد، عاود من بعد.');
  }
  return true;
}
