import { useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { BottomSheet, RadioCard } from '../components/common/BottomSheet';
import { Button } from '../components/common/ui';
import { useAuth } from '../lib/auth';
import {
  computeCompensation,
  fetchCompensationData,
  formatKRW,
  MIN_COMPENSATION_PCT,
  OUTBREAK_DEDUCT_PCT,
  PENALTY_ACTS,
  UPCOMING_CHANGES,
  type CompensationData,
  type OutbreakStatus,
  type PenaltyAct,
  type RecordHint,
} from '../lib/compensation';

function RateGauge({ rate }: { rate: number }) {
  const color =
    rate >= 80 ? Semantic.colorBrand :
    rate >= 60 ? Semantic.statusCaution :
    Semantic.statusDanger;

  return (
    <View style={gauge.wrap}>
      <View style={gauge.track}>
        <View style={[gauge.fill, { width: `${rate}%` as any, backgroundColor: color }]} />
      </View>
      <View style={gauge.labels}>
        <Text style={[gauge.pct, { color }]}>{rate}%</Text>
        {rate < 100 && (
          <Text style={gauge.lost}>(-{100 - rate}% 감액될 수 있음)</Text>
        )}
      </View>
    </View>
  );
}

// 감액 사유 한 줄: 행위를 고르면 감액에 들어간다(기본은 해당 없음). 기록이 없으면 안내만 붙인다
// excluded: "발생하지 않았어요"를 고르면 제2호 단서로 이 감액은 적용되지 않는다(고를 수 없음)
function ActRow({ act, on, hint, onToggle, isLast, excluded }: {
  act: PenaltyAct; on: boolean; hint?: RecordHint; onToggle: () => void; isLast: boolean; excluded: boolean;
}) {
  const tag = act.deduct === 'all' ? '보상금 전액 감액' : `-${act.deduct}%`;
  if (excluded) {
    return (
      <View style={[ruleRow.row, !isLast && ruleRow.border, { opacity: 0.6 }]}>
        <View style={[ruleRow.icon, { backgroundColor: Semantic.bgSubtle }]}>
          <Ionicons name="remove" size={16} color={Semantic.fgPlaceholder} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={ruleRow.title}>{act.title}</Text>
          <Text style={ruleRow.detail}>{act.basis}</Text>
          <Text style={ruleRow.detail}>발생하지 않은 농장은 이 감액이 적용되지 않아요(별표 2 제2호 단서)</Text>
        </View>
        <Text style={[ruleRow.tag, ruleRow.tagOff]}>적용 안 됨</Text>
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={[ruleRow.row, !isLast && ruleRow.border]}
      onPress={onToggle}
      activeOpacity={0.8}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
    >
      <View style={[ruleRow.icon, on ? ruleRow.iconBad : ruleRow.iconOk]}>
        <Ionicons name={on ? 'close' : 'checkmark'} size={16} color={on ? Semantic.statusDanger : Semantic.statusSuccess} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={ruleRow.title}>{act.title}</Text>
        <Text style={ruleRow.detail}>{act.detail}</Text>
        <Text style={ruleRow.detail}>{act.basis}</Text>
        {hint && !hint.hasRecord && (
          <Text style={ruleRow.hint}>
            {hint.label}이 없어요. 방역 기록이 없으면 실제 평가에서 미실시로 판단될 수 있어요.
          </Text>
        )}
      </View>
      <Text style={[ruleRow.tag, on ? ruleRow.tagBad : ruleRow.tagOk]}>{on ? tag : '해당 없음'}</Text>
    </TouchableOpacity>
  );
}

// 발생 여부 선택지. 'unknown'(고르지 않음)은 예전처럼 나목 없이 고른 행위만 계산한다
const OUTBREAK_OPTIONS: { key: OutbreakStatus; label: string; sub: string; emoji: string }[] = [
  { key: 'outbreak', label: '발생했어요',        sub: `감염가축 발견 · -${OUTBREAK_DEDUCT_PCT}% 감액될 수 있음`, emoji: '🦠' },
  { key: 'none',     label: '발생하지 않았어요', sub: '예방적 살처분 등',                         emoji: '🛡️' },
  { key: 'unknown',  label: '아직 모르겠어요',   sub: '고르지 않음 · 발생 농가 감액 없이 계산',   emoji: '🤔' },
];

export default function CompensationScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const [data, setData] = useState<CompensationData | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [outbreak, setOutbreak] = useState<OutbreakStatus>('unknown');
  const [outbreakSheet, setOutbreakSheet] = useState(false);
  const [outbreakDraft, setOutbreakDraft] = useState<OutbreakStatus>('unknown');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    fetchCompensationData(userId)
      .then(setData)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [userId]);

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const calc = computeCompensation(selected, data?.appraisal ?? null, outbreak);
  const est = data?.estimate;
  const basisText = est?.lines.map(l => `${l.kind} ${l.heads.toLocaleString()}두`).join(' + ') ?? '';
  const rate = calc.compensationRate;
  const rateColor =
    rate >= 80 ? Semantic.colorBrand :
    rate >= 60 ? Semantic.statusCaution :
    Semantic.statusDanger;

  const rateLabel =
    rate === 100 ? '감액 없음' :
    calc.minApplied ? '최저 보장' :
    rate >= 80   ? '양호' :
    rate >= 60   ? '주의' : '위험';

  const missingHints = data?.hints.filter(h => !h.hasRecord) ?? [];

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}
          style={styles.headerBtn}
        >
          <Ionicons name="arrow-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>내 보상금 시뮬레이션</Text>
        <View style={styles.headerBtn} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
          <Text style={styles.loadingText}>농장 정보 불러오는 중...</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color={Semantic.statusDanger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {/* ── 예상 보상 비율 카드 ── */}
          <View style={[styles.mainCard, Shadow.sm]}>
            <View style={styles.mainCardTop}>
              <View>
                <Text style={styles.mainLabel}>예상 보상 비율 (가축평가액 기준)</Text>
                <View style={styles.rateRow}>
                  <Text style={[styles.rateNum, { color: rateColor }]}>{rate}</Text>
                  <Text style={[styles.rateSign, { color: rateColor }]}>%</Text>
                  <View style={[styles.rateBadge, { backgroundColor: rateColor + '22' }]}>
                    <Text style={[styles.rateBadgeText, { color: rateColor }]}>{rateLabel}</Text>
                  </View>
                </View>
              </View>
              <View style={[styles.coinCircle, { backgroundColor: rateColor + '18' }]}>
                <Ionicons name="cash" size={40} color={rateColor} />
              </View>
            </View>

            <RateGauge rate={rate} />
            {calc.outbreakDeduct > 0 && (
              <Text style={styles.amountBasis}>
                발생 농가 -{calc.outbreakDeduct}% (별표 2 제2호나목, 담당 기관 판단) 포함
              </Text>
            )}
            {calc.minApplied && (
              <Text style={styles.amountBasis}>
                {calc.fullDeduction ? '전액 감액 사유가 있지만, ' : '감액 합계가 커도 '}
                별표 2 제4호에 따라 가축평가액의 {MIN_COMPENSATION_PCT}%는 보상돼요.
                별표 2 제4호 문언에 따른 계산이며 실제 지급은 지자체 평가로 정해집니다.
              </Text>
            )}

            {/* 예상 금액 */}
            {calc.estimatedAmount != null ? (
              <View style={styles.amountBox}>
                <View style={styles.amountRow}>
                  <Text style={styles.amountLabel}>예상 수령액</Text>
                  <Text style={[styles.amountValue, { color: rateColor }]}>
                    {formatKRW(calc.estimatedAmount)}
                  </Text>
                </View>
                {calc.maxAmount != null && rate < 100 && (
                  <>
                    <View style={styles.amountRow}>
                      <Text style={styles.amountLabel}>감액될 수 있는 금액</Text>
                      <Text style={[styles.amountMax, { color: Semantic.statusDanger }]}>
                        {formatKRW(calc.maxAmount - calc.estimatedAmount)}
                      </Text>
                    </View>
                    <View style={styles.amountRow}>
                      <Text style={styles.amountLabel}>감액이 없을 때</Text>
                      <Text style={styles.amountMax}>{formatKRW(calc.maxAmount)}</Text>
                    </View>
                  </>
                )}
                <Text style={styles.amountBasis}>
                  {basisText} 기준({est?.source === 'barns' ? '축사별 두수' : '농장 정보'}, 축종별 표준 시장가로 따로 계산해 합침) · 평가액 전액에서 감액(최저 {MIN_COMPENSATION_PCT}% 보장)
                </Text>
                <Text style={styles.amountBasis}>
                  참고용 추정이에요. 감액할지와 얼마나 할지는 담당 기관이 농가 사정을 보고 판단해요. 경감(제3호)은 넣지 않았어요.
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.setupPrompt}
                onPress={() => router.push('/farm-setup' as any)}
                activeOpacity={0.8}
              >
                <Ionicons name="information-circle-outline" size={18} color={Semantic.statusInfo} />
                <Text style={styles.setupPromptText}>
                  {est?.reason === 'mixed-without-barns'
                    ? '축종이 여럿이라 축종별 두수가 필요해요. 축사를 등록하고 축사마다 두수를 입력하면 예상 금액도 계산해드려요'
                    : '농장 정보(사육두수)를 입력하면 예상 금액도 계산해드려요'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={Semantic.statusInfo} />
              </TouchableOpacity>
            )}
          </View>

          {/* ── 발생 여부 (제2호나목·단서) ── */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>우리 농장에서 발생했나요?</Text>
            <Text style={styles.sectionSub}>병성감정 결과 기준</Text>
          </View>
          {/* 지금 고른 값을 보여 주고, 누르면 바텀시트에서 고른다(2026-11-30 개편) */}
          <View style={[styles.ruleCard, { padding: Spacing.s4, gap: Spacing.s3 }]}>
            <TouchableOpacity
              style={styles.choiceRow}
              onPress={() => { setOutbreakDraft(outbreak); setOutbreakSheet(true); }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`우리 농장에서 발생했나요? 지금: ${OUTBREAK_OPTIONS.find(o => o.key === outbreak)!.label}. 눌러서 바꾸기`}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.choiceLabel, outbreak !== 'unknown' && styles.choiceLabelOn]}>
                  {OUTBREAK_OPTIONS.find(o => o.key === outbreak)!.label}
                </Text>
                <Text style={styles.choiceSub}>{OUTBREAK_OPTIONS.find(o => o.key === outbreak)!.sub}</Text>
              </View>
              <View style={styles.choiceChange}>
                <Text style={styles.choiceChangeText}>{outbreak === 'unknown' ? '고르기' : '바꾸기'}</Text>
                <Ionicons name="chevron-down" size={20} color={Semantic.colorBrandStrong} />
              </View>
            </TouchableOpacity>
            <Text style={styles.choiceNote}>
              {outbreak === 'outbreak'
                ? `구제역·럼피스킨병·고병원성 조류인플루엔자·아프리카돼지열병·돼지열병·브루셀라병(소)·뉴캣슬병 감염가축이 발견된 농장은 가축평가액의 ${OUTBREAK_DEDUCT_PCT}%가 감액될 수 있어요(별표 2 제2호나목). 법제처 해석(2026.6)에 따르면 이 감액은 반드시 하는 것이 아니라 담당 기관이 농가 사정을 보고 판단해요. 구제역 농장에서 감염되지 않은 가축을 살처분했고, 검출된 항원이 백신접종 대상 항원이며 백신 항체양성률이 고시 기준 이상이면 그 가축은 감액하지 않을 수 있어요(나목 단서, 이 계산에는 넣지 않았어요).`
                : outbreak === 'none'
                  ? '감염가축이 발견되지 않은 농장은 발생 농가 감액(나목)이 없고, 아래 위반 행위 감액(바목~버목)도 적용되지 않아요(별표 2 제2호 단서)'
                  : '고르지 않으면 발생 농가 감액(-20%)을 넣지 않고 아래에서 고른 행위만 계산해요'}
            </Text>
          </View>

          {/* ── 감액 사유 고르기 ── */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>해당하는 위반 행위를 골라 보세요</Text>
            <Text style={styles.sectionSub}>시행령 별표 2 기준</Text>
          </View>
          <View style={[styles.ruleCard, Shadow.sm]}>
            {PENALTY_ACTS.map((act, i) => (
              <ActRow
                key={act.id}
                act={act}
                on={selected.has(act.id)}
                hint={data?.hints.find(h => h.actId === act.id)}
                onToggle={() => toggle(act.id)}
                isLast={i === PENALTY_ACTS.length - 1}
                excluded={outbreak === 'none' && act.outbreakOnly}
              />
            ))}
          </View>
          {missingHints.length > 0 && (
            <Text style={styles.amountBasis}>
              방역 기록이 없으면 실제 평가에서 미실시로 판단될 수 있어요. 한 일은 그때그때 기록으로 남겨 두세요.
            </Text>
          )}

          {/* ── 내 방역 기록 현황(참고용, 계산에는 쓰지 않음) ── */}
          {data && data.recordStatus.length > 0 && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>내 방역 기록 현황</Text>
                <Text style={styles.sectionSub}>참고용</Text>
              </View>
              <View style={[styles.tipCard, Shadow.sm]}>
                {data.recordStatus.map((r, i) => {
                  const has = r.count > 0;
                  return (
                    <TouchableOpacity
                      key={r.type}
                      style={[styles.tipRow, i < data.recordStatus.length - 1 && styles.tipBorder]}
                      onPress={() => router.push(r.route as any)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`${r.label} ${r.periodLabel} ${has ? `기록 ${r.count}건` : '기록 없음'}. 눌러서 기록하기`}
                    >
                      <View style={[styles.tipIcon, !has && { backgroundColor: Semantic.statusCautionBg }]}>
                        <Ionicons name={has ? 'checkmark' : 'alert'} size={18} color={has ? Semantic.colorBrandStrong : Semantic.statusCaution} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.tipTitle}>{r.label}</Text>
                        <Text style={styles.tipDetail}>{r.periodLabel} · {has ? `기록 ${r.count}건` : '기록 없음'}</Text>
                      </View>
                      <Text style={[styles.recordState, has ? styles.recordStateOk : styles.recordStateNo]}>
                        {has ? '있음' : '기록하기'}
                      </Text>
                      <Ionicons name="chevron-forward" size={18} color={Semantic.fgPlaceholder} />
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.amountBasis}>
                기록이 없으면 점검 때 방역을 했다고 보여주기 어려워요. 이 현황은 위 계산에 넣지 않았어요.
              </Text>
            </>
          )}

          {/* ── 법령 근거 ── */}
          <View style={styles.lawBanner}>
            <Ionicons name="information-circle" size={20} color={Semantic.colorGov} />
            <Text style={styles.lawText}>
              가축전염병 예방법 시행령 [별표 2] 보상금의 지급 및 감액 기준(2026.4.21 개정)에서 앱으로 고를 수 있는 일부 항목만 계산해요(발생 농가 감액 제2호나목, 위반 행위 파목·카목, 최저 보장 제4호). 감액은 법에서 "할 수 있다"로 정한 재량이라 실제 감액 여부와 비율은 담당 기관이 판단해요.
            </Text>
          </View>

          {/* ── 앞으로 바뀌는 기준(참고용, 계산에는 넣지 않음) ── */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>앞으로 바뀌는 기준</Text>
            <Text style={styles.sectionSub}>참고용</Text>
          </View>
          <View style={[styles.ruleCard, { padding: Spacing.s4, gap: Spacing.s4 }]}>
            {UPCOMING_CHANGES.map(c => (
              <View key={c.source} style={{ gap: Spacing.s2 }}>
                <View style={styles.upcomingHead}>
                  <Text style={styles.upcomingBadge}>{c.status}</Text>
                  <Text style={styles.upcomingWhen}>{c.when}</Text>
                </View>
                {c.lines.map(l => (
                  <Text key={l} style={styles.upcomingLine}>· {l}</Text>
                ))}
                <Text style={styles.upcomingSource}>{c.source}</Text>
              </View>
            ))}
            <Text style={styles.choiceNote}>위 계산은 지금 기준이에요. 바뀌는 기준은 아직 계산에 넣지 않았어요.</Text>
          </View>
        </ScrollView>
      )}
      <BottomSheet
        visible={outbreakSheet}
        onClose={() => setOutbreakSheet(false)}
        title="우리 농장에서 발생했나요?"
        footer={
          <Button
            label="이대로 계산하기"
            onPress={() => { setOutbreak(outbreakDraft); setOutbreakSheet(false); }}
          />
        }
      >
        <Text style={styles.sheetNote}>병성감정 결과 기준이에요</Text>
        {OUTBREAK_OPTIONS.map(o => (
          <RadioCard
            key={o.key}
            emoji={o.emoji}
            label={o.label}
            sub={o.sub}
            selected={outbreakDraft === o.key}
            onPress={() => setOutbreakDraft(o.key)}
          />
        ))}
      </BottomSheet>
    </SafeAreaView>
  );
}

// ── 게이지 스타일 ──
const gauge = StyleSheet.create({
  wrap: { gap: 6, marginTop: Spacing.s4 },
  track: {
    height: 10, borderRadius: 5,
    backgroundColor: Semantic.bgSubtle,
    overflow: 'hidden',
  },
  fill: { height: '100%' as any, borderRadius: 5 },
  labels: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pct:  { fontSize: Typography.bodyLgSize, fontWeight: '700' },
  lost: { fontSize: Typography.captionSize, color: Semantic.statusDanger, fontWeight: '600' },
});

// ── 규칙 행 스타일 ──
const ruleRow = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4,
    backgroundColor: Semantic.bgSurface,
  },
  border: { borderBottomWidth: 1, borderBottomColor: Semantic.hairline },
  icon: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  iconOk:  { backgroundColor: Semantic.statusSuccessBg },
  hint: { fontSize: 14, color: Semantic.statusCaution, marginTop: 4, lineHeight: 20 },
  iconBad: { backgroundColor: Semantic.statusDangerBg },
  title:  { fontSize: Typography.bodySize - 1, fontWeight: '600', color: Semantic.fgDefault },
  detail: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  tag: {
    fontSize: Typography.captionSize, fontWeight: '700',
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  tagOk:  { color: Semantic.statusSuccess, backgroundColor: Semantic.statusSuccessBg },
  tagBad: { color: Semantic.statusDanger,  backgroundColor: Semantic.statusDangerBg },
  tagOff: { color: Semantic.fgSubtle, backgroundColor: Semantic.bgSubtle },
});

// ── 화면 스타일 ──
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  headerBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1, textAlign: 'center',
    fontSize: Typography.h3Size, fontWeight: Typography.h3Weight,
    color: Semantic.fgDefault, letterSpacing: -0.3,
  },
  scroll: { flex: 1 },
  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: Spacing.s4 },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.s3 },
  loadingText: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },
  errorText: { fontSize: Typography.bodySize, color: Semantic.statusDanger, textAlign: 'center' },

  /* 메인 카드 */
  mainCard: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg, padding: Spacing.s5,
  },
  mainCardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  mainLabel: { fontSize: Typography.captionSize + 1, fontWeight: '700', color: Semantic.fgSubtle },
  rateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 4 },
  rateNum: { fontSize: 64, fontWeight: '800', lineHeight: 70 },
  rateSign: { fontSize: 28, fontWeight: '800', paddingBottom: 8 },
  rateBadge: {
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: Radius.pill, marginBottom: 10,
  },
  rateBadgeText: { fontSize: 14, fontWeight: '800' },
  coinCircle: {
    width: 72, height: 72, borderRadius: 36,
    alignItems: 'center', justifyContent: 'center',
  },

  /* 금액 */
  amountBox: {
    marginTop: Spacing.s4, paddingTop: Spacing.s4,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
    gap: Spacing.s2,
  },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  amountLabel: { fontSize: Typography.captionSize + 1, color: Semantic.fgSubtle, fontWeight: '600' },
  amountValue: { fontSize: Typography.bodyLgSize, fontWeight: '800' },
  amountMax: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgMuted },
  amountBasis: { fontSize: 14, color: Semantic.fgSubtle, marginTop: 2 },

  setupPrompt: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.statusInfoBg, borderRadius: Radius.sm,
    padding: Spacing.s3, marginTop: Spacing.s4,
  },
  setupPromptText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.statusInfo, lineHeight: 20 },

  /* 섹션 헤더 */
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: Spacing.s1 },
  sectionTitle: { fontSize: Typography.bodyLgSize - 1, fontWeight: '700', color: Semantic.fgDefault },
  sectionSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },

  /* 발생 여부 */
  choiceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, minHeight: 64 },
  choiceLabel: { fontSize: Typography.bodyLgSize, lineHeight: 28, fontWeight: '800', color: Semantic.fgDefault },
  choiceLabelOn: { color: Semantic.colorBrandStrong },
  choiceSub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: 2 },
  choiceChange: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    minHeight: 48, paddingHorizontal: Spacing.s4, borderRadius: Radius.pill,
    backgroundColor: Semantic.colorBrandSoft,
  },
  choiceChangeText: { fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.colorBrandStrong },
  sheetNote: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle },
  choiceNote: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, lineHeight: 24 },

  /* 규칙 카드 */
  ruleCard: { borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: Semantic.bgSurface },

  /* 개선 팁 카드 */
  tipCard: { borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: Semantic.bgSurface },
  tipRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4,
  },
  tipBorder: { borderBottomWidth: 1, borderBottomColor: Semantic.hairline },
  tipIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: Semantic.colorBrandSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  tipTitle: { fontSize: Typography.bodySize - 1, fontWeight: '700', color: Semantic.fgDefault },
  tipDetail: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  recordState: {
    fontSize: Typography.captionSize, fontWeight: '700',
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill, overflow: 'hidden',
  },
  recordStateOk: { color: Semantic.colorBrandStrong, backgroundColor: Semantic.colorBrandSoft },
  recordStateNo: { color: Semantic.statusCaution, backgroundColor: Semantic.statusCautionBg },
  upcomingHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s2, flexWrap: 'wrap' },
  upcomingBadge: {
    fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.statusInfo,
    backgroundColor: Semantic.statusInfoBg, paddingHorizontal: 10, paddingVertical: 3,
    borderRadius: Radius.pill, overflow: 'hidden',
  },
  upcomingWhen: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  upcomingLine: { fontSize: Typography.bodySize, lineHeight: Typography.bodyLine, color: Semantic.fgDefault },
  upcomingSource: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },
  tipBtn: {
    paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: Radius.pill,
    backgroundColor: Semantic.colorBrand,
  },
  tipBtnText: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgOnBrand },

  /* 법령 근거 */
  lawBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: Semantic.colorGovSoft, borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  lawText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.fgMuted, lineHeight: 22 },
});
