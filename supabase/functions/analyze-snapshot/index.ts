import { adminClient, getUserId, timingSafeEqual } from '../_shared/auth.ts';
import { isRateLimitError, RATE_LIMIT_MESSAGE } from '../_shared/gemini.ts';
import { llmGenerate } from '../_shared/llm.ts';
import { storageImageUrl } from '../_shared/urls.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

// ── 호출자 확인 ──────────────────────────────────────────────
// 수동 모드: 로그인 사용자 JWT + 카메라 소유자 일치
// 스케줄 모드: x-cron-secret 헤더가 CRON_SECRET 시크릿과 일치 (시크릿이 없으면 항상 거절)
function isCronCaller(req: Request): boolean {
  const secret = Deno.env.get('CRON_SECRET');
  const given = req.headers.get('x-cron-secret') ?? '';
  return !!secret && !!given && timingSafeEqual(given, secret);
}

const DIGIT_TO_TYPE: Record<string, string> = {
  '1': '소독', '2': '차량', '3': '접종', '4': '점검', '5': '긴급',
};

// ── 이미지 URL → base64 변환 ─────────────────────────────────
// 우리 Storage의 카메라 주인 폴더(quarantine-images/{ownerId}/) 객체만 가져온다 (Codex 검수 #2: 임의 주소 fetch 차단).
// 수동 모드와 앞으로 붙일 스케줄 모드(제조사 스냅샷)가 모두 이 검사를 거친다.
async function urlToBase64(imageUrl: string, ownerId: string): Promise<{ data: string; mimeType: string }> {
  const target = storageImageUrl(imageUrl, SUPABASE_URL, ownerId);
  if (!target) throw new Error('허용되지 않은 스냅샷 주소');
  const res = await fetch(target, { redirect: 'error' });
  if (!res.ok) throw new Error(`이미지 fetch 실패: ${res.status}`);
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > MAX_IMAGE_BYTES) throw new Error('이미지 용량 초과');
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const data = btoa(binary);
  const mimeType = res.headers.get('content-type') ?? 'image/jpeg';
  return { data, mimeType };
}

// ── Gemini Vision 분류 ────────────────────────────────────────
async function classifyImage(imageUrl: string, ownerId: string): Promise<string | null> {
  const { data, mimeType } = await urlToBase64(imageUrl, ownerId);

  const raw = await llmGenerate('vision', 'analyze-snapshot', {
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
    maxOutputTokens: 5,
    temperature: 0,
  });
  const text = raw || '0';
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
  const supabase = adminClient();

  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { /* GET 요청도 허용 */ }

  const results: Record<string, any>[] = [];

  // ── 수동 테스트 모드: camera_id + snapshot_url 직접 전달 ─────
  if (body.camera_id || body.snapshot_url) {
    if (!body.camera_id || typeof body.snapshot_url !== 'string') {
      return Response.json({ error: 'camera_id와 snapshot_url이 모두 필요합니다.' }, { status: 400 });
    }
    const userId = await getUserId(req);
    if (!userId) return Response.json({ error: '로그인이 필요합니다.' }, { status: 401 });
    if (!storageImageUrl(body.snapshot_url, SUPABASE_URL, userId)) {
      return Response.json({ error: 'snapshot_url은 본인이 올린 사진(quarantine-images/{본인}/) 주소만 됩니다.' }, { status: 403 });
    }

    const { data: camera } = await supabase
      .from('cameras').select('*').eq('id', body.camera_id).single();

    // 존재하지 않는 카메라와 남의 카메라를 구분하지 않고 같은 응답
    if (!camera || camera.user_id !== userId) {
      return Response.json({ error: 'camera not found' }, { status: 404 });
    }

    try {
      const type = await classifyImage(body.snapshot_url, camera.user_id);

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

      const type = await classifyImage(snapshotUrl, camera.user_id);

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
