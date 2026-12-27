
import makeWASocket, { areJidsSameUser, DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { readdir, rm } from 'fs/promises';

import { handleImpostor } from './impostor.js';
import { welcomeSticker } from './avatar.js';
import { handleCommand } from './commands.js';
import { handlePermissions, intlNumber, ownerNumber } from './permissions.js';
import { useSocket } from './quiz.js';
import { GROUP_NAME, handleModeration, removedByCommand } from './moderation.js';

const SESSION_DIR = './session';

// Members are welcomed and seen off only in groups whose name contains this
const WELCOME_TEXT = '👋 أهلاً بك في مجموعة نبيل!';

// The bot's own data shares the folder with the WhatsApp login, and outlives it
const BOT_DATA = ['bot-settings.json', 'warnings.json', 'quiz-scores.json', 'prediction-scores.json'];

// Removes the login. Empties the folder instead of removing it, so it can be a mounted volume.
async function clearSession() {
  const files = (await readdir(SESSION_DIR)).filter(f => !BOT_DATA.includes(f));
  await Promise.all(files.map(f => rm(`${SESSION_DIR}/${f}`, { recursive: true, force: true })));
}

async function startBot() {
  const number = intlNumber(process.env.PHONE_NUMBER);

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
  useSocket(sock);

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
    if (action !== 'add' && action !== 'remove') return;

    try {
      const { subject } = await sock.groupMetadata(id);
      if (!subject.includes(GROUP_NAME)) return;

      for (const member of participants) {
        // The bot itself joining or leaving needs no greeting
        if (areJidsSameUser(member.id, sock.user?.id) ||
            areJidsSameUser(member.id, sock.user?.lid)) continue;

        if (action === 'remove') {
          // Someone removed by .kick or .ban is not wished farewell
          if (removedByCommand.delete(member.id)) continue;

          await sock.sendMessage(id, {
            text: `👋 بالسلامة @${member.id.split('@')[0]}، غادي نتوحشوك!`,
            mentions: [member.id]
          });
          console.log('Goodbye sent');
          continue;
        }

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
    // 'notify' is a live message from a phone. Replayed history and the bot's own replies are not
    if (type !== 'notify') return;
    for (const msg of messages) {
      if (!msg.message) continue;
      try {
        if (await handlePermissions(sock, msg)) continue;
        if (await handleModeration(sock, msg)) continue;
        await handleImpostor(sock, msg);
        await handleCommand(sock, msg);
      } catch (err) {
        console.log('Command error:', err.message);
      }
    }
  });
}

if (!ownerNumber()) console.log('OWNER_NUMBER is not set: owner commands are off');

startBot().catch(console.error);
