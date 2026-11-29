// 함수가 fetch하거나 저장하는 외부 주소 검사 (순수 함수, Deno 전역 없음 — urls_test.ts로 테스트)
// 2026-11-29 Codex 검수 #2: 서버가 사용자가 준 주소로 요청을 보내지 않게(SSRF) 허용 목록만 받는다.

import { imageRefToPath, isOwnedPath } from './storage-ref.ts';

// 사진 참조(저장소 경로 또는 예전 공개 URL)가 우리 quarantine-images 버킷의 ownerId 폴더 객체인가.
// 맞으면 저장소 경로("{ownerId}/…"), 아니면 null. 다운로드는 _shared/storage-download.ts가 secret 키로 한다.
// (2026-11-29 #1: 버킷을 비공개로 바꾸며 URL 대신 경로를 돌려주게 바꿨다. 외부 주소는 여전히 받지 않는다)
export function storageImagePath(raw: unknown, supabaseUrl: string, ownerId: string): string | null {
  const path = imageRefToPath(raw, supabaseUrl);
  return path && isOwnedPath(path, ownerId) ? path : null;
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
