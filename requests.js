// Requests that wait for .قبول or .رفض (marriage and loans). A member has at most one
// waiting for them at a time, so an answer can never go to the wrong kind.
import { tag } from './util.js';

export const REQUEST_MS = 5 * 60_000;

const pending = new Map(); // "chat member" -> request
const kinds = {};
const key = (chat, member) => `${chat} ${member}`;
const LABEL = { marriage: 'طلب الزواج', loan: 'طلب السلف' };

export const registerRequest = (type, handlers) => { kinds[type] = handlers; };

// Why a new request can't be made now, or null
export function requestProblem(type, chat, from, to) {
  if (pending.has(key(chat, to))) return '⏳ هاد العضو عندو طلب كيتسنى الجواب، تسنى حتى يسالي.';
  if ([...pending.values()].some(r => r.chat === chat && r.from === from && r.type === type)) {
    return `⏳ عندك ${LABEL[type]} مازال كيتسنى الجواب.`;
  }
  return null;
}

export function addRequest(sock, request) {
  const id = key(request.chat, request.to);
  request.timer = setTimeout(() => {
    pending.delete(id);
    sock.sendMessage(request.chat, { text: `⌛ سالا الوقت على ${LABEL[request.type]} ديال ${tag(request.from)}.`, mentions: [request.from] })
      .catch(err => console.log('Request send error:', err.message));
  }, REQUEST_MS);
  request.timer.unref?.();
  pending.set(id, request);
}

export async function answerRequest({ chat, sender, command, say }) {
  const id = key(chat, sender);
  const request = pending.get(id);
  if (!request) return say('ما عندك حتى طلب كيتسنى.');
  // Removed before any await, so one request is answered once
  pending.delete(id);
  clearTimeout(request.timer);
  return kinds[request.type][command === '.قبول' ? 'accept' : 'reject'](request, say);
}

export function clearRequests() {
  for (const request of pending.values()) clearTimeout(request.timer);
  pending.clear();
}
