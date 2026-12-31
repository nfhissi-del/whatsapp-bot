// .حظي, .شخصيتي and .حظنا. A result depends on who and which day, so asking again changes nothing.
import { createHash } from 'crypto';

import { isOwner, senderIds } from './permissions.js';
import { isGroup, tag, targetOf } from './util.js';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());

const number = (...seed) => createHash('sha256').update(seed.join('|')).digest().readUInt32BE(0);
const pick = (list, ...seed) => list[number(...seed) % list.length];

const LUCK = [
  [20, ['اليوم ما تقرب لحتى حاجة، حتى الخبز غيطيح ليك على الزبدة 🧈', 'الحظ مشى يشرب قهوة وما رجعش ☕', 'إلا شفتي الطوبيس، راه غيفوتك 🚌']],
  [40, ['حظ على قد الحال، بحال أتاي بلا نعناع 🫖', 'ما تعولش عليا بزاف اليوم 😅', 'شوية ديال الصبر والنهار يدوز 🐢']],
  [60, ['نص نص، لا فرحة لا فقصة 😐', 'اليوم عادي، بحال العدس نهار الجمعة 🍲', 'إلا درتي النية غتصدق 🤲']],
  [80, ['نهار مزيان، ممكن تلقى 20 درهم فالسروال القديم 💸', 'الأمور مسهلة، استغلها 😎', 'حتى الويفي غيكون طيارة اليوم 📶']],
  [101, ['اليوم نتا السبع، طلب اللي بغيتي 🦁', 'الحظ لاصق فيك بحال العلكة 🍬', 'لعب دابا قبل ما يهرب ليك الزهر 🎰']]
];

const TRAITS = [
  'نتا من النوع اللي كيقول "خمس دقايق ونوصل" وهو مازال فالفراش 🛌',
  'قلبك طيب، ولكن ما كتجاوبش على الميساجات حتى لغدا 📱',
  'فيلسوف ديال القهاوي، عندك حل لكل مشكل إلا ديالك ☕',
  'كتضحك فالبلاصة اللي ما خاصكش تضحك فيها 🤭',
  'صاحب نية، كتيق فأي واحد قال ليك "غير دقيقة" ⏱️',
  'شيف فالمطبخ... فالبيض المقلي وصافي 🍳',
  'كتقرا المجموعة كاملة وما كتكتب والو، جاسوس محترف 🕵️',
  'ديما عندك فكرة مشروع جديد، ومازال ما بديتي حتى واحد 💡',
  'كريم مع صحابك، خصوصا ملي ما كايكونش عندك فلوس 😄',
  'منظم بزاف... فمخيلتك 🗂️'
];
const STRENGTHS = ['خفة الدم', 'الصبر', 'الضحكة', 'النية', 'الوفاء', 'الذكاء', 'الكرم', 'الهدوء'];
const HABITS = ['النعاس معطل', 'الأكل بالليل', 'التسويف', 'التيليفون بزاف', 'الهضرة مع راسك', 'نسيان السوارت'];

const MATCH = [
  [25, 'بحال الحوت والصحرا، كل واحد فجهة 🐟🏜️'],
  [50, 'تقدرو تتفاهمو... إلا ما هضرتوش على الكورة ⚽'],
  [75, 'صحبة مزيانة، غير شكون غيخلص القهوة؟ ☕'],
  [90, 'كتكملو بعضياتكم بحال أتاي والنعناع 🌿'],
  [101, 'توأم الروح! حتى التعگاز عندكم قد قد 😂']
];

export function luckOf(chat, member, day = today()) {
  const percent = number('luck', chat, member, day) % 101;
  return { percent, line: pick(LUCK.find(([max]) => percent < max)[1], 'line', member, day) };
}

export const matchOf = (chat, a, b, day = today()) => number('match', chat, ...[a, b].sort(), day) % 101;

export const FUN_COMMANDS = {
  '.حظي': async ({ sock, msg, chat, sender, say }) => {
    const { percent, line } = isOwner(await senderIds(sock, msg))
      ? { percent: 100, line: 'الحظ كلو ديالك اليوم 👑' }
      : luckOf(chat, sender);
    return say(`🍀 ${tag(sender)} حظك اليوم: ${percent}%\n${line}`, [sender]);
  },
  '.شخصيتي': ({ chat, sender, say }) => {
    const day = today();
    return say(`🧠 تحليل ${tag(sender)} (للضحك فقط)\n\n${pick(TRAITS, 'trait', chat, sender, day)}\n💪 نقطة القوة: ${pick(STRENGTHS, 'power', sender, day)}\n🙈 العادة: ${pick(HABITS, 'habit', sender, day)}`, [sender]);
  },
  '.حظنا': ({ chat, sender, content, say }) => {
    if (!isGroup(chat)) return say('هاد الأمر خاص بالمجموعات.');
    const target = targetOf(content);
    if (!target || target === sender) return say('منشن شي واحد آخر: .حظنا @العضو');
    const percent = matchOf(chat, sender, target);
    return say(`💞 التوافق بين ${tag(sender)} و ${tag(target)}: ${percent}%\n${MATCH.find(([max]) => percent < max)[1]}`, [sender, target]);
  }
};
