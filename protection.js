// .حمايةالمجموعة: removes members' links and floods and warns them. .تحذير and .تحذيراتي.
import { areJidsSameUser, normalizeMessageContent } from '@whiskeysockets/baileys';

import { siteOf } from './download.js';
import { addWarning, warningsOf, kickIfDue } from './moderation.js';
import { allIds, loadSettings, roleOf, senderIds } from './permissions.js';
import { saveStore, section } from './store.js';
import { isGroup, isSameAsBot, norm, tag, targetOf } from './util.js';

export const SPAM_COUNT = 5;
export const SPAM_MS = 20_000;
const LINK = /(https?:\/\/|www\.)\S+|chat\.whatsapp\.com\/|wa\.me\/|\bt\.me\/|\b[a-z0-9-]{2,}\.(com|net|org|info|xyz|ly|gg|io|me|ma|app)\b(\/\S*)?/i;

const recent = new Map(); // "group member" -> [{ text, at }]
export const clearSpam = () => recent.clear();

export const protectionOn = async group => Boolean((await section('protection', group)).data.on);

const idsOf = member => [member.id, member.lid, member.phoneNumber].filter(Boolean);
const memberOf = (participants, ids) =>
  participants.find(p => idsOf(p).some(id => ids.some(other => areJidsSameUser(id, other))));

// The sender of a message and whether group rules leave them alone
async function senderOf(sock, msg, participants) {
  const ids = await senderIds(sock, msg);
  const member = memberOf(participants, ids);
  const role = await roleOf(await allIds(sock, [...ids, ...(member ? idsOf(member) : [])]));
  return { member, role, staff: role !== 'member' || Boolean(member?.admin) };
}

// Called when the message repeats too often, so quick game answers need more than a few
function floods(group, sender, text) {
  const key = `${group} ${sender}`;
  const now = Date.now();
  const list = [...(recent.get(key) ?? []).filter(m => now - m.at < SPAM_MS), { text, at: now }];
  if (recent.size > 2000) recent.clear();
  recent.set(key, list);
  return list.filter(m => m.text === text).length >= SPAM_COUNT;
}

// A download command with a supported address is the bot's own feature, not advertising
const isDownload = body => {
  const [command, link, extra] = body.trim().split(/\s+/);
  return (command === '.حمل' || command === '.حملصوت') && !extra && Boolean(link && siteOf(link));
};

// Returns true when the message was removed or was a flood: nothing else should answer it
export async function guardMessage(sock, msg) {
  const group = msg.key.remoteJid;
  if (!isGroup(group) || msg.key.fromMe || !await protectionOn(group)) return false;
  const content = normalizeMessageContent(msg.message);
  if (!content || content.protocolMessage || content.reactionMessage) return false;
  const body = content.conversation || content.extendedTextMessage?.text ||
    content.imageMessage?.caption || content.videoMessage?.caption || '';
  const linked = LINK.test(body) && !isDownload(body);
  const flooded = Boolean(body) && floods(group, msg.key.participant, body.trim());
  if (!linked && !flooded) return false;

  const { participants } = await sock.groupMetadata(group);
  const { member, staff } = await senderOf(sock, msg, participants);
  // Without knowing who sent it, we can't tell that they are not an admin
  if (!member || staff) return false;

  try {
    await sock.sendMessage(group, { delete: msg.key });
  } catch (err) {
    console.log('Protection delete error:', err.message);
  }
  // The rest of a flood is removed, with one warning for the whole of it
  if (flooded && !linked) {
    const count = recent.get(`${group} ${msg.key.participant}`).filter(m => m.text === body.trim()).length;
    if (count > SPAM_COUNT) return true;
  }
  const count = await addWarning(group, member.id);
  await sock.sendMessage(group, {
    text: `🛡️ ${tag(member.id)} ${linked ? 'ممنوع تصيفط الروابط هنا' : 'حبس من السبام'}.\n⚠️ الإنذار ${count}/3`,
    mentions: [member.id]
  });
  await kickIfDue(sock, group, member, participants, count);
  return true;
}

export async function handleProtection({ sock, msg, chat, command, args, content, say }) {
  if (!isGroup(chat)) return say('هاد الأمر خاص بالمجموعات.');
  const { participants } = await sock.groupMetadata(chat);
  const { member, role, staff } = await senderOf(sock, msg, participants);

  if (command === '.تحذيراتي') {
    const id = member?.id ?? msg.key.participant;
    return say(`📋 ${tag(id)} عندك ${await warningsOf(chat, id)} من 3 تحذيرات.`, [id]);
  }

  const locked = (await loadSettings()).locked;
  if (role !== 'owner' && (locked || !staff)) {
    return say(locked ? '🔒 أوامر الإدارة مقفولة، غير المالك يستعملها.' : 'هاد الأمر غير للأدمين.');
  }
  const botIsAdmin = participants.some(p => p.admin && idsOf(p).some(id => isSameAsBot(sock, id)));

  if (command === '.تحذير') {
    const jid = targetOf(content);
    const target = jid && memberOf(participants, [jid]);
    if (!target) return say('منشن العضو ولا رد على رسالتو: .تحذير @العضو');
    const targetRole = await roleOf(await allIds(sock, idsOf(target)));
    if (idsOf(target).some(id => isSameAsBot(sock, id)) || targetRole === 'owner' || (role !== 'owner' && (target.admin || targetRole !== 'member'))) {
      return say('ما يمكنش تحذر المالك ولا مشرف ولا أدمن البوت.');
    }
    const count = await addWarning(chat, target.id);
    await say(`⚠️ تحذير لـ ${tag(target.id)} (${count}/3)`, [target.id]);
    return kickIfDue(sock, chat, target, participants, count);
  }

  const action = norm(args.replace(/^المجموعة\s*/, ''));
  const { all, data } = await section('protection', chat);
  if (action !== 'تشغيل' && action !== 'ايقاف') {
    return say(`حماية المجموعة: ${data.on ? 'خدامة ✅' : 'واقفة ⛔'}\nكتب: .حمايةالمجموعة تشغيل ولا إيقاف`);
  }
  data.on = action === 'تشغيل';
  await saveStore(all);
  return say(data.on
    ? `🛡️ تشعلات الحماية: الروابط والسبام ديال الأعضاء غيتحيدو، و3 تحذيرات = طرد.${botIsAdmin ? '' : '\n⚠️ خاص البوت يكون مشرف باش يقدر يمسح ويطرد.'}`
    : '⛔ توقفات حماية المجموعة.');
}
