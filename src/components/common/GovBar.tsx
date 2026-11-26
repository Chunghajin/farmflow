import { View, Text, StyleSheet } from 'react-native';
import { Semantic, Size, Typography } from '../../lib/theme';

export default function GovBar() {
  return (
    <View style={styles.container}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>정부</Text>
      </View>
      <Text style={styles.label}>농림축산식품부 방역본부</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: Size.barGov,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    backgroundColor: Semantic.colorGov,
  },
  badge: {
    width: 22,
    height: 22,
    borderRadius: 4,
    backgroundColor: Semantic.bgSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: Semantic.colorGov,
  },
  label: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    color: Semantic.fgOnGov,
    letterSpacing: 0.1,
  },
});
