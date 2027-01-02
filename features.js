// The router for the newer commands.
import { handleArk } from './ark/index.js';
import { handleCard } from './card.js';
import { handleDownload } from './download.js';
import { handleQamar, handleQital } from './games.js';
import { handleHadith, handleQuran } from './islam.js';
import { FUN_COMMANDS } from './fun.js';
import { handleInfo } from './info.js';
import { MARRIAGE_COMMANDS } from './marriage.js';
import { MONEY_COMMANDS } from './money.js';
import { handleProtection } from './protection.js';
import { answerRequest } from './requests.js';
import { handleSticker } from './stickers.js';
import { SURVIVAL_NAMES, handleSurvival } from './survival.js';
import { handleTranslate, handleVoice } from './voice.js';
import { cooldown } from './util.js';

// Keyed by the command with أ إ آ written ا and ة written ه
const COMMANDS = new Map();
const add = (names, handler, command) => {
  for (const name of names) COMMANDS.set(key(name), { handler, command: command ?? name });
};
const key = name => name.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');

for (const [name, handler] of Object.entries({ ...MONEY_COMMANDS, ...MARRIAGE_COMMANDS, ...FUN_COMMANDS })) add([name], handler);
for (const name of SURVIVAL_NAMES) add([name], handleSurvival);
add(['.ark'], handleArk);
add(['.قبول'], answerRequest);
add(['.رفض'], answerRequest);
add(['.ملصق'], handleSticker);
add(['.ملصقنص'], handleSticker);
add(['.حمل'], handleDownload);
add(['.حملصوت'], handleDownload);
add(['.صوت'], handleVoice);
add(['.ترجمه'], handleTranslate, '.ترجمة');
add(['.بطاقتي'], handleCard);
add(['.بطاقه'], handleCard, '.بطاقة');
add(['.صلاة'], handleInfo);
add(['.طقس'], handleInfo);
add(['.قمر'], handleQamar);
add(['.قتال'], handleQital);
add(['.قران'], handleQuran, '.قرآن');
add(['.حديث'], handleHadith);
for (const name of ['.حمايةالمجموعة', '.تحذير', '.تحذيراتي']) add([name], handleProtection);

// Commands that move points get a short wait, so a flood of them changes nothing
const PACED = new Set(Object.keys(MONEY_COMMANDS).map(key));

// Returns true when the message was one of these commands. Never throws
export async function handleFeature(sock, msg, content, body, sender) {
  const [first] = body.split(/\s+/);
  let typed = key(first);
  let args = body.slice(first.length).trim();
  // ".حماية المجموعة" written apart is the group's protection, not the member's shield
  if (typed === key('.حماية') && key(args).startsWith(key('المجموعة'))) {
    typed = key('.حمايةالمجموعة');
  }
  // Phones capitalise the first letter: .Ark is .ark
  if (typed.toLowerCase() === '.ark') typed = '.ark';
  const entry = COMMANDS.get(typed);
  if (!entry) return false;
  // ".صوت @player" is a vote in the impostor game, which has handled it already
  if (entry.handler === handleVoice && content.extendedTextMessage?.contextInfo?.mentionedJid?.length) return true;

  const chat = msg.key.remoteJid;
  const say = (text, mentions = []) => sock.sendMessage(chat, { text, mentions });
  try {
    if (PACED.has(typed) && cooldown(`points ${chat} ${sender}`, 2000)) return true;
    await entry.handler({ sock, msg, content, chat, sender, command: entry.command, args, say });
  } catch (err) {
    console.log(`${entry.command} error:`, err.stack || err.message);
    await say('وقع مشكل فهاد الأمر.').catch(e => console.log('Send error:', e.message));
  }
  return true;
}
