// One small client. Gemini, Groq and OpenRouter all accept the same OpenAI-style request.
import { config } from '../config.ts';
import { withinDailyLimit } from '../limits.ts';

const PROVIDERS: Record<string, { url: string; model: string }> = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.1-flash-lite' },
  groq: { url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' },
  openrouter: { url: 'https://openrouter.ai/api/v1', model: 'google/gemini-3.1-flash-lite' },
  openai: { url: config.ai.baseUrl ?? '', model: '' },
};
const provider = PROVIDERS[config.ai.provider];
if (!provider) throw new Error(`Unknown AI_PROVIDER "${config.ai.provider}". Use one of: ${Object.keys(PROVIDERS).join(', ')}`);
const url = (config.ai.baseUrl ?? provider.url).replace(/\/$/, '');
const model = config.ai.model ?? provider.model;
export const aiEnabled = Boolean(config.ai.key && url);

// After repeated failures, stop asking for a while instead of making every fan wait for a timeout.
let failures = 0, pausedUntil = 0;
export const aiStatus = () => (!aiEnabled ? 'off' : Date.now() < pausedUntil ? 'paused' : 'on');

/** Asks for a JSON object. Throws on timeout, error, limit or bad JSON; every caller has a fallback. */
export async function askJson<T>(system: string, user: string, timeoutMs: number, maxTokens = 500, forLines = false): Promise<T> {
  if (aiStatus() !== 'on') throw new Error('AI is not available');
  // Commentary has its own 70% of the day's requests, so a busy match can never use up Ask, chat checks and summaries.
  if (!await withinDailyLimit(forLines ? 'ai-lines' : 'ai', Math.floor(config.ai.dailyLimit * (forLines ? 0.7 : 0.3)))) throw new Error('Daily AI limit reached');
  try {
    const res = await fetch(`${url}/chat/completions`, {
      method: 'POST', signal: AbortSignal.timeout(timeoutMs * config.ai.patience),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ai.key}` },
      body: JSON.stringify({ model, ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}), temperature: 0.7, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!res.ok) throw new Error(`AI replied ${res.status}`);
    const body = await res.json() as { choices?: { message?: { content?: string } }[] };
    const text = body.choices?.[0]?.message?.content ?? '';
    const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as T;
    failures = 0;
    return parsed;
  } catch (err) {
    if (++failures >= 4) { pausedUntil = Date.now() + 30_000; failures = 0; console.warn('AI paused for 30 seconds:', (err as Error).message); }
    throw err;
  }
}
