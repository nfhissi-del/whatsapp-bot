import { addPoints, showLeaderboard } from './points.js';

const rounds = new Map();

export async function handlePrediction(sock, msg, body, sender) {
  const chat = msg.key.remoteJid;
  const [raw, ...rest] = body.trim().split(/\s+/);
  const cmd = raw.toLowerCase();
  const args = rest.join(' ').trim();
  const commands = ['.توقع', '.اختار', '.توقعسالي', '.ترتيب'];
  if (!commands.includes(cmd)) return false;

  const say = (text, mentions = []) =>
    sock.sendMessage(chat, { text, mentions });

  if (!chat?.endsWith('@g.us')) {
    await say('هاد اللعبة خاصة بالمجموعات.');
    return true;
  }

  if (cmd === '.توقع') {
    if (rounds.has(chat)) {
      await say('كاينة جولة خدامة دابا.');
      return true;
    }
    const parts = args.split('|').map(s => s.trim());
    if (parts.length !== 3 || parts.some(s => !s)) {
      await say('كتب هكا: .توقع شكون يربح؟ | الفريق الأول | الفريق الثاني');
      return true;
    }
    const [question, a, b] = parts;
    rounds.set(chat, { host: sender, picks: new Map(), a, b });
    await say(`🔮 ${question}\n1. ${a}\n2. ${b}\n\nجاوب بـ .اختار 1 أو .اختار 2`);
    return true;
  }

  if (cmd === '.اختار') {
    const round = rounds.get(chat);
    if (!round) await say('ما كايناش جولة مفتوحة.');
    else if (!['1', '2'].includes(args)) await say('كتب .اختار 1 أو .اختار 2');
    else if (round.picks.has(sender)) await say('راك اخترتي من قبل.');
    else {
      round.picks.set(sender, args);
      await say('✅ تسجّل الاختيار ديالك.');
    }
    return true;
  }

  if (cmd === '.توقعسالي') {
    const round = rounds.get(chat);
    if (!round) await say('ما كايناش جولة مفتوحة.');
    else if (sender !== round.host) await say('غير اللي بدا الجولة يقدر يساليها.');
    else if (!['1', '2'].includes(args)) await say('كتب .توقعسالي 1 أو .توقعسالي 2');
    else {
      rounds.delete(chat);
      let winners = 0;
      for (const [player, pick] of round.picks) {
        // The host decides the answer, so the host can't win it
        if (pick !== args || player === round.host) continue;
        await addPoints(chat, player, 10);
        winners++;
      }
      await say(`🏆 الجواب الصحيح: ${args === '1' ? round.a : round.b}\nعدد اللي صابو: ${winners}\nكل واحد ربح 10 نقط.`);
    }
    return true;
  }

  await showLeaderboard(chat, say);
  return true;
}
