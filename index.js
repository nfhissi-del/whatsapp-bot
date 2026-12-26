
import makeWASocket, { areJidsSameUser, DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { readdir, rm } from 'fs/promises';

import { handleImpostor } from './impostor.js';
import { welcomeSticker } from './avatar.js';

const SESSION_DIR = './session';

// New members are welcomed only in groups whose name contains this
const WELCOME_GROUP = 'نبيل';
const WELCOME_TEXT = '👋 أهلاً بك في مجموعة نبيل!';

// Empties the folder instead of removing it, so it can be a mounted volume.
async function clearSession() {
  const files = await readdir(SESSION_DIR);
  await Promise.all(files.map(f => rm(`${SESSION_DIR}/${f}`, { recursive: true, force: true })));
}

// Sends one question to Gemini and returns the text of its answer
async function askAI(question) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Api-Revision': '2026-05-20',
      'x-goog-api-key': process.env.GEMINI_API_KEY
    },
    body: JSON.stringify({
      model: process.env.GEMINI_MODEL || 'gemini-helium',
      system_instruction: 'أنت مساعد داخل واتساب. جاوب باختصار وبنفس لغة السؤال، بما فيها الدارجة المغربية.',
      input: question,
      store: false
    }),
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error(`Gemini returned ${res.status}`);

  const { steps = [] } = await res.json();
  const answer = steps
    .filter(step => step.type === 'model_output')
    .flatMap(step => step.content || [])
    .map(part => part.text || '')
    .join('')
    .trim();
  if (!answer) throw new Error('Gemini returned no text');
  return answer;
}

async function startBot() {
  const number = (process.env.PHONE_NUMBER || '').replace(/\D/g, '');

  if (!/^212[67]\d{8}$/.test(number)) {
    console.log('Set a valid Moroccan number in PHONE_NUMBER');
    return;
  }

  let { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

  // A code that was never completed leaves a half login behind, which breaks the next attempt
  if (state.creds.me && !state.creds.account) {
    await clearSession();
    ({ state, saveCreds } = await useMultiFileAuthState(SESSION_DIR));
  }

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false
  });

  sock.ev.on('creds.update', saveCreds);

  let pairingTimer;

  if (!state.creds.registered) {
    pairingTimer = setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(number);
        console.log('PAIRING CODE:', code);
      } catch (err) {
        console.log('Pairing error:', err.message);
      }
    }, 3000);
  }

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    if (!connection) return;
    console.log('Connection:', connection);
    if (connection !== 'close') return;

    clearTimeout(pairingTimer);
    const reason = lastDisconnect?.error?.output?.statusCode;
    console.log('Disconnect reason:', reason);

    // WhatsApp closes the connection right after a code is accepted, so we must
    // reconnect. A logged-out or never-linked session can't be reused.
    if (reason === DisconnectReason.loggedOut ||
        (!state.creds.registered && !state.creds.account)) {
      await clearSession();
    }

    setTimeout(() => startBot().catch(console.error), 3000);
  });

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (action !== 'add') return;

    try {
      const { subject } = await sock.groupMetadata(id);
      if (!subject.includes(WELCOME_GROUP)) return;

      for (const member of participants) {
        // The bot being added to the group is not a new member to greet
        if (areJidsSameUser(member.id, sock.user?.id) ||
            areJidsSameUser(member.id, sock.user?.lid)) continue;

        await sock.sendMessage(id, { text: WELCOME_TEXT });
        console.log('Welcome sent');

        // The text is already out, so a failed sticker costs nothing else
        try {
          await sock.sendMessage(id, { sticker: await welcomeSticker(sock, member), isAnimated: true });
        } catch (err) {
          console.log('Sticker error:', err.message);
        }
      }
    } catch (err) {
      console.log('Welcome error:', err.message);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // Only live messages: replayed history must not move a game
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        await handleImpostor(sock, msg);
      } catch (err) {
        console.log('Impostor error:', err.message);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg?.message || msg.key.fromMe) return;

    const from = msg.key.remoteJid;
    const body = msg.message.conversation ||
      msg.message.extendedTextMessage?.text || '';

    const command = body.trim().toLowerCase();

    if (command === 'menu') {
      await sock.sendMessage(from, {
        text: '🤖 مرحبا بك في البوت!\n\nping - اختبار البوت\ncreator - معلومات البوت\nai سؤالك - سول الذكاء الاصطناعي\n.انشاء_لعبة - لعبة المحتال'
      });
    }

    if (command === 'ping') {
      await sock.sendMessage(from, { text: 'Pong! 🏓 البوت خدام.' });
    }

    if (command === 'creator') {
      await sock.sendMessage(from, { text: 'صُنع باستعمال Baileys ❤️' });
    }

    const question = body.trim().match(/^ai\s+([\s\S]+)/i)?.[1];
    if (question) {
      let text;
      if (!process.env.GEMINI_API_KEY) {
        console.log('AI error: GEMINI_API_KEY is not set');
        text = 'الذكاء الاصطناعي مازال ما تفعلش.';
      } else {
        try {
          text = await askAI(question.slice(0, 2000));
        } catch (err) {
          console.log('AI error:', err.message);
          text = 'ما قدرتش نجاوب دبا، عاود من بعد.';
        }
      }
      await sock.sendMessage(from, { text });
    }
  });
}

startBot().catch(console.error);
