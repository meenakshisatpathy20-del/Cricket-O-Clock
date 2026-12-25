// One small client. Gemini, Groq and OpenRouter all accept the same OpenAI-style request.
import { config } from '../config.ts';
import { withinDailyLimit } from '../limits.ts';

const PROVIDERS: Record<string, { url: string; model: string; moderator?: string }> = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.1-flash-lite' },
  groq: { url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b,openai/gpt-oss-120b,qwen/qwen3.8-27b', moderator: 'openai/gpt-oss-safeguard-20b' },
  openrouter: { url: 'https://openrouter.ai/api/v1', model: 'google/gemini-3.1-flash-lite' },
  openai: { url: config.ai.baseUrl ?? '', model: '' },
};
const provider = PROVIDERS[config.ai.provider];
if (!provider) throw new Error(`Unknown AI_PROVIDER "${config.ai.provider}". Use one of: ${Object.keys(PROVIDERS).join(', ')}`);
const url = (config.ai.baseUrl ?? provider.url).replace(/\/$/, '');
/** Used in turn. Groq counts its limits per model, so when one is used up the next takes over. */
const models = (config.ai.model ?? provider.model).split(',').map((m) => m.trim());
/** A spare just for checking chat, when the usual model is busy. */
const moderator = config.ai.model ? null : provider.moderator;
const restingUntil = new Map<string, number>();
/** Out of requests for now. Not a fault, so it never pauses the AI. */
export class LimitError extends Error {}
export const aiEnabled = Boolean(config.ai.key && url);

// After repeated failures, stop asking for a while instead of making every fan wait for a timeout.
let failures = 0, pausedUntil = 0;
export const aiStatus = () => (!aiEnabled ? 'off' : Date.now() < pausedUntil ? 'paused' : 'on');

/** Each job has its own part of the day's requests, so a busy match or a busy chat can never use up Ask. "lines" is commentary and summaries. */
const SHARE = { lines: 0.52, ask: 0.24, chat: 0.24 };
type Job = keyof typeof SHARE;

/** Asks for a JSON object. Throws on timeout, error, limit or bad JSON; every caller has a fallback. */
export async function askJson<T>(system: string, user: string, timeoutMs: number, maxTokens = 500, job: Job = 'ask'): Promise<T> {
  if (aiStatus() !== 'on') throw new Error('AI is not available');
  if (!await withinDailyLimit(`ai-${job}`, Math.floor(config.ai.dailyLimit * SHARE[job]), job === 'lines')) throw new LimitError('Daily AI limit reached');
  // The last model is kept for Ask and chat: commentary never touches it, so a fan's question doesn't have to queue.
  const order = models.length === 1 ? models : job === 'lines' ? models.slice(0, -1) : [models.at(-1)!, ...(job === 'chat' && moderator ? [moderator] : []), ...models.slice(0, -1)];
  try {
    const signal = AbortSignal.timeout(timeoutMs * config.ai.patience);
    let res: Response | null = null;
    for (const model of order.filter((m) => Date.now() >= (restingUntil.get(m) ?? 0))) {
      const effort = model.includes('gpt-oss') ? { reasoning_effort: 'low' } : model.includes('qwen3') ? { reasoning_effort: 'none' } : {};
      res = await fetch(`${url}/chat/completions`, {
        method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ai.key}` },
        body: JSON.stringify({ model, ...effort, temperature: 0.7, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      });
      if (res.ok) break;
      // Too many requests, or a model the provider has withdrawn: leave it alone for a while and try the next.
      if (res.status === 429) restingUntil.set(model, Date.now() + (Number(res.headers.get('retry-after')) || 60) * 1000);
      else if (res.status === 404) restingUntil.set(model, Date.now() + 600_000);
    }
    if (!res || res.status === 429) throw new LimitError('Every AI model is at its limit');
    if (!res.ok) throw new Error(`AI replied ${res.status}`);
    const body = await res.json() as { choices?: { message?: { content?: string } }[] };
    const text = body.choices?.[0]?.message?.content ?? '';
    const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as T;
    failures = 0;
    return parsed;
  } catch (err) {
    if (err instanceof LimitError) throw err;
    if (++failures >= 4) { pausedUntil = Date.now() + 30_000; failures = 0; console.warn('AI paused for 30 seconds:', (err as Error).message); }
    throw err;
  }
}
