import { useState, useEffect } from 'react';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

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
}

let _cache: { data: RealtimeNotices; ts: number } | null = null;
const CACHE_MS = 10 * 60 * 1000; // 10분

export async function fetchRealtimeNotices(): Promise<RealtimeNotices> {
  if (_cache && Date.now() - _cache.ts < CACHE_MS) return _cache.data;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/realtime-notices`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: '{}',
    });
    if (!res.ok) return { disease: [], law: [] };
    const data: RealtimeNotices = await res.json();
    _cache = { data, ts: Date.now() };
    return data;
  } catch {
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
