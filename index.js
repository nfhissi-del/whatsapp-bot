
import makeWASocket, { DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { readdir, rm } from 'fs/promises';

import { handleImpostor } from './impostor.js';
import { handleParticipants } from './group-events.js';
import { handleCommand } from './commands.js';
import { handlePermissions, ownerNumber, rememberOwnerName } from './permissions.js';
import { useSocket } from './quiz.js';
import { handleModeration } from './moderation.js';
import { guardMessage } from './protection.js';
import { noteActivity } from './card.js';
import { commandRule } from './mila.js';
import { resumeArk } from './ark/index.js';

const SESSION_DIR = './session';

// WhatsApp limits how often a pairing code may be asked for; asking again at once keeps the limit up
const PAIRING_WAIT_MS = 10 * 60_000;
// The bot's own data, which outlives a WhatsApp login
const DATA_FILES = ['social.json', 'spin-points.json', 'bot-settings.json', 'warnings.json', 'group-settings.json', 'survival.json',
  'titan-ark.json', 'titan-ark.json.bak'];

// Empties the folder instead of removing it, so it can be a mounted volume.
async function clearSession() {
  const files = await readdir(SESSION_DIR);
  await Promise.all(files.filter(f => !DATA_FILES.includes(f)).map(f => rm(`${SESSION_DIR}/${f}`, { recursive: true, force: true })));
}

function recordActivity(sock, msg) {
  if (msg.key.fromMe) return Promise.resolve();
  return noteActivity(msg.key.remoteJid, msg.key.participant || msg.key.remoteJid, msg.pushName);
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
    printQRInTerminal: false,
    // A pairing code works while the login connection stays open: about 6 minutes with this, under 3 without
    qrTimeout: 60_000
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
    if (connection === 'open') resumeArk(sock).catch(err => console.log('TITAN ARK resume error:', err.message));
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

  sock.ev.on('group-participants.update', update => {
    try {
      handleParticipants(sock, update);
    } catch (err) {
      console.log('Welcome error:', err.message);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // 'notify' is a live message from a phone. Replayed history and the bot's own replies are not
    if (type !== 'notify') return;
    for (const msg of messages) {
      // A contact's status is not a chat: replying to one would post a status
      if (!msg.message || msg.key.remoteJid === 'status@broadcast') continue;
      try {
        // Its own catch: failing to save a name must not cost the command
        await rememberOwnerName(sock, msg).catch(err => console.log('Owner name error:', err.message));
        if (await handlePermissions(sock, msg)) continue;
        // A removed link or flood is answered by nothing else
        if (await guardMessage(sock, msg)) continue;
        await recordActivity(sock, msg).catch(err => console.log('Profile error:', err.message));
        // Only the owner may leave out the dot of a command
        if (!await commandRule(sock, msg)) continue;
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
