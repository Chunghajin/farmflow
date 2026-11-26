import { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Animated } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { createRecord, saveRecordFormData, stampTxHash, fetchRecords, hasCctvCameras, fetchBarns } from '../lib/db';
import { supabase } from '../lib/supabase';
import { useNotifStore } from '../lib/notification-store';

const HAS_WORKERS_KEY  = 'farm_has_foreign_workers';
const VEHICLE_NONE_KEY = 'vehicle_none_date';

const AUTO_CHECK_MAP: Record<string, string[]> = {
  '소독':   ['d1', 'd2', 'd3', 'd4', 'r2'],
  '차량':   ['v1', 'v2'],          // v3는 방문자 기록으로 분리
  '방문자': ['v3'],
  '건강':   ['h1', 'h2', 'r1'],
  '근로자': ['w1', 'w2'],
  '교육':   ['e1', 'e2', 'e3', 'w3'],
  '점검':   ['f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3'],
};

// ─── 타입 ────────────────────────────────────────────────────────────────────

type Freq = 'daily' | 'weekly' | 'monthly';
// barns.kind / profiles.farm_types에 저장되는 값 그대로 (add-barn.tsx, edit-barn.tsx, farm-setup.tsx와 동일)
type Species = '소' | '돼지' | '닭' | '오리' | '염소·양' | '기타';
type CheckCategory = 'disinfection' | 'vehicle' | 'facility' | 'record' | 'pest' | 'health' | 'worker' | 'education';

interface CheckTask {
  id: string;
  freq: Freq;
  category: CheckCategory;
  title: string;
  desc: string;
  mandatory: boolean;
  penalty?: string;
  done: boolean;
  link?: string;
  species?: Species[];   // 해당 축종 전용 항목. 없으면 모든 축종 공통
}

// ─── 메타 ────────────────────────────────────────────────────────────────────

const CATEGORY_META: Record<CheckCategory, { icon: string; label: string }> = {
  disinfection: { icon: '🧴', label: '소독' },
  vehicle:      { icon: '🚛', label: '차량 출입' },
  facility:     { icon: '🏗️', label: '시설 점검' },
  record:       { icon: '📋', label: '기록 작성' },
  pest:         { icon: '🦟', label: 'LSD 방제' },
  health:       { icon: '🐄', label: '가축 건강' },
  worker:       { icon: '👷', label: '근로자 관리' },
  education:    { icon: '📚', label: '교육' },
};

const FREQ_META: Record<Freq, { label: string; sub: string; color: string }> = {
  daily:   { label: '일간', sub: '매일 확인',  color: Semantic.colorBrand },
  weekly:  { label: '주간', sub: '매주 확인',  color: Semantic.colorGov   },
  monthly: { label: '월간', sub: '매월 확인',  color: Semantic.colorAccent },
};

// ─── 항목 정의 ────────────────────────────────────────────────────────────────

const INITIAL_TASKS: CheckTask[] = [
  // ── 일간 ──────────────────────────────────────────────────────────────────
  { id: 'h1', freq: 'daily', category: 'health',       title: '가축 건강 일일 점검',        desc: '폐사·이상 행동·발열·기침·설사 여부 확인',           mandatory: true,  penalty: '-10%', done: false, link: '/health-check' },
  { id: 'h2', freq: 'daily', category: 'health',       title: '폐사 개체 기록 및 신고',      desc: '폐사 발생 시 개체 수·처리 방법·시각 기록',          mandatory: true,                  done: false, link: '/health-check' },
  { id: 'd1', freq: 'daily', category: 'disinfection', title: '소독조 소독액 농도 확인',      desc: '적정 희석 배수 (제조사 권고 기준)',                 mandatory: true,  penalty: '-20%', done: false, link: '/camera' },
  { id: 'd2', freq: 'daily', category: 'disinfection', title: '출입구 소독시설 가동 기록',    desc: '가동 시작·종료 시각 및 소독액 교체 기록',           mandatory: true,                  done: false, link: '/camera' },
  { id: 'd3', freq: 'daily', category: 'disinfection', title: '전실(前室) 소독 현황 점검',    desc: '전실 내 보호복·장화 비치 및 상태 확인',             mandatory: true,  penalty: '-20%', done: false, link: '/camera' },
  { id: 'd4', freq: 'daily', category: 'disinfection', title: '축사 내부 분무 소독',          desc: '매일 1회 이상 내부 소독 실시',                     mandatory: false,                 done: false, link: '/camera' },
  { id: 'v1', freq: 'daily', category: 'vehicle',      title: '사료 차량 출입 기록',          desc: '차량번호, 기사명, 방문 목적, 출입 시각',           mandatory: true,  penalty: '-10%', done: false, link: '/camera' },
  { id: 'v2', freq: 'daily', category: 'vehicle',      title: '차량 하부 소독 실시',          desc: '소독조 통과 또는 직접 분무 후 진입',               mandatory: true,                  done: false, link: '/camera' },
  { id: 'v3', freq: 'daily', category: 'vehicle',      title: '수의사·외부 방문자 기록',      desc: '방문자 성명, 연락처, 방문 목적, 방역복 착용 여부', mandatory: false,                 done: false, link: '/camera' },
  { id: 'f1', freq: 'daily', category: 'facility',     title: 'CCTV 정상 작동 확인',          desc: '출입구·소독시설 촬영 구역 영상 점검',               mandatory: true,                  done: false, link: '/(tabs)/cctv' },
  { id: 'f5', freq: 'daily', category: 'facility',     title: '분뇨 적치 상태 확인',          desc: '분뇨 넘침, 유출 등 위생 상태 점검',               mandatory: false,                 done: false, link: '/camera' },
  { id: 'f6', freq: 'daily', category: 'facility',     title: '사료 유출·야생동물 흔적 확인',  desc: '사료 보관 상태 및 설치류·야생동물 침입 흔적',       mandatory: false,                 done: false, link: '/camera' },
  { id: 'r1', freq: 'daily', category: 'record',       title: '일일 예찰 기록 작성',          desc: '가축 행동 이상, 사료 섭취량, 폐사 여부 등',         mandatory: true,  penalty: '-10%', done: false, link: '/health-check' },
  { id: 'r2', freq: 'daily', category: 'record',       title: '소독 일지 작성',               desc: '소독 약품명, 희석 농도, 실시 시각 기록',           mandatory: true,                  done: false, link: '/camera' },
  { id: 'w1', freq: 'daily', category: 'worker',       title: '외국인 근로자 입장 확인',       desc: '신규 입장 여부 및 교육 이수 상태 확인',             mandatory: false,                 done: false, link: '/workers' },
  { id: 'w2', freq: 'daily', category: 'worker',       title: '방역수칙 준수 여부 확인',       desc: '방역복 착용, 소독 절차 이행 여부',                 mandatory: false,                 done: false, link: '/workers' },

  // ── 주간 ──────────────────────────────────────────────────────────────────
  { id: 'f2', freq: 'weekly', category: 'facility', title: '울타리·방조망 파손 여부 확인',   desc: '외부 야생동물 침입 차단 시설 점검',       mandatory: false,                 done: false, link: '/camera' },
  { id: 'f3', freq: 'weekly', category: 'facility', title: '오폐수 처리시설 점검',           desc: '누수, 악취, 처리 용량 이상 여부 확인',   mandatory: false,                 done: false, link: '/camera' },
  { id: 'f4', freq: 'weekly', category: 'facility', title: '신발소독조·대인소독시설 점검',   desc: '소독액 교체 및 시설 정상 작동 여부',     mandatory: true,  penalty: '-10%', done: false, link: '/camera' },
  { id: 'f7', freq: 'weekly', category: 'facility', title: '차량소독시설 상태 점검',         desc: '소독 분무 노즐·압력·소독액 교체 확인',   mandatory: true,                  done: false, link: '/camera' },
  { id: 'p1', freq: 'weekly', category: 'pest',     title: '모기·파리 방충망 점검',          desc: '축사 창문·통기구 방충망 파손 여부 확인', mandatory: true,  penalty: '-20%', done: false, link: '/camera', species: ['소'] },
  { id: 'p2', freq: 'weekly', category: 'pest',     title: '살충제 살포 (금요일 권장)',        desc: '축사 내·외부 흡혈 곤충 구제약 분무',     mandatory: false,                 done: false, link: '/camera', species: ['소'] },
  { id: 'p3', freq: 'weekly', category: 'facility', title: '쥐약·포획 장치 점검',            desc: '설치류 먹이통 상태 및 포획 여부 확인',   mandatory: false,                 done: false, link: '/camera' },
  { id: 'w3', freq: 'weekly', category: 'worker',   title: '외국인 근로자 방역교육 실시',      desc: '주간 방역수칙 재교육 및 이해도 점검',     mandatory: false,                 done: false, link: '/education' },

  // ── 월간 ──────────────────────────────────────────────────────────────────
  { id: 'e1', freq: 'monthly', category: 'education', title: '방역교육 실시',          desc: '월 1회 이상 방역 관련 교육 기록 필수',       mandatory: false, done: false, link: '/education' },
  { id: 'e2', freq: 'monthly', category: 'education', title: '안전교육 실시',          desc: '농작업 안전사고 예방 교육 기록',             mandatory: false, done: false, link: '/education' },
  { id: 'e3', freq: 'monthly', category: 'education', title: '교육 증빙 자료 정리',    desc: '교육일지, 출석부, 사진, 전자서명 보관',       mandatory: false, done: false, link: '/education' },
  { id: 'm1', freq: 'monthly', category: 'facility',  title: '방역 자체점검',          desc: '시설 적정성·기록 적정성·법령 준수 여부 종합', mandatory: false, done: false, link: '/camera' },
  { id: 'm2', freq: 'monthly', category: 'facility',  title: '전실·소독시설 유지보수',  desc: '노후 부품 교체, 누수 보수, 소독조 청소',     mandatory: false, done: false, link: '/camera' },
  { id: 'm3', freq: 'monthly', category: 'facility',  title: 'CCTV·급수시설 점검',    desc: 'CCTV 녹화 상태, 저장 용량, 급수 이상 여부', mandatory: false, done: false, link: '/camera' },
];

// ─── 축종 필터 ────────────────────────────────────────────────────────────────

// 축사(barns.kind)의 축종을 우선 사용하고, 축사가 없으면 농장 설정(profiles.farm_types)을 쓴다.
// 둘 다 없으면 null → 전체 항목 표시
async function loadFarmKinds(userId: string): Promise<Set<string> | null> {
  const barns = await fetchBarns(userId);
  const fromBarns = barns.map(b => b.kind).filter((k): k is string => !!k);
  if (fromBarns.length > 0) return new Set(fromBarns);

  const { data } = await supabase.from('profiles').select('farm_types').eq('id', userId).single();
  const fromProfile: string[] = Array.isArray(data?.farm_types) ? data.farm_types : [];
  return fromProfile.length > 0 ? new Set(fromProfile) : null;
}

function matchesSpecies(task: CheckTask, farmKinds: Set<string> | null): boolean {
  if (!task.species || farmKinds === null) return true;
  return task.species.some(k => farmKinds.has(k));
}

// ─── 날짜 레이블 ──────────────────────────────────────────────────────────────

function getFreqLabel(freq: Freq): string {
  const now = new Date();
  if (freq === 'daily') {
    return `${now.getMonth() + 1}월 ${now.getDate()}일`;
  }
  if (freq === 'weekly') {
    const day = now.getDay();
    const mon = new Date(now); mon.setDate(now.getDate() - (day === 0 ? 6 : day - 1));
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    return `${mon.getMonth() + 1}/${mon.getDate()} ~ ${sun.getMonth() + 1}/${sun.getDate()}`;
  }
  return `${now.getFullYear()}년 ${now.getMonth() + 1}월`;
}

// ─── 화면 ────────────────────────────────────────────────────────────────────

export default function ChecklistScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const upsertNotif = useNotifStore(s => s.upsertNotif);
  const [tasks, setTasks] = useState<CheckTask[]>(INITIAL_TASKS);
  const [activeFreq, setActiveFreq] = useState<Freq>('daily');
  const [saving, setSaving] = useState(false);
  const [savedFreq, setSavedFreq] = useState<Freq | null>(null);
  const [hasWorkers, setHasWorkers] = useState<boolean | null>(null);
  const [vehicleNone, setVehicleNone] = useState(false);
  const [autoCheckedIds, setAutoCheckedIds] = useState<string[]>([]);
  const [hasCctv, setHasCctv] = useState<boolean | null>(null);
  // 사용자 농장의 축종 집합. null이면 아직 모르거나 정보가 없음 → 전체 항목 표시
  const [farmKinds, setFarmKinds] = useState<Set<string> | null>(null);
  const [activeMilestone, setActiveMilestone] = useState<number | null>(null);
  const shownMilestones = useRef<Record<Freq, Set<number>>>({
    daily: new Set(), weekly: new Set(), monthly: new Set(),
  });
  const milestoneAnim = useRef(new Animated.Value(0)).current;

  useFocusEffect(useCallback(() => {
    AsyncStorage.getItem(HAS_WORKERS_KEY).then(v => {
      setHasWorkers(v === null ? null : v === 'true');
    });
    AsyncStorage.getItem(VEHICLE_NONE_KEY).then(v => {
      setVehicleNone(v === new Date().toDateString());
    });
    if (userId) {
      hasCctvCameras(userId).then(has => setHasCctv(has)).catch(() => {});
      loadFarmKinds(userId).then(setFarmKinds).catch(() => setFarmKinds(null));
      fetchRecords(userId).then(records => {
        const now = new Date();

        // 이번 주 월요일 00:00
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - (now.getDay() === 0 ? 6 : now.getDay() - 1));
        weekStart.setHours(0, 0, 0, 0);

        // 이번 달 1일 00:00
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

        const todayStr = now.toDateString();
        const taskFreqMap: Record<string, Freq> = {};
        INITIAL_TASKS.forEach(t => { taskFreqMap[t.id] = t.freq; });

        const ids = new Set<string>();
        records.forEach(r => {
          const d = new Date(r.created_at);
          const itemId = (r.form_data as any)?.checklist_item as string | undefined;

          if (itemId) {
            // 특정 항목을 위한 기록 → 해당 항목만 체크
            const freq = taskFreqMap[itemId];
            if (freq === 'daily' && d.toDateString() === todayStr) ids.add(itemId);
            else if (freq === 'weekly' && d >= weekStart) ids.add(itemId);
            else if (freq === 'monthly' && d >= monthStart) ids.add(itemId);
          } else {
            // 일반 기록 → 타입 기반, 주기별 time window 적용
            const itemIds = AUTO_CHECK_MAP[r.type] ?? [];
            itemIds.forEach(id => {
              const freq = taskFreqMap[id];
              if (freq === 'daily' && d.toDateString() === todayStr) ids.add(id);
              else if (freq === 'weekly' && d >= weekStart) ids.add(id);
              else if (freq === 'monthly' && d >= monthStart) ids.add(id);
            });
          }
        });

        setAutoCheckedIds([...ids]);
      }).catch(() => {});
    }
  }, [userId]));

  const toggleVehicleNone = async (val: boolean) => {
    setVehicleNone(val);
    await AsyncStorage.setItem(VEHICLE_NONE_KEY, val ? new Date().toDateString() : '');
    if (val && userId) {
      createRecord(userId, {
        barn_id: null,
        type: '차량없음',
        title: '오늘 차량 출입 없음',
        image_url: null, tx_hash: null, lat: null, lon: null,
      }).then(record => stampTxHash(record).catch(() => {}))
        .catch(() => {});
    }
  };

  // 탭 전환 시 저장 완료 상태 리셋
  const switchFreq = (f: Freq) => { setActiveFreq(f); setSavedFreq(null); };

  const toggle = (id: string) => {
    if (id !== 'f1') return; // f1(CCTV 육안 확인)만 수동 체크 허용
    if (autoCheckedIds.includes(id)) return;
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: !t.done } : t));
  };

  const isDone = (task: CheckTask) => task.done || autoCheckedIds.includes(task.id);

  const isVisible = (t: CheckTask) =>
    (t.category !== 'worker' || hasWorkers === true) &&
    (t.category !== 'vehicle' || !vehicleNone) &&
    matchesSpecies(t, farmKinds);

  const tabTasks   = tasks.filter(t => t.freq === activeFreq && isVisible(t));
  const done       = tabTasks.filter(t => isDone(t)).length;
  const total      = tabTasks.length;
  const mandTotal  = tabTasks.filter(t => t.mandatory).length;
  const mandDone   = tabTasks.filter(t => t.mandatory && isDone(t)).length;
  const pct        = total > 0 ? Math.round((done / total) * 100) : 0;

  // 마일스톤 달성 감지
  useEffect(() => {
    if (total === 0) return;
    for (const threshold of [100, 80, 50]) {
      if (pct >= threshold && !shownMilestones.current[activeFreq].has(threshold)) {
        shownMilestones.current[activeFreq].add(threshold);
        setActiveMilestone(threshold);

        const freqLabel = FREQ_META[activeFreq].label;
        const emoji = threshold === 100 ? '🎉' : threshold === 80 ? '💪' : '👏';
        const title = threshold === 100
          ? `${emoji} ${freqLabel} 체크리스트 완벽 달성!`
          : `${emoji} ${freqLabel} 체크리스트 ${threshold}% 달성!`;
        const body = threshold === 100
          ? '모든 방역 항목을 완료했어요. 오늘도 수고하셨습니다 🐄'
          : threshold === 80
          ? '거의 다 왔어요! 조금만 더 화이팅!'
          : '절반을 넘었어요! 꾸준히 잘 하고 있어요.';

        upsertNotif({
          id: `checklist-${activeFreq}-${threshold}-${new Date().toDateString()}`,
          level: 1,
          type: 'achievement',
          title,
          body,
          route: '/checklist',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
        break;
      }
    }
  }, [pct, activeFreq, total]);

  // 마일스톤 슬라이드업 애니메이션
  useEffect(() => {
    if (activeMilestone !== null) {
      milestoneAnim.setValue(0);
      Animated.sequence([
        Animated.spring(milestoneAnim, { toValue: 1, useNativeDriver: true, tension: 80, friction: 8 }),
        Animated.delay(2800),
        Animated.timing(milestoneAnim, { toValue: 0, duration: 280, useNativeDriver: true }),
      ]).start(() => setActiveMilestone(null));
    }
  }, [activeMilestone]);

  const riskPct = tabTasks
    .filter(t => t.mandatory && !isDone(t))
    .reduce((acc, t) => { const m = t.penalty?.match(/-(\d+)%/); return acc + (m ? Number(m[1]) : 5); }, 0);

  const categories = [...new Set(tabTasks.map(t => t.category))] as CheckCategory[];

  const FREQ_TITLES: Record<Freq, string> = {
    daily:   '일일 체크리스트',
    weekly:  '주간 체크리스트',
    monthly: '월간 체크리스트',
  };

  const handleSave = async () => {
    if (!userId || saving) return;
    setSaving(true);
    try {
      const now = new Date();
      const completedIds = tabTasks.filter(t => isDone(t)).map(t => t.id);
      const record = await createRecord(userId, {
        barn_id: null,
        type: '체크리스트',
        title: FREQ_TITLES[activeFreq],
        image_url: null, tx_hash: null, lat: null, lon: null,
      });
      await saveRecordFormData(record.id, {
        recDate: now.toLocaleDateString('ko-KR'),
        recTime: now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
        notes: JSON.stringify({
          freq: activeFreq,
          period: getFreqLabel(activeFreq),
          total,
          done,
          mandatoryTotal: mandTotal,
          mandatoryDone: mandDone,
          completedIds,
        }),
      });
      stampTxHash(record).catch(() => {});
      setSavedFreq(activeFreq);
    } catch { /* 저장 실패 시 무시 */ } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {/* 헤더 */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>방역 체크리스트</Text>
        <View style={{ width: 44 }} />
      </View>

      {/* 탭 바 */}
      <View style={s.tabBar}>
        {(['daily', 'weekly', 'monthly'] as Freq[]).map(f => {
          const meta   = FREQ_META[f];
          const fTasks = tasks.filter(t => t.freq === f && isVisible(t));
          const fDone  = fTasks.filter(t => t.done || autoCheckedIds.includes(t.id)).length;
          const active = activeFreq === f;
          return (
            <TouchableOpacity
              key={f}
              style={[s.tab, active && { borderBottomColor: meta.color, borderBottomWidth: 2.5 }]}
              onPress={() => switchFreq(f)}
              activeOpacity={0.75}
            >
              <Text style={[s.tabLabel, active && { color: meta.color }]}>{meta.label}</Text>
              <Text style={[s.tabBadge, active && { backgroundColor: meta.color }]}>
                {fDone}/{fTasks.length}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* 기간 + 진행 카드 */}
        <View style={[s.progressCard, Shadow.sm]}>
          <View style={s.periodRow}>
            <Ionicons
              name={activeFreq === 'daily' ? 'today' : activeFreq === 'weekly' ? 'calendar' : 'calendar-number'}
              size={16}
              color={FREQ_META[activeFreq].color}
            />
            <Text style={[s.periodLabel, { color: FREQ_META[activeFreq].color }]}>
              {getFreqLabel(activeFreq)}
            </Text>
          </View>
          <View style={s.progressRow}>
            <View>
              <Text style={s.progressLabel}>완료율</Text>
              <Text style={[s.progressNum, { color: FREQ_META[activeFreq].color }]}>{pct}%</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.progressLabel}>필수 항목</Text>
              <Text style={s.progressSub}>
                <Text style={s.progressSubBold}>{mandDone}</Text>{' / '}{mandTotal}개
              </Text>
            </View>
          </View>
          <View style={s.bar}>
            <View style={[s.barFill, { width: `${pct}%` as any, backgroundColor: FREQ_META[activeFreq].color }]} />
          </View>
          {riskPct > 0 && (
            <View style={s.riskRow}>
              <Ionicons name="warning" size={16} color={Semantic.statusCaution} />
              <Text style={s.riskText}>미완료 시 보상금 최대 {riskPct}% 감액 위험</Text>
            </View>
          )}
        </View>

        {/* 카테고리별 항목 */}
        {categories.map(cat => {
          const items = tabTasks.filter(t => t.category === cat);
          const meta  = CATEGORY_META[cat];
          return (
            <View key={cat} style={s.section}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionIcon}>{meta.icon}</Text>
                <Text style={s.sectionLabel}>{meta.label}</Text>
                <Text style={s.sectionCount}>{items.filter(t => t.done).length}/{items.length}</Text>
              </View>
              {items.map(task => {
                const auto = autoCheckedIds.includes(task.id);
                const done = isDone(task);
                const noCctv = task.id === 'f1' && hasCctv === false;
                const effectiveLink = noCctv ? '/camera' : task.link;
                const linkLabel = effectiveLink === '/camera' ? '사진으로 기록'
                  : effectiveLink === '/(tabs)/cctv' ? 'CCTV 확인'
                  : '기록하러 가기';
                return (
                  <View key={task.id} style={[s.taskRow, Shadow.sm, done && s.taskRowDone]}>
                    <TouchableOpacity
                      onPress={() => toggle(task.id)}
                      activeOpacity={(task.id === 'f1' && !auto) ? 0.75 : 1}
                      disabled={task.id !== 'f1' || auto}
                    >
                      <View style={[s.check, done && (auto ? s.checkAuto : s.checkDone)]}>
                        {done && <Ionicons name="checkmark" size={18} color="#fff" />}
                      </View>
                    </TouchableOpacity>
                    <View style={s.taskContent}>
                      <View style={s.taskTitleRow}>
                        <Text style={[s.taskTitle, done && s.taskTitleDone]}>{task.title}</Text>
                        {auto && (
                          <View style={s.autoBadge}>
                            <Text style={s.autoText}>자동</Text>
                          </View>
                        )}
                        {noCctv && !done && (
                          <View style={s.cctvOffBadge}>
                            <Text style={s.cctvOffText}>CCTV 미연동</Text>
                          </View>
                        )}
                        {task.mandatory && !done && (
                          <View style={s.mandatoryBadge}>
                            <Text style={s.mandatoryText}>필수</Text>
                          </View>
                        )}
                      </View>
                      <Text style={s.taskDesc}>{task.desc}</Text>
                      {noCctv && !done && (
                        <Text style={s.cctvOffHint}>CCTV가 연동되지 않았습니다. 화면 사진으로 증빙을 남겨주세요.</Text>
                      )}
                      {task.penalty && !done && (
                        <Text style={s.penaltyText}>{task.penalty} 감액 위험</Text>
                      )}
                      {effectiveLink && !done && (
                        <TouchableOpacity
                          style={s.taskLink}
                          onPress={() => {
                            const target = effectiveLink === '/camera'
                              ? `/camera?checklist_item=${task.id}`
                              : effectiveLink;
                            router.push(target as any);
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={s.taskLinkText}>{linkLabel}</Text>
                          <Ionicons name="arrow-forward" size={12} color={Semantic.colorGov} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}

        {/* 차량 없음 토글 (일간 탭에서만) */}
        {activeFreq === 'daily' && (
          <View style={s.vehicleNoneCard}>
            <View style={{ flex: 1 }}>
              <Text style={s.vehicleNoneTitle}>
                {vehicleNone ? '🚛 오늘 차량 출입 없음 처리됨' : '🚛 오늘 차량 출입이 없었나요?'}
              </Text>
              <Text style={s.vehicleNoneSub}>
                {vehicleNone
                  ? '차량 항목이 체크리스트에서 제외됩니다. 자정에 자동 초기화됩니다.'
                  : '차량이 없었다면 아래 버튼을 눌러 항목을 제외하세요.'}
              </Text>
            </View>
            <TouchableOpacity
              style={[s.vehicleToggle, vehicleNone && s.vehicleToggleOn]}
              onPress={() => toggleVehicleNone(!vehicleNone)}
              activeOpacity={0.8}
            >
              <Text style={[s.vehicleToggleText, vehicleNone && s.vehicleToggleTextOn]}>
                {vehicleNone ? '해제' : '없음 처리'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 근로자 없음 안내 */}
        {hasWorkers === false && (
          <TouchableOpacity style={s.workerOffCard} onPress={() => router.push('/workers' as any)} activeOpacity={0.8}>
            <Ionicons name="people-outline" size={20} color={Semantic.fgMuted} />
            <View style={{ flex: 1 }}>
              <Text style={s.workerOffTitle}>👷 근로자 관리 항목 비활성화됨</Text>
              <Text style={s.workerOffSub}>외국인 근로자 없음으로 설정되어 있습니다. 변경하려면 탭하세요.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={Semantic.fgPlaceholder} />
          </TouchableOpacity>
        )}

        {/* 저장 버튼 */}
        {savedFreq === activeFreq ? (
          <View style={s.savedBanner}>
            <Ionicons name="checkmark-circle" size={20} color={Semantic.colorBrand} />
            <Text style={s.savedBannerText}>체크리스트가 기록에 저장되었습니다</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[s.saveBtn, saving && { opacity: 0.7 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="save-outline" size={20} color="#fff" />
                <Text style={s.saveBtnText}>오늘 체크리스트 저장</Text>
              </>
            )}
          </TouchableOpacity>
        )}

        <Text style={s.disclaimer}>체크리스트는 가축전염병 예방법 기준을 참고한 보조 도구입니다</Text>
      </ScrollView>

      {/* 마일스톤 토스트 */}
      {activeMilestone !== null && (
        <Animated.View
          style={[
            s.milestoneToast,
            activeMilestone === 100 && s.milestoneToast100,
            {
              transform: [{
                translateY: milestoneAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [120, 0],
                }),
              }],
              opacity: milestoneAnim,
            },
          ]}
        >
          <Text style={s.milestoneEmoji}>
            {activeMilestone === 100 ? '🎉' : activeMilestone === 80 ? '💪' : '👏'}
          </Text>
          <View style={{ flex: 1 }}>
            <Text style={s.milestoneTitle}>
              {activeMilestone === 100
                ? `${FREQ_META[activeFreq].label} 체크리스트 완벽 달성!`
                : `${activeMilestone}% 달성!`}
            </Text>
            <Text style={s.milestoneSub}>
              {activeMilestone === 100
                ? '모든 항목을 완료했어요. 오늘도 수고하셨습니다 🐄'
                : activeMilestone === 80
                ? '거의 다 왔어요! 조금만 더 화이팅!'
                : '절반을 넘었어요! 꾸준히 잘 하고 있어요.'}
            </Text>
          </View>
        </Animated.View>
      )}
    </SafeAreaView>
  );
}

// ─── 스타일 ──────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: Semantic.bgCanvas },
  scroll: { flex: 1 },
  content: { padding: Spacing.s4, paddingBottom: Spacing.s12, gap: Spacing.s4 },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn:     { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },

  // 탭
  tabBar: {
    flexDirection: 'row',
    backgroundColor: Semantic.bgSurface,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
  },
  tab: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, borderBottomWidth: 2.5, borderBottomColor: 'transparent',
  },
  tabLabel: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgMuted },
  tabBadge: {
    fontSize: 11, fontWeight: '700', color: '#fff',
    backgroundColor: Semantic.fgPlaceholder,
    paddingHorizontal: 6, paddingVertical: 2,
    borderRadius: Radius.pill, overflow: 'hidden',
  },

  // 진행 카드
  progressCard: {
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md,
    padding: Spacing.s4, gap: Spacing.s3,
  },
  periodRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  periodLabel: { fontSize: Typography.captionSize, fontWeight: '700' },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  progressLabel: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginBottom: 2 },
  progressNum:   { fontSize: 40, fontWeight: '800', lineHeight: 44 },
  progressSub:   { fontSize: Typography.bodySize, color: Semantic.fgMuted },
  progressSubBold: { fontWeight: '700', color: Semantic.fgDefault },
  bar:     { height: 10, backgroundColor: Semantic.hairline, borderRadius: Radius.pill, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: Radius.pill },
  riskRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  riskText: { fontSize: Typography.captionSize, color: Semantic.statusCaution, fontWeight: '600' },

  // 카테고리 & 항목
  section:       { gap: Spacing.s2 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s2, paddingHorizontal: 2 },
  sectionIcon:   { fontSize: 18 },
  sectionLabel:  { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault, flex: 1 },
  sectionCount:  { fontSize: Typography.captionSize, color: Semantic.fgSubtle },

  taskRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.s3,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s4,
  },
  taskRowDone: { opacity: 0.55 },
  check: {
    width: 28, height: 28, borderRadius: 14, borderWidth: 2,
    borderColor: Semantic.borderDefault,
    alignItems: 'center', justifyContent: 'center', marginTop: 2, flexShrink: 0,
  },
  checkDone: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  taskContent:  { flex: 1, gap: 3 },
  taskTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  taskTitle:    { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  taskTitleDone: { textDecorationLine: 'line-through', color: Semantic.fgSubtle },
  taskDesc:     { fontSize: Typography.captionSize, color: Semantic.fgSubtle, lineHeight: Typography.captionLine },
  penaltyText:  { fontSize: 13, color: Semantic.statusDanger, fontWeight: '600' },
  taskLink: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    alignSelf: 'flex-start', marginTop: 2,
    paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: Radius.pill, borderWidth: 1,
    borderColor: Semantic.colorGov, backgroundColor: Semantic.colorGovSoft,
  },
  taskLinkText: { fontSize: 12, fontWeight: '700', color: Semantic.colorGov },
  mandatoryBadge: {
    backgroundColor: Semantic.statusCautionBg,
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill,
  },
  mandatoryText: { fontSize: 12, fontWeight: '700', color: Semantic.statusCaution },

  // 저장
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.colorGov,
  },
  saveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: '#fff' },
  savedBanner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 52, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorBrandSoft, borderWidth: 1, borderColor: Semantic.colorBrand + '44',
  },
  savedBannerText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorBrand },

  disclaimer: { fontSize: 12, color: Semantic.fgPlaceholder, textAlign: 'center', paddingTop: Spacing.s2 },

  workerOffCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSubtle, borderRadius: Radius.md,
    padding: Spacing.s4, borderWidth: 1, borderColor: Semantic.hairline,
  },
  workerOffTitle: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgMuted },
  workerOffSub: { fontSize: Typography.captionSize, color: Semantic.fgPlaceholder, marginTop: 2 },

  // 차량 없음 토글 카드
  vehicleNoneCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSubtle, borderRadius: Radius.md,
    padding: Spacing.s4, borderWidth: 1, borderColor: Semantic.hairline,
  },
  vehicleNoneTitle: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  vehicleNoneSub: { fontSize: Typography.captionSize, color: Semantic.fgPlaceholder, marginTop: 2 },
  vehicleToggle: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: Radius.pill,
    backgroundColor: Semantic.hairline, borderWidth: 1, borderColor: Semantic.borderDefault,
  },
  vehicleToggleOn: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  vehicleToggleText: { fontSize: 13, fontWeight: '700', color: Semantic.fgMuted },
  vehicleToggleTextOn: { color: '#fff' },

  // 마일스톤 토스트
  milestoneToast: {
    position: 'absolute', bottom: 32, left: 20, right: 20,
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: '#1a1a2e',
    borderRadius: Radius.lg, padding: Spacing.s4,
    ...Shadow.lg,
  },
  milestoneToast100: {
    backgroundColor: Semantic.colorBrand,
  },
  milestoneEmoji: { fontSize: 36 },
  milestoneTitle: { fontSize: Typography.bodyLgSize, fontWeight: '800', color: '#fff', marginBottom: 2 },
  milestoneSub:   { fontSize: Typography.captionSize, color: 'rgba(255,255,255,0.75)', lineHeight: 18 },

  // CCTV 미연동 배지
  cctvOffBadge: {
    backgroundColor: Semantic.statusCautionBg, paddingHorizontal: 7, paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  cctvOffText: { fontSize: 11, fontWeight: '700', color: Semantic.statusCaution },
  cctvOffHint: { fontSize: Typography.captionSize, color: Semantic.statusCaution, marginTop: 1 },

  // 자동 완료 배지
  checkAuto: { backgroundColor: Semantic.colorGov, borderColor: Semantic.colorGov },
  autoBadge: {
    backgroundColor: Semantic.colorGovSoft, paddingHorizontal: 7, paddingVertical: 2,
    borderRadius: Radius.pill, borderWidth: 1, borderColor: Semantic.colorGov + '44',
  },
  autoText: { fontSize: 11, fontWeight: '700', color: Semantic.colorGov },
});
