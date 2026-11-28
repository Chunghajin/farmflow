import { useState, useEffect } from 'react';
import { callEdgeAsUser, EdgeAuthError } from './edge';

export type NoticeLevel = 'danger' | 'warning' | 'info';

export interface RealtimeNotice {
  id: string;
  tag: '질병 발생' | '방역 법령';
  title: string;
  body: string;
  date: string;
  level: NoticeLevel;
}

export interface RealtimeNotices {
  disease: RealtimeNotice[];
  law: RealtimeNotice[];
  // true면 세션이 없거나 만료돼 함수가 401을 돌려준 것. 화면은 실시간 공지(요약) 없이 DB 공지 목록만 보여 준다
  unauthorized?: boolean;
}

let _cache: { data: RealtimeNotices; ts: number } | null = null;
const CACHE_MS = 10 * 60 * 1000; // 10분

// 로그인 세션의 access_token으로 호출한다(함수가 Gemini 요약을 쓰므로 로그인 필수).
// 실패해도 화면이 깨지지 않게 항상 빈 목록을 돌려주고, 401이면 unauthorized로 표시한다(캐시하지 않음).
export async function fetchRealtimeNotices(): Promise<RealtimeNotices> {
  if (_cache && Date.now() - _cache.ts < CACHE_MS) return _cache.data;
  try {
    const json = await callEdgeAsUser<Partial<RealtimeNotices>>('realtime-notices', {});
    const data: RealtimeNotices = {
      disease: Array.isArray(json.disease) ? json.disease : [],
      law: Array.isArray(json.law) ? json.law : [],
    };
    _cache = { data, ts: Date.now() };
    return data;
  } catch (e) {
    if (e instanceof EdgeAuthError) return { disease: [], law: [], unauthorized: true };
    return { disease: [], law: [] };
  }
}

export function useRealtimeNotices() {
  const [notices, setNotices] = useState<RealtimeNotices>({ disease: [], law: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchRealtimeNotices()
      .then(setNotices)
      .finally(() => setLoading(false));
  }, []);

  return { notices, loading };
}
