
import makeWASocket, { useMultiFileAuthState } from '@whiskeysockets/baileys';

async function startBot() {
  const number = (process.env.PHONE_NUMBER || '').replace(/\D/g, '');

  if (!/^212[67]\d{8}$/.test(number)) {
    console.log('Set a valid Moroccan number in PHONE_NUMBER');
    return;
  }

  const { state, saveCreds } = await useMultiFileAuthState('./session');

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false
  });

  sock.ev.on('creds.update', saveCreds);

  if (!state.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(number);
        console.log('PAIRING CODE:', code);
      } catch (err) {
        console.log('Pairing error:', err.message);
      }
    }, 3000);
  }

  sock.ev.on('connection.update', ({ connection }) => {
    console.log('Connection:', connection);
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
