import { rm } from 'fs/promises';
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
import readline from 'readline';

const SESSION = './session2';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(resolve => rl.question(q, resolve));

async function start() {
  const number = (await ask('Enter number (212...): ')).replace(/\D/g, '');
  rl.close();

  if (!/^212[67]\d{8}$/.test(number)) {
    console.log('Invalid Moroccan number');
    return;
  }

  await connect(number);
}

async function connect(number) {
  let { state, saveCreds } = await useMultiFileAuthState(SESSION);

  // A code that was never completed leaves a half login behind, which breaks the next attempt
  if (state.creds.me && !state.creds.account) {
    await rm(SESSION, { recursive: true, force: true });
    ({ state, saveCreds } = await useMultiFileAuthState(SESSION));
  }

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false
  });

  sock.ev.on('creds.update', saveCreds);

  let requested = false;

  sock.ev.on('connection.update', async ({ qr, connection, lastDisconnect }) => {
    if (connection) console.log('Connection:', connection);

    if (qr && !requested && !state.creds.registered) {
      requested = true;
      try {
        const code = await sock.requestPairingCode(number);
        console.log('PAIRING CODE:', code);
      } catch (err) {
        console.log('Pairing error:', err.message);
      }
    }

    if (connection !== 'close') return;

    const status = lastDisconnect?.error?.output?.statusCode;

    // WhatsApp asks for this right after the code is accepted; linking only finishes after reconnecting
    if (status === DisconnectReason.restartRequired) {
      connect(number).catch(console.error);
    } else {
      console.log(`Connection closed (${status}). Run again.`);
    }
  });
}

start().catch(console.error);
