// Who may do what. The owner is the number in OWNER_NUMBER and nothing in a chat
// can change it. Bot admins are chosen by the owner; being a WhatsApp group admin
// gives no rights over the bot.
import { readFile, rename, writeFile } from 'fs/promises';
import { normalizeMessageContent } from '@whiskeysockets/baileys';

const SETTINGS_FILE = './session/bot-settings.json';

export const ownerNumber = () => (process.env.OWNER_NUMBER || '').replace(/\D/g, '');
export const ownerJid = () => ownerNumber() ? `${ownerNumber()}@s.whatsapp.net` : null;

let settings;
export async function loadSettings() {
  if (!settings) {
    let saved = {};
    try {
      saved = JSON.parse(await readFile(SETTINGS_FILE, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') console.log('Settings file error:', err.message);
    }
    // Each admin is the list of ids WhatsApp uses for one person
    settings = { admins: [], locked: false, aiOpen: true, ...saved };
  }
  return settings;
}

async function saveSettings() {
  // Written aside first, so a restart can't leave half a file
  await writeFile(`${SETTINGS_FILE}.tmp`, JSON.stringify(settings));
  await rename(`${SETTINGS_FILE}.tmp`, SETTINGS_FILE);
}

// 2126...:3@s.whatsapp.net and 2126...@s.whatsapp.net are the same person
const plain = jid => jid.replace(/:\d+(?=@)/, '');

// A person has a phone number id and a hidden @lid id; returns all that are known
export async function allIds(sock, jids) {
  const ids = new Set(jids.filter(Boolean).map(plain));
  const mapping = sock.signalRepository?.lidMapping;
  for (const id of [...ids]) {
    try {
      const other = id.endsWith('@lid')
        ? await mapping?.getPNForLID(id)
        : await mapping?.getLIDForPN(id);
      if (other) ids.add(plain(other));
    } catch (err) {
      console.log('Id lookup error:', err.message);
    }
  }
  return [...ids];
}

export function senderIds(sock, msg) {
  const { key } = msg;
  // In a private chat remoteJid is the other person, so it never names us
  if (key.fromMe) return allIds(sock, [sock.user?.id, sock.user?.lid]);
  if (key.remoteJid?.endsWith('@g.us')) return allIds(sock, [key.participant, key.participantAlt]);
  return allIds(sock, [key.participant || key.remoteJid, key.participantAlt || key.remoteJidAlt]);
}

// WhatsApp gives no way to look up someone's profile name; it comes with their messages
export async function rememberOwnerName(sock, msg) {
  if (!msg.pushName || !isOwner(await senderIds(sock, msg))) return;
  const current = await loadSettings();
  if (current.ownerName === msg.pushName) return;
  current.ownerName = msg.pushName;
  await saveSettings();
}

async function ownerCard(sock, chat) {
  const jid = ownerJid();
  if (!jid) return sock.sendMessage(chat, { text: 'مالك البوت ما محددش.' });
  const botIsOwner = (await allIds(sock, [sock.user?.id, sock.user?.lid])).includes(jid);
  const name = (await loadSettings()).ownerName || (botIsOwner && sock.user?.name) || 'ما معروفاش';
  const caption = `👑 مالك البوت\nالسمية: ${name}\nالنمرة: ${ownerNumber()}`;
  try {
    const url = await sock.profilePictureUrl(jid, 'image', 10000);
    const res = url && await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (res?.ok) return await sock.sendMessage(chat, { image: Buffer.from(await res.arrayBuffer()), caption });
  } catch (err) {
    console.log('Owner photo error:', err.message);
  }
  return sock.sendMessage(chat, { text: caption });
}

export const isOwner = ids => ids.includes(ownerJid());

export async function isBotAdmin(ids) {
  return (await loadSettings()).admins.some(admin => admin.some(id => ids.includes(id)));
}

// 'owner', 'admin' or 'member'
export async function roleOf(ids) {
  if (isOwner(ids)) return 'owner';
  return await isBotAdmin(ids) ? 'admin' : 'member';
}

const OWNER_COMMANDS = ['.addadmin', '.removeadmin', '.admins', '.botlock', '.botunlock', '.aiopen', '.aiclose'];

const tag = jid => `@${jid.split('@')[0]}`;

// The person meant by .addadmin: a mention, a replied message, or a typed number
async function targetIds(sock, msg, content, args) {
  const context = content.extendedTextMessage?.contextInfo;
  let jid = context?.mentionedJid?.[0] || context?.participant;
  if (!jid) {
    // 06... is a Moroccan number written the local way
    const number = args.replace(/[\s()+-]/g, '').replace(/^00/, '').replace(/^0(?=[67]\d{8}$)/, '212');
    if (!/^\d{8,15}$/.test(number)) return null;
    jid = `${number}@s.whatsapp.net`;
  }
  const known = [jid];
  // A group's member list links the two ids of a person
  if (msg.key.remoteJid.endsWith('@g.us')) {
    const { participants } = await sock.groupMetadata(msg.key.remoteJid);
    const member = participants.find(p => [p.id, p.lid, p.phoneNumber].includes(jid));
    if (member) known.push(member.id, member.lid, member.phoneNumber);
  }
  return allIds(sock, known);
}

// Returns true when the message was one of the owner or permission commands
export async function handlePermissions(sock, msg) {
  const content = normalizeMessageContent(msg.message);
  const body = (content?.conversation || content?.extendedTextMessage?.text || '').trim();
  const [first] = body.split(/\s+/);
  const command = first.toLowerCase();
  if (command !== '.owner' && command !== '.المالك' && !OWNER_COMMANDS.includes(command)) return false;

  const chat = msg.key.remoteJid;
  const say = (text, mentions = []) => sock.sendMessage(chat, { text, mentions });

  if (command === '.المالك') {
    await ownerCard(sock, chat);
    return true;
  }

  if (command === '.owner') {
    const owner = ownerJid();
    await say(owner ? `👑 مالك البوت: ${tag(owner)}` : 'مالك البوت ما محددش.', owner ? [owner] : []);
    return true;
  }

  if (!isOwner(await senderIds(sock, msg))) {
    await say('هاد الأمر غير لمالك البوت.');
    return true;
  }

  const current = await loadSettings();

  if (command === '.botlock' || command === '.botunlock') {
    current.locked = command === '.botlock';
    await saveSettings();
    await say(current.locked ? '🔒 أوامر الإدارة مقفولة، غير المالك يستعملها.' : '🔓 أدمن البوت رجعو يقدرو يستعملو أوامر الإدارة.');
    return true;
  }

  if (command === '.aiopen' || command === '.aiclose') {
    current.aiOpen = command === '.aiopen';
    await saveSettings();
    await say(current.aiOpen ? '🤖 .ai محلول للجميع.' : '🤖 .ai غير للمالك.');
    return true;
  }

  if (command === '.admins') {
    // Shown by phone number when we know it
    const list = current.admins.map(ids => ids.find(id => id.endsWith('@s.whatsapp.net')) || ids[0]);
    await say(list.length ? `🛡️ أدمن البوت:\n${list.map(tag).join('\n')}` : 'ما كاين حتى أدمن للبوت.', list);
    return true;
  }

  const ids = await targetIds(sock, msg, content, body.slice(first.length).trim());
  if (!ids) {
    await say(`رد على العضو ولا منشنو ولا كتب النمرة: ${command} 212600000000`);
    return true;
  }
  const botIds = await allIds(sock, [sock.user?.id, sock.user?.lid]);
  const shown = ids.find(id => id.endsWith('@s.whatsapp.net')) || ids[0];
  const others = current.admins.filter(admin => !admin.some(id => ids.includes(id)));

  if (command === '.addadmin') {
    if (isOwner(ids) || ids.some(id => botIds.includes(id))) {
      await say('المالك والبوت ما محتاجينش يتزادو.');
      return true;
    }
    current.admins = [...others, ids];
    await saveSettings();
    await say(`✅ ${tag(shown)} ولا أدمن ديال البوت.`, [shown]);
    return true;
  }

  if (others.length === current.admins.length) {
    await say(`${tag(shown)} ماشي أدمن ديال البوت.`, [shown]);
    return true;
  }
  current.admins = others;
  await saveSettings();
  await say(`✅ ${tag(shown)} ما بقاش أدمن ديال البوت.`, [shown]);
  return true;
}
