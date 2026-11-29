// 사진 참조 해석 (순수 함수, 외부 import·플랫폼 전역 없음 — Deno·Metro 양쪽에서 import한다)
// 2026-11-29 Codex 검수 #1: quarantine-images 버킷을 비공개로 바꾸면서 DB에는 공개 URL 대신 저장소 경로를 저장한다.
//   새 기록 : records.image_url = "{userId}/{시각}.jpg" (저장소 경로)
//   예전 기록: records.image_url = "https://<ref>.supabase.co/storage/v1/object/public/quarantine-images/{userId}/…"
//   예전 기록의 값은 바꾸지 않는다. 기록 확인 코드(tx_hash)가 image_url 문자열로 계산돼 있어서,
//   값을 바꾸면 확인서의 "다시 계산한 값과 같아요"가 깨진다. 대신 읽을 때 이 함수로 경로를 뽑아 서명 URL을 만든다.
// 화면은 서명 URL(짧은 만료)로, 서버(ai-assist·analyze-snapshot)는 secret 키로 저장소에서 직접 내려받는다.

export const IMAGE_BUCKET = 'quarantine-images';

// 우리 버킷 객체를 가리키는 URL 경로 앞부분 (public: 예전 공개 URL, sign: 서명 URL, authenticated: 인증 다운로드)
const URL_PREFIXES = ['public', 'sign', 'authenticated'].map((k) => `/storage/v1/object/${k}/${IMAGE_BUCKET}/`);

// 경로 모양 검사: "폴더/파일" 이상, 상대 경로 조작 없음
function cleanPath(path: string): string | null {
  if (!path || path.length > 512) return null;
  if (path.startsWith('/') || path.includes('\\') || path.includes('//')) return null;
  const parts = path.split('/');
  if (parts.length < 2 || parts.some((p) => !p || p === '.' || p === '..')) return null;
  return path;
}

// 사진 참조(저장소 경로 또는 우리 프로젝트의 Storage URL) → 저장소 경로. 우리 버킷이 아니면 null
export function imageRefToPath(ref: unknown, supabaseUrl: string): string | null {
  if (typeof ref !== 'string') return null;
  const s = ref.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) return cleanPath(s);   // 스킴이 없으면 저장소 경로로 본다
  let u: URL, base: URL;
  try { u = new URL(s); base = new URL(supabaseUrl); } catch { return null; }
  if (u.protocol !== 'https:' || u.origin !== base.origin || u.username || u.password) return null;
  let p = '';
  try { p = decodeURIComponent(u.pathname); } catch { return null; }
  const prefix = URL_PREFIXES.find((x) => p.startsWith(x));
  return prefix ? cleanPath(p.slice(prefix.length)) : null;
}

// 경로가 ownerId 폴더({ownerId}/…) 아래인가
export function isOwnedPath(path: string, ownerId: string): boolean {
  return !!ownerId && path.startsWith(`${ownerId}/`);
}
