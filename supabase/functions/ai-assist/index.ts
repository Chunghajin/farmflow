// ai-assist: 클라이언트가 Gemini 키 없이 쓰는 AI 보조 기능
// - 로그인 사용자 JWT가 확인될 때만 Gemini를 호출한다 (anon 키·비로그인은 401)
// - 작업 종류(task)와 프롬프트는 서버에 고정한다. 임의 프롬프트를 넘기는 범용 프록시로 쓰이지 않게 하기 위함
//   form-fill  : 방역 사진 → 방역일지 자동 채우기 값
//   transcribe : 음성(base64) → 한국어 받아쓰기
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { assertGeminiOk, isRateLimitError, rateLimitResponse } from '../_shared/gemini.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

const supabaseAdmin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS },
  });
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// ── 요청자 확인 ─────────────────────────────────────────────────
async function requireUserId(req: Request): Promise<string> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token || token === Deno.env.get('SUPABASE_ANON_KEY')) {
    throw new HttpError(401, '로그인이 필요합니다.');
  }
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, '로그인이 필요합니다.');
  return data.user.id;
}

// ── 유틸 ────────────────────────────────────────────────────────
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

async function callGemini(parts: unknown[], maxOutputTokens: number): Promise<string> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { maxOutputTokens, temperature: 0 },
      }),
    },
  );
  if (res.status === 429) await assertGeminiOk(res);   // → GeminiRateLimitError → 429 응답
  if (!res.ok) throw new HttpError(502, `Gemini 오류: ${res.status}`);
  const j = await res.json();
  return j.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
}

// ── task: form-fill ─────────────────────────────────────────────
type BarnContext = { kind?: string; headCount?: string };

async function formFill(userId: string, body: Record<string, unknown>) {
  const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl : '';
  // 본인 폴더(quarantine-images/{userId}/)에 올라간 사진만 허용 → 남의 사진·임의 URL fetch 차단
  let target: URL;
  try { target = new URL(imageUrl); } catch { throw new HttpError(400, '사진 주소가 올바르지 않습니다.'); }
  let path = '';
  try { path = decodeURIComponent(target.pathname); } catch { /* 잘못된 인코딩은 아래에서 거절 */ }
  const allowedPath = `/storage/v1/object/public/quarantine-images/${userId}/`;
  if (
    target.origin !== new URL(SUPABASE_URL).origin ||
    !path.startsWith(allowedPath) ||
    path.includes('..')
  ) {
    throw new HttpError(403, '본인이 올린 사진만 분석할 수 있습니다.');
  }

  const imgRes = await fetch(target, { redirect: 'error' });
  if (!imgRes.ok) throw new HttpError(400, `사진을 불러오지 못했습니다: ${imgRes.status}`);
  const buf = new Uint8Array(await imgRes.arrayBuffer());
  if (buf.byteLength > MAX_IMAGE_BYTES) throw new HttpError(413, '사진 용량이 너무 큽니다.');
  const mimeType = imgRes.headers.get('content-type')?.split(';')[0] || 'image/jpeg';

  // 외부로 보내는 농장 정보는 축종·두수로 한정 (주소·축사명 제외)
  const barn = (body.barn ?? {}) as BarnContext;
  const kind = typeof barn.kind === 'string' ? barn.kind.slice(0, 20) : '';
  const headCount = typeof barn.headCount === 'string' ? barn.headCount.replace(/[^0-9]/g, '').slice(0, 7) : '';
  const barnInfo = [
    kind      && `축종: ${kind}`,
    headCount && `사육 두수: ${headCount}두`,
  ].filter(Boolean).join('\n');

  const prompt = `이 사진은 가축 농장 방역 기록 사진입니다.${barnInfo ? `\n\n[농장 정보]\n${barnInfo}\n\n위 농장 정보를 참고하여` : ''} 사진을 분석해 아래 JSON만 반환하세요 (설명 없이):

{
  "method": "분무 | 훈증 | 침지 | 기타 중 하나 (확인 안 되면 빈 문자열)",
  "chemical": "약품 이름 (라벨에서 읽히면, 아니면 빈 문자열)",
  "area": "소독 면적 추정 — 농장 정보의 두수·축종을 참고해 현실적인 수치로 (예: 약 200㎡, 알 수 없으면 빈 문자열)",
  "notes": "기타 관찰사항 한 줄 — 축종이나 두수에 맞는 방역 특이사항 포함 (없으면 빈 문자열)"
}`;

  const text = await callGemini(
    [{ inlineData: { mimeType, data: bytesToBase64(buf) } }, { text: prompt }],
    200,
  );
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text.replace(/```json\n?|\n?```/g, '').trim() || '{}');
  } catch { /* 파싱 실패 시 빈 값 */ }
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    method:   str(parsed.method),
    chemical: str(parsed.chemical),
    area:     str(parsed.area),
    notes:    str(parsed.notes),
  };
}

// ── task: transcribe ────────────────────────────────────────────
async function transcribe(body: Record<string, unknown>) {
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
  if (!audioBase64) throw new HttpError(400, '음성 데이터가 없습니다.');
  if (!/^audio\/[a-z0-9.+-]+$/i.test(mimeType)) throw new HttpError(400, '지원하지 않는 음성 형식입니다.');
  if (Math.floor(audioBase64.length * 3 / 4) > MAX_AUDIO_BYTES) {
    throw new HttpError(413, '음성 길이가 너무 깁니다.');
  }

  const text = await callGemini(
    [
      { inlineData: { mimeType, data: audioBase64 } },
      { text: '이 음성을 한국어로 정확히 받아쓰기해 주세요. 받아쓰기한 텍스트만 출력하고 다른 설명은 하지 마세요.' },
    ],
    500,
  );
  return { text };
}

// ── 핸들러 ──────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST만 지원합니다.' }, 405);

  try {
    // Gemini 호출 전에 반드시 로그인 사용자 확인
    const userId = await requireUserId(req);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { throw new HttpError(400, '잘못된 요청입니다.'); }

    switch (body.task) {
      case 'form-fill':  return json(await formFill(userId, body));
      case 'transcribe': return json(await transcribe(body));
      default:           throw new HttpError(400, '지원하지 않는 작업입니다.');
    }
  } catch (e: any) {
    if (isRateLimitError(e)) return rateLimitResponse(e, CORS);
    const status = e instanceof HttpError ? e.status : 500;
    return json({ error: e?.message ?? '서버 오류' }, status);
  }
});
