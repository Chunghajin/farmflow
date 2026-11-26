import { Ionicons } from '@expo/vector-icons';

// ─── 방역 기록 ───────────────────────────────────────────────
export type RecordItem = {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: 'forest' | 'info' | 'caution' | 'danger';
  title: string;
  sub: string;
  dateLabel: string;       // 표시용 (오전 9시 14분 · 김복순)
  isoDate: string;         // 정렬·비교용
  barn: string;
  type: string;
  hasImage: boolean;
};

export const RECORDS: RecordItem[] = [
  {
    id: 'r1', icon: 'water',       accent: 'forest',
    title: '1축사 소독',      sub: '오전 9시 14분 · 김복순',
    dateLabel: '오늘 09:14', isoDate: '2026-05-15T09:14:00',
    barn: '1축사', type: '소독', hasImage: true,
  },
  {
    id: 'r2', icon: 'car',         accent: 'info',
    title: '사료 차량 출입', sub: '오전 8시 30분 · 12가3456',
    dateLabel: '오늘 08:30', isoDate: '2026-05-15T08:30:00',
    barn: '외부', type: '차량', hasImage: false,
  },
  {
    id: 'r3', icon: 'medkit',      accent: 'forest',
    title: '구제역 백신 접종', sub: '오후 2시 · 8마리',
    dateLabel: '어제 14:00', isoDate: '2026-05-14T14:00:00',
    barn: '3축사', type: '접종', hasImage: true,
  },
  {
    id: 'r4', icon: 'water',       accent: 'forest',
    title: '2축사 소독',      sub: '오후 4시 30분 · 김복순',
    dateLabel: '어제 16:30', isoDate: '2026-05-14T16:30:00',
    barn: '2축사', type: '소독', hasImage: true,
  },
  {
    id: 'r5', icon: 'alert-circle', accent: 'caution',
    title: '격리동 점검 필요', sub: '오후 5시 12분',
    dateLabel: '어제 17:12', isoDate: '2026-05-14T17:12:00',
    barn: '격리동', type: '점검', hasImage: false,
  },
];

export type RecordGroup = { day: string; items: RecordItem[] };

export const RECORD_GROUPS: RecordGroup[] = [
  { day: '오늘 · 5월 15일', items: RECORDS.filter(r => r.isoDate.startsWith('2026-05-15')) },
  { day: '어제 · 5월 14일', items: RECORDS.filter(r => r.isoDate.startsWith('2026-05-14')) },
];

// ─── 공지사항 ─────────────────────────────────────────────────
export type NoticeItem = {
  id: string;
  tag: string;
  title: string;
  body: string;
  date: string;
};

export const NOTICES: NoticeItem[] = [
  {
    id: 'n1', tag: '방역',
    title: '여름철 가축전염병 예방 강화 기간 운영',
    body: '고온다습한 여름철에는 구제역·AI 등 가축전염병 발생 위험이 높아집니다. 축사 내 소독을 주 2회 이상 실시하고, 외부인 및 차량 출입 기록을 빠짐없이 남겨 주세요.',
    date: '2026-06-10',
  },
  {
    id: 'n2', tag: '백신',
    title: '구제역 백신 하반기 일제 접종 준비 안내',
    body: '하반기 구제역 백신 일제 접종이 예정되어 있습니다. 접종 대상 농장은 사전에 두수 확인 및 보정틀 점검을 완료해 주시고, 접종 후 반드시 앱에 기록을 남겨 주세요.',
    date: '2026-06-08',
  },
  {
    id: 'n3', tag: '지원',
    title: '축산 농가 방역 소독 보조금 신청 안내',
    body: '2026년도 하반기 소독약품 및 방역 장비 구입비 보조금 신청을 받습니다. 신청은 관할 지자체 축산담당 부서를 통해 접수 가능합니다. 기록 이행률이 높은 농가에 우선 지원됩니다.',
    date: '2026-06-05',
  },
];

// ─── 알림 ─────────────────────────────────────────────────────
export type NotifItem = {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  time: string;
  read: boolean;
  target: 'camera' | 'records' | 'notices';
};

export const NOTIFICATIONS: NotifItem[] = [
  {
    id: 'a1', icon: 'warning',
    title: '오늘 방역 기록을 아직 남기지 않으셨어요',
    body: '1축사 소독 기록이 누락되어 있습니다. 지금 촬영해 주세요.',
    time: '오전 9시', read: false, target: 'camera',
  },
  {
    id: 'a2', icon: 'megaphone',
    title: 'ASF 특별방역기간 시작 안내',
    body: '오늘부터 ASF 특별방역기간이 시작됩니다. 공지사항을 확인해 주세요.',
    time: '오전 8시', read: false, target: 'notices',
  },
  {
    id: 'a3', icon: 'checkmark-circle',
    title: '어제 방역 기록 3건 완료',
    body: '어제 방역 기록 3건이 정상 저장되었습니다.',
    time: '어제', read: true, target: 'records',
  },
];
