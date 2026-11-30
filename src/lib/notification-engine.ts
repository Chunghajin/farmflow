import { useEffect } from 'react';
import { kstDateString, kstDayRangeUtc } from './kst';
import { useNotifStore, type AppNotif } from './notification-store';
import { supabase } from './supabase';

// ─── 광역시도 → 뉴스 매칭 키워드 ─────────────────────────────────────────────
const REGION_MAP: [string, string[]][] = [
  ['서울특별시',    ['서울']],
  ['부산광역시',    ['부산']],
  ['대구광역시',    ['대구']],
  ['인천광역시',    ['인천']],
  ['광주광역시',    ['광주']],
  ['대전광역시',    ['대전']],
  ['울산광역시',    ['울산']],
  ['세종특별자치시', ['세종']],
  ['경기도',        ['경기']],
  ['강원특별자치도', ['강원']],
  ['강원도',        ['강원']],
  ['충청북도',      ['충북', '충청북']],
  ['충청남도',      ['충남', '충청남']],
  ['전북특별자치도', ['전북', '전라북']],
  ['전라북도',      ['전북', '전라북']],
  ['전라남도',      ['전남', '전라남']],
  ['경상북도',      ['경북', '경상북']],
  ['경상남도',      ['경남', '경상남']],
  ['제주특별자치도', ['제주']],
];

export function extractRegionKeywords(address: string): string[] {
  for (const [fullName, aliases] of REGION_MAP) {
    if (address.startsWith(fullName)) return [fullName, ...aliases];
  }
  return [];
}

function sendBrowserNotif(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  new Notification(title, { body, icon: '/favicon.ico' });
}

// ─── 공개 API ────────────────────────────────────────────────────────────────

export async function requestNotifPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'denied';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export function getNotifPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function useNotificationEngine(userId: string | null) {
  const { upsertNotif } = useNotifStore();

  useEffect(() => {
    if (!userId) return;
    runDailyCheck(userId, upsertNotif);
    runGeoNoticeCheck(userId, upsertNotif);
  }, [userId]);
}

// ─── 일일 방역 기록 누락 체크 ────────────────────────────────────────────────

async function runDailyCheck(
  userId: string,
  upsertNotif: (n: AppNotif) => void,
) {
  // 오늘은 한국 시간 기준 (UTC로 자르면 0~9시에 어제 기록을 본다)
  const today = kstDateString();
  const range = kstDayRangeUtc(today);

  const { data: records, error } = await supabase
    .from('records')
    .select('type')
    .eq('user_id', userId)
    .gte('created_at', range.start)
    .lt('created_at', range.end);
  // 조회 실패를 "기록 없음"으로 보고 잘못된 알림을 띄우지 않는다
  if (error) return;

  const types = new Set((records ?? []).map((r: any) => r.type));

  if (!types.has('소독')) {
    upsertNotif({
      id: `engine-disinfect-${today}`,
      level: 2, type: 'nudge', isRead: false,
      title: '📋 오늘 소독기록 미작성',
      // 감액 사유는 기록 누락이 아니라 소독 미실시(별표 2 제2호파목). send-push와 같은 문구(2026-11-30)
      body: '오늘 소독 기록이 없어요. 소독을 하지 않으면 보상금이 감액될 수 있어요. 소독했다면 기록으로 남겨 두세요.',
      route: '/(tabs)/records',
      createdAt: new Date().toISOString(),
    });
  }

  if (!types.has('차량') && !types.has('차량없음')) {
    upsertNotif({
      id: `engine-vehicle-${today}`,
      level: 1, type: 'nudge', isRead: false,
      title: '🚛 오늘 차량 출입 기록 없음',
      body: '사료차·분뇨차 등 출입 차량 기록을 남겨 주세요.',
      route: '/(tabs)/records',
      createdAt: new Date().toISOString(),
    });
  }
}

// ─── 지역 방역 경보 뉴스 매칭 ───────────────────────────────────────────────

async function runGeoNoticeCheck(
  userId: string,
  upsertNotif: (n: AppNotif) => void,
) {
  // 유저 축사 주소에서 지역 키워드 수집
  const { data: barns } = await supabase
    .from('barns')
    .select('address')
    .eq('user_id', userId);

  if (!barns?.length) return;

  const keywords = new Set<string>();
  for (const barn of barns) {
    extractRegionKeywords(barn.address ?? '').forEach(k => keywords.add(k));
  }
  if (keywords.size === 0) return;

  // 최근 7일 공지 조회
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: notices } = await supabase
    .from('notices')
    .select('*')
    .gte('created_at', since)
    .order('created_at', { ascending: false });

  for (const notice of notices ?? []) {
    const content = `${notice.title} ${notice.body}`;
    const matched = [...keywords].some(k => content.includes(k));
    if (!matched) continue;

    const notifId = `geo-notice-${notice.id}`;
    upsertNotif({
      id: notifId,
      level: 3,
      type: 'alert',
      title: '🚨 내 농장 인근 방역 경보',
      body: notice.title,
      route: '/notices',
      isRead: false,
      createdAt: notice.created_at,
    });

    // 브라우저 레벨 강한 알림 (앱이 백그라운드여도 표시)
    sendBrowserNotif('🚨 내 농장 인근 방역 경보', notice.title);
  }
}
