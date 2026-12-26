
import makeWASocket, { areJidsSameUser, DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { readdir, rm } from 'fs/promises';

const SESSION_DIR = './session';

// New members are welcomed only in groups whose name contains this
const WELCOME_GROUP = 'نبيل';
const WELCOME_TEXT = '👋 أهلاً بك في مجموعة نبيل!';

// Empties the folder instead of removing it, so it can be a mounted volume.
async function clearSession() {
  const files = await readdir(SESSION_DIR);
  await Promise.all(files.map(f => rm(`${SESSION_DIR}/${f}`, { recursive: true, force: true })));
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
      }
    } catch (err) {
      console.log('Welcome error:', err.message);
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
        text: '🤖 مرحبا بك في البوت!\n\nping - اختبار البوت\ncreator - معلومات البوت'
      });
    }

    if (command === 'ping') {
      await sock.sendMessage(from, { text: 'Pong! 🏓 البوت خدام.' });
    }

    if (command === 'creator') {
      await sock.sendMessage(from, { text: 'صُنع باستعمال Baileys ❤️' });
    }
  });
}

startBot().catch(console.error);
