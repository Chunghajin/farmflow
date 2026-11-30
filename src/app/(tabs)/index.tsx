import { useState, useCallback, useEffect } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NoticeBar from '../../components/common/NoticeBar';
import BigTile from '../../components/common/BigTile';
import { Card, StatusLabel, InfoBox, InfoRow, Button, ServiceGrid, SectionTitle } from '../../components/common/ui';
import { Semantic, Typography, Spacing, Radius } from '../../lib/theme';
import { loadDailyStatus, type DailyStatus } from '../../lib/checklist-status';
import { useAuth } from '../../lib/auth';
import { useScaledStyles } from '../../lib/font-size';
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
  const { notifications } = useNotifStore();
  const notifCount = unreadCount(notifications);
  useNotificationEngine(userId);
  const [hasCctv, setHasCctv] = useState(false);
  const [todayCount, setTodayCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  // 오늘 체크리스트 남은 수(체크리스트 화면과 같은 판정). undefined = 계산 중, null = 계산 실패
  const [daily, setDaily] = useState<DailyStatus | null | undefined>(undefined);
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
        loadDailyStatus(userId, records).then(setDaily).catch(() => setDaily(null));
      }).catch(() => setDaily(null));
    }, [userId])
  );

  const greetSub = hasCctv
    ? `${getTodayLabel()} · CCTV가 지켜드리고 있어요`
    : `${getTodayLabel()} · 편안한 하루 되세요`;

  // 상태 문장(2026-11-30 개편): 오늘 남은 방역을 제목으로 크게
  const statusTitle = daily === undefined
    ? '오늘 방역을 확인하고 있어요'
    : daily === null
      ? `오늘 남긴 기록이 ${todayCount}건이에요`
      : daily.remaining > 0
        ? `오늘 방역 ${daily.remaining}개가 남았어요`
        : '오늘 방역을 모두 마쳤어요';
  const statusTone = daily && daily.remaining > 0 ? 'caution' : 'brand';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {/* 상단 헤더 — 로고 왼쪽 + 알림 오른쪽 */}
      <View style={styles.topHeader}>
        <Image
          source={require('../../../assets/images/logo.png')}
          style={styles.headerLogo}
          resizeMode="contain"
          accessibilityLabel="팜플"
        />
        <TouchableOpacity
          style={styles.bellBtn}
          accessibilityLabel={notifCount > 0 ? `알림 ${notifCount}개` : '알림'}
          onPress={() => router.push('/notifications' as any)}
        >
          <Ionicons name="notifications-outline" size={28} color={Semantic.fgDefault} />
          {notifCount > 0 && (
            <View style={styles.badgeDot}>
              <Text style={styles.badgeDotText}>{notifCount > 9 ? '9+' : notifCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 인사 */}
        <View style={styles.greetRow}>
          <Text style={styles.greetName}>{userName}님, 안녕하세요</Text>
          <Text style={styles.greetSub}>{greetSub}</Text>
        </View>

        <NoticeBar items={noticeItems} onMore={() => router.push('/notices' as any)} />

        {/* 알림 안내 (notifPerm null = 클라이언트 로드 전, 렌더 안 함) */}
        {isIosAddToHome ? (
          <Card style={styles.notifCard}>
            <Ionicons name="add-circle-outline" size={24} color={Semantic.fgSubtle} />
            <Text style={styles.notifDeniedText}>
              방역 알림을 받으려면 사파리 하단 공유 버튼 → <Text style={{ fontWeight: '700' }}>홈 화면에 추가</Text>로 설치해 주세요
            </Text>
          </Card>
        ) : notifPerm === 'denied' ? (
          <Card style={styles.notifCard}>
            <Ionicons name="notifications-off-outline" size={24} color={Semantic.fgSubtle} />
            <Text style={styles.notifDeniedText}>
              브라우저 설정에서 알림을 허용하면 방역 누락 시 알림을 받을 수 있어요
            </Text>
          </Card>
        ) : (notifPerm === 'default' || (notifPerm === 'granted' && pushSubscribed === false)) ? (
          <Card style={styles.notifCard} onPress={handleRequestNotif} accessibilityLabel="방역 마감 알림 허용하기">
            <Ionicons name="notifications-outline" size={24} color={Semantic.colorBrand} />
            <View style={{ flex: 1 }}>
              <Text style={styles.notifTitle}>방역 마감 알림 받기</Text>
              <Text style={styles.notifSub}>소독·차량 기록 누락 시 알려드려요</Text>
            </View>
            <View style={styles.notifBtn}><Text style={styles.notifBtnText}>허용</Text></View>
          </Card>
        ) : null}

        {/* 오늘 상태 카드 — 상태 라벨 → 큰 제목 → 회색 정보 박스 → 넓은 버튼.
            남은 수는 체크리스트와 같은 판정, 오늘 남긴 기록은 직접 남긴 기록까지 센다(QA 6) */}
        <Card style={styles.statusCard}>
          <StatusLabel tone={statusTone} icon={statusTone === 'caution' ? 'alert-circle' : 'checkmark-circle'}>
            {getTodayLabel()} 방역
          </StatusLabel>
          <Text style={styles.statusTitle}>{statusTitle}</Text>
          <InfoBox>
            {daily ? <InfoRow label="체크리스트" value={`${daily.total - daily.remaining} / ${daily.total} 완료`} /> : null}
            <InfoRow label="오늘 기록" value={`${todayCount}건`} />
            {pendingCount > 0 && (
              <InfoRow label="확인 대기" value={`${pendingCount}건`} valueStyle={{ color: Semantic.statusCaution }} />
            )}
          </InfoBox>
          <Button
            label={daily && daily.remaining === 0 ? '체크리스트 보기' : '남은 방역 하러 가기'}
            onPress={() => router.push('/checklist' as any)}
          />
          <TouchableOpacity
            style={styles.moreLink}
            onPress={() => router.push('/(tabs)/records' as any)}
            accessibilityRole="button"
          >
            <Text style={styles.moreLinkText}>오늘 기록 보기</Text>
            <Ionicons name="chevron-forward" size={20} color={Semantic.fgMuted} />
          </TouchableOpacity>
        </Card>

        {/* 큰 타일 3개 */}
        <View style={styles.tileRow}>
          <View style={styles.tileCell}>
            <BigTile
              size="third"
              icon="camera-outline"
              title="직접 촬영"
              onPress={() => { setCaptureBarnId(null); router.push('/camera' as any); }}
            />
          </View>
          <View style={styles.tileCell}>
            <BigTile
              size="third"
              icon="calculator-outline"
              title="보상금 계산"
              onPress={() => router.push('/compensation' as any)}
            />
          </View>
          <View style={styles.tileCell}>
            <BigTile
              size="third"
              icon="checkbox-outline"
              title="체크리스트"
              onPress={() => router.push('/checklist' as any)}
            />
          </View>
        </View>

        {/* 근처 방역 소식 */}
        {nearNotice && (
          <Card style={styles.nearNoticeCard} onPress={() => router.push('/notices' as any)} accessibilityLabel={`방역 소식: ${nearNotice}`}>
            <View style={{ flex: 1, gap: 4 }}>
              <StatusLabel tone="danger" icon="warning">방역 소식</StatusLabel>
              <Text style={styles.nearNoticeTitle} numberOfLines={2}>{nearNotice}</Text>
            </View>
            <Ionicons name="chevron-forward" size={22} color={Semantic.fgSubtle} />
          </Card>
        )}

        {/* 자주 쓰는 기능 */}
        <Card style={{ gap: Spacing.s4 }}>
          <SectionTitle>자주 쓰는 기능</SectionTitle>
          <ServiceGrid
            items={[
              { key: 'cctv', icon: 'videocam-outline', label: hasCctv ? 'CCTV 보기' : 'CCTV 등록', onPress: () => router.push('/(tabs)/cctv' as any) },
              { key: 'health', icon: 'fitness-outline', label: '가축 건강\n점검', onPress: () => router.push('/health-check' as any) },
              { key: 'workers', icon: 'people-outline', label: '근로자\n관리', onPress: () => router.push('/workers' as any) },
              { key: 'edu', icon: 'school-outline', label: '교육\n관리', onPress: () => router.push('/education' as any) },
              { key: 'notices', icon: 'megaphone-outline', label: '방역 소식', onPress: () => router.push('/notices' as any) },
              { key: 'help', icon: 'help-circle-outline', label: '도움말', onPress: () => router.push('/help' as any) },
            ]}
          />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s2, paddingBottom: Spacing.s10, gap: Spacing.s3 },

  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 64,
    paddingLeft: Spacing.s2,
    paddingRight: Spacing.s3,
    backgroundColor: Semantic.bgCanvas,
  },
  headerLogo: { width: 180, height: 60, marginLeft: -Spacing.s4 },
  bellBtn: {
    position: 'relative',
    width: 56, height: 56,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute', top: 8, right: 6,
    minWidth: 22, height: 22, borderRadius: 11,
    backgroundColor: Semantic.statusDanger,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 5,
  },
  badgeDotText: { fontSize: 13, fontWeight: '800', color: Semantic.fgOnBrand },

  greetRow: { paddingHorizontal: Spacing.s1, paddingTop: Spacing.s2, paddingBottom: Spacing.s2 },
  greetName: {
    fontSize: Typography.h2Size, lineHeight: Typography.h2Line,
    fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.3,
  },
  greetSub: { fontSize: Typography.captionSize, lineHeight: Typography.captionLine, color: Semantic.fgSubtle, marginTop: 4 },

  notifCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, paddingVertical: Spacing.s4 },
  notifDeniedText: { flex: 1, fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle },
  notifTitle: { fontSize: Typography.bodySize, lineHeight: 24, fontWeight: '700', color: Semantic.fgDefault },
  notifSub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: 2 },
  notifBtn: {
    minHeight: 44, paddingHorizontal: Spacing.s4, borderRadius: Radius.pill,
    backgroundColor: Semantic.colorBrandSoft, alignItems: 'center', justifyContent: 'center',
  },
  notifBtnText: { fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.colorBrandStrong },

  statusCard: { gap: Spacing.s4, paddingTop: Spacing.s6 },
  statusTitle: {
    fontSize: Typography.h2Size, lineHeight: Typography.h2Line,
    fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.4, marginTop: -Spacing.s2,
  },
  moreLink: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2,
    minHeight: 44, borderTopWidth: 1, borderTopColor: Semantic.hairline, paddingTop: Spacing.s3,
  },
  moreLinkText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgMuted },

  tileRow: { flexDirection: 'row', gap: Spacing.s3 },
  tileCell: { flex: 1 },

  nearNoticeCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3 },
  nearNoticeTitle: {
    fontSize: Typography.bodySize, lineHeight: 26,
    fontWeight: '700', color: Semantic.fgDefault,
  },
});
