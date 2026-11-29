// 함수가 fetch하거나 저장하는 외부 주소 검사 (순수 함수, 외부 import·Deno 전역 없음 — urls_test.ts로 테스트)
// 2026-11-29 Codex 검수 #2: 서버가 사용자가 준 주소로 요청을 보내지 않게(SSRF) 허용 목록만 받는다.

// 우리 Storage의 quarantine-images 공개 객체 주소인가. ownerId를 주면 그 사용자 폴더({ownerId}/)만 허용.
// 맞으면 URL, 아니면 null
export function storageImageUrl(raw: unknown, supabaseUrl: string, ownerId?: string): URL | null {
  if (typeof raw !== 'string' || !raw) return null;
  let target: URL;
  try { target = new URL(raw); } catch { return null; }
  let base: URL;
  try { base = new URL(supabaseUrl); } catch { return null; }
  if (target.protocol !== 'https:' || target.origin !== base.origin) return null;
  if (target.username || target.password) return null;
  let path = '';
  try { path = decodeURIComponent(target.pathname); } catch { return null; }
  const prefix = `/storage/v1/object/public/quarantine-images/${ownerId ? `${ownerId}/` : ''}`;
  if (!path.startsWith(prefix) || path.length === prefix.length) return null;
  if (path.includes('..') || path.includes('\\') || path.includes('//')) return null;
  return target;
}

// 알려진 Web Push 서비스 (브라우저별 push endpoint 호스트)
//   Chrome·Edge(Chromium)·Samsung: fcm.googleapis.com
//   Firefox: updates.push.services.mozilla.com (*.push.services.mozilla.com)
//   Edge(레거시 WNS): *.notify.windows.com
//   Safari(macOS·iOS 16.4+): web.push.apple.com (*.push.apple.com)
const PUSH_HOSTS_EXACT = new Set(['fcm.googleapis.com', 'android.googleapis.com']);
const PUSH_HOST_SUFFIXES = ['.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com'];

export function isAllowedPushEndpoint(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length > 2048) return false;
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return PUSH_HOSTS_EXACT.has(host) || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s));
}
