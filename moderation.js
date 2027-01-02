// Group administration and protection, in every group the bot is in
import { readFile, rename, writeFile } from 'fs/promises';
import { areJidsSameUser, normalizeMessageContent } from '@whiskeysockets/baileys';

import { allIds, isOwner, loadSettings, ownerJid, roleOf, senderIds } from './permissions.js';
import { isInsult } from './profanity.js';
import { protectionOn } from './protection.js';

// From this many warnings on, the admins are asked to decide on a punishment
const SUGGEST_AT = 3;
const WARNINGS_FILE = './session/warnings.json';

const ADMIN_COMMANDS = ['.ban', '.kick', '.warn', '.unwarn', '.warnings', '.mute', '.unmute', '.delete'];
const OPEN_COMMANDS = ['.groupadmins', '.groupinfo'];

let loading;
let saving = Promise.resolve();

// A damaged file is an error, never a fresh start over everyone's warnings
function loadWarnings() {
  loading ??= readFile(WARNINGS_FILE, 'utf8')
    .then(JSON.parse)
    .catch(err => {
      if (err.code === 'ENOENT') return {};
      loading = undefined;
      throw err;
    });
  return loading;
}

// One write at a time, written aside first so a restart can't leave half a file
function saveWarnings() {
  saving = saving.then(async () => {
    await writeFile(`${WARNINGS_FILE}.tmp`, JSON.stringify(await loadWarnings()));
    await rename(`${WARNINGS_FILE}.tmp`, WARNINGS_FILE);
  }).catch(err => console.log('Warnings save error:', err.message));
  return saving;
}

const tag = jid => `@${jid.split('@')[0]}`;
// WhatsApp names a member by a phone number id or a hidden @lid id
const idsOf = member => [member.id, member.lid, member.phoneNumber].filter(Boolean);
const isSame = (member, jid) => Boolean(jid) && idsOf(member).some(id => areJidsSameUser(id, jid));
const isBot = (sock, member) => isSame(member, sock.user?.id) || isSame(member, sock.user?.lid);
const isAdmin = member => Boolean(member?.admin);

export const warningsOf = async (group, jid) => (await loadWarnings())[group]?.[jid] || 0;

// With group protection on, the third warning removes the member, when the bot is able to
export async function kickIfDue(sock, group, target, participants, count) {
  if (count < SUGGEST_AT || !await protectionOn(group)) return false;
  if (!participants.some(p => isAdmin(p) && isBot(sock, p)) || isAdmin(target) || isBot(sock, target)) return false;
  const [result] = await sock.groupParticipantsUpdate(group, [target.id], 'remove');
  if (result?.status !== '200') return false;
  delete (await loadWarnings())[group][target.id];
  await saveWarnings();
  await sock.sendMessage(group, { text: `🚫 تطرد ${tag(target.id)} بعد 3 تحذيرات.`, mentions: [target.id] });
  return true;
}

export async function addWarning(group, jid) {
  const all = await loadWarnings();
  all[group] ??= {};
  const count = all[group][jid] = (all[group][jid] || 0) + 1;
  await saveWarnings();
  return count;
}

// The owner and bot admins who are in the group, to be asked about a repeat offender
async function deciders(sock, participants) {
  const found = [];
  for (const p of participants) {
    if (await roleOf(await allIds(sock, idsOf(p))) !== 'member') found.push(p.id);
  }
  return found.length ? found : [ownerJid()].filter(Boolean);
}

async function warn(sock, group, target, participants, reason) {
  const count = await addWarning(group, target.id);
  if (await kickIfDue(sock, group, target, participants, count)) return;
  let text = `⚠️ إنذار لـ ${tag(target.id)}: ${reason}\nعدد الإنذارات: ${count}`;
  const mentions = [target.id];
  if (count >= SUGGEST_AT) {
    const staff = await deciders(sock, participants);
    text += `\n\nتكررات المخالفة. ${staff.map(tag).join(' ')}\nكنقترح الطرد: ردو على رسالتو بـ .kick إلا كنتو متافقين.`;
    mentions.push(...staff);
  }
  await sock.sendMessage(group, { text, mentions });
}

// Returns true when the message needs no other handling
export async function handleModeration(sock, msg) {
  const group = msg.key.remoteJid;
  const content = normalizeMessageContent(msg.message);
  const body = (content?.conversation || content?.extendedTextMessage?.text ||
    content?.imageMessage?.caption || content?.videoMessage?.caption || '').trim();
  if (!body) return false;

  const command = body.split(/\s+/)[0].toLowerCase();
  const isCommand = ADMIN_COMMANDS.includes(command) || OPEN_COMMANDS.includes(command);
  // fromMe is the bot's own number, which is never warned
  const insult = !msg.key.fromMe && isInsult(body);
  if (!group?.endsWith('@g.us')) {
    if (!isCommand) return false;
    await sock.sendMessage(group, { text: 'هاد الأمر خاص بالمجموعات.' });
    return true;
  }
  if (!isCommand && !insult) return false;

  const meta = await sock.groupMetadata(group);

  const { participants } = meta;
  const admins = participants.filter(isAdmin);
  const sender = participants.find(p =>
    isSame(p, msg.key.participant) || isSame(p, msg.key.participantAlt));
  const say = (text, mentions = []) => sock.sendMessage(group, { text, mentions });

  const ids = await allIds(sock, [...await senderIds(sock, msg), ...(sender ? idsOf(sender) : [])]);
  const role = await roleOf(ids);

  // Without knowing who sent it, we can't tell that they are not an admin
  if (insult && sender && role === 'member' && !isAdmin(sender) && !isBot(sock, sender)) {
    await warn(sock, group, sender, participants, 'كلام مسيء. راجع القوانين بـ .rules');
    console.log('Insult warning sent');
  }
  if (!isCommand) return false;

  if (command === '.groupadmins') {
    await say(`👮 مشرفين المجموعة:\n${admins.map(a => tag(a.id)).join('\n')}`, admins.map(a => a.id));
    return true;
  }

  if (command === '.groupinfo') {
    await say(`ℹ️ ${meta.subject}\n\nالأعضاء: ${participants.length}\nالمشرفين: ${admins.length}\nالإرسال: ${meta.announce ? 'المشرفين فقط' : 'للجميع'}${meta.creation ? `\nتصاوبات: ${new Date(meta.creation * 1000).toISOString().slice(0, 10)}` : ''}${meta.desc ? `\n\nالوصف:\n${meta.desc}` : ''}`);
    return true;
  }

  if (role === 'member') {
    await say('هاد الأمر غير للمالك وأدمن البوت.');
    return true;
  }
  if (role === 'admin' && (await loadSettings()).locked) {
    await say('🔒 أوامر الإدارة مقفولة، غير المالك يستعملها.');
    return true;
  }

  // kick, mute and delete are done by the bot, which WhatsApp only allows to an admin
  const botIsAdmin = participants.some(p => isAdmin(p) && isBot(sock, p));
  if (['.ban', '.kick', '.mute', '.unmute', '.delete'].includes(command) && !botIsAdmin) {
    await say('خاص البوت يكون مشرف فالمجموعة باش يدير هادشي.');
    return true;
  }

  if (command === '.mute' || command === '.unmute') {
    const mute = command === '.mute';
    await sock.groupSettingUpdate(group, mute ? 'announcement' : 'not_announcement');
    await say(mute ? '🔇 دابا غير المشرفين يقدرو يكتبو.' : '🔊 دابا كلشي يقدر يكتب.');
    return true;
  }

  const context = content.extendedTextMessage?.contextInfo;

  if (command === '.delete') {
    if (!context?.stanzaId) {
      await say('رد على الرسالة اللي بغيتي تمسح بـ .delete');
      return true;
    }
    await sock.sendMessage(group, {
      delete: {
        remoteJid: group,
        id: context.stanzaId,
        participant: context.participant,
        fromMe: participants.some(p => isBot(sock, p) && isSame(p, context.participant))
      }
    });
    return true;
  }

  // The member is the one mentioned, or else the author of the replied message
  const jid = context?.mentionedJid?.[0] || context?.participant;
  const target = participants.find(p => isSame(p, jid));

  if (command === '.warnings' && !jid) {
    const list = Object.entries((await loadWarnings())[group] || {});
    await say(list.length
      ? `📋 الإنذارات:\n${list.map(([id, n]) => `${tag(id)}: ${n}`).join('\n')}`
      : 'ما كاين حتى إنذار.', list.map(([id]) => id));
    return true;
  }

  if (!target) {
    await say(`رد على رسالة العضو ولا منشنو: ${command} @العضو`);
    return true;
  }

  if (command === '.warnings') {
    const count = (await loadWarnings())[group]?.[target.id] || 0;
    await say(`📋 ${tag(target.id)} عندو ${count} إنذار.`, [target.id]);
    return true;
  }

  if (command === '.unwarn') {
    const all = await loadWarnings();
    if (all[group]?.[target.id]) {
      delete all[group][target.id];
      await saveWarnings();
    }
    await say(`✅ تمسحو الإنذارات ديال ${tag(target.id)}.`, [target.id]);
    return true;
  }

  const targetIds = await allIds(sock, idsOf(target));
  // The owner may act on anyone; bot admins not on each other or on group admins
  if (isBot(sock, target) || isOwner(targetIds) ||
      (role !== 'owner' && (isAdmin(target) || await roleOf(targetIds) !== 'member'))) {
    await say('ما يمكنش تعاقب المالك ولا مشرف ولا أدمن البوت.');
    return true;
  }

  if (command === '.warn') {
    await warn(sock, group, target, participants, 'من عند الإدارة.');
    return true;
  }

  // .ban and .kick
  const [result] = await sock.groupParticipantsUpdate(group, [target.id], 'remove');
  if (result?.status !== '200') {
    await say('ما قدرتش نطرد هاد العضو.');
    return true;
  }
  await say(`🚫 تطرد ${tag(target.id)}.`, [target.id]);
  return true;
}
