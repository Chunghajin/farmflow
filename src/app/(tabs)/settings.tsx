import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius } from '../../lib/theme';
import { useAuth } from '../../lib/auth';
import { useFontSize, useScaledStyles, FontSizeKey } from '../../lib/font-size';
import { Card, ServiceGrid, SectionTitle, ListRow } from '../../components/common/ui';

const FONT_OPTIONS: { key: FontSizeKey; label: string; size: number }[] = [
  { key: 'small',  label: '보통',    size: 16 },
  { key: 'medium', label: '크게',    size: 20 },
  { key: 'large',  label: '더 크게', size: 24 },
];

// 설정(2026-11-30 개편 2차, 05_mypage): 이름 → 초록 큰 바 → 자주 찾는 서비스(4열 이모지) → 글자 크기 → 구분선 목록
export default function SettingsScreen() {
  const styles = useScaledStyles(baseStyles);
  const router = useRouter();
  const { fontSize, setFontSize, scale } = useFontSize();
  const { logout, userName } = useAuth();
  const [emergencyName,  setEmergencyName]  = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [familyName,     setFamilyName]     = useState('');
  const [familyPhone,    setFamilyPhone]    = useState('');

  useFocusEffect(
    useCallback(() => {
      AsyncStorage.multiGet(['emergency_name', 'emergency_phone', 'family_name', 'family_phone'])
        .then(([en, ep, fn, fp]) => {
          setEmergencyName(en[1] ?? '');
          setEmergencyPhone(ep[1] ?? '');
          setFamilyName(fn[1] ?? '');
          setFamilyPhone(fp[1] ?? '');
        });
    }, [])
  );

  // 소개 슬라이드는 feature-intro에 있다(onboarding은 로고와 "시작하기"만 있는 첫 화면).
  // 예전에는 onboarding_done을 지우고 /onboarding으로 보내서 슬라이드 없이 "시작하기" → 로그인 → 홈으로 갔다.
  // 저장값은 건드리지 않고 다시 보기 모드(replay=1)로 연다. 끝나면 이 화면으로 돌아온다
  const handleReplayOnboarding = () => {
    router.push('/feature-intro?replay=1' as any);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{userName}님</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 초록 큰 바(05 "내 예약내역") */}
        <TouchableOpacity
          style={styles.blueBar}
          onPress={() => router.push('/(tabs)/barns' as any)}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel="내 농장 정보, 축사 관리"
        >
          <Text style={styles.blueBarText}>내 농장 정보</Text>
          <Ionicons name="chevron-forward" size={28} color={Semantic.fgOnBrand} />
        </TouchableOpacity>

        {/* 자주 찾는 서비스(05) */}
        <Card outlined style={styles.serviceCard}>
          <SectionTitle small>자주 찾는 서비스</SectionTitle>
          <ServiceGrid
            columns={4}
            items={[
              { key: 'notif',   emoji: '🔔', label: '알림 설정',  onPress: () => router.push('/notification-settings' as any) },
              { key: 'contact', emoji: '📞', label: '연락처',     onPress: () => router.push('/contacts' as any) },
              { key: 'family',  emoji: '👨‍👩‍👧', label: '가족 연결',  onPress: () => router.push('/family-connect' as any) },
              { key: 'sos',     emoji: '🚨', label: '비상 연락처', onPress: () => router.push('/emergency-contact' as any) },
              { key: 'barns',   emoji: '🏠', label: '축사 관리',  onPress: () => router.push('/(tabs)/barns' as any) },
              { key: 'notice',  emoji: '📢', label: '공지사항',   onPress: () => router.push('/notices' as any) },
              { key: 'intro',   emoji: '📖', label: '앱 소개',    onPress: handleReplayOnboarding },
              { key: 'tour',    emoji: '🔦', label: '화면 안내',  onPress: () => router.push('/(tabs)?tour=1' as any) },
              { key: 'help',    emoji: '❓', label: '도움말',     onPress: () => router.push('/help' as any) },
            ]}
          />
        </Card>

        {/* 글자 크기(05 "포인트 혜택" 카드 모양) */}
        <Card outlined style={styles.fontCard}>
          <SectionTitle small>글자 크기</SectionTitle>
          <Text style={styles.fontHint}>보기 편한 크기로 맞춰 주세요</Text>
          <View style={styles.fontRow}>
            {FONT_OPTIONS.map(opt => {
              const active = fontSize === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.fontBtn, active && styles.fontBtnActive]}
                  onPress={() => setFontSize(opt.key)}
                  activeOpacity={0.75}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.fontBtnText, { fontSize: opt.size }, active && styles.fontBtnTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.fontPreview, { fontSize: Typography.bodySize * scale }]}>
            미리보기: 오늘도 방역 기록을 남겨볼까요?
          </Text>
        </Card>

        {/* 구분선 목록(05 "진료 정보 · 진료리뷰") */}
        <View>
          <Text style={styles.groupLabel}>연락처</Text>
          <ListRow
            emoji="👨‍👩‍👧"
            title="가족 연결"
            sub={familyName ? `${familyName}${familyPhone ? ` · ${familyPhone}` : ''}` : '등록된 가족 없음'}
            onPress={() => router.push('/family-connect' as any)}
          />
          <ListRow
            emoji="🚨"
            title="비상 연락처"
            sub={emergencyName ? `${emergencyName}${emergencyPhone ? ` · ${emergencyPhone}` : ''}` : '등록된 연락처 없음'}
            onPress={() => router.push('/emergency-contact' as any)}
            divider={false}
          />
        </View>

        <View>
          <Text style={styles.groupLabel}>계정</Text>
          <ListRow emoji="🚪" title="로그아웃" titleColor={Semantic.statusDanger} onPress={logout} right={<View />} divider={false} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgSurface },
  header: { minHeight: 64, justifyContent: 'center', paddingHorizontal: Spacing.s4 },
  headerTitle: { fontSize: Typography.h3Size + 1, lineHeight: 30, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.4 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s2, paddingBottom: Spacing.s10, gap: Spacing.s3 },

  blueBar: {
    minHeight: 64, borderRadius: Radius.md, backgroundColor: Semantic.colorBrand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.s5,
  },
  blueBarText: { fontSize: Typography.bodyLgSize, lineHeight: 28, fontWeight: '700', color: Semantic.fgOnBrand },

  serviceCard: { gap: Spacing.s5 },

  fontCard: { gap: Spacing.s3 },
  fontHint: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: -Spacing.s2 },
  fontRow: { flexDirection: 'row', gap: Spacing.s2 },
  fontBtn: {
    flex: 1, minHeight: 60, borderRadius: 14, borderWidth: 1.5, borderColor: Semantic.borderDefault,
    alignItems: 'center', justifyContent: 'center', backgroundColor: Semantic.bgSurface,
  },
  fontBtnActive: { borderColor: Semantic.colorBrand, borderWidth: 2, backgroundColor: Semantic.colorBrandTint },
  fontBtnText: { fontWeight: '600', color: Semantic.fgMuted },
  fontBtnTextActive: { color: Semantic.colorBrandStrong, fontWeight: '800' },
  fontPreview: { color: Semantic.fgSubtle, lineHeight: 30 },

  groupLabel: { fontSize: Typography.captionSize + 1, lineHeight: 24, color: Semantic.fgSubtle, marginTop: Spacing.s4, marginBottom: Spacing.s1 },
});
