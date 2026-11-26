// Edge Function 공용: 로그인 사용자 JWT 확인 (Deno 전용)
// anon 키는 번들에 공개돼 있으므로 Gemini를 부르는 함수는 반드시 사용자 JWT를 확인한 뒤에 동작해야 한다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 스키마 타입을 생성하지 않으므로 any 스키마로 둔다(각 함수가 직접 createClient하던 것과 같은 타입)
const makeAdmin = () =>
  createClient<any>(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
let _admin: ReturnType<typeof makeAdmin> | null = null;

// service role 클라이언트: RLS가 적용되지 않으므로 사용자 데이터 조회 시 반드시 검증된 user.id로 필터링할 것
export function adminClient() {
  if (!_admin) _admin = makeAdmin();
  return _admin;
}

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export type AuthResult =
  | { ok: true; userId: string }
  | { ok: false; response: Response };

// Authorization: Bearer <사용자 access_token>을 auth.getUser로 검증한다.
// 토큰이 없거나 anon 키이거나 검증에 실패하면 401 응답을 돌려준다(Gemini 호출 전에 끊을 것).
export async function requireUser(req: Request, cors: Record<string, string> = CORS_HEADERS): Promise<AuthResult> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (token && token !== Deno.env.get('SUPABASE_ANON_KEY')) {
    try {
      const { data, error } = await adminClient().auth.getUser(token);
      if (!error && data?.user) return { ok: true, userId: data.user.id };
    } catch { /* 아래 401 */ }
  }
  return {
    ok: false,
    response: new Response(JSON.stringify({ error: '로그인이 필요합니다.' }), {
      status: 401,
      headers: { 'content-type': 'application/json', ...cors },
    }),
  };
}
