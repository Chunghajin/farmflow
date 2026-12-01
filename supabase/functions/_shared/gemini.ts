// Edge Function 공용: Gemini 응답 상태 처리 (Deno 전용)
// Gemini가 429(요청 한도 초과)를 돌려주면 GeminiRateLimitError를 던지고,
// 각 핸들러는 이를 잡아 HTTP 429 + { error, code: 'rate_limited' }로 응답한다.
// 클라이언트(src/lib/edge.ts)는 429를 다른 오류와 구분해 "지금 요청이 많아요" 안내를 띄운다.

export const RATE_LIMIT_MESSAGE = '지금 요청이 많아요. 잠시 후 다시 시도해 주세요.';

// 임베딩 한도 초과로 근거(법령·지침) 검색을 못 할 때 오류 대신 답으로 보여 주는 문장 (defense-rag, 2026-12-01)
export const SEARCH_UNAVAILABLE_MESSAGE = '지금은 근거 검색이 어려워요. 잠시 후 다시 물어봐 주세요.';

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

// 생성 모델 호출은 _shared/llm.ts(llmGenerate)로 옮겼다. 여기에는 429 처리와 임베딩용 assertGeminiOk만 남는다.

// 429 응답 (CORS 헤더는 함수마다 넘긴다)
export function rateLimitResponse(e: GeminiRateLimitError, cors: Record<string, string>): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...cors };
  if (e.retryAfterSec) headers['Retry-After'] = String(e.retryAfterSec);
  return new Response(
    JSON.stringify({ error: RATE_LIMIT_MESSAGE, code: 'rate_limited' }),
    { status: 429, headers },
  );
}
