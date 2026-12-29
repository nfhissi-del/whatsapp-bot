// .صلاة (Aladhan) and .طقس (Open-Meteo). Neither needs a key.
import { saveStore, section } from './store.js';
import { cooldown } from './util.js';

// Arabic name, then the name the geocoder knows
export const CITIES = [
  ['الدار البيضاء', 'Casablanca'], ['كازا', 'Casablanca'], ['الرباط', 'Rabat'], ['فاس', 'Fes'], ['مراكش', 'Marrakech', 'Marrakesh'],
  ['طنجة', 'Tangier'], ['أكادير', 'Agadir'], ['مكناس', 'Meknes'], ['وجدة', 'Oujda'], ['القنيطرة', 'Kenitra'],
  ['تطوان', 'Tetouan'], ['سلا', 'Sale'], ['تمارة', 'Temara'], ['آسفي', 'Safi'], ['المحمدية', 'Mohammedia'],
  ['خريبكة', 'Khouribga'], ['الجديدة', 'El Jadida'], ['بني ملال', 'Beni Mellal'], ['الناظور', 'Nador'], ['تازة', 'Taza'],
  ['سطات', 'Settat'], ['برشيد', 'Berrechid'], ['الخميسات', 'Khemisset'], ['العرائش', 'Larache'], ['القصر الكبير', 'Ksar El Kebir'],
  ['كلميم', 'Guelmim'], ['ورزازات', 'Ouarzazate'], ['الرشيدية', 'Errachidia'], ['الصويرة', 'Essaouira'], ['العيون', 'Laayoune'],
  ['الداخلة', 'Dakhla'], ['الحسيمة', 'Al Hoceima'], ['شفشاون', 'Chefchaouen'], ['إفران', 'Ifrane'], ['خنيفرة', 'Khenifra'],
  ['تارودانت', 'Taroudant'], ['تزنيت', 'Tiznit'], ['بركان', 'Berkane'], ['زاكورة', 'Zagora'], ['أزرو', 'Azrou'],
  ['مكة', 'Mecca'], ['المدينة المنورة', 'Medina'], ['القاهرة', 'Cairo'], ['تونس', 'Tunis'], ['الجزائر', 'Algiers'],
  ['دبي', 'Dubai'], ['الرياض', 'Riyadh'], ['إسطنبول', 'Istanbul'], ['باريس', 'Paris'], ['مدريد', 'Madrid'], ['لندن', 'London']
];

export const plain = text => text.toLowerCase().normalize('NFD').replace(/[\p{M}ـ]/gu, '')
  .replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^ال/, '');

export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export function suggestions(city) {
  const typed = plain(city);
  return [...new Set(CITIES
    .map(([ar, latin]) => {
      const arabic = /[\u0600-\u06FF]/.test(typed);
      return [arabic ? ar : latin, distance(typed, plain(arabic ? ar : latin))];
    })
    .filter(([, d]) => d <= Math.max(2, Math.floor(typed.length / 3)))
    .sort((a, b) => a[1] - b[1])
    .map(([name]) => name))].slice(0, 3);
}

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// null when there is no city of that name
export async function findCity(city) {
  const typed = plain(city);
  const known = CITIES.find(names => names.some(n => plain(n) === typed));
  const arabic = /[\u0600-\u06FF]/.test(city);
  const params = new URLSearchParams({ name: known?.[2] ?? known?.[1] ?? city, count: '5', language: arabic && !known ? 'ar' : 'en' });
  const results = (await json(`https://geocoding-api.open-meteo.com/v1/search?${params}`)).results ?? [];
  // The geocoder also matches the start of longer names, which is not what was asked
  const hit = known ? results[0] : results.find(r => plain(r.name) === typed);
  if (!hit) return null;
  return { name: known ? (arabic ? known[0] : known[1]) : hit.name, country: hit.country, latitude: hit.latitude, longitude: hit.longitude, timezone: hit.timezone };
}

const PRAYERS = [['Fajr', 'الفجر'], ['Sunrise', 'الشروق'], ['Dhuhr', 'الظهر'], ['Asr', 'العصر'], ['Maghrib', 'المغرب'], ['Isha', 'العشاء']];

const clock = (timezone, at = new Date()) => {
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at).split(':').map(Number);
  return hour * 60 + minute;
};
const minutesOf = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

export function nextPrayer(times, now) {
  // The sunrise is shown but is not a prayer
  const coming = PRAYERS.filter(([key]) => key !== 'Sunrise').find(([key]) => minutesOf(times[key]) > now);
  const [key, label] = coming ?? PRAYERS[0];
  return { label, time: times[key].slice(0, 5), minutes: (minutesOf(times[key]) - now + 1440) % 1440 };
}

async function prayers(place) {
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: place.timezone }).format(new Date()).replace(/\//g, '-');
  // Method 21 is Morocco's ministry; elsewhere the Muslim World League's
  const params = new URLSearchParams({ latitude: place.latitude, longitude: place.longitude, method: /^Africa\/(Casablanca|El_Aaiun)$/.test(place.timezone) ? '21' : '3', timezonestring: place.timezone });
  const { timings } = (await json(`https://api.aladhan.com/v1/timings/${date}?${params}`)).data;
  const next = nextPrayer(timings, clock(place.timezone));
  return `🕌 أوقات الصلاة فـ ${place.name} (${date})\n\n${PRAYERS.map(([key, label]) => `${label}: ${timings[key].slice(0, 5)}`).join('\n')}\n\n⏭️ الجاية: ${next.label} (${next.time})، باقي ليها ${Math.floor(next.minutes / 60)} ساعة و ${next.minutes % 60} دقيقة`;
}

const SKY = code => code === 0 ? 'صافية ☀️' : code <= 2 ? 'شوية ديال السحاب 🌤️' : code === 3 ? 'مغيمة ☁️'
  : code <= 48 ? 'ضباب 🌫️' : code <= 57 ? 'رذاذ 🌦️' : code <= 67 ? 'شتا 🌧️' : code <= 77 ? 'تلج ❄️'
    : code <= 82 ? 'زخات ديال الشتا 🌧️' : code <= 86 ? 'تلج ❄️' : 'رعد ⛈️';

async function weather(place) {
  const params = new URLSearchParams({
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: '2',
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
  });
  const { current: now, daily } = await json(`https://api.open-meteo.com/v1/forecast?${params}`);
  return `🌍 الطقس فـ ${place.name}\n\n🌡️ الحرارة: ${now.temperature_2m}°\n${SKY(now.weather_code)}\n💧 الرطوبة: ${now.relative_humidity_2m}%\n💨 الريح: ${now.wind_speed_10m} كلم/س\n\n📅 غدا: ${SKY(daily.weather_code[1])}، من ${daily.temperature_2m_min[1]}° حتى ${daily.temperature_2m_max[1]}°، احتمال الشتا ${daily.precipitation_probability_max[1] ?? 0}%`;
}

export async function handleInfo({ sender, command, args, say }) {
  const { all, data } = await section('prefs', sender);
  const city = args.slice(0, 60) || data.city;
  if (!city) return say(`شنو هي المدينة؟ كتب: ${command} الرباط`);
  const wait = cooldown(`info ${sender}`, 3000);
  if (wait) return say('⏳ تسنى شوية.');
  try {
    const place = await findCity(city);
    if (!place) {
      const near = suggestions(city);
      return say(`ما لقيتش مدينة "${city}".${near.length ? `\nواش كتقصد: ${near.join('، ')}؟` : ''}`);
    }
    data.city = city;
    await saveStore(all);
    return say(await (command === '.طقس' ? weather(place) : prayers(place)));
  } catch (err) {
    console.log(`${command === '.طقس' ? 'Weather' : 'Prayer'} error:`, err.message);
    return say('الخدمة ما جاوباتش دابا.');
  }
}
