// Finds clear insults. Only whole words and phrases are matched, and a word that
// also has an innocent meaning (حمار, كلب) counts only when aimed at someone (يا حمار).
const INSULTS = [
  // Darija and Arabic
  'قحبة', 'القحبة', 'يا قحبة', 'ولد القحبة', 'ولاد القحبة', 'بنت القحبة',
  'شرموطة', 'الشرموطة', 'شرموط', 'عاهرة', 'العاهرة',
  'زامل', 'الزامل', 'يا زامل', 'زبي', 'زبك', 'متناك', 'منيوك',
  'نكمك', 'نيك امك', 'كسمك', 'كس امك', 'كس اختك', 'طبونمك',
  'ولد الحرام', 'ولاد الحرام', 'ولد الزنا', 'ابن الزنا',
  'ولد الكلب', 'ولاد الكلب', 'ابن الكلب', 'يا كلب', 'يا حمار', 'يا حيوان', 'يا خنزير',
  'الله ينعل', 'ينعل بوك', 'ينعل باك', 'ينعل امك', 'ينعل دينمك', 'تفو عليك',
  // Darija in Latin letters
  '9a7ba', '9ahba', '9hba', 'qahba', 'kahba', 'weld l9a7ba', 'zamel', 'zebi', 'zebbi',
  'nikmok', 'nikomok', 'tabonmok', 'ya kalb', 'ya hmar',
  // English and French
  'fuck you', 'fuck off', 'motherfucker', 'son of a bitch', 'bitch', 'asshole',
  'connard', 'connasse', 'salope', 'enculé', 'fils de pute', 'nique ta mère'
];

// Makes spelling variants compare equal: قـــحبه, قَحْبَة and قحبة are one word
const normalize = text => ` ${text
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\p{M}ـ\u200B-\u200F]/gu, '') // accents, tashkeel, tatweel, invisible marks
  .replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/(\p{L})\1{2,}/gu, '$1') // stretched letters: fuuuuck
  .trim()} `;

const PATTERNS = INSULTS.map(normalize);

export function isInsult(text) {
  const clean = normalize(text);
  return PATTERNS.some(pattern => clean.includes(pattern));
}
