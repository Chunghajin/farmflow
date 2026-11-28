// Edge Function 공용: API 키와 로그인 사용자 JWT 확인 (Deno 전용)
// publishable(예전 anon) 키는 번들에 공개돼 있으므로 Gemini를 부르는 함수는 반드시 사용자 JWT를 확인한 뒤에 동작해야 한다.
//
// API 키는 새 형식(sb_publishable_..., sb_secret_...)과 legacy JWT(anon, service_role) 둘 다 받는다.
// - 새 키: 런타임이 SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS에 {"default": "<키>", ...} JSON으로 넣어 준다.
// - legacy: SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY (문자열). legacy 키를 끄면 쓸 수 없게 된다.
// 새 키를 먼저 쓰고, 없을 때만 legacy로 넘어간다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// {"default": "...", "다른이름": "..."} 형식의 env를 값 배열로. default를 맨 앞에 둔다.
function keysFromJsonEnv(name: string): string[] {
  const raw = Deno.env.get(name);
  if (!raw) return [];
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const values = Object.entries(obj)
      .sort(([a], [b]) => (a === 'default' ? -1 : b === 'default' ? 1 : 0))
      .map(([, v]) => v)
      .filter((v): v is string => typeof v === 'string' && v.length > 0);
    return values;
  } catch {
    return [];
  }
}

function legacyKey(name: string): string[] {
  const v = Deno.env.get(name);
  return v ? [v] : [];
}

const allSecretKeys = () => [...keysFromJsonEnv('SUPABASE_SECRET_KEYS'), ...legacyKey('SUPABASE_SERVICE_ROLE_KEY')];
const allPublishableKeys = () => [...keysFromJsonEnv('SUPABASE_PUBLISHABLE_KEYS'), ...legacyKey('SUPABASE_ANON_KEY')];

// 서버에서 DB를 쓸 때 쓰는 키 (RLS 우회, service_role 권한)
export function secretKey(): string {
  const k = allSecretKeys()[0];
  if (!k) throw new Error('SUPABASE_SECRET_KEYS(또는 SUPABASE_SERVICE_ROLE_KEY) 환경변수가 없습니다.');
  return k;
}

// 사용자 JWT를 붙여 RLS를 적용받는 클라이언트를 만들 때 쓰는 키
export function publishableKey(): string {
  const k = allPublishableKeys()[0];
  if (!k) throw new Error('SUPABASE_PUBLISHABLE_KEYS(또는 SUPABASE_ANON_KEY) 환경변수가 없습니다.');
  return k;
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

// 값이 이 프로젝트의 secret 키(새 키 전부 + legacy service_role) 중 하나와 정확히 같은지.
// 서버 간 호출(daily-push → send-push 등)을 함수 안에서 직접 인증할 때 쓴다. 게이트웨이 검증에 기대지 않는다.
export function isSecretKey(value: string): boolean {
  if (!value) return false;
  let match = false;
  for (const k of allSecretKeys()) match = timingSafeEqual(value, k) || match;
  return match;
}

// Authorization: Bearer <토큰>에서 사용자 access_token 후보만 꺼낸다.
// API 키(sb_ 로 시작하는 새 키, legacy anon·service_role JWT)는 사용자 토큰이 아니므로 null.
export function bearerUserToken(req: Request): string | null {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.startsWith('sb_')) return null;
  if ([...allPublishableKeys(), ...allSecretKeys()].some((k) => timingSafeEqual(token, k))) return null;
  return token;
}

// 스키마 타입을 생성하지 않으므로 any 스키마로 둔다(각 함수가 직접 createClient하던 것과 같은 타입)
const makeAdmin = () =>
  createClient<any>(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false } });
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

// 로그인 사용자의 id. 토큰이 없거나 API 키이거나 Auth 서버 검증(auth.getUser)에 실패하면 null.
// getUser는 Auth 서버에 묻기 때문에 서명 방식(HS256, ES256 등)과 상관없이 동작한다.
export async function getUserId(req: Request): Promise<string | null> {
  const token = bearerUserToken(req);
  if (!token) return null;
  try {
    const { data, error } = await adminClient().auth.getUser(token);
    if (!error && data?.user) return data.user.id;
  } catch { /* null */ }
  return null;
}

// 로그인 사용자가 아니면 401 응답을 돌려준다(Gemini 호출 전에 끊을 것).
export async function requireUser(req: Request, cors: Record<string, string> = CORS_HEADERS): Promise<AuthResult> {
  const userId = await getUserId(req);
  if (userId) return { ok: true, userId };
  return {
    ok: false,
    response: new Response(JSON.stringify({ error: '로그인이 필요합니다.' }), {
      status: 401,
      headers: { 'content-type': 'application/json', ...cors },
    }),
  };
}
