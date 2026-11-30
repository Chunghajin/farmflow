import { useEffect, useState } from 'react';
import { kstDateString } from '../lib/kst';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { fetchNotices } from '../lib/db';
import type { Notice } from '../lib/supabase';
import { fetchRealtimeNotices, type RealtimeNotice } from '../lib/realtime-notices';
import { Colors, Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

// ── 통합 항목 타입 ──────────────────────────────────────────────
type DisplayItem = {
  id: string;
  tag: string;
  tagColor: string;
  tagBg: string;
  title: string;
  body: string;
  date: string;
};

const LEVEL_COLOR: Record<string, string> = {
  danger:  Semantic.statusDanger,
  warning: Semantic.statusCaution,
  info:    Semantic.colorGov,
  gov:     Semantic.colorGov,
};
const LEVEL_BG: Record<string, string> = {
  danger:  Semantic.statusDangerBg,
  warning: Semantic.statusCautionBg,
  info:    Semantic.statusInfoBg,
  gov:     Semantic.colorGovSoft,
};

function realtimeToDisplay(n: RealtimeNotice): DisplayItem {
  return {
    id: n.id,
    tag: n.tag,
    tagColor: LEVEL_COLOR[n.level] ?? Semantic.colorGov,
    tagBg:    LEVEL_BG[n.level]    ?? Semantic.colorGovSoft,
    title: n.title,
    body:  n.body,
    date:  n.date,
  };
}

function dbToDisplay(n: Notice): DisplayItem {
  return {
    id: n.id,
    tag: n.tag,
    tagColor: Semantic.colorGov,
    tagBg:    Semantic.colorGovSoft,
    title: n.title,
    body:  n.body,
    date:  n.created_at.slice(0, 10),
  };
}

type DateGroup = { label: string; items: DisplayItem[] };

function parseDateStr(s: string): Date | null {
  if (!s) return null;
  // YYYYMMDD (구분자 없는 형식)
  if (/^\d{8}$/.test(s)) {
    const d = new Date(`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`);
    return isNaN(d.getTime()) ? null : d;
  }
  // YYYY.MM.DD 또는 YYYY/MM/DD
  const dot = s.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})/);
  if (dot) {
    const d = new Date(`${dot[1]}-${dot[2].padStart(2,'0')}-${dot[3].padStart(2,'0')}`);
    return isNaN(d.getTime()) ? null : d;
  }
  // ISO 등 표준 형식
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function dateLabel(dateStr: string): string {
  if (!dateStr) return '날짜 미상';
  const d = parseDateStr(dateStr);
  if (!d) return dateStr; // 파싱 실패 시 원본 그대로
  const today = new Date();
  const fmt = (dt: Date) => kstDateString(dt);   // 한국 시간 기준으로 오늘·어제 비교
  if (fmt(d) === fmt(today)) return '오늘';
  if (fmt(d) === fmt(new Date(today.getTime() - 86400000))) return '어제';
  if (d.getFullYear() !== today.getFullYear()) {
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function groupByDate(items: DisplayItem[]): DateGroup[] {
  const map = new Map<string, DisplayItem[]>();
  for (const item of items) {
    const label = item.date ? dateLabel(item.date) : '날짜 미상';
    if (!map.has(label)) map.set(label, []);
    map.get(label)!.push(item);
  }
  return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
}

export default function NoticesScreen() {
  const router = useRouter();
  const [groups, setGroups] = useState<DateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetchRealtimeNotices(),
      fetchNotices().catch(() => [] as Notice[]),
    ]).then(([rt, db]) => {
      const all = [
        ...rt.disease.map(realtimeToDisplay),
        ...rt.law.map(realtimeToDisplay),
        ...db.map(dbToDisplay),
      ].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
      setGroups(groupByDate(all));
    }).finally(() => setLoading(false));
  }, []);

  const toggle = (id: string) => setExpanded(prev => prev === id ? null : id);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>공지사항</Text>
        <View style={{ width: 48 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      ) : groups.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="megaphone-outline" size={56} color={Semantic.fgPlaceholder} />
          <Text style={styles.emptyText}>공지사항이 없습니다</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {groups.map(group => (
            <View key={group.label} style={styles.group}>
              <Text style={styles.groupLabel}>{group.label}</Text>
              <View style={[styles.card, Shadow.sm]}>
                {group.items.map((item, i) => {
                  const open = expanded === item.id;
                  return (
                    <View key={item.id} style={i < group.items.length - 1 ? styles.itemBorder : undefined}>
                      <TouchableOpacity
                        onPress={() => toggle(item.id)}
                        activeOpacity={0.75}
                        style={styles.itemHeader}
                      >
                        <View style={styles.tagRow}>
                          <View style={[styles.tag, { backgroundColor: item.tagBg }]}>
                            <Text style={[styles.tagText, { color: item.tagColor }]}>{item.tag}</Text>
                          </View>
                          {item.date ? <Text style={styles.date}>{item.date}</Text> : null}
                        </View>
                        <View style={styles.titleRow}>
                          <Text style={styles.title} numberOfLines={open ? undefined : 1}>
                            {item.title}
                          </Text>
                          <Ionicons
                            name={open ? 'chevron-up' : 'chevron-down'}
                            size={20}
                            color={Semantic.fgSubtle}
                          />
                        </View>
                      </TouchableOpacity>
                      {open && (
                        <View style={[styles.bodyBox, { borderLeftColor: item.tagColor }]}>
                          <View style={styles.bodyMeta}>
                            <View style={[styles.bodyTag, { backgroundColor: item.tagBg }]}>
                              <Text style={[styles.bodyTagText, { color: item.tagColor }]}>{item.tag}</Text>
                            </View>
                            {item.date ? <Text style={styles.bodyDate}>{item.date}</Text> : null}
                          </View>
                          <Text style={styles.bodyTitle}>{item.title}</Text>
                          <View style={styles.divider} />
                          <Text style={styles.body}>{item.body}</Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgSurface },   // 목록은 흰 바탕 + 얇은 구분선(10·11)
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1, textAlign: 'center',
    fontSize: Typography.h3Size, fontWeight: Typography.h3Weight,
    color: Semantic.fgDefault, letterSpacing: -0.3,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.s4, paddingTop: 80 },
  emptyText: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s2, paddingBottom: Spacing.s10, gap: Spacing.s4 },

  group: { gap: Spacing.s2 },
  groupLabel: {
    fontSize: 13, fontWeight: '700', color: Semantic.fgSubtle,
    paddingLeft: 4, letterSpacing: 0.2,
  },
  card: { backgroundColor: Semantic.bgSurface, borderBottomWidth: 1, borderBottomColor: Semantic.hairline },
  itemBorder: { borderBottomWidth: 1, borderBottomColor: Semantic.hairline },
  itemHeader: { paddingVertical: Spacing.s4, gap: 6 },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tag: { borderRadius: Radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  tagText: { fontSize: 12, fontWeight: '700' },
  date: { fontSize: 13, color: Semantic.fgPlaceholder },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: Typography.labelSize, fontWeight: '600', color: Semantic.fgDefault },
  bodyBox: {
    marginHorizontal: Spacing.s4,
    marginBottom: Spacing.s4,
    padding: Spacing.s4,
    backgroundColor: Semantic.bgCanvas,
    borderRadius: Radius.md,
    borderLeftWidth: 4,
    gap: Spacing.s3,
  },
  bodyMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bodyTag: { borderRadius: Radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  bodyTagText: { fontSize: 12, fontWeight: '700' },
  bodyDate: { fontSize: 13, color: Semantic.fgPlaceholder },
  bodyTitle: {
    fontSize: Typography.bodySize,
    fontWeight: '700',
    color: Semantic.fgDefault,
    lineHeight: 24,
  },
  divider: { height: 1, backgroundColor: Semantic.hairline },
  body: { fontSize: Typography.bodySize - 1, color: Semantic.fgSubtle, lineHeight: 26 },
});
