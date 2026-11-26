import { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  FlatList, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RAG_CATEGORIES } from '../lib/rag-categories';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { extractRegionKeywords } from '../lib/notification-engine';

type RagSource = { source: string; chunk: string };

type Message = {
  id: string;
  role: 'user' | 'ai';
  text: string;
  sources?: RagSource[];   // 답변에 참고한 지침 조각 (consultant-rag)
  loginHint?: boolean;     // 비로그인이라 농장 기록 없이 답변한 경우
};

type RagResult = { answer: string; sources: RagSource[]; authenticated?: boolean };

type Block =
  | { type: 'para'; text: string }
  | { type: 'numbered'; num: number; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'label'; text: string };

function parseBlocks(raw: string): Block[] {
  const clean = raw.replace(/\*\*(.*?)\*\*/g, '$1').trim();
  const lines = clean.split('\n');
  const blocks: Block[] = [];
  let buf: string[] = [];

  const flush = () => {
    const t = buf.join(' ').trim();
    if (t) blocks.push({ type: 'para', text: t });
    buf = [];
  };

  for (const line of lines) {
    const l = line.trim();
    if (!l) { flush(); continue; }
    const num = l.match(/^(\d+)[.)]\s+(.+)/);
    const bull = l.match(/^[-•]\s+(.+)/);
    const label = l.match(/^[■▶◆※]\s*(.+)/);
    if (num)   { flush(); blocks.push({ type: 'numbered', num: parseInt(num[1]), text: num[2] }); }
    else if (bull)  { flush(); blocks.push({ type: 'bullet', text: bull[1] }); }
    else if (label) { flush(); blocks.push({ type: 'label', text: label[1] }); }
    else { buf.push(l); }
  }
  flush();
  return blocks;
}

function AiText({ text, baseStyle, accent }: { text: string; baseStyle: object; accent: string }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return <Text style={baseStyle}>{text.trim()}</Text>;

  return (
    <View style={{ gap: 6 }}>
      {blocks.map((b, i) => {
        if (b.type === 'numbered') return (
          <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: accent + '22', alignItems: 'center', justifyContent: 'center', marginTop: 2, flexShrink: 0 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: accent }}>{b.num}</Text>
            </View>
            <Text style={[baseStyle, { flex: 1 }]}>{b.text}</Text>
          </View>
        );
        if (b.type === 'bullet') return (
          <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <Text style={{ color: accent, fontWeight: '700', marginTop: 2, lineHeight: 20 }}>•</Text>
            <Text style={[baseStyle, { flex: 1 }]}>{b.text}</Text>
          </View>
        );
        if (b.type === 'label') return (
          <Text key={i} style={[baseStyle, { fontWeight: '700', color: accent }]}>{b.text}</Text>
        );
        return <Text key={i} style={baseStyle}>{b.text}</Text>;
      })}
    </View>
  );
}

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;
const BASE = `${SUPABASE_URL}/functions/v1`;

// 가축질병 의심 신고 전화
const REPORT_PHONES = ['1588-4060', '1588-9060'];

// accessToken을 주면 사용자 JWT로, 없으면 anon 키로 호출한다.
async function callRag(
  endpoint: string,
  body: Record<string, unknown>,
  accessToken?: string,
): Promise<RagResult> {
  const res = await fetch(`${BASE}/${endpoint}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${accessToken ?? SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? `서버 오류: ${res.status}`);
  }
  const json = await res.json();
  const sources: RagSource[] = Array.isArray(json.sources)
    ? json.sources
        .filter((s: any) => s && typeof s.chunk === 'string' && s.chunk.trim())
        .map((s: any) => ({ source: String(s.source ?? ''), chunk: s.chunk }))
    : [];
  return {
    answer: json.answer ?? '답변을 가져올 수 없습니다.',
    sources,
    authenticated: typeof json.authenticated === 'boolean' ? json.authenticated : undefined,
  };
}

// 원본 파일명에서 확장자를 떼어 표시용 이름으로
function sourceLabel(source: string): string {
  return source.replace(/\.(docx?|pdf|hwpx?|txt)$/i, '') || '지침 문서';
}

export default function QaChatScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const category = RAG_CATEGORIES.find(c => c.id === id) ?? RAG_CATEGORIES[0];
  const { userId } = useAuth();

  const WELCOME: Message = {
    id: '0',
    role: 'ai',
    text: `${category.title} 담당 AI입니다.\n아래에 질문을 입력해 주세요. 무엇이든 물어보세요.`,
  };
  const storageKey = `ff_chat_${category.id}_${userId ?? 'guest'}`;

  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [nearbyAlerts, setNearbyAlerts] = useState<string[]>([]);

  // 감염 전파 카테고리에서 내 농장 인근 방역 공지 자동 로드
  useEffect(() => {
    if (category.id !== 'epidemiology' || !userId) return;
    (async () => {
      const { data: barns } = await supabase
        .from('barns').select('address').eq('user_id', userId);
      if (!barns?.length) return;

      const keywords = new Set<string>();
      barns.forEach(b => extractRegionKeywords(b.address ?? '').forEach(k => keywords.add(k)));
      if (keywords.size === 0) return;

      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: notices } = await supabase
        .from('notices').select('title, created_at')
        .gte('created_at', since).order('created_at', { ascending: false });

      const matched = (notices ?? [])
        .filter(n => [...keywords].some(k => n.title.includes(k)))
        .map(n => `${new Date(n.created_at).toLocaleDateString('ko-KR')}: ${n.title}`);
      setNearbyAlerts(matched);
    })();
  }, [category.id, userId]);
  const flatListRef = useRef<FlatList>(null);
  const msgIdRef = useRef(1);

  // 저장된 대화 불러오기
  useEffect(() => {
    AsyncStorage.getItem(storageKey).then(raw => {
      if (!raw) return;
      try {
        const saved: Message[] = JSON.parse(raw);
        if (saved.length > 0) {
          setMessages(saved);
          setShowSuggestions(false);
          msgIdRef.current = saved.length + 1;
        }
      } catch {}
    });
  }, [storageKey]);

  // 메시지 변경 시 저장 (welcome 메시지 하나뿐이면 저장 생략)
  useEffect(() => {
    if (messages.length <= 1) return;
    AsyncStorage.setItem(storageKey, JSON.stringify(messages.slice(-200)));
  }, [messages, storageKey]);

  const clearHistory = () => {
    Alert.alert('대화 초기화', '대화 내역을 모두 지울까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '초기화', style: 'destructive',
        onPress: async () => {
          await AsyncStorage.removeItem(storageKey);
          setMessages([WELCOME]);
          setShowSuggestions(true);
          msgIdRef.current = 1;
        },
      },
    ]);
  };

  const addMessage = useCallback((
    role: 'user' | 'ai',
    text: string,
    extra?: Pick<Message, 'sources' | 'loginHint'>,
  ) => {
    const id = String(msgIdRef.current++);
    setMessages(prev => [...prev, { id, role, text, ...extra }]);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
  }, []);

  const handleSend = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || loading) return;
    setInput('');
    setShowSuggestions(false);
    addMessage('user', q);
    setLoading(true);

    try {
      if (category.id === 'epidemiology') {
        const r = await callRag('graph-rag', { question: q, nearbyAlerts });
        addMessage('ai', r.answer);
      } else if (category.id === 'legal' || category.id === 'multimodal') {
        // CCTV·방역일지 작성 기준/보관 의무도 법령·지침 문서에서 찾으므로 legal-rag를 함께 사용
        const r = await callRag('legal-rag', { question: q });
        addMessage('ai', r.answer);
      } else if (category.id === 'defense') {
        const r = await callRag('defense-rag', { question: q });
        addMessage('ai', r.answer);
      } else if (category.id === 'consultant') {
        // 서버가 JWT로 본인을 확인하도록 로그인 세션의 access_token을 보낸다 (userId는 보내지 않음)
        const { data: { session } } = await supabase.auth.getSession();
        const r = await callRag('consultant-rag', { question: q }, session?.access_token);
        addMessage('ai', r.answer, {
          sources: r.sources.length > 0 ? r.sources : undefined,
          loginHint: r.authenticated === false,
        });
      } else {
        addMessage('ai', '지원하지 않는 질문 분야입니다. 질문 목록에서 다시 선택해 주세요.');
      }
    } catch (e: any) {
      addMessage('ai', '지금 연결이 어려워요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }, [loading, category.id, addMessage, nearbyAlerts]);

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === 'user';
    return (
      <View style={[styles.msgRow, isUser && styles.msgRowUser]}>
        {!isUser && (
          <View style={[styles.avatar, { backgroundColor: category.accentSoft }]}>
            <Ionicons name={category.icon as any} size={16} color={category.accent} />
          </View>
        )}
        <View style={[
          styles.bubble,
          isUser ? styles.bubbleUser : [styles.bubbleAi, { borderLeftColor: category.accent }],
        ]}>
          {isUser
            ? <Text style={[styles.bubbleText, styles.bubbleTextUser]}>{item.text}</Text>
            : <AiText text={item.text} baseStyle={styles.bubbleText} accent={category.accent} />
          }
          {!isUser && item.sources && item.sources.length > 0 && (
            <View style={styles.sourcesWrap}>
              <Text style={[styles.sourcesTitle, { color: category.accent }]}>참고한 지침</Text>
              {item.sources.map((s, i) => (
                <View key={i} style={styles.sourceItem}>
                  <Text style={styles.sourceName} numberOfLines={1}>
                    {i + 1}. {sourceLabel(s.source)}
                  </Text>
                  <Text style={styles.sourceChunk} numberOfLines={2}>
                    {s.chunk.replace(/\s+/g, ' ').trim()}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {!isUser && item.loginHint && (
            <Text style={styles.loginHint}>로그인하면 우리 농장 기록을 반영해 답변합니다</Text>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {/* 헤더 */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>{category.title}</Text>
        </View>
        <TouchableOpacity onPress={clearHistory} style={styles.backBtn}>
          <Ionicons name="trash-outline" size={22} color={Semantic.fgSubtle} />
        </TouchableOpacity>
      </View>

      {/* AI 답변 참고용 안내 (항상 표시) */}
      <View style={styles.disclaimer} accessibilityRole="alert">
        <Ionicons name="alert-circle" size={18} color="#b45309" style={{ marginTop: 1 }} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.disclaimerText}>
            AI 답변은 참고용이며, 가축 이상 증상이 있으면 즉시 가축방역기관에 신고하고 수의사와 상담하세요.
          </Text>
          <View style={styles.disclaimerPhones}>
            <Text style={styles.disclaimerLabel}>신고</Text>
            {REPORT_PHONES.map(p => (
              <TouchableOpacity
                key={p}
                onPress={() => Linking.openURL(`tel:${p.replace(/-/g, '')}`)}
                style={styles.phoneChip}
                accessibilityRole="link"
                accessibilityLabel={`${p}로 전화 걸기`}
              >
                <Ionicons name="call" size={12} color="#b45309" />
                <Text style={styles.phoneChipText}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* 메시지 목록 */}
      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={m => m.id}
        renderItem={renderMessage}
        contentContainerStyle={styles.messageList}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
      />

      {/* 인근 방역 경보 배너 */}
      {category.id === 'epidemiology' && nearbyAlerts.length > 0 && (
        <View style={styles.alertBanner}>
          <Ionicons name="warning" size={16} color="#dc2626" />
          <View style={{ flex: 1 }}>
            <Text style={styles.alertBannerTitle}>
              내 농장 인근 방역 공지 {nearbyAlerts.length}건이 AI에 전달됨
            </Text>
            <Text style={styles.alertBannerSub} numberOfLines={1}>
              {nearbyAlerts[0]}
            </Text>
          </View>
        </View>
      )}

      {/* 추천 질문 칩 */}
      {showSuggestions && category.suggestions?.length > 0 && (
        <View style={styles.suggestionWrap}>
          <Text style={styles.suggestionLabel}>자주 묻는 질문</Text>
          <View style={styles.suggestionRow}>
            {category.suggestions.map((s, i) => (
              <TouchableOpacity
                key={i}
                style={[styles.suggestionChip, { borderColor: category.accent }]}
                onPress={() => handleSend(s)}
                activeOpacity={0.75}
              >
                <Text style={[styles.suggestionText, { color: category.accent }]} numberOfLines={2}>
                  {s}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {/* AI 응답 중 */}
      {loading && (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={Semantic.colorBrand} />
          <Text style={styles.loadingText}>잠깐요, 확인하고 있어요…</Text>
        </View>
      )}

      {/* 입력 영역 */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.inputArea}>
          {/* 텍스트 입력 */}
          <TextInput
            style={styles.textInput}
            value={input}
            onChangeText={setInput}
            placeholder="방역, 법령, 질병 — 뭐든 물어보세요"
            placeholderTextColor={Semantic.fgPlaceholder}
            multiline
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={() => handleSend(input)}
          />

          {/* 전송 버튼 */}
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: input.trim() ? category.accent : Semantic.bgSubtle }]}
            onPress={() => handleSend(input)}
            disabled={!input.trim() || loading}
            activeOpacity={0.8}
          >
            <Ionicons name="send" size={18} color={input.trim() ? '#fff' : Semantic.fgPlaceholder} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, alignItems: 'center', gap: 4 },
  headerTitle: { fontSize: 15, fontWeight: '700', color: Semantic.fgDefault },


  messageList: { padding: Spacing.s4, gap: Spacing.s3, paddingBottom: Spacing.s4 },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  msgRowUser: { flexDirection: 'row-reverse' },
  avatar: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  bubble: {
    maxWidth: '78%', borderRadius: Radius.lg, padding: Spacing.s3,
    backgroundColor: Semantic.bgSurface,
    ...Shadow.sm,
  },
  bubbleUser: { backgroundColor: Semantic.colorBrand, borderBottomRightRadius: 4 },
  bubbleAi: { borderBottomLeftRadius: 4, borderLeftWidth: 3 },
  bubbleText: { fontSize: Typography.bodySize, color: Semantic.fgDefault, lineHeight: 26 },
  bubbleTextUser: { color: Semantic.fgOnBrand },

  sourcesWrap: {
    marginTop: Spacing.s3, paddingTop: Spacing.s2, gap: 6,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
  },
  sourcesTitle: { fontSize: 12, fontWeight: '800' },
  sourceItem: { gap: 2 },
  sourceName: { fontSize: 12, fontWeight: '700', color: Semantic.fgDefault },
  sourceChunk: { fontSize: 12, color: Semantic.fgSubtle, lineHeight: 17 },
  loginHint: {
    marginTop: Spacing.s2, fontSize: 12, fontWeight: '600', color: Semantic.fgSubtle,
  },

  loadingRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: Spacing.s5, paddingBottom: Spacing.s2,
  },
  loadingText: { fontSize: Typography.captionSize, fontWeight: '600' },

  inputArea: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 10,
    padding: Spacing.s3, paddingHorizontal: Spacing.s4,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  textInput: {
    flex: 1, minHeight: 44, maxHeight: 120,
    backgroundColor: Semantic.bgCanvas, borderRadius: Radius.md,
    paddingHorizontal: 14, paddingVertical: 10,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
    borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },

  disclaimer: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
    backgroundColor: '#fffbeb',
    borderBottomWidth: 1, borderBottomColor: '#fcd34d',
  },
  disclaimerText: { fontSize: 13, fontWeight: '700', color: '#92400e', lineHeight: 19 },
  disclaimerPhones: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  disclaimerLabel: { fontSize: 12, fontWeight: '700', color: '#92400e' },
  phoneChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: Radius.lg, borderWidth: 1, borderColor: '#f59e0b',
    backgroundColor: '#fff',
  },
  phoneChipText: { fontSize: 13, fontWeight: '800', color: '#b45309' },

  alertBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: Spacing.s4, marginBottom: Spacing.s2,
    backgroundColor: '#fef2f2', borderRadius: Radius.md,
    padding: Spacing.s3, borderWidth: 1, borderColor: '#fecaca',
  },
  alertBannerTitle: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  alertBannerSub:   { fontSize: 11, color: '#ef4444', marginTop: 1 },

  suggestionWrap: {
    paddingHorizontal: Spacing.s4,
    paddingBottom: Spacing.s2,
    gap: Spacing.s2,
  },
  suggestionLabel: {
    fontSize: Typography.captionSize,
    fontWeight: '600',
    color: Semantic.fgSubtle,
  },
  suggestionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  suggestionChip: {
    borderWidth: 1.5,
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Semantic.bgSurface,
    maxWidth: '48%',
  },
  suggestionText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
});
