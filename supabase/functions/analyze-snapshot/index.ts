import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { assertGeminiOk, isRateLimitError, RATE_LIMIT_MESSAGE } from '../_shared/gemini.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:generateContent?key=${GEMINI_KEY}`;

// ── 호출자 확인 ──────────────────────────────────────────────
// 수동 모드: 로그인 사용자 JWT + 카메라 소유자 일치
// 스케줄 모드: x-cron-secret 헤더가 CRON_SECRET 시크릿과 일치 (시크릿이 없으면 항상 거절)
function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function isCronCaller(req: Request): boolean {
  const secret = Deno.env.get('CRON_SECRET');
  const given = req.headers.get('x-cron-secret') ?? '';
  return !!secret && !!given && timingSafeEqual(given, secret);
}

type AuthCapable = { auth: { getUser(token: string): Promise<{ data: { user: { id: string } | null }; error: unknown }> } };

async function getAuthUserId(supabase: AuthCapable, req: Request): Promise<string | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token === Deno.env.get('SUPABASE_ANON_KEY')) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user.id;
}

const DIGIT_TO_TYPE: Record<string, string> = {
  '1': '소독', '2': '차량', '3': '접종', '4': '점검', '5': '긴급',
};

// ── 이미지 URL → base64 변환 ─────────────────────────────────
async function urlToBase64(imageUrl: string): Promise<{ data: string; mimeType: string }> {
  const res = await fetch(imageUrl, { redirect: 'error' });
  if (!res.ok) throw new Error(`이미지 fetch 실패: ${res.status}`);
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const data = btoa(binary);
  const mimeType = res.headers.get('content-type') ?? 'image/jpeg';
  return { data, mimeType };
}

// ── Gemini Vision 분류 ────────────────────────────────────────
async function classifyImage(imageUrl: string): Promise<string | null> {
  const { data, mimeType } = await urlToBase64(imageUrl);

  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType, data } },
          {
            text: `What is the MAIN activity visible in this farm surveillance photo?
Reply with ONLY a single digit. Do not explain.

0 = Nothing relevant — empty area, normal walking, no clear activity
1 = People spraying or applying liquid disinfectant chemicals
2 = Any vehicle (car, truck, van) is clearly visible
3 = Needle/syringe or injection being given to an animal
4 = Inspecting equipment, pipes, or building structures up close
5 = Dead or visibly sick animal, or emergency situation

Answer with a single digit (0/1/2/3/4/5):`,
          },
        ],
      }],
      generationConfig: { maxOutputTokens: 5, temperature: 0 },
    }),
  });

  if (res.status === 429) await assertGeminiOk(res);   // → GeminiRateLimitError
  if (!res.ok) throw new Error(`Gemini 오류: ${res.status} ${await res.text()}`);
  const json = await res.json();
  const text: string = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '0';
  const digit = text.match(/[0-5]/)?.[0] ?? '0';

  console.log(`[classify] digit=${digit} raw="${text}"`);
  return digit === '0' ? null : (DIGIT_TO_TYPE[digit] ?? null);
}

// ── 제조사별 스냅샷 URL 생성 ─────────────────────────────────
async function fetchSnapshotUrl(camera: Record<string, any>): Promise<string | null> {
  if (camera.connection_type === 'p2p') {
    switch (camera.manufacturer) {
      case 'hikvision':
        // Hik-Connect ISAPI: /ISAPI/Streaming/channels/101/picture
        // TODO: P2P 인증 토큰 발급 후 구현
        return null;
      case 'dahua':
        // DMSS: /cgi-bin/snapshot.cgi
        return null;
      case 'hanwha':
        // Wisenet: /stw-cgi/video.cgi?msubmenu=snapshot
        return null;
      case 'xmeye':
        // Xmeye: /webcapture.jpg?command=snap
        return null;
    }
  }

  if (camera.connection_type === 'rtsp' && camera.rtsp_url) {
    // TODO: rtsp_url → ffmpeg 서버 → /snapshot 엔드포인트
    return null;
  }

  return null;
}

// ── 메인 핸들러 ──────────────────────────────────────────────
Deno.serve(async (req) => {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { /* GET 요청도 허용 */ }

  const results: Record<string, any>[] = [];

  // ── 수동 테스트 모드: camera_id + snapshot_url 직접 전달 ─────
  if (body.camera_id || body.snapshot_url) {
    if (!body.camera_id || typeof body.snapshot_url !== 'string') {
      return Response.json({ error: 'camera_id와 snapshot_url이 모두 필요합니다.' }, { status: 400 });
    }
    if (!/^https?:\/\//i.test(body.snapshot_url)) {
      return Response.json({ error: 'snapshot_url은 http(s) 주소여야 합니다.' }, { status: 400 });
    }

    const userId = await getAuthUserId(supabase, req);
    if (!userId) return Response.json({ error: '로그인이 필요합니다.' }, { status: 401 });

    const { data: camera } = await supabase
      .from('cameras').select('*').eq('id', body.camera_id).single();

    // 존재하지 않는 카메라와 남의 카메라를 구분하지 않고 같은 응답
    if (!camera || camera.user_id !== userId) {
      return Response.json({ error: 'camera not found' }, { status: 404 });
    }

    try {
      const type = await classifyImage(body.snapshot_url);

      if (type) {
        const { data: record } = await supabase.from('records').insert({
          user_id: camera.user_id,
          camera_id: camera.id,
          barn_id: null,
          type,
          title: `[CCTV] ${camera.name} · ${type} 감지`,
          snapshot_url: body.snapshot_url,
          source: 'cctv',
        }).select().single();

        results.push({ camera: camera.name, detected: true, type, record_id: record?.id });
      } else {
        results.push({ camera: camera.name, detected: false });
      }
    } catch (e: any) {
      if (isRateLimitError(e)) {
        return Response.json(
          { ok: false, code: 'rate_limited', error: RATE_LIMIT_MESSAGE, mode: 'manual', results },
          { status: 429 },
        );
      }
      results.push({ camera: camera.name, error: e.message });
    }

    return Response.json({ ok: true, mode: 'manual', results });
  }

  // ── 스케줄 모드: 모든 카메라 순회 (CRON_SECRET 필요) ─────────
  if (!isCronCaller(req)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { data: cameras } = await supabase.from('cameras').select('*');

  if (!cameras?.length) {
    return Response.json({ ok: true, message: '등록된 카메라 없음', results: [] });
  }

  for (const camera of cameras) {
    try {
      const snapshotUrl = await fetchSnapshotUrl(camera);

      if (!snapshotUrl) {
        results.push({ camera: camera.name, skipped: true, reason: '스냅샷 API 미연동' });
        continue;
      }

      const type = await classifyImage(snapshotUrl);

      if (type) {
        await supabase.from('records').insert({
          user_id: camera.user_id,
          camera_id: camera.id,
          type,
          title: `[CCTV] ${camera.name} · ${type} 감지`,
          snapshot_url: snapshotUrl,
          source: 'cctv',
        });
        results.push({ camera: camera.name, detected: true, type });
      } else {
        results.push({ camera: camera.name, detected: false });
      }
    } catch (e: any) {
      // 한도 초과면 남은 카메라도 실패할 것이므로 멈추고 지금까지의 결과와 함께 429
      if (isRateLimitError(e)) {
        return Response.json(
          { ok: false, code: 'rate_limited', error: RATE_LIMIT_MESSAGE, mode: 'scheduled', results },
          { status: 429 },
        );
      }
      results.push({ camera: camera.name, error: e.message });
    }
  }

  return Response.json({ ok: true, mode: 'scheduled', results });
});
