// .قرآن and .حديث come from published collections, never from the AI.
import { randomInt } from 'crypto';

const AYAT = 6236;
const HADITH_URL = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-nawawi.json';

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function handleQuran({ say }) {
  try {
    const [ayah, tafsir] = (await json(`https://api.alquran.cloud/v1/ayah/${randomInt(1, AYAT + 1)}/editions/quran-uthmani,ar.muyassar`)).data;
    return say(`📖 ﴿${ayah.text.trim()}﴾\n[${ayah.surah.name}، الآية ${ayah.numberInSurah}]\n\n📝 التفسير الميسر: ${tafsir.text.trim()}`);
  } catch (err) {
    console.log('Quran error:', err.message);
    return say('ما قدرتش نجيب الآية دابا.');
  }
}

// An-Nawawi's forty also has a few hadiths from other books; only Bukhari's and Muslim's are kept
export const sahih = text => {
  const plain = text.replace(/[\u064B-\u0652\u0670]/g, '');
  return /رواه\s*(الإمام\s*)?(البخاري|مسلم)/.test(plain) && !/حسن|ضعيف/.test(plain.slice(plain.search(/رواه/) - 30));
};

let hadiths;
export async function handleHadith({ say }) {
  try {
    hadiths ??= (await json(HADITH_URL)).hadiths.filter(h => sahih(h.text));
    const hadith = hadiths[randomInt(hadiths.length)];
    const text = hadith.text.replace(/<br\s*\/?>/g, '\n').replace(/[\u200E\u200F\u202A-\u202E]/g, '').trim();
    return say(`🕌 ${text}\n\n📚 المصدر: الأربعون النووية، الحديث ${hadith.hadithnumber}`);
  } catch (err) {
    hadiths = undefined;
    console.log('Hadith error:', err.message);
    return say('ما قدرتش نجيب الحديث دابا.');
  }
}
