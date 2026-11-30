// 공개 데모 계정 안내 (데모 계정으로 로그인했을 때만 보임) — 2026-11-30
// 데모 계정은 로그인 화면에 아이디·비밀번호가 공개돼 있어 누구나 기록을 볼 수 있다.
// 쓰는 곳: 촬영(camera, guided-capture, captured), 연락처(contacts, emergency-contact), 가족 연결(family-connect)
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/auth';
import { Semantic, Typography, Spacing, Radius } from '../../lib/theme';

export const DEMO_NOTICE = '공개 데모 계정이에요. 실제 사진·연락처는 넣지 마세요';

// dark: 카메라처럼 어두운 화면 위에 띄울 때
export default function DemoAccountNotice({ dark = false, style }: { dark?: boolean; style?: StyleProp<ViewStyle> }) {
  const { isDemo } = useAuth();
  if (!isDemo) return null;
  return (
    <View style={[st.box, dark && st.boxDark, style]} accessibilityRole="alert">
      <Ionicons name="people-outline" size={18} color={dark ? Semantic.fgOnBrand : Semantic.statusCaution} />
      <Text style={[st.text, dark && st.textDark]}>{DEMO_NOTICE}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  box: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.s2,
    backgroundColor: Semantic.statusCautionBg, borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
  },
  boxDark: { backgroundColor: Semantic.overlay },
  text: { flex: 1, fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.statusCaution, lineHeight: 22 },
  textDark: { color: Semantic.fgOnBrand },
});
