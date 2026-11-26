import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { RAG_CATEGORIES } from '../../lib/rag-categories';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../../lib/theme';

export default function QuestionsScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>AI 상담</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 안내 문구 */}
        <View style={styles.intro}>
          <Text style={styles.introTitle}>무엇이든 물어보세요</Text>
          <Text style={styles.introSub}>방역, 법령, 질병 항목을 고르고 입력하면 바로 답변해 드립니다.</Text>
        </View>

        {/* 카테고리 목록 */}
        <View style={styles.list}>
          {RAG_CATEGORIES.map(cat => (
            <TouchableOpacity
              key={cat.id}
              style={[styles.card, Shadow.sm]}
              activeOpacity={0.8}
              onPress={() => router.push(`/qa-chat?id=${cat.id}` as any)}
            >
              <View style={[styles.iconBox, { backgroundColor: cat.accentSoft }]}>
                <Ionicons name={cat.icon as any} size={26} color={cat.accent} />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle}>{cat.title}</Text>
                <Text style={styles.cardDesc}>{cat.description}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={Semantic.fgPlaceholder} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64,
    justifyContent: 'center',
    paddingHorizontal: Spacing.s5,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  headerTitle: {
    fontSize: Typography.h3Size,
    fontWeight: Typography.h3Weight,
    color: Semantic.fgDefault,
    letterSpacing: -0.3,
  },
  content: { padding: Spacing.s5, gap: Spacing.s5, paddingBottom: Spacing.s10 },
  intro: { gap: Spacing.s2 },
  introTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: Semantic.fgDefault,
    letterSpacing: -0.4,
  },
  introSub: {
    fontSize: Typography.bodySize,
    color: Semantic.fgSubtle,
    lineHeight: 22,
  },
  list: { gap: Spacing.s3 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.s3,
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: Spacing.s4,
  },
  iconBox: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardBody: { flex: 1, gap: 4 },
  cardTitle: {
    fontSize: Typography.bodyLgSize - 1,
    fontWeight: '700',
    color: Semantic.fgDefault,
  },
  cardDesc: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    lineHeight: 18,
  },
});
