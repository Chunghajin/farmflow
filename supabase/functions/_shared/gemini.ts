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
// 모델은 GEMINI_MODEL 시크릿으로 정한다(없으면 DEFAULT_GEMINI_MODEL). 재배포 없이 시크릿만 바꿔 모델을 바꿀 수 있다.
// thinking(추론 단계)은 출력 토큰으로 과금되고 응답을 늦추므로 기본으로 최소화한다.
//   gemini-2.5-*  : thinkingBudget 0 (끔)
//   gemini-3.x 이후: thinkingLevel. 기본 'low'(3.8-flash의 최저값, minimal은 3.8에서 에러). 3.6-flash는 'minimal'도 된다.
//   GEMINI_THINKING_LEVEL 시크릿으로 덮어쓴다(low/medium/high/minimal). 'default'면 thinkingConfig를 보내지 않는다(모델 기본값, 3.8은 medium).
// 임베딩(gemini-embedding-001)은 여기서 다루지 않는다.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
// thinking 토큰도 maxOutputTokens 안에서 쓰이므로, thinking이 켜진 모델은 답 길이 제한에 이만큼 여유를 더한다
// (실제로 쓴 만큼만 과금된다. 여유가 없으면 생각하다 MAX_TOKENS로 끝나 빈 답이 나올 수 있다)
const THINKING_HEADROOM_TOKENS = 1024;

export function geminiModel(): string {
  return (Deno.env.get('GEMINI_MODEL') ?? '').trim() || DEFAULT_GEMINI_MODEL;
}

export function thinkingConfigFor(model: string): Record<string, unknown> | null {
  const level = (Deno.env.get('GEMINI_THINKING_LEVEL') ?? '').trim().toLowerCase();
  if (level === 'default') return null;
  if (/^gemini-2\.5-/.test(model)) return { thinkingBudget: 0 };
  return { thinkingLevel: level || 'low' };
}

export type GeminiCall = {
  parts: unknown[];
  maxOutputTokens: number;   // 답(텍스트) 길이 제한. thinking 여유는 여기서 더한다
  temperature?: number;
};

// 응답 텍스트(생각 파트 제외)를 돌려준다. 429면 GeminiRateLimitError, 그 밖의 실패는 `${label} 오류: <status>` Error.
// 호출마다 사용량을 로그 한 줄로 남긴다: supabase logs --remote --search gemini_usage
export async function geminiGenerate(label: string, call: GeminiCall): Promise<string> {
  const key = Deno.env.get('GEMINI_KEY');
  if (!key) throw new Error(`${label} 오류: GEMINI_KEY 없음`);
  const model = geminiModel();
  const thinking = thinkingConfigFor(model);
  const thinkingOn = !(thinking && 'thinkingBudget' in thinking && thinking.thinkingBudget === 0);
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: call.maxOutputTokens + (thinkingOn ? THINKING_HEADROOM_TOKENS : 0),
  };
  if (typeof call.temperature === 'number') generationConfig.temperature = call.temperature;
  if (thinking) generationConfig.thinkingConfig = thinking;

  const started = Date.now();
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: call.parts }], generationConfig }),
  });
  const json = res.ok ? await res.json().catch(() => ({})) : null;
  const usage = json?.usageMetadata ?? {};
  const finishReason = json?.candidates?.[0]?.finishReason ?? null;
  console.log(JSON.stringify({
    gemini_usage: {
      label, model, status: res.status, ms: Date.now() - started,
      thinking: thinking ? (thinking.thinkingLevel ?? `budget${thinking.thinkingBudget}`) : 'default',
      promptTokens: usage.promptTokenCount ?? null,
      outputTokens: usage.candidatesTokenCount ?? null,
      thoughtsTokens: usage.thoughtsTokenCount ?? 0,
      finishReason,
    },
  }));
  if (!res.ok) {
    if (res.status !== 429) console.error(`[${label}] Gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
    await assertGeminiOk(res, label);
  }
  const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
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
