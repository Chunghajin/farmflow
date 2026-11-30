import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useScaledStyles } from '../../lib/font-size';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography } from '../../lib/theme';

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
    <TouchableOpacity onPress={onMore} style={styles.container} activeOpacity={0.8}>
      <View style={styles.iconBox}>
        <Ionicons name="megaphone" size={18} color={Semantic.fgOnGov} />
      </View>
      <View style={styles.textBox}>
        <Text style={styles.label}>공지사항</Text>
        <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
      </View>
      <View style={styles.more}>
        <Text style={styles.moreText}>더보기</Text>
        <Ionicons name="chevron-forward" size={14} color={Semantic.colorGov} />
      </View>
    </TouchableOpacity>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: Semantic.colorGovSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#D0E1F8',
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: Semantic.colorGov,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textBox: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: Semantic.colorGov,
    letterSpacing: 0.2,
  },
  title: {
    fontSize: Typography.labelSize - 1,
    fontWeight: '600',
    color: Semantic.fgDefault,
    marginTop: 1,
  },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  moreText: {
    fontSize: 14,
    fontWeight: '600',
    color: Semantic.colorGov,
  },
});
