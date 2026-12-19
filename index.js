import makeWASocket, { useMultiFileAuthState } from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./session');

  const sock = makeWASocket({
    auth: state
  });

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', ({ qr }) => { if (qr) qrcode.generate(qr, { small: true }); });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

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
