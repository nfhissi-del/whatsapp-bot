import { readFile, writeFile } from 'fs/promises';

// Points are saved; open rounds live in memory, so a restart ends them
const SCORES_FILE = './session/prediction-scores.json';

const rounds = new Map();
let scores;

async function loadScores() {
  if (!scores) {
    try {
      scores = JSON.parse(await readFile(SCORES_FILE, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') console.log('Prediction scores file error:', err.message);
      scores = {};
    }
  }
  return scores;
}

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
      const all = await loadScores();
      const board = all[chat] ??= {};
      let winners = 0;
      for (const [player, pick] of round.picks) {
        if (pick !== args) continue;
        board[player] = (board[player] ?? 0) + 10;
        winners++;
      }
      try {
        await writeFile(SCORES_FILE, JSON.stringify(all));
      } catch (err) {
        console.log('Prediction scores file error:', err.message);
      }
      await say(`🏆 الجواب الصحيح: ${args === '1' ? round.a : round.b}\nعدد اللي صابو: ${winners}\nكل واحد ربح 10 نقط.`);
    }
    return true;
  }

  const board = Object.entries((await loadScores())[chat] ?? {})
    .sort((a, b) => b[1] - a[1]);
  if (!board.length) await say('ما كايناش نقاط دابا.');
  else {
    const lines = board.map(([jid, points], i) =>
      `${i + 1}. @${jid.split('@')[0]} — ${points} نقطة`);
    await say(`🏆 الترتيب\n${lines.join('\n')}`, board.map(([jid]) => jid));
  }
  return true;
}
