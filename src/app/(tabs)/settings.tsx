import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RecordRow from '../../components/common/RecordRow';
import { Semantic, Typography, Spacing, Radius, Shadow, Colors } from '../../lib/theme';
import { useAuth } from '../../lib/auth';
import { useFontSize, FontSizeKey } from '../../lib/font-size';

const FONT_OPTIONS: { key: FontSizeKey; label: string; size: number }[] = [
  { key: 'small',  label: '보통',    size: 16 },
  { key: 'medium', label: '크게',    size: 20 },
  { key: 'large',  label: '더 크게', size: 24 },
];

export default function SettingsScreen() {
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
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>설정</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 프로필 카드 */}
        <View style={[styles.profileCard, Shadow.sm]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{userName?.charAt(0) ?? '농'}</Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{userName}</Text>
            <Text style={styles.profileSub}>농장주</Text>
          </View>
        </View>

        {/* 글자 크기 */}
        <View>
          <Text style={styles.sectionLabel}>글자 크기 — 보기 편한 크기로 맞춰 주세요</Text>
          <View style={[styles.fontCard, Shadow.sm]}>
            {FONT_OPTIONS.map(opt => {
              const active = fontSize === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.fontBtn,
                    active ? styles.fontBtnActive : styles.fontBtnIdle,
                  ]}
                  onPress={() => setFontSize(opt.key)}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.fontBtnText,
                      { fontSize: opt.size },
                      active ? styles.fontBtnTextActive : styles.fontBtnTextIdle,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.fontPreview, { fontSize: Typography.bodySize * scale }]}>
            미리보기: 오늘도 방역 기록을 남겨볼까요?
          </Text>
        </View>

        {/* 설정 메뉴 */}
        <View style={[styles.menuCard, Shadow.sm]}>
          <RecordRow
            iconName="notifications"
            iconAccent="forest"
            title="알림 설정"
            sub="긴급 알림, 일일 알림"
            onPress={() => router.push('/notification-settings' as any)}
          />
          <RecordRow
            iconName="book"
            iconAccent="forest"
            title="전화번호부"
            sub="수의사, 가족, 방역관 등 연락처 관리"
            onPress={() => router.push('/contacts' as any)}
          />
          <RecordRow
            iconName="people"
            iconAccent="forest"
            title="가족 연결"
            sub={familyName ? `${familyName}${familyPhone ? ` · ${familyPhone}` : ''}` : '등록된 가족 없음'}
            onPress={() => router.push('/family-connect' as any)}
          />
          <RecordRow
            iconName="call"
            iconAccent="forest"
            title="비상 연락처"
            sub={emergencyName ? `${emergencyName}${emergencyPhone ? ` · ${emergencyPhone}` : ''}` : '등록된 연락처 없음'}
            onPress={() => router.push('/emergency-contact' as any)}
          />
          <RecordRow
            iconName="help-circle"
            iconAccent="info"
            title="도움말"
            onPress={() => router.push('/help' as any)}
          />
          <RecordRow
            iconName="play-circle"
            iconAccent="info"
            title="앱 소개 다시 보기"
            sub="처음 실행 때 나왔던 소개 화면"
            isLast
            onPress={handleReplayOnboarding}
          />
        </View>

        {/* 로그아웃 */}
        <TouchableOpacity style={styles.logoutBtn} onPress={logout} activeOpacity={0.8}>
          <Ionicons name="log-out-outline" size={22} color={Semantic.statusDanger} />
          <Text style={styles.logoutText}>로그아웃</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Semantic.bgCanvas,
  },
  header: {
    height: 64,
    justifyContent: 'center',
    paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  headerTitle: {
    fontSize: Typography.h3Size,
    fontWeight: Typography.h3Weight,
    color: Semantic.fgDefault,
    letterSpacing: -0.3,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: Spacing.s5,
    paddingBottom: Spacing.s10,
    gap: Spacing.s5,
  },

  /* 프로필 */
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: Semantic.bgSurface,
    borderRadius: 20,
    padding: Spacing.s5,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Semantic.colorBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 28,
    fontWeight: '700',
    color: Semantic.fgOnBrand,
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: Typography.h3Size,
    fontWeight: '700',
    color: Semantic.fgDefault,
  },
  profileSub: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
  },

  /* 글자 크기 */
  sectionLabel: {
    fontSize: Typography.captionSize,
    fontWeight: '700',
    color: Semantic.fgSubtle,
    letterSpacing: 0.5,
    paddingHorizontal: Spacing.s1,
    paddingBottom: Spacing.s2,
  },
  fontPreview: {
    color: Semantic.fgSubtle,
    paddingHorizontal: Spacing.s1,
    paddingTop: Spacing.s2,
  },
  fontCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: 18,
  },
  fontBtn: {
    flex: 1,
    height: 72,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fontBtnActive: {
    borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.colorBrandSoft,
  },
  fontBtnIdle: {
    borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface,
  },
  fontBtnText: {
    fontWeight: '700',
  },
  fontBtnTextActive: {
    color: Semantic.colorBrandStrong,
  },
  fontBtnTextIdle: {
    color: Semantic.fgMuted,
  },

  /* 메뉴 */
  menuCard: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: Semantic.bgSurface,
  },

  /* 로그아웃 */
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderRadius: Radius.sm,
    borderWidth: 2,
    borderColor: Semantic.statusDangerBg,
    backgroundColor: Semantic.bgSurface,
  },
  logoutText: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.statusDanger,
  },
});
