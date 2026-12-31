// Talking to the bot without a command: any private message, and in a group only
// a mention or a reply to one of its messages.
import { areJidsSameUser } from '@whiskeysockets/baileys';

import { geminiReply } from './gemini.js';
import { persona } from './mila.js';
import { isOwner, loadSettings, senderIds } from './permissions.js';
import { sendSpoken, wantsVoice } from './voice.js';

const HISTORY = 12;
const MAX_WAITING = 3; // per chat, so a flood of mentions doesn't become a flood of replies
const MAX_AGE_S = 120; // messages delivered after downtime get no late answers

const INSTRUCTION = `اكتبي بنفس حروف المستخدم (عربية أو لاتينية).
ستتلقى آخر رسائل المحادثة، كل سطر يبدأ باسم صاحبه، وسطرك يبدأ بـ "البوت" (هي أنتِ، ميلا). أجب على الرسالة الأخيرة فقط، بدون كتابة اسمك في البداية.`;

const histories = new Map();
const queues = new Map();

function remember(chat, name, text) {
  const history = [...(histories.get(chat) ?? []), `${name}: ${text.slice(0, 500)}`].slice(-HISTORY);
  histories.set(chat, history);
}

// Resolves when every reply in progress has been sent
export const idle = () => Promise.all([...queues.values()].map(q => q.tail));

export function handleChat(sock, msg, content, body) {
  const chat = msg.key.remoteJid;
  const group = chat?.endsWith('@g.us');
  if (!group && !/@(s\.whatsapp\.net|lid)$/.test(chat || '')) return;
  // The bot's own number never gets an answer, or it could end up talking to itself
  if (msg.key.fromMe || !body || body.startsWith('.')) return;
  if (msg.messageTimestamp && Date.now() / 1000 - Number(msg.messageTimestamp) > MAX_AGE_S) return;

  const context = content.extendedTextMessage?.contextInfo;
  const bot = [sock.user?.id, sock.user?.lid].filter(Boolean);
  const isBot = jid => Boolean(jid) && bot.some(id => areJidsSameUser(id, jid));
  const addressed = !group || context?.mentionedJid?.some(isBot) || isBot(context?.participant);

  const name = msg.pushName || 'مستخدم';
  const text = bot.reduce((t, id) => t.replaceAll(`@${id.split(/[:@]/)[0]}`, ''), body).trim() || 'سلام';
  // Group talk is kept as context, and only leaves the bot when someone addresses it
  if (!addressed) return remember(chat, name, text);

  const queue = queues.get(chat) ?? { waiting: 0, tail: Promise.resolve() };
  if (queue.waiting >= MAX_WAITING) return;
  queues.set(chat, queue);
  queue.waiting++;
  queue.tail = queue.tail.then(async () => {
    const owner = isOwner(await senderIds(sock, msg));
    if (!(await loadSettings()).aiOpen && !owner) return;
    const quoted = context?.quotedMessage?.conversation || context?.quotedMessage?.extendedTextMessage?.text;
    remember(chat, name, quoted ? `(ردا على: "${quoted.slice(0, 300)}") ${text}` : text);
    const answer = await geminiReply(histories.get(chat).join('\n'), `${persona(owner)}\n${INSTRUCTION}`);
    remember(chat, 'البوت', answer);
    if (!group && await wantsVoice(chat)) await sendSpoken(sock, chat, answer);
    else await sock.sendMessage(chat, { text: answer }, group ? { quoted: msg } : undefined);
  }).catch(err => console.log('Chat error:', err.message))
    .finally(() => { queue.waiting--; });
}
