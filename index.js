
import makeWASocket, { areJidsSameUser, DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { readdir, rm } from 'fs/promises';

import { handleImpostor } from './impostor.js';
import { welcomeSticker } from './avatar.js';
import { handleCommand } from './commands.js';
import { handlePermissions, ownerNumber, rememberOwnerName } from './permissions.js';
import { useSocket } from './quiz.js';
import { handleModeration, removedByCommand } from './moderation.js';

const SESSION_DIR = './session';

// WhatsApp limits how often a pairing code may be asked for; asking again at once keeps the limit up
const PAIRING_WAIT_MS = 10 * 60_000;
// The bot's own data, which outlives a WhatsApp login
const DATA_FILES = ['spin-points.json', 'bot-settings.json', 'warnings.json'];

// Empties the folder instead of removing it, so it can be a mounted volume.
async function clearSession() {
  const files = await readdir(SESSION_DIR);
  await Promise.all(files.filter(f => !DATA_FILES.includes(f)).map(f => rm(`${SESSION_DIR}/${f}`, { recursive: true, force: true })));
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
  useSocket(sock);

  let pairingTimer;
  let pairingFailed = false;

  if (!state.creds.registered) {
    pairingTimer = setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(number);
        console.log('PAIRING CODE:', code);
      } catch (err) {
        console.log('Pairing error:', err.message);
        pairingFailed = true;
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

    if (pairingFailed) console.log('Waiting 10 minutes before asking for a new pairing code');
    setTimeout(() => startBot().catch(console.error), pairingFailed ? PAIRING_WAIT_MS : 3000);
  });

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (action !== 'add' && action !== 'remove') return;

    try {
      const { subject } = await sock.groupMetadata(id);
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

        await sock.sendMessage(id, { text: `👋 أهلاً بك في مجموعة ${subject}!` });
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
        // Its own catch: failing to save a name must not cost the command
        await rememberOwnerName(sock, msg).catch(err => console.log('Owner name error:', err.message));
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

// A failure nobody caught is logged; it must not take the bot down
process.on('unhandledRejection', err => console.log('Unhandled error:', err?.message || err));

startBot().catch(console.error);
