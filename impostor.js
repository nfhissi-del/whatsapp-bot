// لعبة المحتال: everyone gets the same secret word in private, except one impostor.
// Games live in memory, one per group, so a restart ends them.
import { randomInt } from 'crypto';
import { areJidsSameUser, normalizeMessageContent } from '@whiskeysockets/baileys';

import { addPoints } from './points.js';

const WIN_POINTS = 100;
const MIN_PLAYERS = 2;
// With two players a vote always ties, so the impostor guesses the word instead
const GUESSES = 3;
const MAX_PLAYERS = 8;

const WORDS = [
  'الكسكس', 'الطاجين', 'أتاي', 'الحريرة', 'المسمن', 'الحمام', 'السوق', 'المسجد',
  'العرس', 'العيد', 'البحر', 'الجبل', 'الصحرا', 'المدرسة', 'السبيطار', 'القهوة',
  'الطيارة', 'التران', 'الطوموبيل', 'البشكليطة', 'التلفون', 'التلفازة', 'الثلاجة', 'الكرة',
  'الشتا', 'الشمس', 'القمر', 'المش', 'الكلب', 'الجمل', 'الحوت', 'البنان',
  'الدلاح', 'الزيتون', 'الساعة', 'المراية', 'الصباط', 'الجلابة', 'السينما', 'المكتبة'
];

const games = new Map();

const findPlayer = (game, jid) => game.players.find(p => areJidsSameUser(p, jid));
const tag = jid => `@${jid.split('@')[0]}`;
// الطاجين, طاجين and طاجينْ are the same guess
const bare = word => word.trim().replace(/[\u064B-\u0652ـ]/g, '').replace(/[أإآ]/g, 'ا')
  .replace(/ة/g, 'ه').replace(/^ال/, '');

export async function handleImpostor(sock, msg) {
  const group = msg.key.remoteJid;
  if (!group || msg.key.fromMe) return;

  const content = normalizeMessageContent(msg.message);
  const body = (content?.conversation || content?.extendedTextMessage?.text || '').trim();
  if (!body.startsWith('.')) return;

  // .إنشاء_لعبة and .أبدأ are the same commands as .انشاء_لعبة and .ابدا
  // .لعبة محتال is the short way to start one
  const command = /^\.لعب[ةه][\s_]+(ال)?محتال$/.test(body)
    ? '.انشاء_لعبة'
    : body.split(/\s+/)[0].replace(/[أإآ]/g, 'ا');
  // ".صوت @player" is a vote; ".صوت سؤال" asks the voice assistant
  const mentions = content?.extendedTextMessage?.contextInfo?.mentionedJid;
  if (command === '.صوت' && !mentions?.length && body.split(/\s+/).length > 1) return;
  if (!group.endsWith('@g.us')) {
    if (['.انشاء_لعبة', '.انضم', '.ابدا', '.صوت', '.خمن', '.انهاء'].includes(command)) {
      await sock.sendMessage(group, { text: 'هاد اللعبة خاصة بالمجموعات.' });
    }
    return;
  }
  const sender = msg.key.participant;
  const game = games.get(group);
  const say = (text, mentions = []) => sock.sendMessage(group, { text, mentions });

  if (command === '.انشاء_لعبة') {
    if (game) return say('كاينة لعبة دابا. باش تسالوها: .انهاء');
    games.set(group, { phase: 'lobby', owner: sender, players: [sender], votes: new Map() });
    return say(`🕵️ لعبة المحتال!\n${tag(sender)} صاوب لعبة.\n\nاكتب .انضم باش تلعب (من ${MIN_PLAYERS} لـ ${MAX_PLAYERS})\nومن بعد .ابدأ`, [sender]);
  }

  if (!['.انضم', '.ابدا', '.صوت', '.خمن', '.انهاء'].includes(command)) return;
  if (!game) return say('ما كايناش لعبة. اكتب .لعبة محتال');

  if (command === '.انضم') {
    if (game.phase !== 'lobby') return say('اللعبة بدات، تسنى الجاية.');
    if (findPlayer(game, sender)) return say('راك داخل من قبل.');
    if (game.players.length >= MAX_PLAYERS) return say('اللعبة عامرة.');
    game.players.push(sender);
    return say(`✅ ${tag(sender)} دخل (${game.players.length}/${MAX_PLAYERS})`, [sender]);
  }

  if (!findPlayer(game, sender)) return say('هاد الأمر غير للاعبين.');

  if (command === '.انهاء') {
    games.delete(group);
    return say('🛑 تسالات اللعبة.');
  }

  if (command === '.ابدا') {
    if (game.phase !== 'lobby') return say('اللعبة بدات من قبل.');
    if (!areJidsSameUser(sender, game.owner)) return say('غير لي صاوب اللعبة يقدر يبداها.');
    if (game.players.length < MIN_PLAYERS) return say(`خاص على الأقل ${MIN_PLAYERS} لاعبين.`);

    game.phase = 'starting';
    game.word = WORDS[randomInt(WORDS.length)];
    game.impostor = game.players[randomInt(game.players.length)];

    try {
      for (const player of game.players) {
        await sock.sendMessage(player, {
          text: player === game.impostor
            ? '🕵️ أنت المحتال! ما عندكش الكلمة، دير راسك عارفها.'
            : `🔑 الكلمة السرية: ${game.word}\nما تقولهاش!`
        });
      }
    } catch (err) {
      console.log('Impostor error:', err.message);
      game.phase = 'lobby';
      return say('ما قدرتش نصيفط الكلمة فالخاص. عاود .ابدأ');
    }

    // Someone may have ended the game while the words were being sent
    if (games.get(group) !== game) return;
    if (game.players.length === 2) {
      game.phase = 'guessing';
      game.guesses = GUESSES;
      return say(`🎬 بدات اللعبة! شوفو الخاص.\n\n${game.players.map(tag).join('\n')}\n\nاللي عندو الكلمة يعطي تلميحة بكلمة وحدة، والمحتال يخمن: .خمن الكلمة\nعندو ${GUESSES} محاولات.`, game.players);
    }
    game.phase = 'voting';
    return say(`🎬 بدات اللعبة! شوفو الخاص.\n\nكل واحد يكتب كلمة وحدة عندها علاقة بالكلمة السرية:\n${game.players.map(tag).join('\n')}\n\nملي تساليو، صوتو: .صوت @فلان`, game.players);
  }

  if (command === '.خمن') {
    if (game.phase !== 'guessing') return say('التخمين غير فلعبة ديال 2.');
    if (!areJidsSameUser(sender, game.impostor)) return say('غير المحتال يقدر يخمن.');
    const guess = body.slice(body.split(/\s+/)[0].length);
    if (!guess.trim()) return say('اكتب: .خمن الكلمة');

    const right = bare(guess) === bare(game.word);
    if (!right && --game.guesses > 0) {
      return say(`❌ ماشي هي. باقي ليك ${game.guesses}. تلميحة أخرى!`);
    }
    games.delete(group);
    const holder = game.players.find(p => p !== game.impostor);
    const result = right
      ? `🎉 ${tag(game.impostor)} لقا الكلمة وربح!`
      : `😈 سالاو المحاولات، ${tag(holder)} ربح!`;
    await addPoints(group, right ? game.impostor : holder, WIN_POINTS);
    return say(`${result} +${WIN_POINTS} نقطة\n\nالكلمة: ${game.word}`, [game.impostor, holder]);
  }

  // .صوت
  if (game.phase === 'guessing') return say('فلعبة ديال 2 ما كاينش تصويت. المحتال يكتب: .خمن الكلمة');
  if (game.phase !== 'voting') return say('مازال ما بدا التصويت.');
  const mentioned = content.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
  const target = mentioned && findPlayer(game, mentioned);
  if (!target) return say('منشن لاعب من اللعبة: .صوت @فلان');

  const voter = findPlayer(game, sender);
  if (target === voter) return say('ما تقدرش تصوت على راسك.');
  game.votes.set(voter, target);

  if (game.votes.size < game.players.length) {
    return say(`🗳️ تصوت (${game.votes.size}/${game.players.length})`);
  }

  const counts = new Map();
  for (const vote of game.votes.values()) counts.set(vote, (counts.get(vote) || 0) + 1);
  const most = Math.max(...counts.values());
  const top = [...counts.keys()].filter(p => counts.get(p) === most);

  if (top.length > 1) {
    game.votes.clear();
    return say(`⚖️ تعادل بين ${top.map(tag).join(' و ')}. عاودو التصويت.`, top);
  }

  games.delete(group);
  const result = top[0] === game.impostor
    ? '🎉 لقيتو المحتال، ربحتو!'
    : `😈 غلطتو! ${tag(top[0])} ماشي هو. المحتال ربح.`;
  const winners = top[0] === game.impostor ? game.players.filter(p => p !== game.impostor) : [game.impostor];
  for (const winner of winners) await addPoints(group, winner, WIN_POINTS);
  return say(`${result}\nكل رابح خدا ${WIN_POINTS} نقطة.\n\nالمحتال: ${tag(game.impostor)}\nالكلمة: ${game.word}`, [top[0], game.impostor]);
}
