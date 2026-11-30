import { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Animated, Modal } from 'react-native';
import { useScaledStyles } from '../lib/font-size';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { createRecord, stampTxHash, fetchRecords, hasCctvCameras, fetchBarns } from '../lib/db';
import { supabase } from '../lib/supabase';
import { useNotifStore } from '../lib/notification-store';
// 항목 정의·완료 판정·축종 필터는 consultant-rag와 공유 (단일 소스)
import {
  CHECK_TASKS, CATEGORY_LABELS, computeAutoCheckedIds, isTaskVisible, penaltyMinPct, resolveFarmKinds,
  MANUAL_CHECK_IDS, RESULT_REQUIRED_IDS, savedManualResults, type ManualResult,
  type CheckTaskDef, type CheckCategory, type Freq,
} from '../../supabase/functions/_shared/checklist';

const HAS_WORKERS_KEY  = 'farm_has_foreign_workers';
const VEHICLE_NONE_KEY = 'vehicle_none_date';

// ─── 타입 ────────────────────────────────────────────────────────────────────

interface CheckTask extends CheckTaskDef {
  done: boolean;   // 화면에서만 쓰는 수동 체크 상태(f1)
}

// ─── 메타 ────────────────────────────────────────────────────────────────────

const CATEGORY_ICONS: Record<CheckCategory, string> = {
  disinfection: '🧴', vehicle: '🚛', facility: '🏗️', record: '📋',
  pest: '🦟', health: '🐄', worker: '👷', education: '📚',
};
const CATEGORY_META = Object.fromEntries(
  (Object.keys(CATEGORY_ICONS) as CheckCategory[]).map(c => [c, { icon: CATEGORY_ICONS[c], label: CATEGORY_LABELS[c] }]),
) as Record<CheckCategory, { icon: string; label: string }>;

const FREQ_META: Record<Freq, { label: string; sub: string; color: string }> = {
  daily:   { label: '일간', sub: '매일 확인',  color: Semantic.colorBrand },
  weekly:  { label: '주간', sub: '매주 확인',  color: Semantic.colorGov   },
  monthly: { label: '월간', sub: '매월 확인',  color: Semantic.colorAccent },
};

// ─── 항목 정의 (supabase/functions/_shared/checklist.ts) ───────────────────────

const INITIAL_TASKS: CheckTask[] = CHECK_TASKS.map(t => ({ ...t, done: false }));

// ─── 축종 필터 ────────────────────────────────────────────────────────────────

// 축사(barns.kind)의 축종을 우선 사용하고, 축사가 없으면 농장 설정(profiles.farm_types)을 쓴다.
// 둘 다 없으면 null → 전체 항목 표시
async function loadFarmKinds(userId: string): Promise<Set<string> | null> {
  const barns = await fetchBarns(userId);
  if (barns.some(b => !!b.kind)) return resolveFarmKinds(barns.map(b => b.kind), null);
  const { data } = await supabase.from('profiles').select('farm_types').eq('id', userId).single();
  return resolveFarmKinds([], data?.farm_types);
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
  const s = useScaledStyles(baseS);   // 설정의 글자 크기 배율 적용(QA H)
  const router = useRouter();
  const { userId } = useAuth();
  const upsertNotif = useNotifStore(s => s.upsertNotif);
  const [tasks, setTasks] = useState<CheckTask[]>(INITIAL_TASKS);
  const [activeFreq, setActiveFreq] = useState<Freq>('daily');
  const [saving, setSaving] = useState(false);
  const [savedFreq, setSavedFreq] = useState<Freq | null>(null);
  // 저장 실패를 화면에 보여 준다 (Codex 검수 #10: 예전에는 실패해도 아무 표시가 없었다)
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasWorkers, setHasWorkers] = useState<boolean | null>(null);
  const [vehicleNone, setVehicleNone] = useState(false);
  const [autoCheckedIds, setAutoCheckedIds] = useState<string[]>([]);
  // 직접 체크하는 항목의 정상/이상 결과. 결과를 골라야 완료다(2026-11-30: 결과 없이 체크·저장되던 문제)
  const [results, setResults] = useState<Record<string, ManualResult>>({});
  const [pickingId, setPickingId] = useState<string | null>(null);     // 결과를 고르는 중인 항목
  const [confirmIncomplete, setConfirmIncomplete] = useState<number | null>(null);   // "미완료 N개" 확인 창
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
        // 기기 시간대 기준 오늘/이번 주(월요일~)/이번 달
        const ids = computeAutoCheckedIds(records, now, -now.getTimezoneOffset());
        setAutoCheckedIds([...ids]);
        // 직접 체크하고 저장한 항목을 결과(정상/이상)와 함께 되살린다. 결과 없이 저장된 예전 기록은 미완료로 본다
        const saved = savedManualResults(records, now, -now.getTimezoneOffset());
        setResults(Object.fromEntries(saved));
        setTasks(prev => prev.map(t => MANUAL_CHECK_IDS.includes(t.id) ? { ...t, done: saved.has(t.id) } : t));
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
        .catch(() => {
          setVehicleNone(false);
          AsyncStorage.setItem(VEHICLE_NONE_KEY, '');
          setSaveError('"차량 출입 없음" 기록을 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.');
        });
    }
  };

  // 탭 전환 시 저장 완료 상태 리셋
  const switchFreq = (f: Freq) => { setActiveFreq(f); setSavedFreq(null); };

  const toggle = (id: string) => {
    if (!MANUAL_CHECK_IDS.includes(id)) return; // f1(CCTV 정상 작동 확인)만 수동 체크 허용
    if (autoCheckedIds.includes(id)) return;
    const task = tasks.find(t => t.id === id);
    if (task?.done) {
      // 다시 누르면 체크와 결과를 함께 푼다
      setTasks(prev => prev.map(t => t.id === id ? { ...t, done: false } : t));
      setResults(prev => { const next = { ...prev }; delete next[id]; return next; });
      return;
    }
    if (RESULT_REQUIRED_IDS.includes(id)) { setPickingId(id); return; }   // 정상/이상을 골라야 완료
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: true } : t));
  };
  const pickResult = (id: string, r: ManualResult) => {
    setResults(prev => ({ ...prev, [id]: r }));
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: true } : t));
    setPickingId(null);
    setSavedFreq(null);
  };

  const isDone = (task: CheckTask) => autoCheckedIds.includes(task.id)
    || (task.done && (!RESULT_REQUIRED_IDS.includes(task.id) || !!results[task.id]));

  const isVisible = (t: CheckTask) => isTaskVisible(t, { hasWorkers, vehicleNone, farmKinds });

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

  // 미완료 항목 중 별표 2(2026.4.21) 감액 사유에 직접 해당하는 것의 비율 합(범위는 가장 낮은 값).
  // 예전에는 % 없는 필수 항목에 5%를 임의로 더했다(2026-11-29 제거)
  const riskPct = tabTasks
    .filter(t => !isDone(t))
    .reduce((acc, t) => acc + penaltyMinPct(t), 0);

  const categories = [...new Set(tabTasks.map(t => t.category))] as CheckCategory[];

  const FREQ_TITLES: Record<Freq, string> = {
    daily:   '일일 체크리스트',
    weekly:  '주간 체크리스트',
    monthly: '월간 체크리스트',
  };

  // 저장: 중간 저장은 허용하되, 미완료가 있으면 한 번 묻는다(웹에서는 Alert가 안 떠 화면 안 창으로)
  const handleSave = () => {
    if (!userId || saving) return;
    const remaining = total - done;
    if (remaining > 0) { setConfirmIncomplete(remaining); return; }
    doSave();
  };

  const doSave = async () => {
    setConfirmIncomplete(null);
    if (!userId || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const now = new Date();
      // 결과가 필요한 항목은 결과를 고른 경우에만 완료로 저장한다(isDone이 이미 결과를 요구)
      const completedIds = tabTasks.filter(t => isDone(t)).map(t => t.id);
      const savedResults = Object.fromEntries(
        Object.entries(results).filter(([id]) => completedIds.includes(id) && !autoCheckedIds.includes(id)));
      // 기록과 세부 정보를 한 번에 저장(#10). 실패하면 "저장되었습니다" 대신 아래 오류 안내
      const record = await createRecord(userId, {
        barn_id: null,
        type: '체크리스트',
        title: FREQ_TITLES[activeFreq],
        image_url: null, tx_hash: null, lat: null, lon: null,
      }, undefined, {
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
          results: savedResults,   // 직접 체크 항목의 정상/이상
        }),
      });
      stampTxHash(record).catch(() => {});
      setSavedFreq(activeFreq);
    } catch {
      setSaveError('체크리스트를 저장하지 못했어요. 연결을 확인하고 다시 저장해 주세요.');
    } finally {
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
              <Text style={s.riskText}>미완료 항목 중 보상금 감액 사유 합계 {riskPct}% 이상 (시행령 별표 2 기준)</Text>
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
                {/* 자동 체크(기록)까지 센다. 예전에는 직접 체크만 세서 체크 표시와 0/2가 어긋났다(QA E, 2026-11-30) */}
                <Text style={s.sectionCount}>{items.filter(t => isDone(t)).length}/{items.length}</Text>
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
                      activeOpacity={(MANUAL_CHECK_IDS.includes(task.id) && !auto) ? 0.75 : 1}
                      disabled={!MANUAL_CHECK_IDS.includes(task.id) || auto}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: done }}
                      accessibilityLabel={`${task.title} 체크`}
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
                      {/* 정상/이상 결과 */}
                      {done && !auto && results[task.id] && (
                        <View style={[s.resultBadge, results[task.id] === 'abnormal' && s.resultBadgeBad]}>
                          <Text style={[s.resultBadgeText, results[task.id] === 'abnormal' && s.resultBadgeTextBad]}>
                            {results[task.id] === 'normal' ? '정상' : '이상 — 설치 업체나 관리자에게 점검을 요청하세요'}
                          </Text>
                        </View>
                      )}
                      {pickingId === task.id && !done && (
                        <View style={s.resultPicker}>
                          <Text style={s.resultPickerLabel}>확인 결과를 골라 주세요</Text>
                          <View style={s.resultPickerRow}>
                            <TouchableOpacity style={[s.resultBtn, s.resultBtnOk]} onPress={() => pickResult(task.id, 'normal')} accessibilityRole="button">
                              <Text style={s.resultBtnOkText}>정상</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[s.resultBtn, s.resultBtnBad]} onPress={() => pickResult(task.id, 'abnormal')} accessibilityRole="button">
                              <Text style={s.resultBtnBadText}>이상</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={s.resultCancel} onPress={() => setPickingId(null)} accessibilityRole="button">
                              <Text style={s.resultCancelText}>취소</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}
                      {noCctv && !done && (
                        <Text style={s.cctvOffHint}>CCTV가 연동되지 않았습니다. 화면 사진으로 증빙을 남겨주세요.</Text>
                      )}
                      {task.penalty && !done && (
                        <Text style={s.penaltyText}>
                          {task.penalty} 감액 위험{task.penaltyBasis ? ` · 별표 2 ${task.penaltyBasis}` : ''}
                        </Text>
                      )}
                      {!task.penalty && task.penaltyNote && !done && (
                        <Text style={s.penaltyNoteText}>{task.penaltyNote}</Text>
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

        {/* 저장 실패 표시 */}
        {saveError && (
          <View style={s.saveErrorBanner} accessibilityRole="alert">
            <Ionicons name="alert-circle" size={18} color={Semantic.statusDanger} />
            <Text style={s.saveErrorText}>{saveError}</Text>
          </View>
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

      {/* 미완료가 있을 때 저장 확인 (중간 저장은 허용) */}
      <Modal visible={confirmIncomplete !== null} transparent animationType="fade" onRequestClose={() => setConfirmIncomplete(null)}>
        <View style={s.confirmBackdrop}>
          <View style={s.confirmCard} accessibilityRole="alert">
            <Text style={s.confirmText}>미완료 {confirmIncomplete}개가 남아 있어요. 그래도 저장할까요?</Text>
            <View style={s.confirmRow}>
              <TouchableOpacity style={[s.confirmBtn, s.confirmBtnGhost]} onPress={() => setConfirmIncomplete(null)} accessibilityRole="button">
                <Text style={s.confirmBtnGhostText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.confirmBtn, s.confirmBtnPrimary]} onPress={doSave} accessibilityRole="button">
                <Text style={s.confirmBtnPrimaryText}>그래도 저장</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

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

const baseS = StyleSheet.create({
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
  penaltyNoteText: { fontSize: 12, color: Semantic.fgSubtle },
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
  resultBadge: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: Semantic.colorBrandSoft, borderRadius: Radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  resultBadgeBad: { backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.md },
  resultBadgeText: { fontSize: 13, fontWeight: '700', color: Semantic.colorBrand },
  resultBadgeTextBad: { color: Semantic.statusDanger },
  resultPicker: { marginTop: 8, gap: 6 },
  resultPickerLabel: { fontSize: 13, fontWeight: '700', color: Semantic.fgDefault },
  resultPickerRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  resultBtn: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: Radius.md },
  resultBtnOk: { backgroundColor: Semantic.colorBrand },
  resultBtnOkText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  resultBtnBad: { backgroundColor: Semantic.statusDanger },
  resultBtnBadText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  resultCancel: { paddingHorizontal: 8, paddingVertical: 8 },
  resultCancelText: { color: Semantic.fgSubtle, fontWeight: '600', fontSize: 14 },
  confirmBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: Spacing.s5 },
  confirmCard: { width: '100%', maxWidth: 360, backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s5, gap: Spacing.s4 },
  confirmText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault, lineHeight: 26 },
  confirmRow: { flexDirection: 'row', gap: Spacing.s2 },
  confirmBtn: { flex: 1, paddingVertical: 12, borderRadius: Radius.md, alignItems: 'center' },
  confirmBtnGhost: { backgroundColor: Semantic.bgSubtle },
  confirmBtnGhostText: { fontSize: 16, fontWeight: '700', color: Semantic.fgDefault },
  confirmBtnPrimary: { backgroundColor: Semantic.colorBrand },
  confirmBtnPrimaryText: { fontSize: 16, fontWeight: '800', color: '#fff' },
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
  saveErrorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#fef2f2', borderRadius: Radius.md, borderWidth: 1, borderColor: '#fecaca',
    padding: Spacing.s3,
  },
  saveErrorText: { flex: 1, fontSize: 13, fontWeight: '600', color: Semantic.statusDanger, lineHeight: 19 },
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
