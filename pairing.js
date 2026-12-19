import makeWASocket, { useMultiFileAuthState } from '@whiskeysockets/baileys';
import readline from 'readline';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(resolve => rl.question(q, resolve));

async function start() {
  const number = (await ask('Enter number (212...): ')).replace(/\D/g, '');
  rl.close();

  if (!/^212[67]\d{8}$/.test(number)) {
    console.log('Invalid Moroccan number');
    return;
  }

  const { state, saveCreds } = await useMultiFileAuthState('./session2');
  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false
  });

  sock.ev.on('creds.update', saveCreds);

  let requested = false;

  sock.ev.on('connection.update', async ({ qr, connection }) => {
    console.log('Connection:', connection);

    if (qr && !requested && !state.creds.registered) {
      requested = true;
      try {
        const code = await sock.requestPairingCode(number);
        console.log('PAIRING CODE:', code);
      } catch (err) {
        console.log('Pairing error:', err.message);
      }
    }
  });
}

start().catch(console.error);
