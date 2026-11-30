import { useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { fetchBarn } from '../lib/db';
import { Semantic, Typography, Spacing, Radius, Shadow, Size } from '../lib/theme';

type KindKey = '소' | '돼지' | '닭' | '오리' | '염소·양' | '기타';

const KINDS: { key: KindKey; emoji: string }[] = [
  { key: '소',    emoji: '🐄' },
  { key: '돼지',  emoji: '🐷' },
  { key: '닭',    emoji: '🐔' },
  { key: '오리',  emoji: '🦆' },
  { key: '염소·양', emoji: '🐐' },
  { key: '기타',  emoji: '🐾' },
];

export default function EditBarnScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loading,   setLoading]   = useState(true);
  const [name,      setName]      = useState('');
  const [kind,      setKind]      = useState<KindKey>('소');
  const [headCount, setHeadCount] = useState('');
  const [address,   setAddress]   = useState('');
  const [farmCode,  setFarmCode]  = useState('');
  const [saving,    setSaving]    = useState(false);
  // 입력 안내는 화면 안에 보여 준다. Alert.alert는 웹에서 뜨지 않아 이름을 비우면 아무 반응이 없어 보였다(QA J, 2026-11-30)
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    fetchBarn(id).then(barn => {
      if (!barn) return;
      setName(barn.name);
      setKind((barn.kind as KindKey) || '소');
      setHeadCount(String(barn.head_count));
      setAddress(barn.address ?? '');
      setFarmCode(barn.farm_code ?? '');
    }).finally(() => setLoading(false));
  }, [id]);

  const handleSave = async () => {
    if (!name.trim()) {
      setFormError('축사 이름을 입력해 주세요.');
      return;
    }
    const count = parseInt(headCount, 10);
    if (!headCount.trim() || isNaN(count) || count < 1) {
      setFormError('사육 마릿수를 1 이상 숫자로 입력해 주세요.');
      return;
    }

    setFormError(null);
    setSaving(true);
    const { error } = await supabase.from('barns').update({
      name:       name.trim(),
      kind,
      head_count: count,
      address:    address.trim() || null,
      farm_code:  farmCode.trim() || null,
    }).eq('id', id!);

    if (error) {
      setSaving(false);
      setFormError('저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
      return;
    }

    router.back();
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>축사 수정</Text>
          <View style={{ width: 44 }} />
        </View>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>축사 수정</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {/* 축사 이름 */}
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.label}>축사 이름</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={t => { setName(t); setFormError(null); }}
              placeholder="예: 1번 축사, 돼지 A동"
              placeholderTextColor={Semantic.fgPlaceholder}
              maxLength={20}
            />
          </View>

          {/* 주요 축종 */}
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.label}>주요 축종</Text>
            <View style={styles.kindGrid}>
              {KINDS.map(({ key, emoji }) => {
                const on = kind === key;
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.kindTile, on && styles.kindTileOn]}
                    onPress={() => setKind(key)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.kindEmoji}>{emoji}</Text>
                    <Text style={[styles.kindLabel, on && styles.kindLabelOn]}>{key}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 사육두수 */}
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.label}>사육두수 (마리)</Text>
            <TextInput
              style={[styles.input, styles.countInput]}
              value={headCount}
              onChangeText={t => { setHeadCount(t); setFormError(null); }}
              placeholder="예: 200"
              placeholderTextColor={Semantic.fgPlaceholder}
              keyboardType="number-pad"
              maxLength={8}
            />
          </View>

          {/* 농장 주소 + 농장 코드 */}
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.label}>농장 주소 <Text style={styles.optional}>(선택)</Text></Text>
            <TextInput
              style={styles.input}
              value={address}
              onChangeText={setAddress}
              placeholder="예: 경기도 안성시 일죽면 123"
              placeholderTextColor={Semantic.fgPlaceholder}
              maxLength={80}
            />
            <Text style={[styles.label, { marginTop: 4 }]}>농장 코드 <Text style={styles.optional}>(선택)</Text></Text>
            <TextInput
              style={styles.input}
              value={farmCode}
              onChangeText={setFarmCode}
              placeholder="예: 12-가나-0001"
              placeholderTextColor={Semantic.fgPlaceholder}
              autoCapitalize="none"
              maxLength={30}
            />
            <Text style={styles.helpText}>법정 양식 PDF에 자동으로 채워집니다</Text>
          </View>

          {/* 저장 */}
          {formError && (
            <View style={styles.formError} accessibilityRole="alert">
              <Ionicons name="alert-circle" size={18} color={Semantic.statusDanger} />
              <Text style={styles.formErrorText}>{formError}</Text>
            </View>
          )}
          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            <Ionicons name={saving ? 'hourglass' : 'checkmark-circle'} size={22} color={Semantic.fgOnBrand} />
            <Text style={styles.saveBtnText}>{saving ? '저장 중...' : '수정 완료'}</Text>
          </TouchableOpacity>

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },

  content: { padding: Spacing.s5, gap: Spacing.s4, paddingBottom: Spacing.s10 },

  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: Spacing.s5,
    gap: Spacing.s3,
  },
  label: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  optional: { fontSize: Typography.captionSize, fontWeight: '400', color: Semantic.fgSubtle },
  helpText: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },

  input: {
    height: Size.hitMin,
    borderWidth: 1.5,
    borderColor: Semantic.borderDefault,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s4,
    fontSize: Typography.bodySize,
    color: Semantic.fgDefault,
    backgroundColor: Semantic.bgCanvas,
  },
  countInput: { textAlign: 'center', fontSize: Typography.h3Size, fontWeight: '700' },

  kindGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },   // 06_select_grid 2열 타일
  kindTile: {
    width: '48.6%', minHeight: 104,
    borderRadius: 16, borderWidth: 1.5,
    borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface,
    alignItems: 'flex-start', justifyContent: 'space-between', gap: 8,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4,
    position: 'relative',
  },
  kindTileOn: { borderColor: Semantic.colorBrand, borderWidth: 2, backgroundColor: Semantic.colorBrandTint },
  kindEmoji: { fontSize: 34, lineHeight: 42 },
  kindLabel: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  kindLabelOn: { color: Semantic.colorBrandStrong },

  formError: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.md, padding: Spacing.s3,
  },
  formErrorText: { flex: 1, fontSize: Typography.bodySize - 2, fontWeight: '600', color: Semantic.statusDanger },
  saveBtn: {
    height: Size.hitCta, backgroundColor: Semantic.colorBrand,
    borderRadius: Radius.lg, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: Spacing.s2,
    marginTop: Spacing.s2,
  },
  saveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
});
