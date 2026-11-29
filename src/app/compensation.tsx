import { useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Colors, Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { useAuth } from '../lib/auth';
import {
  fetchCompensationData,
  formatKRW,
  type CompensationResult,
  type RuleResult,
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
          <Text style={gauge.lost}>(-{100 - rate}% 감액)</Text>
        )}
      </View>
    </View>
  );
}

function RuleRow({ r, isLast }: { r: RuleResult; isLast: boolean }) {
  return (
    <View style={[ruleRow.row, !isLast && ruleRow.border]}>
      <View style={[ruleRow.icon, r.hasRecord ? ruleRow.iconOk : ruleRow.iconBad]}>
        <Ionicons
          name={r.hasRecord ? 'checkmark' : 'close'}
          size={16}
          color={r.hasRecord ? Semantic.statusSuccess : Semantic.statusDanger}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={ruleRow.title}>{r.rule.title}</Text>
        <Text style={ruleRow.detail}>{r.rule.detail}</Text>
        <Text style={ruleRow.detail}>{r.rule.basis}</Text>
      </View>
      <Text style={[ruleRow.tag, r.hasRecord ? ruleRow.tagOk : ruleRow.tagBad]}>
        {r.hasRecord ? '이행' : `-${r.rule.deductPct}%`}
      </Text>
    </View>
  );
}

export default function CompensationScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const [result, setResult] = useState<CompensationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    fetchCompensationData(userId)
      .then(setResult)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [userId]);

  const rate = result?.compensationRate ?? 100;
  const rateColor =
    rate >= 80 ? Semantic.colorBrand :
    rate >= 60 ? Semantic.statusCaution :
    Semantic.statusDanger;

  const rateLabel =
    rate === 100 ? '최대 보상' :
    rate >= 80   ? '양호' :
    rate >= 60   ? '주의' : '위험';

  const missingRules = result?.rules.filter(r => !r.hasRecord) ?? [];

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}
          style={styles.headerBtn}
        >
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>내 보상금 시뮬레이션</Text>
        <View style={styles.headerBtn} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
          <Text style={styles.loadingText}>기록 분석 중...</Text>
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
          {/* ── 현재 보상 비율 카드 ── */}
          <View style={[styles.mainCard, Shadow.sm]}>
            <View style={styles.mainCardTop}>
              <View>
                <Text style={styles.mainLabel}>현재 예상 보상 비율</Text>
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

            {/* 예상 금액 */}
            {result?.estimatedAmount != null ? (
              <View style={styles.amountBox}>
                <View style={styles.amountRow}>
                  <Text style={styles.amountLabel}>예상 수령액</Text>
                  <Text style={[styles.amountValue, { color: rateColor }]}>
                    {formatKRW(result.estimatedAmount)}
                  </Text>
                </View>
                {result.maxAmount != null && rate < 100 && (
                  <View style={styles.amountRow}>
                    <Text style={styles.amountLabel}>기록 완비 시</Text>
                    <Text style={styles.amountMax}>{formatKRW(result.maxAmount)}</Text>
                  </View>
                )}
                <Text style={styles.amountBasis}>
                  {result.farmTypes[0]} {result.livestockCount.toLocaleString()}두 기준 · 평가액 전액에서 감액(최저 20% 보장)
                </Text>
                <Text style={styles.amountBasis}>
                  참고용 추정이며 실제 금액은 평가 결과에 따라 다릅니다. 평가액은 표준 시장가로 추정했고, 양성농장 감액·경감 항목은 넣지 않았습니다. (시행령 별표 2, 2026.4.21 개정 기준)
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
                  농장 정보(사육두수)를 입력하면 예상 금액도 계산해드려요
                </Text>
                <Ionicons name="chevron-forward" size={16} color={Semantic.statusInfo} />
              </TouchableOpacity>
            )}
          </View>

          {/* ── 항목별 이행 현황 ── */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>방역 이행 현황</Text>
            <Text style={styles.sectionSub}>실제 기록 기반 분석</Text>
          </View>
          <View style={[styles.ruleCard, Shadow.sm]}>
            {(result?.rules ?? []).map((r, i) => (
              <RuleRow
                key={r.rule.id}
                r={r}
                isLast={i === (result?.rules.length ?? 0) - 1}
              />
            ))}
          </View>

          {/* ── 개선 안내 ── */}
          {missingRules.length > 0 && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>지금 기록하면 회복돼요</Text>
              </View>
              <View style={[styles.tipCard, Shadow.sm]}>
                {missingRules.map((r, i) => (
                  <View
                    key={r.rule.id}
                    style={[styles.tipRow, i < missingRules.length - 1 && styles.tipBorder]}
                  >
                    <View style={styles.tipIcon}>
                      <Ionicons name="arrow-up-circle" size={22} color={Semantic.colorBrand} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.tipTitle}>
                        {r.rule.recordType} 기록 +{r.rule.deductPct}% 회복
                      </Text>
                      <Text style={styles.tipDetail}>{r.rule.detail}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.tipBtn}
                      onPress={() => router.push('/record-video' as any)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.tipBtnText}>기록</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </>
          )}

          {/* ── 법령 근거 ── */}
          <View style={styles.lawBanner}>
            <Ionicons name="information-circle" size={20} color={Semantic.colorGov} />
            <Text style={styles.lawText}>
              가축전염병예방법 시행규칙 별표에 따라 소독·차량·예찰·접종 기록 미비 시 보상금이 최대 50% 감액될 수 있습니다.
            </Text>
          </View>
        </ScrollView>
      )}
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
  rateBadgeText: { fontSize: 13, fontWeight: '700' },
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
  amountBasis: { fontSize: 12, color: Semantic.fgPlaceholder, marginTop: 2 },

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
  tipBtn: {
    paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: Radius.pill,
    backgroundColor: Semantic.colorBrand,
  },
  tipBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },

  /* 법령 근거 */
  lawBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: Semantic.colorGovSoft, borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  lawText: { flex: 1, fontSize: Typography.captionSize, color: Colors.blue700, lineHeight: 22 },
});
