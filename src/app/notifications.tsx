import { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useNotifStore, unreadCount, type AppNotif } from '../lib/notification-store';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

type Tab = 'all' | 'urgent' | 'biosec' | 'achievement';

const TABS: { id: Tab; label: string }[] = [
  { id: 'all',         label: '전체' },
  { id: 'urgent',      label: '🚨 긴급' },
  { id: 'biosec',      label: '📋 방역' },
  { id: 'achievement', label: '🏆 성취' },
];

function filterByTab(notifs: AppNotif[], tab: Tab): AppNotif[] {
  switch (tab) {
    case 'urgent':      return notifs.filter((n) => n.level === 3);
    case 'biosec':      return notifs.filter((n) => n.type === 'nudge');
    case 'achievement': return notifs.filter((n) => n.type === 'achievement');
    default:            return notifs;
  }
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1)  return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24)  return `${hr}시간 전`;
  return `${Math.floor(hr / 24)}일 전`;
}

function borderColorFor(n: AppNotif): string {
  if (n.level === 3)            return Semantic.statusDanger;
  if (n.type === 'achievement') return Semantic.statusSuccess;
  if (n.level === 2)            return Semantic.colorBrand;
  return Semantic.hairline;
}

function NotifCard({ n, onRead, onDismiss, onNavigate }: {
  n: AppNotif;
  onRead: (id: string) => void;
  onDismiss: (id: string) => void;
  onNavigate: (route: string) => void;
}) {
  return (
    <TouchableOpacity
      onPress={() => onRead(n.id)}
      activeOpacity={0.8}
      style={[
        styles.card,
        Shadow.sm,
        { borderLeftColor: borderColorFor(n), opacity: n.isRead ? 0.5 : 1 },
      ]}
    >
      {!n.isRead && <View style={styles.unreadDot} />}

      <TouchableOpacity
        style={styles.closeBtn}
        onPress={() => onDismiss(n.id)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="close" size={20} color={Semantic.fgSubtle} />
      </TouchableOpacity>

      <Text style={styles.cardTitle}>{n.title}</Text>
      <Text style={styles.cardBody}>{n.body}</Text>

      <View style={styles.cardFooter}>
        <Text style={styles.cardTime}>{relativeTime(n.createdAt)}</Text>
        {n.route && (
          <TouchableOpacity
            onPress={() => onNavigate(n.route!)}
            style={[styles.ctaBtn, { backgroundColor: borderColorFor(n) }]}
          >
            <Text style={styles.ctaText}>확인하기</Text>
          </TouchableOpacity>
        )}
      </View>
    </TouchableOpacity>
  );
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { notifications, markRead, markAllRead, dismiss } = useNotifStore();
  const [tab, setTab] = useState<Tab>('all');

  const visible = filterByTab(notifications, tab);
  const unread  = unreadCount(notifications);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {/* 헤더 */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>알림</Text>
        {unread > 0 ? (
          <TouchableOpacity onPress={markAllRead} style={styles.allReadBtn}>
            <Text style={styles.allReadText}>모두 읽음</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.allReadBtn} />
        )}
      </View>

      {/* 탭 */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabScroll}
        contentContainerStyle={styles.tabRow}
      >
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setTab(t.id)}
            style={[styles.tab, tab === t.id && styles.tabActive]}
          >
            <Text style={[styles.tabLabel, tab === t.id && styles.tabLabelActive]}>
              {t.label}
            </Text>
            {t.id === 'urgent' && notifications.filter((n) => n.level === 3 && !n.isRead).length > 0 && (
              <View style={styles.urgentDot} />
            )}
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* 알림 목록 */}
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {visible.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyIcon}>🔕</Text>
            <Text style={styles.emptyText}>새 알림이 없습니다</Text>
          </View>
        ) : (
          visible.map((n) => (
            <NotifCard
              key={n.id}
              n={n}
              onRead={markRead}
              onDismiss={dismiss}
              onNavigate={(route) => {
                markRead(n.id);
                router.push(route as any);
              }}
            />
          ))
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          알림은 법정 방역 의무 준수를 위한 보조 수단입니다
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4,
    paddingVertical: Spacing.s3,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn:     { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },
  allReadBtn:  { width: 80, alignItems: 'flex-end', justifyContent: 'center', paddingRight: Spacing.s2 },
  allReadText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.colorBrand },

  tabScroll: { backgroundColor: Semantic.bgSurface, flexGrow: 0 },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    gap: Spacing.s2,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.s3,
    paddingHorizontal: Spacing.s2,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    gap: 4,
  },
  tabActive:      { borderBottomColor: Semantic.colorBrand },
  tabLabel:       { fontSize: Typography.captionSize, fontWeight: '500', color: Semantic.fgSubtle },
  tabLabelActive: { fontWeight: '700', color: Semantic.colorBrand },
  urgentDot:      { width: 7, height: 7, borderRadius: 4, backgroundColor: Semantic.statusDanger },

  list:        { flex: 1 },
  listContent: { padding: Spacing.s4, gap: Spacing.s3, paddingBottom: Spacing.s8 },

  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    borderLeftWidth: 5,
    padding: Spacing.s4,
    paddingRight: Spacing.s10,
  },
  unreadDot: {
    position: 'absolute',
    top: Spacing.s4,
    right: Spacing.s10,
    width: 9, height: 9,
    borderRadius: 5,
    backgroundColor: Semantic.statusDanger,
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.s3,
    right: Spacing.s3,
    width: 36, height: 36,
    alignItems: 'center', justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  cardTitle: {
    fontSize: Typography.bodySize,
    fontWeight: '700',
    color: Semantic.fgDefault,
    lineHeight: Typography.bodyLine,
    marginBottom: 4,
  },
  cardBody: {
    fontSize: Typography.captionSize,
    color: Semantic.fgMuted,
    lineHeight: Typography.captionLine,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.s3,
  },
  cardTime: { fontSize: 13, color: Semantic.fgPlaceholder },
  ctaBtn:   { paddingHorizontal: Spacing.s3, paddingVertical: 6, borderRadius: Radius.pill },
  ctaText:  { fontSize: 13, fontWeight: '700', color: Semantic.fgOnBrand },

  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    gap: Spacing.s3,
  },
  emptyIcon: { fontSize: 48 },
  emptyText: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },

  footer: {
    paddingVertical: Spacing.s3,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: Semantic.hairline,
  },
  footerText: { fontSize: 12, color: Semantic.fgPlaceholder },
});
