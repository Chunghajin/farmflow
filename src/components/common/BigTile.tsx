import { TouchableOpacity, Text, StyleSheet } from 'react-native';
import { useScaledStyles } from '../../lib/font-size';
import { Semantic, Radius, Spacing, Typography } from '../../lib/theme';

// 홈 정사각 타일(2026-11-30 개편 2차, 01_home "병원/약국 찾기"): 흰 타일, 큰 컬러 이모지, 가운데 굵은 두 줄 제목.
type Props = {
  emoji: string;
  title: string;
  onPress?: () => void;
};

export default function BigTile({ emoji, title, onPress }: Props) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={title.replace('\n', ' ')}
      style={styles.tile}
    >
      <Text style={styles.emoji}>{emoji}</Text>
      <Text style={styles.title}>{title}</Text>
    </TouchableOpacity>
  );
}

const baseStyles = StyleSheet.create({
  tile: {
    width: '100%',
    minHeight: 124,
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
    paddingVertical: Spacing.s4,
    paddingHorizontal: Spacing.s1,
  },
  emoji: { fontSize: 40, lineHeight: 50 },
  title: {
    fontSize: Typography.bodySize, lineHeight: 24,
    fontWeight: '700', color: Semantic.fgDefault, textAlign: 'center', letterSpacing: -0.3,
  },
});
