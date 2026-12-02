import { useState, useCallback, useEffect, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Animated, Modal } from 'react-native';
import { useScaledStyles } from '../lib/font-size';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Spacing, Radius } from '../lib/theme';
import { ScreenHeader, SegmentedTabs, Card, Button, BottomCTA } from '../components/common/ui';
import DailyRing from '../components/common/DailyRing';
import { CATEGORY_EMOJI } from '../lib/record-emoji';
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

import { HAS_WORKERS_KEY, VEHICLE_NONE_KEY, loadFarmKinds } from '../lib/checklist-status';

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

// period: 상태 문장에 쓰는 기간 이름(2026-11-30 개편, 색은 초록 하나)
const FREQ_META: Record<Freq, { label: string; sub: string; period: string }> = {
  daily:   { label: '일간', sub: '매일 확인', period: '오늘' },
  weekly:  { label: '주간', sub: '매주 확인', period: '이번 주' },
  monthly: { label: '월간', sub: '매월 확인', period: '이번 달' },
};

// ─── 항목 정의 (supabase/functions/_shared/checklist.ts) ───────────────────────

const INITIAL_TASKS: CheckTask[] = CHECK_TASKS.map(t => ({ ...t, done: false }));

// 축종 필터(loadFarmKinds)와 저장 키는 홈 상태 카드와 함께 쓰려고 lib/checklist-status.ts로 옮겼다(동작 같음)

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
      <ScreenHeader title="방역 체크리스트" align="left" onBack={() => router.back()} background={Semantic.bgCanvas} />

      {/* 일간·주간·월간 세그먼트 탭 */}
      <View style={s.tabWrap}>
        <SegmentedTabs
          items={(['daily', 'weekly', 'monthly'] as Freq[]).map(f => {
            const fTasks = tasks.filter(t => t.freq === f && isVisible(t));
            const fDone  = fTasks.filter(t => t.done || autoCheckedIds.includes(t.id)).length;
            return { key: f, label: FREQ_META[f].label, badge: `${fDone}/${fTasks.length}` };
          })}
          value={activeFreq}
          onChange={switchFreq}
          onCanvas
        />
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* 상태 카드(03 "만보기"): 진행 원 + 완료 수 + 남은 개수 */}
        <Card style={s.progressCard}>
          <Text style={s.progressTitle}>{FREQ_META[activeFreq].period} 방역 · {getFreqLabel(activeFreq)}</Text>
          <View style={s.progressRow}>
            <DailyRing value={done} total={total} size={76} />
            <View style={{ flex: 1 }}>
              <Text style={s.statusTitle}>
                {total - done > 0 ? `${total - done}개가 남았어요` : '모두 마쳤어요'}
              </Text>
              <Text style={s.progressLabel}>필수 {mandDone} / {mandTotal} 완료</Text>
            </View>
          </View>
          {riskPct > 0 && (
            <View style={s.riskRow}>
              <Ionicons name="warning" size={20} color={Semantic.statusCaution} />
              <Text style={s.riskText}>미완료 항목 중 보상금 감액 사유 합계 {riskPct}% 이상 (시행령 별표 2 기준)</Text>
            </View>
          )}
        </Card>

        {/* 카테고리별 항목 */}
        {categories.map(cat => {
          const items = tabTasks.filter(t => t.category === cat);
          const meta  = CATEGORY_META[cat];
          return (
            <View key={cat} style={s.section}>
              <View style={s.sectionHeader}>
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
                const goLink = () => {
                  const target = effectiveLink === '/camera'
                    ? `/camera?checklist_item=${task.id}`
                    : effectiveLink;
                  router.push(target as any);
                };
                const manual = MANUAL_CHECK_IDS.includes(task.id) && !auto;
                return (
                  <View key={task.id} style={s.taskRow}>
                    {/* 03_health: 왼쪽 이모지 + 제목 + 오른쪽 초록 버튼 */}
                    <View style={s.taskHead}>
                      <Text style={s.taskEmoji}>{CATEGORY_EMOJI[task.category] ?? '📌'}</Text>
                      <View style={s.taskTitleBox}>
                        <Text style={s.taskTitle}>{task.title}</Text>
                        {((task.mandatory && !done) || (noCctv && !done)) && (
                          <View style={s.taskTitleRow}>
                            {task.mandatory && !done && (
                              <View style={s.mandatoryBadge}><Text style={s.mandatoryText}>필수</Text></View>
                            )}
                            {noCctv && !done && (
                              <View style={s.cctvOffBadge}><Text style={s.cctvOffText}>CCTV 미연동</Text></View>
                            )}
                          </View>
                        )}
                      </View>
                      {manual ? (
                        // 직접 체크하는 항목(f1): 정상/이상을 골라야 완료. 완료 뒤 다시 누르면 체크와 결과를 함께 푼다
                        <Button
                          label={done ? '완료' : '결과 고르기'}
                          variant={done ? 'soft' : 'primary'}
                          compact
                          block={false}
                          icon={done ? 'checkmark' : undefined}
                          onPress={() => toggle(task.id)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: done }}
                          accessibilityLabel={`${task.title} 체크`}
                        />
                      ) : done ? (
                        <View style={s.doneBox} accessibilityLabel={`${task.title} ${auto ? '기록으로 완료' : '완료'}`}>
                          <Ionicons name="checkmark-circle" size={24} color={Semantic.colorBrand} />
                          <Text style={s.doneText}>완료</Text>
                        </View>
                      ) : effectiveLink ? (
                        <Button
                          label={effectiveLink === '/(tabs)/cctv' ? '확인하기' : '기록하기'}
                          compact
                          block={false}
                          onPress={goLink}
                          accessibilityLabel={`${task.title} ${linkLabel}`}
                        />
                      ) : null}
                    </View>
                    <View style={s.taskBody}>
                      <Text style={s.taskDesc}>{task.desc}</Text>
                      {/* 정상/이상 결과 */}
                      {done && !auto && results[task.id] && (
                        <View style={[s.resultBadge, results[task.id] === 'abnormal' && s.resultBadgeBad]}>
                          <Text style={[s.resultBadgeText, results[task.id] === 'abnormal' && s.resultBadgeTextBad]}>
                            {results[task.id] === 'normal' ? '정상' : '이상 있음, 설치 업체나 관리자에게 점검을 요청하세요'}
                          </Text>
                        </View>
                      )}
                      {pickingId === task.id && !done && (
                        <View style={s.resultPicker}>
                          <Text style={s.resultPickerLabel}>확인 결과를 골라 주세요</Text>
                          <View style={s.resultPickerRow}>
                            <Button label="정상" variant="soft" block={false} style={{ flex: 1 }} onPress={() => pickResult(task.id, 'normal')} />
                            <Button label="이상" variant="danger" block={false} style={{ flex: 1 }} onPress={() => pickResult(task.id, 'abnormal')} />
                            <Button label="취소" variant="outline" block={false} onPress={() => setPickingId(null)} />
                          </View>
                        </View>
                      )}
                      {noCctv && !done && (
                        <Text style={s.cctvOffHint}>CCTV가 연동되지 않았습니다. 화면 사진으로 증빙을 남겨주세요.</Text>
                      )}
                      {manual && effectiveLink && !done && (
                        <TouchableOpacity style={s.textLink} onPress={goLink} accessibilityRole="button" accessibilityLabel={`${task.title} ${linkLabel}`}>
                          <Text style={s.textLinkText}>{linkLabel}</Text>
                          <Ionicons name="chevron-forward" size={18} color={Semantic.colorBrand} />
                        </TouchableOpacity>
                      )}
                      {task.penalty && !done && (
                        <Text style={s.penaltyText}>
                          {task.penalty} 감액 위험{task.penaltyBasis ? ` · 별표 2 ${task.penaltyBasis}` : ''}
                        </Text>
                      )}
                      {!task.penalty && task.penaltyNote && !done && (
                        <Text style={s.penaltyNoteText}>{task.penaltyNote}</Text>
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

        <Text style={s.disclaimer}>체크리스트는 가축전염병 예방법 기준을 참고한 보조 도구입니다</Text>
      </ScrollView>

      {/* 아래쪽 꽉 찬 저장 버튼(핵심 행동 하나) */}
      <BottomCTA>
        {savedFreq === activeFreq ? (
          <View style={s.savedBanner}>
            <Ionicons name="checkmark-circle" size={24} color={Semantic.colorBrand} />
            <Text style={s.savedBannerText}>체크리스트가 기록에 저장되었습니다</Text>
          </View>
        ) : (
          <Button
            label={`${FREQ_META[activeFreq].period} 체크리스트 저장`}
            icon="save-outline"
            onPress={handleSave}
            loading={saving}
          />
        )}
      </BottomCTA>

      {/* 미완료가 있을 때 저장 확인 (중간 저장은 허용) */}
      <Modal visible={confirmIncomplete !== null} transparent animationType="fade" onRequestClose={() => setConfirmIncomplete(null)}>
        <View style={s.confirmBackdrop}>
          <View style={s.confirmCard} accessibilityRole="alert">
            <Text style={s.confirmText}>미완료 {confirmIncomplete}개가 남아 있어요. 그래도 저장할까요?</Text>
            <View style={s.confirmRow}>
              <Button label="취소" variant="outline" block={false} style={{ flex: 1 }} onPress={() => setConfirmIncomplete(null)} />
              <Button label="그래도 저장" block={false} style={{ flex: 1 }} onPress={doSave} />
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
  content: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s2, paddingBottom: Spacing.s8, gap: Spacing.s4 },

  tabWrap: { paddingHorizontal: Spacing.s4, paddingBottom: Spacing.s3 },

  // 상태 카드(03 "만보기")
  progressCard: { gap: Spacing.s3 },
  progressTitle: { fontSize: Typography.h3Size, lineHeight: 28, fontWeight: '700', color: Semantic.fgDefault },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s4 },
  statusTitle: { fontSize: Typography.h2Size + 1, lineHeight: 32, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.4 },
  progressLabel: { fontSize: Typography.captionSize + 1, lineHeight: 24, color: Semantic.fgSubtle },
  riskRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  riskText: { flex: 1, fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.statusCaution, fontWeight: '600' },

  // 구역 & 항목(03 카드)
  section:       { gap: Spacing.s2 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s2, paddingHorizontal: Spacing.s1, paddingTop: Spacing.s3 },
  sectionLabel:  { fontSize: Typography.h3Size, lineHeight: 28, fontWeight: '700', color: Semantic.fgDefault, flex: 1 },
  sectionCount:  { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgSubtle },

  taskRow: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4, gap: Spacing.s2 },
  taskHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, minHeight: 52 },
  taskEmoji: { fontSize: 32, width: 40, textAlign: 'center' },
  taskTitleBox: { flex: 1, gap: 4 },
  taskTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  taskTitle:    { fontSize: Typography.bodySize + 1, lineHeight: 27, fontWeight: '600', color: Semantic.fgDefault, letterSpacing: -0.3 },
  doneBox: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: 4 },
  doneText:     { fontSize: Typography.captionSize + 1, fontWeight: '700', color: Semantic.colorBrand },
  taskBody:     { paddingLeft: 52, gap: 4 },
  taskDesc:     { fontSize: Typography.captionSize, color: Semantic.fgSubtle, lineHeight: 24 },
  penaltyText:  { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.statusDanger, fontWeight: '600' },
  penaltyNoteText: { fontSize: 14, lineHeight: 20, color: Semantic.fgSubtle },
  mandatoryBadge: {
    backgroundColor: Semantic.statusCautionBg,
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6,
  },
  mandatoryText: { fontSize: 14, fontWeight: '700', color: Semantic.statusCaution },
  textLink: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, alignSelf: 'flex-start' },
  textLinkText: { fontSize: Typography.captionSize + 1, fontWeight: '700', color: Semantic.colorBrand },

  // 정상/이상 결과
  resultBadge: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: Semantic.colorBrandSoft, borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 4 },
  resultBadgeBad: { backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm },
  resultBadgeText: { fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.colorBrandStrong },
  resultBadgeTextBad: { color: Semantic.statusDanger },
  resultPicker: { marginTop: 8, gap: 8 },
  resultPickerLabel: { fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.fgDefault },
  resultPickerRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },

  // 미완료 저장 확인 창
  confirmBackdrop: { flex: 1, backgroundColor: Semantic.overlay, alignItems: 'center', justifyContent: 'center', padding: Spacing.s5 },
  confirmCard: { width: '100%', maxWidth: 380, backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s6, gap: Spacing.s5 },
  confirmText: { fontSize: Typography.bodyLgSize, fontWeight: '800', color: Semantic.fgDefault, lineHeight: 30 },
  confirmRow: { flexDirection: 'row', gap: Spacing.s2 },

  savedBanner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 56, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorBrandSoft,
  },
  saveErrorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm,
    padding: Spacing.s4,
  },
  saveErrorText: { flex: 1, fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.statusDanger, lineHeight: 22 },
  savedBannerText: { fontSize: Typography.bodySize, fontWeight: '800', color: Semantic.colorBrandStrong },

  disclaimer: { fontSize: 14, lineHeight: 20, color: Semantic.fgSubtle, textAlign: 'center', paddingTop: Spacing.s2 },

  workerOffCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  workerOffTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgMuted },
  workerOffSub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: 2 },

  // 차량 없음 토글 카드
  vehicleNoneCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  vehicleNoneTitle: { fontSize: Typography.bodySize, lineHeight: 26, fontWeight: '700', color: Semantic.fgDefault },
  vehicleNoneSub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: 2 },
  vehicleToggle: {
    minHeight: 48, justifyContent: 'center',
    paddingHorizontal: Spacing.s4, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorBrandSoft,
  },
  vehicleToggleOn: { backgroundColor: Semantic.colorBrand },
  vehicleToggleText: { fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.colorBrandStrong },
  vehicleToggleTextOn: { color: Semantic.fgOnBrand },

  // 마일스톤 토스트 (아래 저장 버튼 위에 뜬다)
  milestoneToast: {
    position: 'absolute', bottom: 112, left: 20, right: 20,
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: Semantic.fgDefault,
    borderRadius: Radius.md, padding: Spacing.s4,
  },
  milestoneToast100: {
    backgroundColor: Semantic.colorBrand,
  },
  milestoneEmoji: { fontSize: 36 },
  milestoneTitle: { fontSize: Typography.bodyLgSize, fontWeight: '800', color: Semantic.fgOnBrand, marginBottom: 2 },
  milestoneSub:   { fontSize: Typography.captionSize, color: Semantic.fgOnBrand, lineHeight: 22 },

  // CCTV 미연동 배지
  cctvOffBadge: {
    backgroundColor: Semantic.statusCautionBg, paddingHorizontal: 8, paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  cctvOffText: { fontSize: 14, fontWeight: '800', color: Semantic.statusCaution },
  cctvOffHint: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.statusCaution, marginTop: 1 },
});
