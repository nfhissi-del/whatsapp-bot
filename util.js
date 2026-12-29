// Small helpers shared by the feature commands.
import { areJidsSameUser } from '@whiskeysockets/baileys';

export const tag = jid => `@${jid.split('@')[0]}`;
export const isGroup = chat => Boolean(chat?.endsWith('@g.us'));

// أ, إ and آ are typed as ا, and ة as ه
export const norm = text => text.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');

export const contextOf = content => content?.extendedTextMessage?.contextInfo ||
  content?.imageMessage?.contextInfo || content?.videoMessage?.contextInfo;

// The member meant by a command: a mention, or else the author of the replied message
export const targetOf = content => {
  const context = contextOf(content);
  return (context?.mentionedJid?.[0] || context?.participant)?.replace(/:\d+(?=@)/, '') || null;
};

export const isSameAsBot = (sock, jid) =>
  [sock.user?.id, sock.user?.lid].some(id => id && areJidsSameUser(id, jid));

// 0 when the key may act now (and starts its wait), otherwise the seconds left
const until = new Map();
export function cooldown(key, ms) {
  const now = Date.now();
  const left = (until.get(key) ?? 0) - now;
  if (left > 0) return Math.ceil(left / 1000);
  if (until.size > 5000) for (const [k, t] of until) if (t <= now) until.delete(k);
  until.set(key, now + ms);
  return 0;
}
export const resetCooldowns = () => until.clear();
