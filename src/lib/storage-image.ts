// quarantine-images 사진을 화면에 보여 줄 서명 URL (Codex 검수 #1, 2026-11-29)
// 버킷이 비공개라 공개 URL로는 사진이 안 보인다. DB의 사진 참조(새 기록: 저장소 경로, 예전 기록: 공개 URL)를
// 저장소 경로로 바꿔 짧게 만료되는 서명 URL을 받는다. 서명은 본인 폴더만 된다(Storage 정책 quarantine_images_select_own).
//   화면: 10분(SIGNED_URL_TTL_SCREEN). 화면에 다시 들어오면(useFocusEffect) 새로 받고, 사진이 안 열리면 한 번 다시 받는다.
//   PDF·인쇄: 1시간(SIGNED_URL_TTL_PRINT). 문서를 만들기 직전에 받는다.
// 우리 버킷이 아닌 http(s) 주소(예: 외부 영상 주소)는 그대로 쓴다.
import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { supabase, SUPABASE_URL } from './supabase';
import { IMAGE_BUCKET, imageRefToPath } from '../../supabase/functions/_shared/storage-ref';

export const SIGNED_URL_TTL_SCREEN = 10 * 60;
export const SIGNED_URL_TTL_PRINT = 60 * 60;

// 사진 참조 → 저장소 경로 (우리 버킷이 아니면 null)
export function toImagePath(ref: string | null | undefined): string | null {
  return imageRefToPath(ref, SUPABASE_URL);
}

// 여러 사진 참조를 한 번에 서명. 결과: 참조 → 보여 줄 URL (서명 실패한 것은 빠짐)
export async function signImageRefs(refs: (string | null | undefined)[], expiresIn: number): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const byPath = new Map<string, string[]>();
  for (const ref of refs) {
    if (!ref || out[ref]) continue;
    const path = toImagePath(ref);
    if (path) byPath.set(path, [...(byPath.get(path) ?? []), ref]);
    else if (/^https?:\/\//i.test(ref)) out[ref] = ref;   // 외부 주소는 그대로
  }
  if (byPath.size === 0) return out;
  const { data, error } = await supabase.storage.from(IMAGE_BUCKET).createSignedUrls([...byPath.keys()], expiresIn);
  if (error || !data) return out;
  for (const item of data) {
    if (!item.signedUrl || !item.path) continue;
    for (const ref of byPath.get(item.path) ?? []) out[ref] = item.signedUrl;
  }
  return out;
}

export async function signImageRef(ref: string | null | undefined, expiresIn: number): Promise<string | null> {
  if (!ref) return null;
  return (await signImageRefs([ref], expiresIn))[ref] ?? null;
}

// 화면용: refs의 서명 URL을 받아 두고, 화면에 들어올 때마다 새로 받는다.
// urlFor(ref)로 꺼내 쓰고, <Image onError>에서 retry()를 부르면 한 번 다시 받는다(만료 대비).
export function useSignedImageUrls(refs: (string | null | undefined)[]) {
  const key = useMemo(() => [...new Set(refs.filter(Boolean) as string[])].sort().join('\n'), [refs]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [signing, setSigning] = useState(false);   // 서명 URL을 받는 중(화면은 로딩 표시)
  const retried = useRef(false);

  const load = useCallback(async () => {
    const list = key ? key.split('\n') : [];
    if (list.length === 0) { setUrls({}); return; }
    setSigning(true);
    try { setUrls(await signImageRefs(list, SIGNED_URL_TTL_SCREEN)); } catch { /* 서명 실패: 자리표시자로 보임 */ }
    finally { setSigning(false); }
  }, [key]);

  // 화면에 들어올 때마다(다른 화면에 갔다가 돌아올 때 포함) 새로 받는다 → 10분 넘게 열어 둔 뒤에도 다시 들어오면 보인다
  useFocusEffect(useCallback(() => { retried.current = false; load(); }, [load]));

  const retry = useCallback(() => {
    if (retried.current) return;
    retried.current = true;
    load();
  }, [load]);

  const urlFor = useCallback((ref: string | null | undefined) => (ref ? urls[ref] : undefined), [urls]);
  return { urlFor, retry, reload: load, signing };
}
