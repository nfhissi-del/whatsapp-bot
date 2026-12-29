
// TITAN WhatsApp Bot - Gemini Connection
// Improved reliability, retries and error handling.

export const RETRY_DELAYS = [1500, 4000, 8000];

const MAX_REPLY = 3500;
const REQUEST_TIMEOUT = 30000;

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

function isTemporaryError(err) {
  const status = Number(err?.status);

  return (
    !Number.isFinite(status) ||
    [408, 409, 425, 429].includes(status) ||
    status >= 500
  );
}

function getRetryAfter(err) {
  const value = err?.retryAfter;
  if (!value) return 0;

  const seconds = Number(value);

  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 30000);
  }

  const date = Date.parse(value);

  if (!Number.isNaN(date)) {
    return Math.min(Math.max(0, date - Date.now()), 30000);
  }

  return 0;
}

// The first answers in about a second; the second stands in when the first is busy or slow
export const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash'];
const modelFor = attempt => {
  const list = [...new Set([process.env.GEMINI_MODEL, ...MODELS].filter(Boolean))];
  return list[attempt % list.length];
};

async function ask(input, instruction, attempt) {
  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/interactions',
    {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
        'Api-Revision': '2026-05-20',
        'x-goog-api-key': process.env.GEMINI_API_KEY
      },

      body: JSON.stringify({
        model: modelFor(attempt),
        system_instruction: instruction,
        input,
        store: false
      }),

      signal: AbortSignal.timeout(REQUEST_TIMEOUT)
    }
  );

  if (!res.ok) {
    throw Object.assign(
      new Error(`Gemini returned ${res.status}`),
      {
        status: res.status,
        retryAfter: res.headers.get('retry-after')
      }
    );
  }

  const data = await res.json();
  const steps = data.steps || [];

  const answer = steps
    .filter(step => step.type === 'model_output')
    .flatMap(step => step.content || [])
    .map(part => part.text || '')
    .join('')
    .trim();

  if (!answer) {
    throw new Error('Gemini returned no text');
  }

  return answer;
}

async function askWithRetry(input, instruction) {
  for (let attempt = 0; ; attempt++) {
    try {
      const answer = await ask(input, instruction, attempt);

      return {
        answer,
        error: null
      };

    } catch (err) {
      console.log(
        `AI error (attempt ${attempt + 1}):`,
        err.message
      );

      if (
        isTemporaryError(err) &&
        attempt < RETRY_DELAYS.length
      ) {
        const delay = Math.max(
          RETRY_DELAYS[attempt],
          getRetryAfter(err)
        );

        console.log(`Retrying Gemini in ${delay}ms...`);

        await sleep(delay);
        continue;
      }

      return {
        answer: null,
        error: err
      };
    }
  }
}

// For internal bot operations.
// Returns null if Gemini fails.

export async function geminiText(input, instruction) {
  if (!process.env.GEMINI_API_KEY) {
    console.log('AI error: GEMINI_API_KEY is not set');
    return null;
  }

  const result = await askWithRetry(input, instruction);

  return result.answer;
}

// For WhatsApp user replies.
// Never throws an API error to the message handler.

export async function geminiReply(input, instruction) {
  if (!process.env.GEMINI_API_KEY) {
    console.log('AI error: GEMINI_API_KEY is not set');
    return 'الذكاء الاصطناعي مازال ما تفعلش.';
  }

  const result = await askWithRetry(input, instruction);

  if (result.answer) {
    return result.answer.slice(0, MAX_REPLY);
  }

  const status = result.error?.status;

  if (status === 429) {
    return 'كاين ضغط بزاف دابا، عاود من بعد دقيقة.';
  }

  return 'ما قدرتش نجاوب دابا، عاود من بعد.';
}
