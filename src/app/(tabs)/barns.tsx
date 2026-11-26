import { useEffect, useState, useCallback } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import BarnCard from '../../components/common/BarnCard';
import { useAuth } from '../../lib/auth';
import { fetchBarns } from '../../lib/db';
import type { Barn } from '../../lib/supabase';
import { Semantic, Typography, Spacing, Radius } from '../../lib/theme';

export default function BarnsScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const [barns, setBarns] = useState<Barn[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBarns = useCallback(() => {
    if (!userId) return;
    setLoading(true);
    fetchBarns(userId)
      .then(setBarns)
      .finally(() => setLoading(false));
  }, [userId]);

  useFocusEffect(loadBarns);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>축사 관리</Text>
        <TouchableOpacity
          style={styles.headerBtn}
          accessibilityLabel="축사 추가"
          onPress={() => router.push('/add-barn' as any)}
        >
          <Ionicons name="add-circle" size={28} color={Semantic.colorBrand} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {barns.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="business-outline" size={64} color={Semantic.fgPlaceholder} />
              <Text style={styles.emptyTitle}>등록된 축사가 없습니다</Text>
              <Text style={styles.emptySub}>우측 상단 + 버튼으로 축사를 추가하세요</Text>
            </View>
          ) : (
            barns.map(barn => (
              <BarnCard
                key={barn.id}
                name={barn.name}
                kind={barn.kind}
                head={barn.head_count}
                status={barn.status}
                lastClean={barn.last_clean_at
                  ? new Date(barn.last_clean_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : '기록 없음'
                }
                onPress={() => router.push(`/barn-detail?id=${barn.id}` as any)}
              />
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, letterSpacing: -0.3 },
  headerBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: 12 },
  empty: { alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: Spacing.s4 },
  emptyTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgMuted },
  emptySub: { fontSize: Typography.bodySize, color: Semantic.fgSubtle, textAlign: 'center' },
});
