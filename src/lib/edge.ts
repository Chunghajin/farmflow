import { supabase } from './supabase';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;

export class EdgeAuthError extends Error {}

// 로그인 세션의 access_token으로 Edge Function을 호출한다. 세션이 없으면 EdgeAuthError.
export async function callEdgeAsUser<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new EdgeAuthError('로그인이 필요합니다.');

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) throw new EdgeAuthError(json.error ?? '로그인이 필요합니다.');
  if (!res.ok) throw new Error(json.error ?? `서버 오류: ${res.status}`);
  return json as T;
}
