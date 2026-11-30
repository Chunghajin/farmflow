import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Radius, Spacing } from '../../lib/theme';
import { useScaledStyles } from '../../lib/font-size';
import { StatusLabel, InfoBox, Tone } from './ui';

type Status = 'safe' | 'due' | 'alert';

type Props = {
  name: string;
  kind: string;
  head: number;
  status: Status;
  lastClean: string;
  onPress?: () => void;
};

const BADGE: Record<Status, { tone: Tone; label: string }> = {
  safe:  { tone: 'brand',   label: '소독 완료' },
  due:   { tone: 'caution', label: '소독 필요' },
  alert: { tone: 'danger',  label: '점검 필요' },
};

// 축사 카드(2026-11-30 개편): 상태 라벨 → 축사 이름 → 회색 정보 박스
export default function BarnCard({ name, kind, head, status, lastClean, onPress }: Props) {
  const styles = useScaledStyles(baseStyles);
  const badge = BADGE[status];

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${badge.label}`}
    >
      <View style={styles.topRow}>
        <StatusLabel tone={badge.tone}>{badge.label}</StatusLabel>
        <Ionicons name="chevron-forward" size={22} color={Semantic.fgSubtle} />
      </View>
      <View>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.kind}>{kind}</Text>
      </View>
      <InfoBox style={styles.infoRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cleanLabel}>두수</Text>
          <Text style={styles.cleanValue}>{head}두</Text>
        </View>
        <View style={{ flex: 2 }}>
          <Text style={styles.cleanLabel}>마지막 소독</Text>
          <Text style={styles.cleanValue}>{lastClean}</Text>
        </View>
      </InfoBox>
    </TouchableOpacity>
  );
}

const baseStyles = StyleSheet.create({
  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    padding: Spacing.s5,
    gap: Spacing.s3,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  name: {
    fontSize: Typography.h2Size,
    lineHeight: Typography.h2Line,
    fontWeight: '800',
    color: Semantic.fgDefault,
  },
  kind: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
  },
  infoRow: { flexDirection: 'row', gap: Spacing.s4 },
  cleanLabel: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
  },
  cleanValue: {
    fontSize: Typography.bodySize,
    fontWeight: '700',
    color: Semantic.fgDefault,
    marginTop: 2,
  },
});
