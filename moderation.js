// Group administration and protection, only in groups whose name contains نبيل
import { readFile, writeFile } from 'fs/promises';
import { areJidsSameUser, normalizeMessageContent } from '@whiskeysockets/baileys';

import { isInsult } from './profanity.js';

export const GROUP_NAME = 'نبيل';
// From this many warnings on, the admins are asked to decide on a punishment
const SUGGEST_AT = 3;
const WARNINGS_FILE = './session/warnings.json';

const ADMIN_COMMANDS = ['.ban', '.kick', '.warn', '.unwarn', '.warnings', '.mute', '.unmute', '.delete'];
const OPEN_COMMANDS = ['.admins', '.groupinfo'];

// Members removed by a command, so they get no friendly goodbye
export const removedByCommand = new Set();

let warnings;
async function loadWarnings() {
  if (!warnings) {
    try {
      warnings = JSON.parse(await readFile(WARNINGS_FILE, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') console.log('Warnings file error:', err.message);
      warnings = {};
    }
  }
  return warnings;
}
const saveWarnings = () => writeFile(WARNINGS_FILE, JSON.stringify(warnings));

const tag = jid => `@${jid.split('@')[0]}`;
// WhatsApp names a member by a phone number id or a hidden @lid id
const idsOf = member => [member.id, member.lid, member.phoneNumber].filter(Boolean);
const isSame = (member, jid) => Boolean(jid) && idsOf(member).some(id => areJidsSameUser(id, jid));
const isBot = (sock, member) => isSame(member, sock.user?.id) || isSame(member, sock.user?.lid);
const isAdmin = member => Boolean(member?.admin);

async function addWarning(group, jid) {
  const all = await loadWarnings();
  all[group] ??= {};
  const count = all[group][jid] = (all[group][jid] || 0) + 1;
  await saveWarnings();
  return count;
}

async function warn(sock, group, target, admins, reason) {
  const count = await addWarning(group, target.id);
  let text = `⚠️ إنذار لـ ${tag(target.id)}: ${reason}\nعدد الإنذارات: ${count}`;
  const mentions = [target.id];
  if (count >= SUGGEST_AT) {
    text += `\n\nتكررات المخالفة. ${admins.map(a => tag(a.id)).join(' ')}\nكنقترح الطرد: ردو على رسالتو بـ .kick إلا كنتو متافقين.`;
    mentions.push(...admins.map(a => a.id));
  }
  await sock.sendMessage(group, { text, mentions });
}

// Returns true when the message needs no other handling
export async function handleModeration(sock, msg) {
  const group = msg.key.remoteJid;
  if (!group?.endsWith('@g.us')) return false;

  const content = normalizeMessageContent(msg.message);
  const body = (content?.conversation || content?.extendedTextMessage?.text ||
    content?.imageMessage?.caption || content?.videoMessage?.caption || '').trim();
  if (!body) return false;

  const command = body.split(/\s+/)[0].toLowerCase();
  const isCommand = ADMIN_COMMANDS.includes(command) || OPEN_COMMANDS.includes(command);
  // fromMe is the owner of the bot's number, who is never warned
  const owner = Boolean(msg.key.fromMe);
  const insult = !owner && isInsult(body);
  if (!isCommand && !insult) return false;

  const meta = await sock.groupMetadata(group);
  if (!meta.subject.includes(GROUP_NAME)) return false;

  const { participants } = meta;
  const admins = participants.filter(isAdmin);
  const sender = participants.find(p =>
    isSame(p, msg.key.participant) || isSame(p, msg.key.participantAlt));
  const say = (text, mentions = []) => sock.sendMessage(group, { text, mentions });

  // Without knowing who sent it, we can't tell that they are not an admin
  if (insult && sender && !isAdmin(sender) && !isBot(sock, sender)) {
    await warn(sock, group, sender, admins, 'كلام مسيء. راجع القوانين بـ .rules');
    console.log('Insult warning sent');
  }
  if (!isCommand) return false;

  if (command === '.admins') {
    await say(`👮 المشرفين:\n${admins.map(a => tag(a.id)).join('\n')}`, admins.map(a => a.id));
    return true;
  }

  if (command === '.groupinfo') {
    await say(`ℹ️ ${meta.subject}\n\nالأعضاء: ${participants.length}\nالمشرفين: ${admins.length}\nالإرسال: ${meta.announce ? 'المشرفين فقط' : 'للجميع'}${meta.creation ? `\nتصاوبات: ${new Date(meta.creation * 1000).toISOString().slice(0, 10)}` : ''}${meta.desc ? `\n\nالوصف:\n${meta.desc}` : ''}`);
    return true;
  }

  if (!owner && !isAdmin(sender)) {
    await say('هاد الأمر غير للمشرفين.');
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

  if (isAdmin(target) || isBot(sock, target)) {
    await say('ما يمكنش تعاقب مشرف ولا صاحب البوت.');
    return true;
  }

  if (command === '.warn') {
    await warn(sock, group, target, admins, 'من عند المشرف.');
    return true;
  }

  // .ban and .kick
  for (const id of idsOf(target)) removedByCommand.add(id);
  const [result] = await sock.groupParticipantsUpdate(group, [target.id], 'remove');
  if (result?.status !== '200') {
    for (const id of idsOf(target)) removedByCommand.delete(id);
    await say('ما قدرتش نطرد هاد العضو.');
    return true;
  }
  await say(`🚫 تطرد ${tag(target.id)}.`, [target.id]);
  return true;
}
