import { useState } from 'react';
import { ScrollView, View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useScaledStyles } from '../../lib/font-size';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { EXAMPLE_QUESTIONS, PRIVACY_HINT, ROUTE_INFO } from '../../lib/qa-router';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../../lib/theme';

// 질문창 하나 + 예시 질문. 어느 기능이 답할지는 qa-chat이 질문 내용으로 정한다(src/lib/qa-router.ts)
export default function QuestionsScreen() {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const router = useRouter();
  const [input, setInput] = useState('');

  const ask = (text: string) => {
    const q = text.trim();
    if (!q) return;
    setInput('');
    router.push({ pathname: '/qa-chat', params: { q } } as any);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>AI 상담</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <Text style={styles.introTitle}>무엇이든 물어보세요</Text>
          <Text style={styles.introSub}>
            질문 내용을 보고 {ROUTE_INFO.consultant.label}·{ROUTE_INFO.graph.label}·{ROUTE_INFO.defense.label} 중 알맞은 곳이 답해 드립니다.
          </Text>
        </View>

        {/* 질문창 */}
        <View style={[styles.inputCard, Shadow.sm]}>
          <TextInput
            style={styles.textInput}
            value={input}
            onChangeText={setInput}
            placeholder="방역, 법령, 질병 — 뭐든 물어보세요"
            placeholderTextColor={Semantic.fgPlaceholder}
            multiline
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={() => ask(input)}
          />
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: input.trim() ? Semantic.colorBrand : Semantic.bgSubtle }]}
            onPress={() => ask(input)}
            disabled={!input.trim()}
            accessibilityLabel="질문 보내기"
            activeOpacity={0.8}
          >
            <Ionicons name="send" size={20} color={input.trim() ? Semantic.fgOnBrand : Semantic.fgPlaceholder} />
          </TouchableOpacity>
        </View>
        <View style={styles.privacyRow}>
          <Ionicons name="lock-closed-outline" size={16} color={Semantic.fgSubtle} />
          <Text style={styles.privacyText}>{PRIVACY_HINT}</Text>
        </View>

        {/* 예시 질문 */}
        <View style={styles.examples}>
          <Text style={styles.examplesLabel}>이렇게 물어볼 수 있어요</Text>
          {EXAMPLE_QUESTIONS.map((q) => (
            <TouchableOpacity key={q} style={styles.exampleBtn} onPress={() => ask(q)} activeOpacity={0.75}>
              <Text style={styles.exampleEmoji}>💬</Text>
              <Text style={styles.exampleText}>{q}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity style={styles.historyBtn} onPress={() => router.push('/qa-chat' as any)} activeOpacity={0.75}>
          <Ionicons name="time-outline" size={16} color={Semantic.fgSubtle} />
          <Text style={styles.historyText}>이전 대화 보기</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

// AI 질문 탭(2026-11-30 개편): 흰 화면, 입력창은 흰 카드 + 회색 테두리, 예시 질문은 10_review_list처럼 구분선 목록
const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgSurface },
  header: { minHeight: 64, justifyContent: 'center', paddingHorizontal: Spacing.s4, backgroundColor: Semantic.bgSurface },
  headerTitle: { fontSize: Typography.h3Size + 1, lineHeight: 30, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.4 },
  content: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s2, gap: Spacing.s5, paddingBottom: Spacing.s10 },
  intro: { gap: Spacing.s2 },
  introTitle: { fontSize: Typography.h1Size, lineHeight: Typography.h1Line, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.6 },
  introSub: { fontSize: Typography.bodySize, color: Semantic.fgSubtle, lineHeight: 27 },
  inputCard: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 10,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md,
    borderWidth: 1.5, borderColor: Semantic.borderDefault,
    paddingLeft: Spacing.s4, paddingRight: Spacing.s2, paddingVertical: Spacing.s2,
  },
  textInput: {
    flex: 1, minHeight: 48, maxHeight: 140,
    backgroundColor: Semantic.bgSurface,
    paddingVertical: 12,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
  },
  sendBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  privacyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -Spacing.s3 },
  privacyText: { flex: 1, fontSize: 16, color: Semantic.fgSubtle, lineHeight: 22 },   // 12 → 16 (QA 13)
  examples: { gap: 0 },
  examplesLabel: { fontSize: Typography.captionSize + 1, lineHeight: 24, color: Semantic.fgSubtle, marginBottom: Spacing.s1 },
  exampleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.s3,
    minHeight: 64, paddingVertical: Spacing.s4,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
  },
  exampleEmoji: { fontSize: 22 },
  exampleText: { flex: 1, fontSize: Typography.bodySize, color: Semantic.fgDefault, lineHeight: 27 },
  historyBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48 },
  historyText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },
});
