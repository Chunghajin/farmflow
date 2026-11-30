import { ScrollView, View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

type ActionItem = {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
};

const ACTIONS: ActionItem[] = [
  { icon: 'car',     text: '출입 차량을 모두 통제해 주세요' },
  { icon: 'people',  text: '오늘 외부 방문자를 받지 마세요' },
  { icon: 'water',   text: '축사 입구에 생석회를 보강해 주세요' },
  { icon: 'call',    text: '의심 증상 발견 시 1588-9060' },
];

export default function OutbreakScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} style={styles.backBtn} accessibilityLabel="뒤로">
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>긴급 알림</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 긴급 경보 카드 */}
        <View style={styles.alertCard}>
          <Ionicons name="bug" size={48} color={Semantic.fgOnBrand} />
          <Text style={styles.alertTag}>ASF · 아프리카돼지열병</Text>
          <Text style={styles.alertTitle}>{'반경 3km 이내\n발생 신고'}</Text>
          <Text style={styles.alertTime}>오늘 오전 7시 12분 · 충북 음성군 농장</Text>
        </View>

        {/* 지금 해야 할 일 */}
        <View style={[styles.actionCard, Shadow.sm]}>
          <Text style={styles.actionTitle}>지금 해야 할 일</Text>
          {ACTIONS.map(item => (
            <View key={item.icon} style={styles.actionRow}>
              <View style={styles.actionIcon}>
                <Ionicons name={item.icon} size={24} color={Semantic.statusDanger} />
              </View>
              <Text style={styles.actionText}>{item.text}</Text>
            </View>
          ))}
        </View>

        {/* 방역본부 전화 버튼 */}
        <TouchableOpacity
          style={styles.callBtn}
          activeOpacity={0.85}
          onPress={() => Linking.openURL('tel:15889060')}
        >
          <Ionicons name="call" size={22} color={Semantic.fgOnBrand} />
          <Text style={styles.callBtnText}>방역본부에 전화하기</Text>
        </TouchableOpacity>

        {/* 확인 버튼 */}
        <TouchableOpacity
          style={styles.dismissBtn}
          activeOpacity={0.75}
          onPress={() => router.back()}
        >
          <Text style={styles.dismissBtnText}>확인했어요</Text>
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
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: {
    width: 48,
    height: 48,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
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
    gap: Spacing.s4,
  },

  /* 긴급 경보 */
  alertCard: {
    backgroundColor: Semantic.statusDanger,
    borderRadius: 20,
    padding: 24,
    gap: 8,
  },
  alertTag: {
    fontSize: 14,
    fontWeight: '700',
    color: Semantic.fgOnBrand,
    letterSpacing: 1.2,
    opacity: 0.85,
  },
  alertTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: Semantic.fgOnBrand,
    lineHeight: 34,
  },
  alertTime: {
    fontSize: Typography.captionSize,
    color: Semantic.fgOnBrand,
    opacity: 0.92,
    marginTop: 6,
  },

  /* 해야 할 일 */
  actionCard: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: Spacing.s5,
    gap: 14,
  },
  actionTitle: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgDefault,
    marginBottom: 2,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  actionIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.sm,
    backgroundColor: Semantic.statusDangerBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionText: {
    flex: 1,
    fontSize: Typography.labelSize,
    fontWeight: '600',
    color: Semantic.fgDefault,
  },

  /* 버튼 */
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 64,
    borderRadius: Radius.sm,
    backgroundColor: Semantic.colorBrand,
  },
  callBtnText: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgOnBrand,
  },
  dismissBtn: {
    height: 64,
    borderRadius: Radius.sm,
    borderWidth: 2,
    borderColor: Semantic.borderDefault,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissBtnText: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgMuted,
  },
});
