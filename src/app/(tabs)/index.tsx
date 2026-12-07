import { useState, useCallback, useEffect } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NoticeBar from '../../components/common/NoticeBar';
import BigTile from '../../components/common/BigTile';
import { Card, StatusLabel, Chip, ServiceGrid, SectionTitle, SegmentedTabs, type ServiceItem } from '../../components/common/ui';
import { Semantic, Typography, Spacing, Radius } from '../../lib/theme';
import { EXAMPLE_QUESTIONS } from '../../lib/qa-router';
import { loadDailyStatus, type DailyStatus } from '../../lib/checklist-status';
import { useAuth } from '../../lib/auth';
import { useScaledStyles } from '../../lib/font-size';
import { fetchRecords, fetchNotices } from '../../lib/db';
import { setCaptureBarnId } from '../../lib/capture-store';
import { fetchRealtimeNotices } from '../../lib/realtime-notices';
import { useNotifStore, unreadCount } from '../../lib/notification-store';
import { useNotificationEngine, requestNotifPermission, getNotifPermission } from '../../lib/notification-engine';
import { registerServiceWorker, subscribePush, getPushState } from '../../lib/push-subscription';
import { SpotlightTarget, SpotlightTour, isSpotlightDone, type TourStep } from '../../lib/spotlight';

// 화면 안내(스포트라이트, 2026-12-06). 첫 방문 때 한 번(기기 기준), 설정의 "화면 안내"로 다시 볼 수 있다.
// 대상이 다른 화면에 있으면(기록·AI 질문) 하단 탭 아이콘을 강조해 화면 이동 없이 끝낸다
const TOUR_STEPS: TourStep[] = [
  { target: 'home-today',   text: '오늘 남은 방역 업무를 여기서 확인해요' },
  { target: 'home-check',   text: '체크리스트에서 오늘 할 방역을 하나씩 점검해요' },
  { target: 'home-photo',   text: '사진을 찍으면 AI가 방역일지 초안을 채워 줘요' },
  { target: 'tab-records',  text: '지난 기록은 기록 탭에서 날짜별로 다시 볼 수 있어요' },
  { target: 'tab-questions', text: '궁금한 방역 지침은 AI 질문에 물어보세요' },
  { target: 'home-comp',    text: '위반 항목을 골라 보상금이 얼마나 줄어들 수 있는지 미리 계산해 봐요' },
];

// 물어보기: 질문 탭의 예시 질문(EXAMPLE_QUESTIONS)을 그대로 쓰고 짧은 이름과 이모지만 붙인다
const ASK_LABELS: { emoji: string; label: string }[] = [
  { emoji: '🧴', label: '소독\n주기' },
  { emoji: '🚛', label: '차량 전파\n위험' },
  { emoji: '💰', label: '살처분\n보상금' },
  { emoji: '⚖️', label: '과태료\n대응' },
  { emoji: '📋', label: '방역일지\n항목' },
];

const DAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];

function getTodayLabel() {
  const d = new Date();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS_KO[d.getDay()]}요일`;
}

export default function HomeScreen() {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const router = useRouter();
  const { userId, userName } = useAuth();
  const { notifications } = useNotifStore();
  const notifCount = unreadCount(notifications);
  useNotificationEngine(userId);
  const [hasCctv, setHasCctv] = useState(false);
  const [todayCount, setTodayCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  // 오늘 체크리스트 남은 수(체크리스트 화면과 같은 판정). undefined = 계산 중, null = 계산 실패
  const [daily, setDaily] = useState<DailyStatus | null | undefined>(undefined);
  const [serviceTab, setServiceTab] = useState<'record' | 'ask'>('record');
  const [noticeItems, setNoticeItems] = useState<{ title: string }[]>([]);
  const [noticeLoaded, setNoticeLoaded] = useState(false);   // 공지를 다 불러왔는데 비었으면 "새 방역 공지가 없어요"
  const [nearNotice, setNearNotice] = useState<string | null>(null);
  // null = 아직 클라이언트 체크 전 (SSR/prerender에서 window 없으므로 반드시 useEffect로 읽어야 함)
  const [notifPerm, setNotifPerm] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState<boolean | null>(null);
  const [isIosAddToHome, setIsIosAddToHome] = useState(false);
  const { tour: tourParam } = useLocalSearchParams<{ tour?: string }>();
  const [tourOn, setTourOn] = useState(false);
  // 탭 화면은 다른 탭으로 가도 마운트된 채 숨겨진다. 숨은 홈이 안내를 띄우면 엉뚱한 곳에 구멍이 나므로
  // 홈이 보이고 있을 때만 시작한다(2026-12-07, AI 질문 탭에 6/6이 뜬 버그)
  const isFocused = useIsFocused();

  // 홈이 다 그려진 뒤(오늘 방역 계산이 끝난 뒤) 시작한다. 설정에서 다시 보기(?tour=1)면 저장값과 관계없이.
  // 기다리는 0.5초 사이에 다른 탭으로 가면 isFocused가 바뀌어 취소된다
  useEffect(() => {
    if (daily === undefined || tourOn || !isFocused) return;
    let cancelled = false;
    (async () => {
      const replay = tourParam === '1';
      if (!replay && await isSpotlightDone()) return;
      await new Promise(r => setTimeout(r, 500));
      if (!cancelled) setTourOn(true);
    })();
    return () => { cancelled = true; };
  }, [daily, tourParam, isFocused]);   // eslint-disable-line react-hooks/exhaustive-deps

  // 안내 중에 홈을 떠나면 닫기만 한다('봤음'은 저장하지 않음). 홈에 돌아오면 위 effect가 1단계부터 다시 띄운다
  useEffect(() => {
    if (!isFocused && tourOn) setTourOn(false);
  }, [isFocused, tourOn]);

  const endTour = useCallback(() => {
    setTourOn(false);
    if (tourParam) router.setParams({ tour: undefined } as any);
  }, [tourParam, router]);

  // SW 등록 + 클라이언트에서 권한/구독 상태 확인
  useEffect(() => {
    const perm = getNotifPermission();
    setNotifPerm(perm);
    // iOS 일반 사파리(홈 화면 미추가): Notification 미지원 → 홈 추가 안내 배너
    if (perm === 'unsupported') {
      const ios = /iPhone|iPad/i.test(navigator.userAgent);
      const standalone = (window.navigator as any).standalone === true;
      if (ios && !standalone) setIsIosAddToHome(true);
    }
    registerServiceWorker();
    getPushState().then(s => setPushSubscribed(s !== 'not_subscribed'));
  }, []);

  // 알림 권한 + Push 구독을 함께 처리
  const handleRequestNotif = async () => {
    const result = await requestNotifPermission();
    setNotifPerm(result);
    if (result === 'granted' && userId) {
      const ok = await subscribePush(userId);
      setPushSubscribed(ok ? true : false);
    }
  };

  // 허용 상태면 항상 DB에 구독 upsert (테이블 누락 등으로 미저장된 경우 복구)
  useEffect(() => {
    if (notifPerm === 'granted' && userId) {
      subscribePush(userId).then(ok => setPushSubscribed(ok));
    }
  }, [notifPerm, userId]);

  // 공지 배너(2026-12-06): 실시간 공지 → 비었거나 실패(401 포함)면 DB notices(GitHub Actions 수집) 최신 5건
  // → 그것도 없으면 "새 방역 공지가 없어요". 예시(mock) 공지는 실제 공지처럼 보이므로 쓰지 않는다
  useEffect(() => {
    let alive = true;
    const showDbNotices = () => fetchNotices()
      .then(db => { if (alive) setNoticeItems(db.slice(0, 5).map(n => ({ title: n.title }))); })
      .catch(() => {})
      .finally(() => { if (alive) setNoticeLoaded(true); });
    fetchRealtimeNotices().then(rt => {
      if (!alive) return;
      const alerts = rt.disease.map((d: { title: string }) => ({ title: `⚠️ ${d.title}` }));
      const lawItems = rt.law.map((l: { title: string }) => ({ title: l.title }));
      const combined = [...alerts, ...lawItems];
      if (rt.disease.length > 0) setNearNotice(rt.disease[0].title);
      if (combined.length === 0) return showDbNotices();
      setNoticeItems(combined);
      setNoticeLoaded(true);
    }).catch(showDbNotices);
    return () => { alive = false; };
  }, []);

  useFocusEffect(
    useCallback(() => {
      AsyncStorage.getItem('cctv_registered').then(val => setHasCctv(!!val));
      if (!userId) return;
      fetchRecords(userId).then(records => {
        const todayStr = new Date().toDateString();
        const todayRecs = records.filter(r => new Date(r.created_at).toDateString() === todayStr);
        setTodayCount(todayRecs.length);
        setPendingCount(todayRecs.filter(r => !r.tx_hash).length);
        loadDailyStatus(userId, records).then(setDaily).catch(() => setDaily(null));
      }).catch(() => setDaily(null));
    }, [userId])
  );

  const greetSub = hasCctv
    ? `${getTodayLabel()} · CCTV가 지켜드리고 있어요`
    : `${getTodayLabel()} · 편안한 하루 되세요`;

  // 01_home에 맞춘 홈(2026-11-30 개편 2차): 퀴즈 카드 → 정사각 타일 3개 → 공지 배너 → [기록하기 | 물어보기] 이모지 줄
  const recordItems: ServiceItem[] = [
    { key: 'dis', emoji: '🧴', label: '소독', onPress: () => { setCaptureBarnId(null); router.push('/camera?type=소독' as any); } },
    { key: 'veh', emoji: '🚛', label: '차량', onPress: () => { setCaptureBarnId(null); router.push('/camera?type=차량' as any); } },
    { key: 'hea', emoji: '🩺', label: '건강', onPress: () => router.push('/health-check' as any) },
    { key: 'wor', emoji: '👷', label: '근로자', onPress: () => router.push('/workers' as any) },
    { key: 'edu', emoji: '🎓', label: '교육', onPress: () => router.push('/education' as any) },
    { key: 'vis', emoji: '🚶', label: '방문자', onPress: () => { setCaptureBarnId(null); router.push('/camera?type=방문자' as any); } },
    { key: 'cctv', emoji: '📹', label: hasCctv ? 'CCTV' : 'CCTV 등록', onPress: () => router.push('/(tabs)/cctv' as any) },
    { key: 'help', emoji: '❓', label: '도움말', onPress: () => router.push('/help' as any) },
  ];
  const askItems: ServiceItem[] = [
    ...EXAMPLE_QUESTIONS.map((q, i) => ({
      key: `q${i}`,
      emoji: ASK_LABELS[i]?.emoji ?? '💬',
      label: ASK_LABELS[i]?.label ?? q,
      onPress: () => router.push(`/qa-chat?q=${encodeURIComponent(q)}` as any),
    })),
    { key: 'ask', emoji: '💬', label: '직접\n물어보기', onPress: () => router.push('/(tabs)/questions' as any) },
  ];

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {/* 상단: 왼쪽 글씨 로고 + 오른쪽 알림 */}
      <View style={styles.topHeader}>
        {/* 팜플 로고(assets/images/logo.png의 F+ 아이콘과 글자를 가로로 붙인 것) */}
        <Image
          source={require('../../../assets/images/logo-horizontal.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityRole="header"
          accessibilityLabel="팜플 FarmFlow"
        />
        <TouchableOpacity
          style={styles.bellBtn}
          accessibilityLabel={notifCount > 0 ? `알림 ${notifCount}개` : '알림'}
          onPress={() => router.push('/notifications' as any)}
        >
          <Ionicons name="notifications-outline" size={30} color={Semantic.fgDefault} />
          {notifCount > 0 && (
            <View style={styles.badgeDot}>
              <Text style={styles.badgeDotText}>{notifCount > 9 ? '9+' : notifCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 퀴즈 카드: 오늘 소독 하셨나요? */}
        <Card style={styles.quizCard}>
          <View style={styles.quizTop}>
            <SpotlightTarget id="home-today">
              <Chip emoji="📋">
                {daily ? (daily.remaining > 0 ? `오늘 남은 방역 ${daily.remaining}개` : '오늘 방역 모두 완료') : '매일 방역 확인'}
              </Chip>
            </SpotlightTarget>
            <TouchableOpacity style={styles.hintLink} onPress={() => router.push('/checklist' as any)} accessibilityRole="button">
              <Text style={styles.hintText}>체크리스트</Text>
              <Ionicons name="chevron-forward" size={20} color={Semantic.fgSubtle} />
            </TouchableOpacity>
          </View>
          <View style={styles.quizRow}>
            <Text style={styles.quizQ}>Q.</Text>
            <Text style={styles.quizText}>오늘 소독 하셨나요?</Text>
          </View>
          <Text style={styles.quizSub}>{userName}님 · {getTodayLabel()}</Text>
          <View style={styles.quizBtns}>
            <TouchableOpacity
              style={styles.quizBtn}
              onPress={() => { setCaptureBarnId(null); router.push('/camera?type=소독' as any); }}
              accessibilityRole="button"
              accessibilityLabel="했어요, 소독 기록 남기기"
            >
              <Ionicons name="checkmark-circle" size={26} color={Semantic.colorBrand} />
              <Text style={styles.quizBtnText}>했어요</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quizBtn}
              onPress={() => router.push('/checklist' as any)}
              accessibilityRole="button"
              accessibilityLabel="아직이요, 체크리스트 보기"
            >
              <Ionicons name="close-circle" size={26} color={Semantic.statusDanger} />
              <Text style={styles.quizBtnText}>아직이요</Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* 정사각 타일 3개 */}
        <View style={styles.tileRow}>
          <SpotlightTarget id="home-photo" style={styles.tileCell}>
            <BigTile emoji="📷" title={'직접\n촬영'} onPress={() => { setCaptureBarnId(null); router.push('/camera' as any); }} />
          </SpotlightTarget>
          <SpotlightTarget id="home-comp" style={styles.tileCell}>
            <BigTile emoji="💰" title={'보상금\n계산'} onPress={() => router.push('/compensation' as any)} />
          </SpotlightTarget>
          <SpotlightTarget id="home-check" style={styles.tileCell}>
            <BigTile emoji="✅" title={'방역\n체크리스트'} onPress={() => router.push('/checklist' as any)} />
          </SpotlightTarget>
        </View>

        {/* 공지사항 배너 */}
        <NoticeBar items={noticeItems} emptyText={noticeLoaded ? '새 방역 공지가 없어요' : undefined} onMore={() => router.push('/notices' as any)} />

        {/* 근처 방역 소식 */}
        {nearNotice && (
          <Card style={styles.rowCard} onPress={() => router.push('/notices' as any)} accessibilityLabel={`방역 소식: ${nearNotice}`}>
            <Text style={styles.rowEmoji}>🚨</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <StatusLabel tone="danger">근처 방역 소식</StatusLabel>
              <Text style={styles.rowTitle} numberOfLines={2}>{nearNotice}</Text>
            </View>
            <Ionicons name="chevron-forward" size={22} color={Semantic.fgSubtle} />
          </Card>
        )}

        {/* 알림 안내 (notifPerm null = 클라이언트 로드 전, 렌더 안 함) */}
        {isIosAddToHome ? (
          <Card style={styles.rowCard}>
            <Text style={styles.rowEmoji}>📲</Text>
            <Text style={styles.rowSub}>
              방역 알림을 받으려면 사파리 하단 공유 버튼 → <Text style={{ fontWeight: '700' }}>홈 화면에 추가</Text>로 설치해 주세요
            </Text>
          </Card>
        ) : notifPerm === 'denied' ? (
          <Card style={styles.rowCard}>
            <Text style={styles.rowEmoji}>🔕</Text>
            <Text style={styles.rowSub}>브라우저 설정에서 알림을 허용하면 방역 누락 시 알림을 받을 수 있어요</Text>
          </Card>
        ) : (notifPerm === 'default' || (notifPerm === 'granted' && pushSubscribed === false)) ? (
          <Card style={styles.rowCard} onPress={handleRequestNotif} accessibilityLabel="방역 마감 알림 허용하기">
            <Text style={styles.rowEmoji}>🔔</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>방역 마감 알림 받기</Text>
              <Text style={styles.rowSub}>소독·차량 기록 누락 시 알려드려요</Text>
            </View>
            <View style={styles.notifBtn}><Text style={styles.notifBtnText}>허용</Text></View>
          </Card>
        ) : null}

        {/* 기록하기 | 물어보기 */}
        <Card style={styles.serviceCard}>
          <SegmentedTabs
            items={[{ key: 'record', label: '기록하기' }, { key: 'ask', label: '물어보기' }]}
            value={serviceTab}
            onChange={setServiceTab}
            activeBlue
          />
          <View style={{ paddingHorizontal: Spacing.s1 }}>
            <SectionTitle>{serviceTab === 'record' ? '방역 기록하기' : 'AI에게 물어보기'}</SectionTitle>
          </View>
          <ServiceGrid items={serviceTab === 'record' ? recordItems : askItems} columns={4} />
        </Card>
      </ScrollView>
      <SpotlightTour visible={tourOn} steps={TOUR_STEPS} onFinish={endTour} />
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.s3, paddingTop: Spacing.s1, paddingBottom: Spacing.s10, gap: Spacing.s3 },

  topHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    height: 68, paddingLeft: Spacing.s4, paddingRight: Spacing.s2,
    backgroundColor: Semantic.bgCanvas,
  },
  logo: { height: 36, width: 170 },   // 원본 679×144 비율
  bellBtn: { position: 'relative', width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  badgeDot: {
    position: 'absolute', top: 8, right: 6,
    minWidth: 24, height: 24, borderRadius: 12,
    backgroundColor: Semantic.colorLime,   // 라임은 알림 점 같은 포인트에만
    borderWidth: 2, borderColor: Semantic.colorBrandStrong,   // 라임과 연회색 바탕 대비가 낮아(1.5) 진한 초록 테두리로 경계를 준다
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5,
  },
  badgeDotText: { fontSize: 13, fontWeight: '800', color: Semantic.fgOnLime },

  quizCard: { gap: Spacing.s4, paddingTop: Spacing.s5 },
  quizTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: Spacing.s2 },   // 큰 글자에서는 링크가 다음 줄로
  hintLink: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  hintText: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },
  quizRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  quizQ: { fontSize: 23, lineHeight: 30, fontWeight: '800', color: Semantic.colorBrand },
  quizText: { flex: 1, fontSize: 20, lineHeight: 30, fontWeight: '500', color: Semantic.fgDefault, letterSpacing: -0.4 },
  quizSub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: -Spacing.s3, paddingLeft: 32 },
  quizBtns: { flexDirection: 'row', gap: Spacing.s3 },
  quizBtn: {
    flex: 1, minHeight: 56, borderRadius: 14, borderWidth: 1.5, borderColor: Semantic.borderDefault,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: Semantic.bgSurface,
  },
  quizBtnText: { fontSize: Typography.bodySize, fontWeight: '500', color: Semantic.fgDefault },

  tileRow: { flexDirection: 'row', gap: Spacing.s3 },
  tileCell: { flex: 1 },

  rowCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, paddingVertical: Spacing.s4 },
  rowEmoji: { fontSize: 32 },
  rowTitle: { fontSize: Typography.bodySize, lineHeight: 25, fontWeight: '700', color: Semantic.fgDefault },
  rowSub: { flex: 1, fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle },
  notifBtn: {
    minHeight: 44, paddingHorizontal: Spacing.s4, borderRadius: 10,
    backgroundColor: Semantic.colorBrandSoft, alignItems: 'center', justifyContent: 'center',
  },
  notifBtnText: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.colorBrandStrong },

  serviceCard: { gap: Spacing.s5, paddingHorizontal: Spacing.s4 },
});
