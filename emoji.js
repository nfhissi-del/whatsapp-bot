// .ايموجي: the first to name what the emoji stand for wins points. One game per chat.
import { randomInt } from 'crypto';

import { addPoints } from './points.js';

export const EMOJI_MS = 10_000;
export const EMOJI_POINTS = 100;

// The first answer is the one announced when nobody gets it
export const PUZZLES = [
  ['🍕', 'بيتزا', 'البيزا', 'pizza'],
  ['🦁', 'سبع', 'أسد', 'lion'],
  ['🐪', 'جمل', 'camel', 'chameau'],
  ['🐟', 'حوت', 'سمكة', 'سمك', 'fish', 'poisson'],
  ['🍉', 'دلاح', 'دلاحة', 'بطيخ أحمر', 'بطيخ', 'watermelon'],
  ['🍌', 'بنان', 'بنانة', 'موز', 'banana', 'banane'],
  ['✈️', 'طيارة', 'طائرة', 'avion', 'plane'],
  ['🚆', 'تران', 'قطار', 'train'],
  ['🚗', 'طوموبيل', 'سيارة', 'car', 'voiture'],
  ['🏖️', 'بحر', 'شاطئ', 'بلاج', 'plage', 'beach'],
  ['🌙', 'قمر', 'هلال', 'moon', 'lune'],
  ['📱', 'تيليفون', 'تلفون', 'هاتف', 'بورطابل', 'phone'],
  ['☕', 'قهوة', 'coffee', 'café'],
  ['🫖', 'براد', 'أتاي', 'شاي', 'إبريق'],
  ['⚽', 'كرة', 'كورة', 'كرة القدم', 'ballon', 'football'],
  ['🔑', 'ساروت', 'مفتاح', 'key'],
  ['🐝🍯', 'عسل', 'النحلة والعسل', 'honey', 'miel'],
  ['🌧️☂️', 'شتا', 'مطر', 'rain', 'pluie'],
  ['👰🤵', 'عرس', 'زواج', 'wedding', 'mariage'],
  ['🐑🔪', 'العيد الكبير', 'عيد الأضحى', 'العيد'],
  ['🌙🍲', 'رمضان', 'ramadan', 'الفطور'],
  ['📚🏫', 'مدرسة', 'قراية', 'school', 'école'],
  ['🏥🚑', 'سبيطار', 'مستشفى', 'hospital', 'hôpital'],
  ['🎂🎈', 'عيد ميلاد', 'عيد الميلاد', 'anniversaire', 'birthday'],
  ['🕷️👨', 'سبايدرمان', 'الرجل العنكبوت', 'spiderman'],
  ['🦁👑', 'الأسد الملك', 'ملك الأسود', 'سيمبا', 'lion king', 'the lion king'],
  ['🚢🧊', 'تيتانيك', 'titanic'],
  ['🇲🇦⚽', 'المنتخب المغربي', 'المنتخب', 'أسود الأطلس'],
  ['🌵☀️🐪', 'صحرا', 'صحراء', 'desert', 'désert'],
  ['❄️⛄', 'تلج', 'ثلج', 'رجل الثلج', 'snow', 'neige']
];

const games = new Map();
let deck = [];

// Spelling variants are one answer: البيتزا, بيتزا and Pizza!
export const bare = text => text.toLowerCase().normalize('NFD')
  .replace(/[\p{M}ـ\u200B-\u200F]/gu, '')
  .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  .replace(/(^| )ال(?=\p{L}{2})/gu, '$1');

export async function startEmoji(chat, say) {
  if (games.has(chat)) return say('كاينة لعبة خدامة دابا، جاوبو عليها هي الأولى.');
  if (!deck.length) deck = [...PUZZLES];
  const [puzzle] = deck.splice(randomInt(deck.length), 1);
  const game = { answers: puzzle.slice(1) };
  // Open before sending: an answer can arrive before the send is confirmed
  games.set(chat, game);
  try {
    await say(`🎮 خمن الإيموجي:\n\n${puzzle[0]}\n\nعندكم 10 ثواني!`);
  } catch (err) {
    games.delete(chat);
    throw err;
  }
  if (games.get(chat) !== game) return;
  game.timer = setTimeout(() => {
    games.delete(chat);
    say(`⌛ سالا الوقت! الجواب الصحيح: ${game.answers[0]}`)
      .catch(err => console.log('Emoji send error:', err.message));
  }, EMOJI_MS);
}

// Returns true while a game is open: the message was a guess, not talk
export async function answerEmoji(chat, player, text, say) {
  const game = games.get(chat);
  if (!game) return false;
  const guess = bare(text);
  if (!game.answers.some(answer => bare(answer) === guess)) return true;

  // Closed before any await, so only one player can win
  games.delete(chat);
  clearTimeout(game.timer);
  const balance = await addPoints(chat, player, EMOJI_POINTS);
  await say(`✅ صحيح @${player.split('@')[0]}! الجواب: ${game.answers[0]}\n` +
    (balance === null ? 'ما قدرتش نسجل النقاط.' : `+${EMOJI_POINTS} نقطة، رصيدك: ${balance}`), [player]);
  return true;
}
