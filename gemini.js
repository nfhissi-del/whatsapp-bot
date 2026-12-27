// The one place that talks to Gemini. Users get a short sentence, the log gets the cause.
export const RETRY_DELAYS = [1000, 3000];
const MAX_REPLY = 3500;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function ask(input, instruction) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Api-Revision': '2026-05-20',
      'x-goog-api-key': process.env.GEMINI_API_KEY
    },
    body: JSON.stringify({
      model: process.env.GEMINI_MODEL || 'gemini-helium',
      system_instruction: instruction,
      input,
      store: false
    }),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw Object.assign(new Error(`Gemini returned ${res.status}`), { status: res.status });

  const { steps = [] } = await res.json();
  const answer = steps
    .filter(step => step.type === 'model_output')
    .flatMap(step => step.content || [])
    .map(part => part.text || '')
    .join('')
    .trim();
  if (!answer) throw new Error('Gemini returned no text');
  return answer;
}

// A wrong key or request fails the same way every time; these may not
const temporary = err => !err.status || err.status === 429 || err.status >= 500;

// For the bot's own use, where an apology would be mistaken for an answer: null on failure
export async function geminiText(input, instruction) {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    return await ask(input, instruction);
  } catch (err) {
    console.log('AI error:', err.message);
    return null;
  }
}

// Never throws: the reply is either the answer or what went wrong
export async function geminiReply(input, instruction) {
  if (!process.env.GEMINI_API_KEY) {
    console.log('AI error: GEMINI_API_KEY is not set');
    return 'الذكاء الاصطناعي مازال ما تفعلش.';
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return (await ask(input, instruction)).slice(0, MAX_REPLY);
    } catch (err) {
      console.log('AI error:', err.message);
      if (temporary(err) && attempt < RETRY_DELAYS.length) {
        await sleep(RETRY_DELAYS[attempt]);
        continue;
      }
      return err.status === 429
        ? 'كاين ضغط بزاف دابا، عاود من بعد دقيقة.'
        : 'ما قدرتش نجاوب دبا، عاود من بعد.';
    }
  }
}
