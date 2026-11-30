import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useScaledStyles } from '../../lib/font-size';
import { Semantic, Typography, Radius, Spacing } from '../../lib/theme';

// 공지사항 배너(2026-11-30 개편 2차, 01_home 가운데 배너): 흰 배너에 회색 윗줄 + 굵은 제목, 오른쪽 큰 이모지.
type Props = {
  items: { title: string }[];
  onMore?: () => void;
};

export default function NoticeBar({ items = [], onMore }: Props) {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => setIdx(i => (i + 1) % items.length), 4500);
    return () => clearInterval(t);
  }, [items.length]);

  const item = items[idx];
  if (!item) return null;

  return (
    <TouchableOpacity onPress={onMore} style={styles.container} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`공지사항: ${item.title}`}>
      <View style={styles.textBox}>
        <Text style={styles.label}>공지사항 {items.length > 1 ? `${idx + 1}/${items.length}` : ''}</Text>
        <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
      </View>
      <Text style={styles.emoji}>📢</Text>
    </TouchableOpacity>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.s3,
    minHeight: 84,
    paddingHorizontal: Spacing.s5,
    paddingVertical: Spacing.s4,
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
  },
  textBox: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle },
  title: { fontSize: Typography.bodySize, lineHeight: 25, fontWeight: '700', color: Semantic.colorBrandStrong },
  emoji: { fontSize: 40 },
});
