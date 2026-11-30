import { useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { fetchBarn, fetchBarnRecords, recordMeta, type DbRecord } from '../lib/db';
import { setCaptureBarnId } from '../lib/capture-store';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import type { Barn } from '../lib/supabase';

const GOAL_TYPES = [
  { key: '소독', icon: 'water',        title: '소독 방역'      },
  { key: '차량', icon: 'car',          title: '방역 차량 출입' },
  { key: '접종', icon: 'medkit',       title: '예방 접종'      },
  { key: '점검', icon: 'alert-circle', title: '시설 점검'      },
  { key: '긴급', icon: 'warning',      title: '긴급 방역'      },
] as const;

const BADGE = {
  safe:  { bg: Semantic.statusSuccessBg, fg: Semantic.statusSuccess, label: '소독 완료' },
  due:   { bg: Semantic.statusCautionBg, fg: Semantic.statusCaution, label: '소독 필요' },
  alert: { bg: Semantic.statusDangerBg,  fg: Semantic.statusDanger,  label: '점검 필요' },
};

const ACCENT_COLOR: Record<string, string> = {
  forest: Semantic.colorBrand, info: Semantic.statusInfo,
  caution: Semantic.statusCaution, danger: Semantic.statusDanger,
};
const ACCENT_BG: Record<string, string> = {
  forest: Semantic.colorBrandSoft, info: Semantic.statusInfoBg,
  caution: Semantic.statusCautionBg, danger: Semantic.statusDangerBg,
};

export default function BarnDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [barn, setBarn] = useState<Barn | null>(null);
  const [records, setRecords] = useState<DbRecord[]>([]);
  const [doneTypes, setDoneTypes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      Promise.all([fetchBarn(id), fetchBarnRecords(id)])
        .then(([b, recs]) => {
          setBarn(b);
          setRecords(recs);
          const todayStr = new Date().toDateString();
          const types = new Set(
            recs
              .filter(r => new Date(r.created_at).toDateString() === todayStr)
              .map(r => r.type)
          );
          setDoneTypes(types);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, [id])
  );

  const handleCamera = () => {
    setCaptureBarnId(id ?? null);
    router.push('/camera' as any);
  };

  const handleGuidedCapture = () => {
    router.push(`/guided-capture?barnId=${id}` as any);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>축사 상세</Text>
          <View style={{ width: 48 }} />
        </View>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      </SafeAreaView>
    );
  }

  if (!barn) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>축사 상세</Text>
          <View style={{ width: 48 }} />
        </View>
        <View style={styles.center}>
          <Text style={{ color: Semantic.fgSubtle }}>축사 정보를 불러올 수 없습니다.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const badge = BADGE[barn.status];
  const todayDone = doneTypes.size;
  const lastClean = barn.last_clean_at
    ? new Date(barn.last_clean_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '기록 없음';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{barn.name}</Text>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.push(`/edit-barn?id=${id}` as any)}
          accessibilityLabel="축사 수정"
        >
          <Ionicons name="create-outline" size={24} color={Semantic.colorBrand} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 축사 정보 카드 */}
        <View style={[styles.card, Shadow.sm]}>
          <View style={styles.infoTopRow}>
            <View>
              <Text style={styles.barnName}>{barn.name}</Text>
              <Text style={styles.barnKind}>{barn.kind}</Text>
            </View>
            <View style={[styles.badge, { backgroundColor: badge.bg }]}>
              <View style={[styles.dot, { backgroundColor: badge.fg }]} />
              <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
            </View>
          </View>
          <View style={styles.infoBottomRow}>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>{barn.head_count}</Text>
              <Text style={styles.statLabel}>두수</Text>
            </View>
            <View style={styles.dividerV} />
            <View style={styles.statBox}>
              <Text style={styles.statNumSm}>{lastClean}</Text>
              <Text style={styles.statLabel}>마지막 소독</Text>
            </View>
          </View>
        </View>

        {/* 오늘 목표 현황 */}
        <View style={[styles.card, Shadow.sm]}>
          <Text style={styles.sectionTitle}>오늘 방역 목표 현황</Text>
          <View style={styles.goalGrid}>
            {GOAL_TYPES.map(g => {
              const done = doneTypes.has(g.key);
              return (
                <View key={g.key} style={[styles.goalChip, done && styles.goalChipDone]}>
                  <Ionicons name={g.icon as any} size={16} color={done ? Semantic.colorBrand : Semantic.fgMuted} />
                  <Text style={[styles.goalChipText, done && styles.goalChipTextDone]}>{g.key}</Text>
                  {done && <Ionicons name="checkmark-circle" size={14} color={Semantic.colorBrand} />}
                </View>
              );
            })}
          </View>
          <Text style={styles.goalSummary}>
            {todayDone === 5
              ? '오늘 이 축사의 모든 방역 목표를 달성했습니다!'
              : `${todayDone}/5 완료 · ${5 - todayDone}가지 남았습니다`}
          </Text>
        </View>

        {/* 최근 방역 기록 */}
        <Text style={styles.sectionTitle}>이 축사의 방역 기록</Text>
        {records.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={40} color={Semantic.fgPlaceholder} />
            <Text style={styles.emptyText}>아직 기록이 없습니다</Text>
          </View>
        ) : (
          records.map(r => {
            const { icon, accent } = recordMeta(r.type);
            const fg = ACCENT_COLOR[accent];
            const bg = ACCENT_BG[accent];
            const timeStr = new Date(r.created_at).toLocaleString('ko-KR', {
              month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
            });
            return (
              <TouchableOpacity
                key={r.id}
                style={[styles.recordRow, Shadow.sm]}
                activeOpacity={0.8}
                onPress={() => router.push(`/record-detail?id=${r.id}` as any)}
              >
                <View style={[styles.recordIcon, { backgroundColor: bg }]}>
                  <Ionicons name={icon} size={20} color={fg} />
                </View>
                <View style={styles.recordText}>
                  <Text style={styles.recordTitle}>{r.title}</Text>
                  <Text style={styles.recordTime}>{timeStr}</Text>
                </View>
                {r.tx_hash && <Ionicons name="shield-checkmark" size={16} color={Semantic.colorGov} />}
                <Ionicons name="chevron-forward" size={16} color={Semantic.fgPlaceholder} />
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* 하단 고정 버튼 */}
      <View style={styles.footer}>
        <View style={styles.footerRow}>
          <TouchableOpacity
            style={styles.auditBtn}
            onPress={() => router.push(`/audit-view?barnId=${id}` as any)}
            activeOpacity={0.85}
          >
            <Ionicons name="document-text-outline" size={18} color={Semantic.colorBrand} />
            <Text style={styles.auditBtnText}>감사 모드</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.guidedBtn} onPress={handleGuidedCapture} activeOpacity={0.85}>
            <Ionicons name="shield-checkmark-outline" size={18} color={Semantic.colorBrand} />
            <Text style={styles.guidedBtnText}>인증 촬영</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.cameraBtn} onPress={handleCamera} activeOpacity={0.85}>
          <Ionicons name="camera" size={22} color={Semantic.fgOnBrand} />
          <Text style={styles.cameraBtnText}>일반 방역 기록 촬영</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, letterSpacing: -0.3 },
  content: { padding: Spacing.s5, paddingBottom: 100, gap: Spacing.s4 },

  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s4, gap: Spacing.s3 },
  infoTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  barnName: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },
  barnKind: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  badgeText: { fontSize: 14, fontWeight: '700' },
  infoBottomRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s4, paddingTop: Spacing.s2, borderTopWidth: 1, borderTopColor: Semantic.hairline },
  statBox: { flex: 1 },
  statNum: { fontSize: 32, fontWeight: '700', color: Semantic.fgDefault, lineHeight: 36 },
  statNumSm: { fontSize: Typography.bodyLgSize, fontWeight: '600', color: Semantic.fgDefault },
  statLabel: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  dividerV: { width: 1, height: 40, backgroundColor: Semantic.hairline },

  sectionTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  goalGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  goalChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.pill,
    borderWidth: 1.5, borderColor: Semantic.hairline, backgroundColor: Semantic.bgSubtle,
  },
  goalChipDone: { backgroundColor: Semantic.colorBrandSoft, borderColor: Semantic.colorBrand },
  goalChipText: { fontSize: 13, fontWeight: '600', color: Semantic.fgMuted },
  goalChipTextDone: { color: Semantic.colorBrand },
  goalSummary: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },

  emptyBox: { alignItems: 'center', paddingVertical: Spacing.s8, gap: Spacing.s2 },
  emptyText: { fontSize: Typography.bodySize, color: Semantic.fgPlaceholder },

  recordRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s3,
  },
  recordIcon: { width: 40, height: 40, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  recordText: { flex: 1 },
  recordTitle: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  recordTime: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },

  footer: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: Semantic.bgSurface, padding: Spacing.s4, paddingBottom: Spacing.s6,
    borderTopWidth: 1, borderTopColor: Semantic.hairline, gap: Spacing.s2,
  },
  footerRow: { flexDirection: 'row', gap: Spacing.s2 },
  auditBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    height: 48, borderRadius: Radius.sm, paddingHorizontal: Spacing.s3,
    borderWidth: 2, borderColor: Semantic.colorBrand, backgroundColor: Semantic.colorBrandSoft,
  },
  auditBtnText: { fontSize: 14, fontWeight: '700', color: Semantic.colorBrand },
  guidedBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    height: 48, borderRadius: Radius.sm, paddingHorizontal: Spacing.s3,
    borderWidth: 2, borderColor: Semantic.colorBrand, backgroundColor: Semantic.colorBrandSoft,
  },
  guidedBtnText: { fontSize: 14, fontWeight: '700', color: Semantic.colorBrand },
  cameraBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
  },
  cameraBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
});
