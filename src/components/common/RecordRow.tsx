import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography } from '../../lib/theme';
import { useScaledStyles } from '../../lib/font-size';

type Accent = 'forest' | 'info' | 'caution' | 'danger';

type Props = {
  iconName: keyof typeof Ionicons.glyphMap;
  iconAccent?: Accent;
  title: string;
  sub?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  isLast?: boolean;
};

const ACCENT: Record<Accent, { bg: string; fg: string }> = {
  forest:  { bg: Semantic.colorBrandSoft, fg: Semantic.colorBrand },
  info:    { bg: Semantic.statusInfoBg,   fg: Semantic.statusInfo },
  caution: { bg: Semantic.statusCautionBg, fg: Semantic.statusCaution },
  danger:  { bg: Semantic.statusDangerBg,  fg: Semantic.statusDanger },
};

export default function RecordRow({ iconName, iconAccent = 'forest', title, sub, right, onPress, isLast }: Props) {
  const styles = useScaledStyles(baseStyles);
  const { bg, fg } = ACCENT[iconAccent];

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[styles.row, !isLast && styles.border]}
    >
      <View style={[styles.iconBox, { backgroundColor: bg }]}>
        <Ionicons name={iconName} size={26} color={fg} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      </View>
      {right ?? <Ionicons name="chevron-forward" size={20} color={Semantic.fgSubtle} />}
    </TouchableOpacity>
  );
}

const baseStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 72,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Semantic.bgSurface,
  },
  border: {
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: Typography.bodySize,
    lineHeight: 26,
    fontWeight: '600',
    color: Semantic.fgDefault,
  },
  sub: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
  },
});
