import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Semantic, Typography, Radius, Shadow } from '../../lib/theme';

type Status = 'safe' | 'due' | 'alert';

type Props = {
  name: string;
  kind: string;
  head: number;
  status: Status;
  lastClean: string;
  onPress?: () => void;
};

const BADGE: Record<Status, { bg: string; fg: string; label: string }> = {
  safe:  { bg: Semantic.statusSuccessBg, fg: Semantic.statusSuccess, label: '소독 완료' },
  due:   { bg: Semantic.statusCautionBg, fg: Semantic.statusCaution, label: '소독 필요' },
  alert: { bg: Semantic.statusDangerBg,  fg: Semantic.statusDanger,  label: '점검 필요' },
};

export default function BarnCard({ name, kind, head, status, lastClean, onPress }: Props) {
  const badge = BADGE[status];

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[styles.card, Shadow.sm]}
    >
      {/* 이름 + 상태 뱃지 */}
      <View style={styles.topRow}>
        <View>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.kind}>{kind}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
          <View style={[styles.dot, { backgroundColor: badge.fg }]} />
          <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
        </View>
      </View>

      {/* 두수 + 마지막 소독 */}
      <View style={styles.bottomRow}>
        <View>
          <Text style={styles.headNum}>{head}</Text>
          <Text style={styles.headLabel}>두수</Text>
        </View>
        <View style={styles.cleanBox}>
          <Text style={styles.cleanLabel}>마지막 소독</Text>
          <Text style={styles.cleanValue}>{lastClean}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: 18,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  name: {
    fontSize: Typography.h3Size,
    fontWeight: '700',
    color: Semantic.fgDefault,
  },
  kind: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 14,
    fontWeight: '700',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 24,
  },
  headNum: {
    fontSize: 32,
    fontWeight: '700',
    color: Semantic.fgDefault,
    lineHeight: 36,
  },
  headLabel: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
  },
  cleanBox: {
    flex: 1,
  },
  cleanLabel: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
  },
  cleanValue: {
    fontSize: Typography.labelSize,
    fontWeight: '600',
    color: Semantic.fgMuted,
    marginTop: 2,
  },
});
