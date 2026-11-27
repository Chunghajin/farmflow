// Edge Function 공용: Gemini 응답 상태 처리 (Deno 전용)
// Gemini가 429(요청 한도 초과)를 돌려주면 GeminiRateLimitError를 던지고,
// 각 핸들러는 이를 잡아 HTTP 429 + { error, code: 'rate_limited' }로 응답한다.
// 클라이언트(src/lib/edge.ts)는 429를 다른 오류와 구분해 "지금 요청이 많아요" 안내를 띄운다.

export const RATE_LIMIT_MESSAGE = '지금 요청이 많아요. 잠시 후 다시 시도해 주세요.';

export class GeminiRateLimitError extends Error {
  constructor(public retryAfterSec: number | null = null) {
    super(RATE_LIMIT_MESSAGE);
    this.name = 'GeminiRateLimitError';
  }
}

export function isRateLimitError(e: unknown): e is GeminiRateLimitError {
  return e instanceof GeminiRateLimitError;
}

// Gemini fetch 응답 확인: 429면 GeminiRateLimitError, 그 밖의 실패는 일반 Error
export async function assertGeminiOk(res: Response, label = 'Gemini'): Promise<void> {
  if (res.ok) return;
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after'));
    throw new GeminiRateLimitError(Number.isFinite(ra) && ra > 0 ? ra : null);
  }
  throw new Error(`${label} 오류: ${res.status}`);
}

// ── 생성 모델 호출 (모든 함수 공용) ─────────────────────────────
// 모델은 시크릿으로 정한다. 재배포 없이 시크릿만 바꿔 모델을 바꿀 수 있다.
//   GEMINI_MODEL          : 기본 모델 (없으면 DEFAULT_GEMINI_MODEL)
//   GEMINI_FALLBACK_MODEL : 기본 모델이 503(과부하)·429(한도)·시간 초과면 한 번 더 시도할 모델
//                           (없으면 DEFAULT_GEMINI_FALLBACK_MODEL, 'none'이면 대체하지 않음)
//   GEMINI_TIMEOUT_MS     : 모델 한 번 호출의 시간 제한 (기본 20초, 대체 모델도 같은 제한)
// thinking(추론 단계)은 출력 토큰으로 과금되고 응답을 늦추므로 기본으로 최소화한다.
//   gemini-2.5-*  : thinkingBudget 0 (끔)
//   gemini-3.x 이후: thinkingLevel. 모델마다 가장 낮은 단계를 쓴다.
//     gemini-3.6-flash: 'minimal' (low로도 620토큰을 생각한 경우가 있었다, 2026-11-27)
//     그 밖(3.8-flash 등): 'low' (3.8은 minimal을 지원하지 않아 에러)
//   GEMINI_THINKING_LEVEL 시크릿을 넣으면 모든 모델에 그 값을 쓴다(low/medium/high/minimal). 'default'면 thinkingConfig를 보내지 않는다(모델 기본값 medium).
//   주의: 'minimal'을 넣으면 대체 모델 3.8에서 에러가 난다. 비워 두는 것을 권장.
// 임베딩(gemini-embedding-001)은 여기서 다루지 않는다.
//
// 2026-11-27: 새로 발급한 Gemini 키는 gemini-2.5-flash에 접근하지 못했다(404, 신규 사용자 제한).
// gemini-3.8-flash는 과부하(503)가 계속돼 기본을 3.6-flash, 대체를 3.8-flash로 둔다.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.8-flash';
const DEFAULT_TIMEOUT_MS = 20_000;
// thinking 토큰도 maxOutputTokens 안에서 쓰이므로, thinking이 켜진 모델은 답 길이 제한에 이만큼 여유를 더한다
// (실제로 쓴 만큼만 과금된다. 여유가 없으면 생각하다 MAX_TOKENS로 끝나 빈 답이 나올 수 있다)
const THINKING_HEADROOM_TOKENS = 1024;

const env = (name: string) => (Deno.env.get(name) ?? '').trim();

export function geminiModel(): string {
  return env('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
}

// 대체 모델. 없거나 기본 모델과 같으면 null
export function geminiFallbackModel(primary = geminiModel()): string | null {
  const v = env('GEMINI_FALLBACK_MODEL') || DEFAULT_GEMINI_FALLBACK_MODEL;
  if (v.toLowerCase() === 'none' || v === primary) return null;
  return v;
}

function geminiTimeoutMs(): number {
  const n = Number(env('GEMINI_TIMEOUT_MS'));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}

export function thinkingConfigFor(model: string): Record<string, unknown> | null {
  const level = env('GEMINI_THINKING_LEVEL').toLowerCase();
  if (level === 'default') return null;
  if (/^gemini-2\.5-/.test(model)) return { thinkingBudget: 0 };
  return { thinkingLevel: level || (/^gemini-3\.6-flash/.test(model) ? 'minimal' : 'low') };
}

export type GeminiCall = {
  parts: unknown[];
  maxOutputTokens: number;   // 답(텍스트) 길이 제한. thinking 여유는 여기서 더한다
  temperature?: number;
};

export type GeminiResult = {
  text: string;
  model: string;        // 실제로 답한 모델
  fallback: boolean;    // 대체 모델로 답했는지
};

type Attempt =
  | { ok: true; text: string }
  | { ok: false; status: number | 'timeout'; retryAfterSec: number | null };

async function attemptOnce(label: string, model: string, role: 'primary' | 'fallback', call: GeminiCall, key: string): Promise<Attempt> {
  const thinking = thinkingConfigFor(model);
  const thinkingOn = !(thinking && 'thinkingBudget' in thinking && thinking.thinkingBudget === 0);
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: call.maxOutputTokens + (thinkingOn ? THINKING_HEADROOM_TOKENS : 0),
  };
  if (typeof call.temperature === 'number') generationConfig.temperature = call.temperature;
  if (thinking) generationConfig.thinkingConfig = thinking;

  const started = Date.now();
  const log = (status: number | 'timeout', json: any) => {
    const usage = json?.usageMetadata ?? {};
    console.log(JSON.stringify({
      gemini_usage: {
        label, model, role, status, ms: Date.now() - started,
        thinking: thinking ? (thinking.thinkingLevel ?? `budget${thinking.thinkingBudget}`) : 'default',
        promptTokens: usage.promptTokenCount ?? null,
        outputTokens: usage.candidatesTokenCount ?? null,
        thoughtsTokens: usage.thoughtsTokenCount ?? 0,
        finishReason: json?.candidates?.[0]?.finishReason ?? null,
      },
    }));
  };

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: call.parts }], generationConfig }),
      signal: AbortSignal.timeout(geminiTimeoutMs()),
    });
    if (!res.ok) {
      log(res.status, null);
      const ra = Number(res.headers.get('retry-after'));
      // 429도 본문을 남긴다: 어떤 할당량(분당·하루, 모델별)에 걸렸는지 본문에 나온다
      console.error(`[${label}] Gemini ${model} ${res.status}: ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600)}`);
      return { ok: false, status: res.status, retryAfterSec: Number.isFinite(ra) && ra > 0 ? ra : null };
    }
    const json = await res.json();
    log(res.status, json);
    const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
    return { ok: true, text: parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim() };
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      log('timeout', null);
      console.error(`[${label}] Gemini ${model} 시간 초과(${geminiTimeoutMs()}ms)`);
      return { ok: false, status: 'timeout', retryAfterSec: null };
    }
    throw e;
  }
}

const isRetryable = (a: Attempt) => !a.ok && (a.status === 503 || a.status === 429 || a.status === 'timeout');

// 기본 모델로 부르고, 503·429·시간 초과면 대체 모델로 한 번 더 부른다.
// 둘 다 실패하면: 어느 한쪽이라도 429였으면 GeminiRateLimitError, 아니면 `${label} 오류: <상태>` Error.
// 호출마다 사용량을 로그 한 줄로 남긴다(role: primary/fallback): supabase logs --remote --search gemini_usage
export async function geminiGenerateDetailed(label: string, call: GeminiCall): Promise<GeminiResult> {
  const key = Deno.env.get('GEMINI_KEY');
  if (!key) throw new Error(`${label} 오류: GEMINI_KEY 없음`);
  const primary = geminiModel();
  const attempts: Attempt[] = [];

  const first = await attemptOnce(label, primary, 'primary', call, key);
  if (first.ok) return { text: first.text, model: primary, fallback: false };
  attempts.push(first);

  const fallback = geminiFallbackModel(primary);
  if (fallback && isRetryable(first)) {
    const second = await attemptOnce(label, fallback, 'fallback', call, key);
    if (second.ok) return { text: second.text, model: fallback, fallback: true };
    attempts.push(second);
  }

  const limited = attempts.find((a) => !a.ok && a.status === 429) as Extract<Attempt, { ok: false }> | undefined;
  if (limited) throw new GeminiRateLimitError(limited.retryAfterSec);
  const last = attempts[attempts.length - 1] as Extract<Attempt, { ok: false }>;
  throw new Error(`${label} 오류: ${last.status === 'timeout' ? '시간 초과' : last.status}`);
}

// 텍스트만 필요할 때
export async function geminiGenerate(label: string, call: GeminiCall): Promise<string> {
  return (await geminiGenerateDetailed(label, call)).text;
}

// 429 응답 (CORS 헤더는 함수마다 넘긴다)
export function rateLimitResponse(e: GeminiRateLimitError, cors: Record<string, string>): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...cors };
  if (e.retryAfterSec) headers['Retry-After'] = String(e.retryAfterSec);
  return new Response(
    JSON.stringify({ error: RATE_LIMIT_MESSAGE, code: 'rate_limited' }),
    { status: 429, headers },
  );
}
