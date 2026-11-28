import { supabase, SUPABASE_PUBLISHABLE_KEY } from './supabase';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;

export class EdgeAuthError extends Error {}
// Gemini 요청 한도 초과(HTTP 429). 다른 오류와 구분해 "잠시 후 다시" 안내를 띄운다
export class EdgeRateLimitError extends Error {}

export const RATE_LIMIT_MESSAGE = '지금 요청이 많아요. 잠시 후 다시 시도해 주세요.';

// 로그인 세션의 access_token으로 Edge Function을 호출한다. 세션이 없으면 EdgeAuthError.
export async function callEdgeAsUser<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new EdgeAuthError('로그인이 필요합니다.');

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      // 키는 apikey 헤더로, Authorization에는 사용자 JWT만 (Supabase 새 API 키 권장 방식)
      'apikey': SUPABASE_PUBLISHABLE_KEY,
      'authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) throw new EdgeAuthError(json.error ?? '로그인이 필요합니다.');
  if (res.status === 429) throw new EdgeRateLimitError(RATE_LIMIT_MESSAGE);
  if (!res.ok) throw new Error(json.error ?? `서버 오류: ${res.status}`);
  return json as T;
}
