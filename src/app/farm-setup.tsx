import { useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, StyleSheet,
  TextInput, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Semantic, Typography, Spacing, Radius, Shadow, Size } from '../lib/theme';

type FarmType = '소' | '돼지' | '닭' | '오리' | '염소·양' | '기타';

const FARM_TYPES: { key: FarmType; emoji: string }[] = [
  { key: '소',    emoji: '🐄' },
  { key: '돼지',  emoji: '🐷' },
  { key: '닭',    emoji: '🐔' },
  { key: '오리',  emoji: '🦆' },
  { key: '염소·양', emoji: '🐐' },
  { key: '기타',  emoji: '🐾' },
];

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <View style={stepper.row}>
      <TouchableOpacity
        style={stepper.btn}
        onPress={() => onChange(Math.max(0, value - 1))}
        activeOpacity={0.7}
      >
        <Ionicons name="remove" size={24} color={value === 0 ? Semantic.fgPlaceholder : Semantic.colorBrand} />
      </TouchableOpacity>
      <Text style={stepper.val}>{value}</Text>
      <TouchableOpacity
        style={stepper.btn}
        onPress={() => onChange(value + 1)}
        activeOpacity={0.7}
      >
        <Ionicons name="add" size={24} color={Semantic.colorBrand} />
      </TouchableOpacity>
    </View>
  );
}

export default function FarmSetupScreen() {
  const router = useRouter();
  const { userId, refreshFarmSetup } = useAuth();

  const [selectedTypes, setSelectedTypes] = useState<FarmType[]>([]);
  const [livestockCount, setLivestockCount] = useState('');
  const [cctvBarnCount, setCctvBarnCount] = useState(0);
  const [saving, setSaving] = useState(false);

  const toggleType = (type: FarmType) => {
    setSelectedTypes(prev =>
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    );
  };

  const handleDone = async () => {
    if (selectedTypes.length === 0) {
      Alert.alert('축종 선택 필요', '키우시는 가축을 하나 이상 선택해 주세요.');
      return;
    }

    const count = parseInt(livestockCount, 10);
    if (!livestockCount.trim() || isNaN(count) || count < 1) {
      Alert.alert('사육두수 입력 필요', '현재 사육 중인 마릿수를 입력해 주세요.');
      return;
    }

    setSaving(true);
    const { error } = await supabase.from('profiles').update({
      farm_types:      selectedTypes,
      livestock_count: count,
      cctv_barn_count: cctvBarnCount,
      farm_setup_done: true,
    }).eq('id', userId!);

    if (error) {
      setSaving(false);
      Alert.alert('저장 실패', '잠시 후 다시 시도해 주세요.');
      return;
    }

    await refreshFarmSetup();
    router.replace('/(tabs)');
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* 헤더 */}
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="leaf" size={32} color={Semantic.colorBrand} />
            </View>
            <Text style={styles.headerTitle}>농장 정보를 알려주세요</Text>
            <Text style={styles.headerSub}>방역 알림을 농장 상황에 맞게 설정해 드려요</Text>
          </View>

          {/* 축종 선택 */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>어떤 가축을 키우시나요?</Text>
            <Text style={styles.sectionHint}>여러 가지 선택 가능</Text>
            <View style={styles.typeGrid}>
              {FARM_TYPES.map(({ key, emoji }) => {
                const on = selectedTypes.includes(key);
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.typeTile, on && styles.typeTileOn]}
                    onPress={() => toggleType(key)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.typeEmoji}>{emoji}</Text>
                    <Text style={[styles.typeLabel, on && styles.typeLabelOn]}>{key}</Text>
                    {on && (
                      <View style={styles.typeBadge}>
                        <Ionicons name="checkmark" size={12} color={Semantic.fgOnBrand} />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 사육두수 */}
          <View style={[styles.section, styles.card, Shadow.sm]}>
            <View style={styles.cardRow}>
              <View style={styles.cardIcon}>
                <Ionicons name="stats-chart" size={24} color={Semantic.colorBrand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>현재 사육두수</Text>
                <Text style={styles.cardHint}>마리 수를 입력해 주세요</Text>
              </View>
            </View>
            <TextInput
              style={styles.countInput}
              value={livestockCount}
              onChangeText={setLivestockCount}
              placeholder="예: 500"
              placeholderTextColor={Semantic.fgPlaceholder}
              keyboardType="number-pad"
              maxLength={8}
            />
          </View>

          {/* CCTV 있는 축사 수 */}
          <View style={[styles.section, styles.card, Shadow.sm]}>
            <View style={styles.cardRow}>
              <View style={styles.cardIcon}>
                <Ionicons name="videocam" size={24} color={Semantic.colorBrand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>CCTV 있는 축사 수</Text>
                <Text style={styles.cardHint}>연동 가능한 축사 개수</Text>
              </View>
            </View>
            <Stepper value={cctvBarnCount} onChange={setCctvBarnCount} />
            {cctvBarnCount === 0 && (
              <Text style={styles.cctvNote}>
                CCTV가 없어도 스마트폰으로 직접 촬영해서 기록할 수 있어요
              </Text>
            )}
          </View>

          {/* 완료 버튼 */}
          <TouchableOpacity
            style={[styles.doneBtn, saving && { opacity: 0.6 }]}
            onPress={handleDone}
            activeOpacity={0.85}
            disabled={saving}
          >
            {saving ? (
              <Text style={styles.doneBtnText}>저장 중...</Text>
            ) : (
              <>
                <Text style={styles.doneBtnText}>시작하기</Text>
                <Ionicons name="arrow-forward" size={20} color={Semantic.fgOnBrand} />
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const stepper = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.s4,
    marginTop: Spacing.s3,
  },
  btn: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Semantic.borderDefault,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Semantic.bgSurface,
  },
  val: {
    width: 60,
    fontSize: 28,
    fontWeight: '700',
    color: Semantic.fgDefault,
    textAlign: 'center',
  },
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  content: {
    padding: Spacing.s5,
    paddingBottom: Spacing.s10,
    gap: Spacing.s5,
  },

  header: {
    alignItems: 'center',
    paddingTop: Spacing.s6,
    paddingBottom: Spacing.s3,
    gap: Spacing.s3,
  },
  headerIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Semantic.colorBrandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.h2Size,
    fontWeight: '800',
    color: Semantic.fgDefault,
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  headerSub: {
    fontSize: Typography.bodySize,
    color: Semantic.fgSubtle,
    textAlign: 'center',
    lineHeight: Typography.bodyLine,
  },

  section: {
    gap: Spacing.s3,
  },
  sectionTitle: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgDefault,
  },
  sectionHint: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: -Spacing.s2,
  },

  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },   // 06_select_grid 2열 타일
  typeTile: {
    width: '48.6%', minHeight: 104,
    borderRadius: 16, borderWidth: 1.5,
    borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface,
    alignItems: 'flex-start', justifyContent: 'space-between', gap: 8,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4,
    position: 'relative',
  },
  typeTileOn: { borderColor: Semantic.colorBrand, borderWidth: 2, backgroundColor: Semantic.colorBrandTint },
  typeEmoji: { fontSize: 34, lineHeight: 42 },
  typeLabel: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  typeLabelOn: { color: Semantic.colorBrandStrong },
  typeBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Semantic.colorBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },

  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: Spacing.s5,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.s3,
  },
  cardIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Semantic.colorBrandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: Typography.bodyLgSize - 1,
    fontWeight: '700',
    color: Semantic.fgDefault,
  },
  cardHint: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
  },
  countInput: {
    height: Size.hitMin,
    borderWidth: 1.5,
    borderColor: Semantic.borderDefault,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s4,
    fontSize: Typography.h3Size,
    fontWeight: '700',
    color: Semantic.fgDefault,
    backgroundColor: Semantic.bgCanvas,
    marginTop: Spacing.s2,
    textAlign: 'center',
  },
  cctvNote: {
    fontSize: Typography.captionSize,
    color: Semantic.statusInfo,
    lineHeight: Typography.captionLine,
    marginTop: Spacing.s1,
  },

  doneBtn: {
    height: Size.hitCta,
    backgroundColor: Semantic.colorBrand,
    borderRadius: Radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
    marginTop: Spacing.s2,
  },
  doneBtnText: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgOnBrand,
    letterSpacing: -0.3,
  },
});
