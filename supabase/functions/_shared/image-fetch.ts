// 사진 다운로드 공용 (Deno·브라우저 공통 API만 사용 — image-fetch_test.ts로 테스트)
// 2026-11-29 Codex 검수 #12
//   - 시간 제한: 응답 헤더와 본문 읽기를 합쳐 timeoutMs(기본 10초). AbortSignal이 본문 스트림도 끊는다
//   - 용량: 스트림으로 읽다가 maxBytes를 넘는 순간 끊는다(Content-Length가 크면 읽기 전에 거절)
//   - 형식: 응답 헤더(content-type)를 믿지 않고 파일 앞부분(매직 바이트)으로 판별한다.
//     quarantine-images 버킷이 받는 jpeg·png·webp만 허용
// 주소 허용 여부(우리 Storage 본인 폴더인지)는 호출하는 쪽이 먼저 확인한다.

export const DEFAULT_IMAGE_TIMEOUT_MS = 10_000;

export class ImageFetchError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// 파일 앞부분으로 형식 판별. 모르는 형식이면 null
export function sniffImageMime(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// 본문을 maxBytes까지만 읽는다. 넘으면 스트림을 취소하고 413
export async function readLimited(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new ImageFetchError(413, '사진 용량이 너무 큽니다.');
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new ImageFetchError(413, '사진 용량이 너무 큽니다.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

// 사진을 받아 { bytes, mimeType }. 실패는 ImageFetchError(status: 400 형식·응답 오류, 413 용량, 504 시간 초과)
export async function fetchImage(
  input: string | URL,
  opts: { maxBytes: number; timeoutMs?: number; headers?: HeadersInit },
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const signal = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_IMAGE_TIMEOUT_MS);
  try {
    const res = await fetch(input, { redirect: 'error', signal, headers: opts.headers });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new ImageFetchError(400, `사진을 불러오지 못했습니다: ${res.status}`);
    }
    const bytes = await readLimited(res, opts.maxBytes);
    const mimeType = sniffImageMime(bytes);
    if (!mimeType) throw new ImageFetchError(400, '사진 형식을 확인할 수 없습니다(jpeg·png·webp만 가능).');
    return { bytes, mimeType };
  } catch (e) {
    if (e instanceof ImageFetchError) throw e;
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new ImageFetchError(504, '사진을 불러오는 시간이 초과됐습니다.');
    throw new ImageFetchError(400, `사진을 불러오지 못했습니다: ${(e as Error)?.message ?? e}`);
  }
}

// base64 (큰 배열도 스택 넘침 없이)
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}
