import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { useFontSize, useScaledStyles } from '../../lib/font-size';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Radius, Spacing, Typography } from '../../lib/theme';

// 홈 큰 타일(2026-11-30 개편): 흰 타일 + 초록 아이콘 + 굵은 제목. 색칠한 타일은 없앴다.
// tone은 예전 호출과 맞추려고 남겨 두었고 모양에는 쓰지 않는다(강조색은 초록 하나).
type Tone = 'brand' | 'accent' | 'success' | 'warm' | 'gov';

type Props = {
  size?: 'hero' | 'half' | 'third';
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  sub?: string;
  tone?: Tone;
  onPress?: () => void;
};

export default function BigTile({ size = 'half', icon, title, sub, onPress }: Props) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const { scale } = useFontSize();
  const third = size === 'third';
  const hero = size === 'hero';

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
      style={[styles.container, third ? styles.third : hero ? styles.hero : styles.half]}
    >
      <View style={[styles.iconBox, third && styles.iconBoxThird]}>
        <Ionicons name={icon} size={Math.round((third ? 30 : 32) * Math.min(scale, 1.3))} color={Semantic.colorBrand} />
      </View>
      <View style={third ? styles.textThird : undefined}>
        <Text style={[styles.title, third && styles.titleThird]}>{title}</Text>
        {sub && !third && <Text style={styles.sub}>{sub}</Text>}
      </View>
    </TouchableOpacity>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
  },
  hero: { padding: Spacing.s6, gap: Spacing.s5, minHeight: 180 },
  half: { padding: Spacing.s5, gap: Spacing.s4, minHeight: 150 },
  third: {
    paddingVertical: Spacing.s5, paddingHorizontal: Spacing.s2,
    gap: Spacing.s3, minHeight: 148, alignItems: 'center', justifyContent: 'center',
  },
  iconBox: {
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: Semantic.colorBrandSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  iconBoxThird: { width: 60, height: 60, borderRadius: 30 },
  textThird: { alignItems: 'center' },
  title: {
    fontSize: Typography.h3Size, lineHeight: Typography.h3Line,
    fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.2,
  },
  titleThird: { fontSize: Typography.bodySize, lineHeight: 24, textAlign: 'center' },
  sub: {
    fontSize: Typography.captionSize, lineHeight: Typography.captionLine,
    fontWeight: '500', color: Semantic.fgSubtle, marginTop: 4,
  },
});
