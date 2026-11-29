// _shared/image-fetch.ts 단위 테스트 (fetch를 바꿔 끼움, 네트워크 없음)
//   deno test supabase/functions/_shared/image-fetch_test.ts
import { fetchImage, ImageFetchError, sniffImageMime } from './image-fetch.ts';

const MB = 1024 * 1024;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };

async function withFetch<T>(impl: (input: unknown, init?: RequestInit) => Promise<Response>, run: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = impl as typeof fetch;
  try { return await run(); } finally { globalThis.fetch = orig; }
}
async function expectError(p: Promise<unknown>, status: number, msg: string) {
  try { await p; } catch (e) {
    ok(e instanceof ImageFetchError && e.status === status, `${msg}: 기대 ${status}, 실제 ${(e as any)?.status} ${(e as Error)?.message}`);
    return;
  }
  throw new Error(`${msg}: 실패해야 함`);
}

Deno.test('sniffImageMime: 매직 바이트로 판별', () => {
  ok(sniffImageMime(JPEG) === 'image/jpeg', 'jpeg');
  ok(sniffImageMime(PNG) === 'image/png', 'png');
  ok(sniffImageMime(WEBP) === 'image/webp', 'webp');
  ok(sniffImageMime(new TextEncoder().encode('<html><body>')) === null, 'html');
  ok(sniffImageMime(new TextEncoder().encode('GIF89a')) === null, 'gif(버킷이 받지 않음)');
  ok(sniffImageMime(new Uint8Array(0)) === null, '빈 파일');
});

Deno.test('8MB를 넘으면 읽는 도중 끊음 (Content-Length 없음)', async () => {
  let pulled = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++;
      if (pulled > 20) { c.close(); return; }
      const chunk = new Uint8Array(MB);
      if (pulled === 1) chunk.set(JPEG);
      c.enqueue(chunk);
    },
    cancel() { cancelled = true; },
  });
  await withFetch(() => Promise.resolve(new Response(stream, { headers: { 'content-type': 'image/jpeg' } })),
    () => expectError(fetchImage('https://x/a.jpg', { maxBytes: 8 * MB }), 413, '9MB째에서 끊김'));
  ok(cancelled, '스트림 취소');
  ok(pulled <= 10, `20MB를 다 읽지 않음(읽은 조각 ${pulled})`);
});

Deno.test('Content-Length가 크면 읽기 전에 거절', async () => {
  let read = false;
  // highWaterMark 0: 누가 읽을 때만 pull이 불린다(기본값 1이면 만들자마자 한 번 불림)
  const stream = new ReadableStream<Uint8Array>({ pull(c) { read = true; c.close(); } }, { highWaterMark: 0 });
  await withFetch(() => Promise.resolve(new Response(stream, { headers: { 'content-length': String(20 * MB) } })),
    () => expectError(fetchImage('https://x/a.jpg', { maxBytes: 8 * MB }), 413, 'content-length 20MB'));
  ok(!read, '본문을 읽지 않음');
});

Deno.test('헤더는 image/jpeg인데 내용이 HTML이면 거절', async () => {
  await withFetch(() => Promise.resolve(new Response('<html>not an image</html>', { headers: { 'content-type': 'image/jpeg' } })),
    () => expectError(fetchImage('https://x/a.jpg', { maxBytes: 8 * MB }), 400, 'HTML'));
});

Deno.test('헤더가 틀려도 내용이 PNG면 image/png', async () => {
  const r = await withFetch(() => Promise.resolve(new Response(PNG, { headers: { 'content-type': 'text/html' } })),
    () => fetchImage('https://x/a.png', { maxBytes: 8 * MB }));
  ok(r.mimeType === 'image/png' && r.bytes.length === PNG.length, 'png로 판별');
});

Deno.test('응답이 늦으면 시간 초과(504)', async () => {
  const slow = (_: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  });
  await withFetch(slow, () => expectError(fetchImage('https://x/a.jpg', { maxBytes: 8 * MB, timeoutMs: 50 }), 504, '느린 응답'));
});

Deno.test('본문이 늦게 오면 읽는 중에도 시간 초과', async () => {
  const slowBody = (_: unknown, init?: RequestInit) => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(JPEG);
        init?.signal?.addEventListener('abort', () => c.error(init.signal!.reason));
      },
    });
    return Promise.resolve(new Response(stream));
  };
  await withFetch(slowBody, () => expectError(fetchImage('https://x/a.jpg', { maxBytes: 8 * MB, timeoutMs: 50 }), 504, '느린 본문'));
});

Deno.test('404 등 응답 오류는 400', async () => {
  await withFetch(() => Promise.resolve(new Response('nope', { status: 404 })),
    () => expectError(fetchImage('https://x/a.jpg', { maxBytes: 8 * MB }), 400, '404'));
});
