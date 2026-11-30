import { useState, useCallback, useEffect } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NoticeBar from '../../components/common/NoticeBar';
import BigTile from '../../components/common/BigTile';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../../lib/theme';
import { useAuth } from '../../lib/auth';
import { useFontSize, useScaledStyles } from '../../lib/font-size';
import { fetchRecords, fetchNotices } from '../../lib/db';
import { setCaptureBarnId } from '../../lib/capture-store';
import { NOTICES as NOTICE_DATA } from '../../lib/mock-data';
import { fetchRealtimeNotices } from '../../lib/realtime-notices';
import { useNotifStore, unreadCount } from '../../lib/notification-store';
import { useNotificationEngine, requestNotifPermission, getNotifPermission } from '../../lib/notification-engine';
import { registerServiceWorker, subscribePush, getPushState } from '../../lib/push-subscription';

const STATIC_NOTICES = NOTICE_DATA.map((n: { title: string }) => ({ title: n.title }));
const DAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];

function getTodayLabel() {
  const d = new Date();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS_KO[d.getDay()]}요일`;
}

export default function HomeScreen() {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용(QA H)
  const router = useRouter();
  const { userId, userName } = useAuth();
  const { scale } = useFontSize();
  const { notifications } = useNotifStore();
  const notifCount = unreadCount(notifications);
  useNotificationEngine(userId);
  const [hasCctv, setHasCctv] = useState(false);
  const [todayCount, setTodayCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [noticeItems, setNoticeItems] = useState<{ title: string }[]>([]);
  const [nearNotice, setNearNotice] = useState<string | null>(null);
  // null = 아직 클라이언트 체크 전 (SSR/prerender에서 window 없으므로 반드시 useEffect로 읽어야 함)
  const [notifPerm, setNotifPerm] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState<boolean | null>(null);
  const [isIosAddToHome, setIsIosAddToHome] = useState(false);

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

  useEffect(() => {
    fetchRealtimeNotices().then(rt => {
      // 세션 만료 등으로 실시간 공지를 못 받으면(401) 요약 없이 DB 공지 제목만 보여 준다
      if (rt.unauthorized) {
        fetchNotices()
          .then(db => setNoticeItems(db.length > 0 ? db.slice(0, 5).map(n => ({ title: n.title })) : STATIC_NOTICES))
          .catch(() => setNoticeItems(STATIC_NOTICES));
        return;
      }
      const alerts = rt.disease.map((d: { title: string }) => ({ title: `⚠️ ${d.title}` }));
      const lawItems = rt.law.map((l: { title: string }) => ({ title: l.title }));
      const combined = [...alerts, ...lawItems];
      setNoticeItems(combined.length > 0 ? combined : STATIC_NOTICES);
      if (rt.disease.length > 0) setNearNotice(rt.disease[0].title);
    }).catch(() => {
      setNoticeItems(STATIC_NOTICES);
    });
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
      }).catch(() => {});
    }, [userId])
  );

  const greetSub = hasCctv
    ? `${getTodayLabel()} · CCTV가 지켜드리고 있어요`
    : `${getTodayLabel()} · 편안한 하루 되세요`;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {/* 상단 헤더 — 로고 왼쪽 끝 + 알림 오른쪽 끝 */}
      <View style={styles.topHeader}>
        <View style={{ width: 48 }} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Image
            source={require('../../../assets/images/logo.png')}
            style={styles.headerLogo}
            resizeMode="contain"
          />
        </View>
        <TouchableOpacity
          style={styles.bellBtn}
          accessibilityLabel="알림"
          onPress={() => router.push('/notifications' as any)}
        >
          <Ionicons name="notifications" size={26} color={Semantic.fgMuted} />
          {notifCount > 0 && (
            <View style={styles.badgeDot}>
              <Text style={styles.badgeDotText}>{notifCount > 9 ? '9+' : notifCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <NoticeBar items={noticeItems} onMore={() => router.push('/notices' as any)} />

      {/* 알림 배너 (notifPerm null = 클라이언트 로드 전, 렌더 안 함) */}
      {isIosAddToHome ? (
        <View style={[styles.notifBanner, styles.notifBannerDenied]}>
          <Ionicons name="add-circle-outline" size={20} color={Semantic.fgSubtle} />
          <Text style={styles.notifBannerDeniedText}>
            방역 알림을 받으려면 사파리 하단 공유 버튼 → <Text style={{ fontWeight: '700' }}>홈 화면에 추가</Text>로 설치해 주세요
          </Text>
        </View>
      ) : notifPerm === 'denied' ? (
        <View style={[styles.notifBanner, styles.notifBannerDenied]}>
          <Ionicons name="notifications-off-outline" size={20} color={Semantic.fgSubtle} />
          <Text style={styles.notifBannerDeniedText}>
            브라우저 설정에서 알림을 허용하면 방역 누락 시 알림을 받을 수 있어요
          </Text>
        </View>
      ) : (notifPerm === 'default' || (notifPerm === 'granted' && pushSubscribed === false)) ? (
        <TouchableOpacity style={styles.notifBanner} onPress={handleRequestNotif} activeOpacity={0.85}>
          <Ionicons name="notifications-outline" size={20} color={Semantic.colorGov} />
          <View style={{ flex: 1 }}>
            <Text style={styles.notifBannerTitle}>방역 마감 알림 허용하기</Text>
            <Text style={styles.notifBannerSub}>소독·차량 기록 누락 시 알려드려요</Text>
          </View>
          <Text style={styles.notifBannerBtn}>허용</Text>
        </TouchableOpacity>
      ) : null}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 인사 행 */}
        <View style={styles.greetRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.greetName, { fontSize: Typography.h3Size * scale }]}>
              {userName}님, 안녕하세요
            </Text>
            <Text style={[styles.greetSub, { fontSize: Typography.captionSize * scale }]}>
              {greetSub}
            </Text>
          </View>
        </View>

        {/* 오늘 남긴 기록 카드 — CCTV 자동 기록만이 아니라 직접 남긴 기록까지 센다(QA 6, 2026-11-30) */}
        <TouchableOpacity
          style={[styles.statusCard, Shadow.sm]}
          activeOpacity={0.8}
          onPress={() => router.push('/(tabs)/records' as any)}
        >
          <View>
            <Text style={styles.statusLabel}>오늘 남긴 기록</Text>
            <Text style={styles.statusCount}>
              <Text style={styles.statusNum}>{todayCount}</Text>
              {' '}건
            </Text>
          </View>
          {pendingCount > 0 && (
            <View style={styles.reviewPill}>
              <Text style={styles.reviewText}>검토 {pendingCount}건 {'>'}</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* CCTV 히어로 타일 */}
        <BigTile
          size="hero"
          tone="brand"
          icon="videocam"
          title={hasCctv ? 'CCTV 확인' : 'CCTV를 등록해 주세요'}
          sub={hasCctv ? '지금 축사 모습 보기' : '자동으로 방역 기록이 남아요'}
          onPress={() => router.push('/(tabs)/cctv' as any)}
        />

        {/* 하프 타일 행 */}
        <View style={styles.halfRow}>
          <View style={styles.halfCell}>
            <BigTile
              size="half"
              tone="success"
              icon={hasCctv ? 'videocam' : 'camera'}
              title={hasCctv ? '기록 확인' : '직접 촬영'}
              sub={hasCctv ? '자동 영상 모아보기' : '수동으로 기록'}
              onPress={() => hasCctv
                ? router.push('/(tabs)/records' as any)
                : (setCaptureBarnId(null), router.push('/camera' as any))
              }
            />
          </View>
          <View style={styles.halfCell}>
            <BigTile
              size="half"
              tone="warm"
              icon="calculator"
              title="보상금 계산"
              sub="예상 금액 확인"
              onPress={() => router.push('/compensation' as any)}
            />
          </View>
        </View>

        {/* 방역 체크리스트 */}
        <BigTile
          size="half"
          tone="success"
          icon="checkmark-circle"
          title="방역 체크리스트"
          sub="일간 · 주간 · 월간 관리"
          onPress={() => router.push('/checklist' as any)}
        />

        {/* 일일 관리 타일 행 */}
        <View style={styles.halfRow}>
          <View style={styles.halfCell}>
            <BigTile
              size="half"
              tone="gov"
              icon="fitness"
              title="가축 건강 점검"
              sub="폐사·이상증상 일일 기록"
              onPress={() => router.push('/health-check' as any)}
            />
          </View>
          <View style={styles.halfCell}>
            <BigTile
              size="half"
              tone="warm"
              icon="people"
              title="근로자 관리"
              sub="외국인 근로자 일일 확인"
              onPress={() => router.push('/workers' as any)}
            />
          </View>
        </View>

        {/* 교육 관리 */}
        <BigTile
          size="half"
          tone="accent"
          icon="school"
          title="교육 관리"
          sub="방역·안전교육 기록 및 서명"
          onPress={() => router.push('/education' as any)}
        />

        {/* 근처 방역 소식 */}
        {nearNotice && (
          <TouchableOpacity
            style={[styles.nearNoticeCard, Shadow.sm]}
            activeOpacity={0.8}
            onPress={() => router.push('/notices' as any)}
          >
            <View style={[styles.nearNoticeIcon, { backgroundColor: Semantic.statusDangerBg }]}>
              <Ionicons name="warning" size={18} color={Semantic.statusDanger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.nearNoticeLabel}>방역 소식</Text>
              <Text style={styles.nearNoticeTitle} numberOfLines={1}>{nearNotice}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Semantic.fgPlaceholder} />
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  scroll: { flex: 1 },
  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: 14 },

  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 64,
    paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  headerLogo: {
    width: 230,
    height: 77,
  },
  greetRow: {
    paddingVertical: Spacing.s2,
  },
  greetName: {
    fontWeight: '700',
    color: Semantic.fgDefault,
    letterSpacing: -0.3,
  },
  greetSub: {
    color: Semantic.fgSubtle,
    marginTop: 2,
  },
  bellBtn: {
    position: 'relative',
    width: 48, height: 48,
    borderRadius: Radius.sm,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute', top: 8, right: 8,
    minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: Semantic.statusDanger,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeDotText: { fontSize: 11, fontWeight: '700', color: '#fff', lineHeight: 13 },

  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  statusLabel: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginBottom: 2 },
  statusCount: {
    fontSize: Typography.bodyLgSize,
    color: Semantic.fgDefault,
    fontWeight: '600',
    lineHeight: 40,
  },
  statusNum: {
    fontSize: 34,
    fontWeight: '800',
    color: Semantic.fgDefault,
  },
  reviewPill: {
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: Radius.pill,
    backgroundColor: Semantic.statusCautionBg,
  },
  reviewText: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.statusCaution },

  halfRow: { flexDirection: 'row', gap: 14 },
  halfCell: { flex: 1 },

  nearNoticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  nearNoticeIcon: {
    width: 36, height: 36, borderRadius: Radius.sm,
    alignItems: 'center', justifyContent: 'center',
    flexShrink: 0,
  },
  nearNoticeLabel: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },
  nearNoticeTitle: {
    fontSize: Typography.bodySize,
    fontWeight: '600',
    color: Semantic.fgDefault,
    marginTop: 1,
  },

  notifBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.colorGovSoft,
    borderBottomWidth: 1, borderBottomColor: Semantic.colorGov + '33',
    paddingHorizontal: Spacing.s4, paddingVertical: 10,
  },
  notifBannerDenied: {
    backgroundColor: Semantic.bgSubtle,
    borderBottomColor: Semantic.hairline,
  },
  notifBannerDeniedText: {
    flex: 1, fontSize: 12, color: Semantic.fgSubtle, lineHeight: 18,
  },
  notifBannerTitle: {
    fontSize: 14, fontWeight: '700', color: Semantic.colorGov,
  },
  notifBannerSub: {
    fontSize: 12, color: Semantic.colorGov, opacity: 0.75, marginTop: 1,
  },
  notifBannerBtn: {
    fontSize: 13, fontWeight: '800', color: Semantic.colorGov,
    backgroundColor: Semantic.colorGov + '22',
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
});
