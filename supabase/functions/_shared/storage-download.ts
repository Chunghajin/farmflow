// quarantine-images 사진을 secret 키로 저장소에서 직접 내려받는다 (Deno 전용)
// 2026-11-29 Codex 검수 #1: 버킷이 비공개라 공개 URL로는 받을 수 없다. 경로 검사(본인 폴더)는 호출하는 쪽이 먼저 한다.
// 시간 제한·용량·형식 검사는 _shared/image-fetch.ts(#12)를 그대로 쓴다.
import { secretKey } from './auth.ts';
import { fetchImage } from './image-fetch.ts';
import { IMAGE_BUCKET } from './storage-ref.ts';

export async function downloadStorageImage(path: string, maxBytes: number): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const base = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const key = secretKey();
  // 새 secret 키(sb_secret_)는 apikey 헤더로만 보낸다. legacy service_role(JWT)이면 Bearer도 붙인다
  const headers: Record<string, string> = { apikey: key };
  if (!key.startsWith('sb_')) headers.authorization = `Bearer ${key}`;
  return await fetchImage(`${base}/storage/v1/object/authenticated/${IMAGE_BUCKET}/${encoded}`, { maxBytes, headers });
}
