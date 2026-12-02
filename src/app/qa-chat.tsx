import { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  FlatList, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Linking,
} from 'react-native';
import { useScaledStyles } from '../lib/font-size';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RAG_CATEGORIES, RagCategory } from '../lib/rag-categories';
import { routeQuestion, ROUTE_INFO, EXAMPLE_QUESTIONS, PRIVACY_HINT, QaRoute } from '../lib/qa-router';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { extractRegionKeywords } from '../lib/notification-engine';
import { callEdgeAsUser, EdgeAuthError, EdgeRateLimitError, RATE_LIMIT_MESSAGE } from '../lib/edge';
import { groupSources } from '../lib/source-lines';
import { GENERAL_PREFIX } from '../../supabase/functions/_shared/grounding';

type RagSource = { source: string; chunk: string };

type Message = {
  id: string;
  role: 'user' | 'ai';
  text: string;
  sources?: RagSource[];   // 답변에 참고한 지침 조각 (consultant-rag)
  basis?: 'general' | 'knowledge';   // 'general': 근거 없이 일반 안내 → "일반 안내" 라벨, 'knowledge'(v12): 모델의 일반 지식 → "AI 일반 지식" 라벨
  route?: QaRoute;         // 통합 입구에서 이 답을 만든 기능 (답 아래 작은 표시)
  routeReason?: string;    // 분류 이유 (화면에는 안 보이고 기록에만 남김)
};

type RagResult = { answer: string; sources: RagSource[]; basis?: 'general' | 'knowledge' };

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

// 가축질병 의심 신고 전화
const REPORT_PHONES = ['1588-4060', '1588-9060'];

// 모든 RAG Edge Function은 로그인 사용자 JWT를 요구한다(없으면 401 → EdgeAuthError).
// 세션의 access_token을 Authorization에 넣어 호출한다.
async function callRag(endpoint: string, body: Record<string, unknown>): Promise<RagResult> {
  const json = await callEdgeAsUser<{ answer?: string; sources?: unknown; basis?: unknown }>(endpoint, body);
  const sources: RagSource[] = Array.isArray(json.sources)
    ? json.sources
        .filter((s: any) => s && typeof s.chunk === 'string' && s.chunk.trim())
        .map((s: any) => ({ source: String(s.source ?? ''), chunk: s.chunk }))
    : [];
  const answer = json.answer ?? '답변을 가져올 수 없습니다.';
  // 일반 안내·AI 일반 지식: 서버가 basis로 알려 준다(consultant·defense). 예전 함수 응답이면 답 첫 문장으로 일반 안내를 판단
  const basis = json.basis === 'knowledge' ? 'knowledge'
    : json.basis === 'general' || answer.startsWith(GENERAL_PREFIX) ? 'general' : undefined;
  return { answer, sources: basis ? [] : sources, basis };
}

// v12: 직전 대화(최근 2턴, 질문·답)를 consultant-rag에 보낸다. "보통 얼만지"처럼 이어지는 질문을 이해하게 한다.
// 첫 안내 메시지는 빼고, 사용자 질문 바로 뒤의 AI 답과 짝을 짓는다. 길이는 서버가 다시 자른다(prompt.ts clampHistory)
function recentHistory(list: Message[]): { q: string; a: string }[] {
  const turns: { q: string; a: string }[] = [];
  for (let i = 0; i < list.length - 1; i++) {
    if (list[i].role === 'user' && list[i + 1].role === 'ai') turns.push({ q: list[i].text.slice(0, 300), a: list[i + 1].text.slice(0, 400) });
  }
  return turns.slice(-2);
}

// 원본 파일명에서 확장자를 떼어 표시용 이름으로
function sourceLabel(source: string): string {
  return source.replace(/\.(docx?|pdf|hwpx?|txt)$/i, '') || '지침 문서';
}

export default function QaChatScreen() {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const router = useRouter();
  // id: 예전 카테고리로 바로 들어가기(개발·확인용). 없으면 통합 입구 — 질문마다 qa-router가 기능을 고른다
  // q : AI 질문 탭에서 넘어온 첫 질문 (화면이 열리면 바로 보낸다)
  const { id, q: initialQ } = useLocalSearchParams<{ id?: string; q?: string }>();
  const forced: RagCategory | undefined = RAG_CATEGORIES.find(c => c.id === id);
  const { userId } = useAuth();

  const title = forced?.title ?? 'AI 상담';
  const baseAccent = forced?.accent ?? ROUTE_INFO.consultant.accent;
  const WELCOME: Message = {
    id: '0',
    role: 'ai',
    text: forced
      ? `${forced.title} 담당 AI입니다.\n아래에 질문을 입력해 주세요. 무엇이든 물어보세요.`
      : `무엇이든 물어보세요.\n질문 내용을 보고 ${ROUTE_INFO.consultant.label}·${ROUTE_INFO.graph.label}·${ROUTE_INFO.defense.label} 중 알맞은 곳이 답해 드려요.`,
  };
  // 통합 입구는 대화 기록 하나(ff_chat_all_). 예전 카테고리별 기록(ff_chat_<category>_)은 지우지 않고 남겨 둔다
  const storageKey = forced ? `ff_chat_${forced.id}_${userId ?? 'guest'}` : `ff_chat_all_${userId ?? 'guest'}`;
  const suggestions = forced ? forced.suggestions : EXAMPLE_QUESTIONS;
  const usesAlerts = !forced || forced.id === 'epidemiology';

  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  // 보내는 시점의 대화를 읽기 위한 사본(handleSend가 오래된 messages를 잡지 않게)
  const messagesRef = useRef<Message[]>([WELCOME]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [hydrated, setHydrated] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [nearbyAlerts, setNearbyAlerts] = useState<string[]>([]);
  // graph-rag로 갈 때 넘길 인근 방역 공지. 화면을 열 때 한 번 읽고, 다 읽기 전에 질문하면 기다린다
  const alertsRef = useRef<Promise<string[]>>(Promise.resolve([]));

  // 내 농장 인근 방역 공지 (최근 7일, 축사 주소의 지역명이 제목에 있는 공지)
  useEffect(() => {
    if (!usesAlerts || !userId) return;
    alertsRef.current = (async () => {
      try {
        const { data: barns } = await supabase
          .from('barns').select('address').eq('user_id', userId);
        if (!barns?.length) return [];

        const keywords = new Set<string>();
        barns.forEach(b => extractRegionKeywords(b.address ?? '').forEach(k => keywords.add(k)));
        if (keywords.size === 0) return [];

        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { data: notices } = await supabase
          .from('notices').select('title, created_at')
          .gte('created_at', since).order('created_at', { ascending: false });

        return (notices ?? [])
          .filter(n => [...keywords].some(k => n.title.includes(k)))
          .map(n => `${new Date(n.created_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}: ${n.title}`);
      } catch {
        return [];
      }
    })();
    alertsRef.current.then(setNearbyAlerts);
  }, [usesAlerts, userId]);
  // 감염 경로 답이 화면에 있을 때(또는 감염 경로 카테고리로 고정)만 인근 공지를 빨간 상자로 보여 준다
  const graphShown = !!forced || messages.some(m => m.route === 'graph');
  const flatListRef = useRef<FlatList>(null);
  const msgIdRef = useRef(1);

  // 저장된 대화 불러오기
  useEffect(() => {
    setHydrated(false);
    AsyncStorage.getItem(storageKey).then(raw => {
      if (!raw) return;
      try {
        const saved: Message[] = JSON.parse(raw);
        if (saved.length > 0) {
          setMessages(saved);
          setShowSuggestions(false);
          msgIdRef.current = saved.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
        }
      } catch {}
    }).catch(() => {}).finally(() => setHydrated(true));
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
    extra?: Pick<Message, 'sources' | 'route' | 'routeReason' | 'basis'>,
  ) => {
    const id = String(msgIdRef.current++);
    setMessages(prev => [...prev, { id, role, text, ...extra }]);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
  }, []);

  const handleSend = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || loading) return;
    const history = recentHistory(messagesRef.current);   // 이번 질문을 넣기 전의 대화
    setInput('');
    setShowSuggestions(false);
    addMessage('user', q);
    setLoading(true);

    try {
      if (!forced) {
        // 통합 입구: 질문 내용으로 기능을 고른다. 애매하면 consultant (src/lib/qa-router.ts)
        const { route, reason } = routeQuestion(q);
        const info = ROUTE_INFO[route];
        const body: Record<string, unknown> = { question: q };
        if (route === 'graph') body.nearbyAlerts = await alertsRef.current;
        if (route === 'consultant' && history.length) body.history = history;
        const r = await callRag(info.fn, body);
        addMessage('ai', r.answer, {
          route,
          routeReason: reason,
          // 근거 문서는 지침·법령을 찾아 답하는 기능만(방역 도우미, 과태료 안내)
          sources: (route === 'consultant' || route === 'defense') && r.sources.length > 0 ? r.sources : undefined,
          basis: route === 'consultant' || route === 'defense' ? r.basis : undefined,
        });
      } else if (forced.id === 'epidemiology') {
        const r = await callRag('graph-rag', { question: q, nearbyAlerts: await alertsRef.current });
        addMessage('ai', r.answer);
      } else if (forced.id === 'legal' || forced.id === 'multimodal') {
        // 통합 입구에서는 부르지 않는다(consultant로 합침). ?id=legal|multimodal로 들어올 때만
        const r = await callRag('legal-rag', { question: q, category: forced.id });
        addMessage('ai', r.answer);
      } else if (forced.id === 'defense') {
        const r = await callRag('defense-rag', { question: q });
        addMessage('ai', r.answer, { sources: r.sources.length > 0 ? r.sources : undefined, basis: r.basis });
      } else {
        // 서버가 JWT로 본인을 확인한다 (userId는 보내지 않음)
        const r = await callRag('consultant-rag', history.length ? { question: q, history } : { question: q });
        addMessage('ai', r.answer, { sources: r.sources.length > 0 ? r.sources : undefined, basis: r.basis });
      }
    } catch (e: any) {
      addMessage('ai',
        e instanceof EdgeRateLimitError ? RATE_LIMIT_MESSAGE                              // Gemini 429
        : e instanceof EdgeAuthError    ? '로그인이 만료되었어요. 다시 로그인한 뒤 질문해 주세요.'
        :                                 '지금 연결이 어려워요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }, [loading, forced, addMessage]);

  // AI 질문 탭에서 넘어온 첫 질문은 저장된 대화를 불러온 뒤 한 번만 보낸다
  const sentInitialRef = useRef(false);
  useEffect(() => {
    if (!hydrated || sentInitialRef.current || typeof initialQ !== 'string' || !initialQ.trim()) return;
    sentInitialRef.current = true;
    handleSend(initialQ);
  }, [hydrated, initialQ, handleSend]);

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === 'user';
    const info = item.route ? ROUTE_INFO[item.route] : undefined;
    const accent = info?.accent ?? baseAccent;
    return (
      <View style={[styles.msgRow, isUser && styles.msgRowUser]}>
        {!isUser && (
          <View style={[styles.avatar, { backgroundColor: info?.accentSoft ?? forced?.accentSoft ?? ROUTE_INFO.consultant.accentSoft }]}>
            <Ionicons name={(info?.icon ?? forced?.icon ?? ROUTE_INFO.consultant.icon) as any} size={16} color={accent} />
          </View>
        )}
        <View style={[
          styles.bubble,
          isUser ? styles.bubbleUser : [styles.bubbleAi, { borderLeftColor: accent }],
        ]}>
          {isUser
            ? <Text style={[styles.bubbleText, styles.bubbleTextUser]}>{item.text}</Text>
            : <AiText text={item.text} baseStyle={styles.bubbleText} accent={accent} />
          }
          {!isUser && item.basis === 'general' && (
            <View style={styles.sourcesWrap}>
              <Text style={[styles.sourcesTitle, styles.generalTitle]}>일반 안내</Text>
              <Text style={styles.generalNote}>공식 자료에서 근거를 찾지 못해 일반적인 방법만 안내했어요. 금액·기간 같은 기준은 관할 시군 방역부서에 확인하세요.</Text>
            </View>
          )}
          {!isUser && item.basis === 'knowledge' && (
            <View style={styles.sourcesWrap}>
              {/* 안내 한 줄("AI 일반 지식이라 실제 가격·상황과 다를 수 있어요")은 답 끝에 있으므로 라벨만 둔다(반복 경고 금지) */}
              <Text style={[styles.sourcesTitle, styles.generalTitle]}>AI 일반 지식</Text>
            </View>
          )}
          {!isUser && !item.basis && item.sources && item.sources.length > 0 && (
            <View style={styles.sourcesWrap}>
              <Text style={[styles.sourcesTitle, { color: accent }]}>참고한 지침</Text>
              {/* 문서 제목 아래에 답과 겹치는 행을 한 줄씩, 같은 항목 머리말은 한 번만 (src/lib/source-lines.ts) */}
              {groupSources(item.sources, item.text, sourceLabel).map((g, gi) => (
                <View key={gi} style={styles.sourceItem}>
                  <Text style={styles.sourceName} numberOfLines={2}>{g.title}</Text>
                  {g.lines.map((l, li) => (
                    <View key={li}>
                      {l.heading && <Text style={styles.sourceHeading} numberOfLines={1}>{l.heading}</Text>}
                      <Text style={styles.sourceChunk} numberOfLines={3}>· {l.text}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          )}
          {info && (
            <Text style={[styles.answeredBy, { color: accent }]}>{info.answeredBy}</Text>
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
          <Ionicons name="arrow-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        </View>
        <TouchableOpacity onPress={clearHistory} style={styles.backBtn}>
          <Ionicons name="trash-outline" size={22} color={Semantic.fgSubtle} />
        </TouchableOpacity>
      </View>

      {/* AI 답변 참고용 안내 (항상 표시) */}
      <View style={styles.disclaimer} accessibilityRole="alert">
        <Ionicons name="alert-circle" size={18} color={Semantic.statusCaution} style={{ marginTop: 1 }} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.disclaimerText}>
            AI 답변은 참고용이에요. 가축에 이상 증상이 있으면 즉시 가축방역기관에 신고하고 수의사와 상담하세요.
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
                <Ionicons name="call" size={12} color={Semantic.statusCaution} />
                <Text style={styles.phoneChipText}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* 메시지 목록 */}
      {/* 인근 방역 공지(최근 7일, 축사 지역명이 제목에 있는 공지). 2026-12-01: 예전에는 질문 종류와 상관없이 입력창 위에 빨간 상자로 떠서
          방역 도우미·과태료 답에도 보였다 → 화면 위쪽으로 옮기고, 감염 경로 답(graph)일 때만 빨간 상자, 그 밖에는 작은 회색 안내 한 줄 */}
      {usesAlerts && nearbyAlerts.length > 0 && (graphShown ? (
        <View style={styles.alertBanner}>
          <Ionicons name="warning" size={16} color={Semantic.statusDanger} />
          <View style={{ flex: 1 }}>
            <Text style={styles.alertBannerTitle}>
              {`내 농장 인근 방역 공지 ${nearbyAlerts.length}건이 AI에 전달됨`}
            </Text>
            <Text style={styles.alertBannerSub} numberOfLines={1}>
              {nearbyAlerts[0]}
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.alertHint}>
          <Text style={styles.alertHintText} numberOfLines={2}>
            📍 내 농장 인근 방역 공지 {nearbyAlerts.length}건 · 감염 경로 질문에 함께 전달돼요
          </Text>
        </View>
      ))}

      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={m => m.id}
        renderItem={renderMessage}
        contentContainerStyle={styles.messageList}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
      />

      {/* 추천 질문 칩 */}
      {showSuggestions && suggestions.length > 0 && (
        <View style={styles.suggestionWrap}>
          <Text style={styles.suggestionLabel}>자주 묻는 질문</Text>
          <View style={styles.suggestionRow}>
            {suggestions.map((s, i) => (
              <TouchableOpacity
                key={i}
                style={[styles.suggestionChip, { borderColor: baseAccent }]}
                onPress={() => handleSend(s)}
                activeOpacity={0.75}
              >
                <Text style={[styles.suggestionText, { color: baseAccent }]} numberOfLines={2}>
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
            placeholder="방역·법령·질병 무엇이든 물어보세요"
            placeholderTextColor={Semantic.fgPlaceholder}
            multiline
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={() => handleSend(input)}
          />

          {/* 전송 버튼 */}
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: input.trim() ? baseAccent : Semantic.bgSubtle }]}
            onPress={() => handleSend(input)}
            disabled={!input.trim() || loading}
            activeOpacity={0.8}
          >
            <Ionicons name="send" size={18} color={input.trim() ? Semantic.fgOnBrand : Semantic.fgPlaceholder} />
          </TouchableOpacity>
        </View>
        <Text style={styles.privacyText}>{PRIVACY_HINT}</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, alignItems: 'center', gap: 4 },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },


  messageList: { padding: Spacing.s4, gap: Spacing.s3, paddingBottom: Spacing.s4 },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  msgRowUser: { flexDirection: 'row-reverse' },
  avatar: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  bubble: {
    maxWidth: '80%', borderRadius: Radius.md, paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
    backgroundColor: Semantic.bgSurface,   // AI 말풍선: 흰 카드(그림자 없음)
  },
  bubbleUser: { backgroundColor: Semantic.colorBrand, borderBottomRightRadius: 6 },   // 내 말풍선: 진한 초록
  bubbleAi: { borderBottomLeftRadius: 6, borderLeftWidth: 0 },
  bubbleText: { fontSize: Typography.bodySize, color: Semantic.fgDefault, lineHeight: 27 },
  bubbleTextUser: { color: Semantic.fgOnBrand },

  sourcesWrap: {
    marginTop: Spacing.s3, paddingTop: Spacing.s2, gap: 6,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
  },
  sourcesTitle: { fontSize: 12, fontWeight: '800' },
  sourceItem: { gap: 2 },
  sourceName: { fontSize: 15, fontWeight: '700', color: Semantic.fgDefault },
  sourceHeading: { fontSize: 14, fontWeight: '600', color: Semantic.fgMuted, lineHeight: 20, marginTop: 2 },
  sourceChunk: { fontSize: 15, color: Semantic.fgSubtle, lineHeight: 22 },
  generalTitle: { color: Semantic.fgMuted },
  generalNote: { fontSize: 15, color: Semantic.fgSubtle, lineHeight: 22 },
  answeredBy: { marginTop: Spacing.s2, fontSize: 11, fontWeight: '700', opacity: 0.85 },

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
    backgroundColor: Semantic.bgSurface, borderRadius: 14,   // 입력창: 흰 카드 + 회색 테두리
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
    borderWidth: 1.5, borderColor: Semantic.borderDefault,
  },
  sendBtn: {
    width: 48, height: 48, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center',
  },
  // 본문(18)에 가깝게(QA 13, 2026-11-30): 11 → 16
  privacyText: {
    fontSize: 16, lineHeight: 22, color: Semantic.fgSubtle, textAlign: 'center', paddingHorizontal: Spacing.s4,
    paddingBottom: Spacing.s2, backgroundColor: Semantic.bgSurface,
  },

  disclaimer: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
    backgroundColor: Semantic.statusCautionBg,
    borderBottomWidth: 1, borderBottomColor: Semantic.statusCautionBg,
  },
  disclaimerText: { fontSize: 15, fontWeight: '700', color: Semantic.statusCaution, lineHeight: 22 },
  disclaimerPhones: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  disclaimerLabel: { fontSize: 14, fontWeight: '700', color: Semantic.statusCaution },
  phoneChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: Radius.lg, borderWidth: 1, borderColor: Semantic.statusCaution,
    backgroundColor: Semantic.bgSurface,
  },
  phoneChipText: { fontSize: 15, fontWeight: '800', color: Semantic.statusCaution },

  alertBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: Spacing.s4, marginVertical: Spacing.s2,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.md,
    padding: Spacing.s3, borderWidth: 1, borderColor: Semantic.statusDangerBg,
  },
  alertHint: { paddingHorizontal: Spacing.s4, paddingVertical: 8, backgroundColor: Semantic.bgSubtle },
  alertHintText: { fontSize: 15, lineHeight: 21, color: Semantic.fgSubtle },
  alertBannerTitle: { fontSize: 15, fontWeight: '700', color: Semantic.statusDanger },
  alertBannerSub:   { fontSize: 14, color: Semantic.statusDanger, marginTop: 1 },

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
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Semantic.bgSurface,
    maxWidth: '48%',
  },
  suggestionText: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
  },
});
