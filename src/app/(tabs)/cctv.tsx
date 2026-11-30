import { useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Video, ResizeMode } from 'expo-av';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { setCaptureBarnId } from '../../lib/capture-store';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../../lib/theme';

type CamStatus = 'detecting' | 'recording' | 'idle' | 'offline';

type Camera = {
  id: string;
  name: string;
  sub: string;
  status: CamStatus;
  detectedToday?: number;
  hlsUrl?: string;
  rtsp_url?: string;
};

const STATUS_COLOR: Record<CamStatus, { icon: string; iconBg: string; text: string; textColor: string }> = {
  detecting: { icon: Semantic.colorBrand,       iconBg: Semantic.colorBrandSoft, text: '감지 중',   textColor: Semantic.colorBrand },
  recording: { icon: Semantic.statusDanger,     iconBg: Semantic.statusDangerBg, text: '녹화 중',   textColor: Semantic.statusDanger },
  idle:      { icon: Semantic.fgMuted,          iconBg: Semantic.bgSubtle,       text: '대기 중',   textColor: Semantic.fgSubtle },
  offline:   { icon: Semantic.fgPlaceholder,    iconBg: Semantic.bgSubtle,       text: '연결 끊김', textColor: Semantic.fgPlaceholder },
};

function getDetectText(cam: Camera) {
  if (cam.status === 'detecting') return '소독 동작을 감지하는 중';
  if (cam.status === 'recording') return '차량 출입을 녹화하는 중';
  return '대기 중';
}

function getStatusText(cam: Camera) {
  const base = STATUS_COLOR[cam.status].text;
  if (cam.status === 'idle' && cam.detectedToday) return `${base} · 오늘 감지 ${cam.detectedToday}건`;
  return base;
}

const BENEFITS = [
  { icon: 'cloud-upload-outline' as const, text: '아무것도 안 해도 기록이 쌓여요' },
  { icon: 'shield-checkmark-outline' as const, text: '보상금 심사에 그대로 제출돼요' },
  { icon: 'eye-outline' as const, text: '집에서도 축사를 볼 수 있어요' },
];

export default function CctvScreen() {
  const router = useRouter();
  const { userId } = useAuth();

  const [hasCctv, setHasCctv] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [loadingCams, setLoadingCams] = useState(false);

  useFocusEffect(
    useCallback(() => {
      AsyncStorage.getItem('cctv_registered').then(val => {
        const registered = !!val;
        setHasCctv(registered);
        if (registered && userId) fetchCameras();
      });
    }, [userId])
  );

  const fetchCameras = async () => {
    setLoadingCams(true);
    const { data } = await supabase
      .from('cameras')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (data && data.length > 0) {
      setCameras(data.map(r => ({
        id: r.id,
        name: r.name,
        sub: r.sub ?? '',
        status: (r.status as CamStatus) ?? 'idle',
        hlsUrl: r.hls_url ?? undefined,
        rtsp_url: r.rtsp_url ?? undefined,
      })));
    }
    setLoadingCams(false);
  };

  const handleRegister = () => router.push('/register-camera');

  const liveCam = cameras.find(c => c.status !== 'offline') ?? cameras[0];
  const connectedCount = cameras.filter(c => c.status !== 'offline').length;

  /* ── 빈 상태 ── */
  if (!hasCctv) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>CCTV</Text>
        </View>

        <ScrollView contentContainerStyle={styles.emptyContent} showsVerticalScrollIndicator={false}>
          <View style={styles.emptyIllust}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="videocam" size={44} color={Semantic.colorBrand} />
            </View>
            <Text style={styles.emptyTitle}>CCTV를 등록해 주세요</Text>
            <Text style={styles.emptyDesc}>
              CCTV를 연결하면 소독, 차량 출입, 접종 기록이{'\n'}자동으로 남습니다.{'\n'}평소처럼 일하시면 됩니다.
            </Text>
          </View>

          <View style={styles.emptyCtaGroup}>
            <TouchableOpacity style={styles.ctaPrimary} onPress={handleRegister} activeOpacity={0.85}>
              <Text style={styles.ctaPrimaryText}>CCTV 등록 시작</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ctaSecondary}
              onPress={() => { setCaptureBarnId(null); router.push('/camera' as any); }}
              activeOpacity={0.85}
            >
              <Text style={styles.ctaSecondaryText}>우선 직접 촬영으로 기록할게요</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.benefitSection}>
            <Text style={styles.benefitTitle}>CCTV가 있으면 좋은 점</Text>
            <View style={styles.benefitList}>
              {BENEFITS.map((b, i) => (
                <View key={i} style={[styles.benefitRow, Shadow.sm]}>
                  <View style={[styles.benefitIcon, { backgroundColor: Semantic.colorBrandSoft }]}>
                    <Ionicons name={b.icon} size={20} color={Semantic.colorBrand} />
                  </View>
                  <Text style={styles.benefitText}>{b.text}</Text>
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  /* ── 로딩 중 ── */
  if (loadingCams) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>CCTV</Text>
        </View>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
          <Text style={styles.loadingText}>카메라 목록 불러오는 중...</Text>
        </View>
      </SafeAreaView>
    );
  }

  /* ── 등록은 됐지만 카메라 없음 (DB 오류 등) ── */
  if (cameras.length === 0) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>CCTV</Text>
          <TouchableOpacity style={styles.headerAddBtn} onPress={handleRegister}>
            <Ionicons name="add" size={26} color={Semantic.colorBrand} />
          </TouchableOpacity>
        </View>
        <View style={styles.loadingWrap}>
          <Ionicons name="videocam-off-outline" size={48} color={Semantic.fgPlaceholder} />
          <Text style={styles.loadingText}>등록된 카메라가 없습니다</Text>
          <TouchableOpacity style={styles.ctaPrimary} onPress={handleRegister} activeOpacity={0.85}>
            <Text style={styles.ctaPrimaryText}>카메라 추가하기</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  /* ── 연결 상태 ── */
  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>CCTV</Text>
        <TouchableOpacity style={styles.headerAddBtn} onPress={handleRegister}>
          <Ionicons name="add" size={26} color={Semantic.colorBrand} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.connContent} showsVerticalScrollIndicator={false}>
        {/* 연결 배너 */}
        <View style={[styles.connBanner, Shadow.sm]}>
          <View style={styles.connDot} />
          <Text style={styles.connText}>
            <Text style={styles.connStrong}>연결됨</Text>
            {'  ·  '}CCTV {connectedCount}대가 지켜보고 있어요
          </Text>
        </View>

        {/* 지금 보기 */}
        {liveCam && (
          <>
            <Text style={styles.sectionTitle}>지금 보기</Text>
            <View style={[styles.liveCard, Shadow.sm]}>
              <View style={styles.liveFeed}>
                {liveCam.hlsUrl ? (
                  <Video
                    source={{ uri: liveCam.hlsUrl }}
                    style={StyleSheet.absoluteFill}
                    resizeMode={ResizeMode.COVER}
                    shouldPlay
                    isLooping
                    isMuted
                  />
                ) : null}
                <View style={styles.liveBadge}>
                  <View style={styles.liveBadgeDot} />
                  <Text style={styles.liveBadgeText}>LIVE · {liveCam.name}</Text>
                </View>
              </View>
              <View style={styles.liveFooter}>
                <Text style={styles.liveDetectText}>{getDetectText(liveCam)}</Text>
                <TouchableOpacity
                  style={styles.livePlayBtn}
                  activeOpacity={0.8}
                  onPress={() => router.push({
                    pathname: '/camera-view',
                    params: { name: liveCam.name, sub: liveCam.sub, hlsUrl: liveCam.hlsUrl ?? '', status: liveCam.status },
                  })}
                >
                  <Ionicons name="play" size={16} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}

        {/* 카메라 목록 */}
        <Text style={styles.sectionTitle}>연결된 카메라 {cameras.length}대</Text>
        <View style={styles.camList}>
          {cameras.map(cam => {
            const cfg = STATUS_COLOR[cam.status];
            return (
              <TouchableOpacity
                key={cam.id}
                style={[styles.camRow, Shadow.sm]}
                activeOpacity={cam.status === 'offline' ? 1 : 0.85}
                onPress={() => router.push({
                  pathname: '/camera-view',
                  params: { name: cam.name, sub: cam.sub, hlsUrl: cam.hlsUrl ?? '', status: cam.status },
                })}
              >
                <View style={[styles.camIconBox, { backgroundColor: cfg.iconBg }]}>
                  <Ionicons name="videocam" size={20} color={cfg.icon} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.camName}>{cam.name}</Text>
                  <Text style={styles.camSub}>{cam.sub}</Text>
                  <View style={styles.camStatusRow}>
                    {cam.status === 'recording' && (
                      <View style={[styles.camStatusDot, { backgroundColor: Semantic.statusDanger }]} />
                    )}
                    <Text style={[styles.camStatusText, { color: cfg.textColor }]}>
                      {getStatusText(cam)}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Semantic.fgPlaceholder} />
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      {/* 하단 고정 버튼 */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.footerBtn}
          onPress={() => { setCaptureBarnId(null); router.push('/camera' as any); }}
          activeOpacity={0.85}
        >
          <Ionicons name="camera-outline" size={20} color={Semantic.colorBrand} />
          <Text style={styles.footerBtnText}>직접 촬영으로도 기록하기</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  header: {
    height: 64,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.s5,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  headerTitle: {
    fontSize: Typography.h3Size, fontWeight: Typography.h3Weight,
    color: Semantic.fgDefault, letterSpacing: -0.3,
  },
  headerAddBtn: {
    width: 44, height: 44, borderRadius: Radius.sm,
    alignItems: 'center', justifyContent: 'center',
  },

  loadingWrap: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.s4,
    padding: Spacing.s5,
  },
  loadingText: {
    fontSize: Typography.bodySize, color: Semantic.fgSubtle,
  },

  /* 빈 상태 */
  emptyContent: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: Spacing.s6 },
  emptyIllust: { alignItems: 'center', gap: Spacing.s4, paddingTop: Spacing.s8 },
  emptyIconCircle: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: Semantic.colorBrandSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: Typography.h2Size, fontWeight: '800', color: Semantic.fgDefault,
    letterSpacing: -0.4, textAlign: 'center',
  },
  emptyDesc: {
    fontSize: Typography.bodySize, color: Semantic.colorGov, lineHeight: 26, textAlign: 'center',
  },
  emptyCtaGroup: { gap: Spacing.s3 },
  ctaPrimary: {
    height: 60, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
    alignItems: 'center', justifyContent: 'center',
  },
  ctaPrimaryText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
  ctaSecondary: {
    height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.bgSurface,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: Semantic.borderDefault,
  },
  ctaSecondaryText: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgMuted },
  benefitSection: { gap: Spacing.s3 },
  benefitTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  benefitList: { gap: Spacing.s2 },
  benefitRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s4,
  },
  benefitIcon: { width: 40, height: 40, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  benefitText: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault, flex: 1 },

  /* 연결 상태 */
  connContent: { padding: Spacing.s5, paddingBottom: 96, gap: Spacing.s4 },
  connBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Semantic.colorBrand, borderRadius: Radius.md, padding: Spacing.s4,
  },
  connDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Semantic.colorAccent, flexShrink: 0 },
  connText: { fontSize: Typography.bodySize, color: Semantic.fgOnBrand },
  connStrong: { fontWeight: '700', color: Semantic.fgOnBrand },

  sectionTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault, marginTop: Spacing.s1 },

  liveCard: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, overflow: 'hidden' },
  liveFeed: { height: 160, backgroundColor: Semantic.fgDefault, position: 'relative' },
  liveBadge: {
    position: 'absolute', top: 12, left: 12,
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radius.pill,
    backgroundColor: Semantic.statusDanger,
  },
  liveBadgeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  liveBadgeText: { fontSize: 12, fontWeight: '800', color: '#fff' },
  liveFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
  },
  liveDetectText: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  livePlayBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Semantic.colorBrand, alignItems: 'center', justifyContent: 'center' },

  camList: { gap: Spacing.s2 },
  camRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s4,
  },
  camIconBox: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  camName: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  camSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle },
  camStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  camStatusDot: { width: 6, height: 6, borderRadius: 3 },
  camStatusText: { fontSize: Typography.captionSize, fontWeight: '600' },

  footer: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: Semantic.bgSurface, padding: Spacing.s4, paddingBottom: Spacing.s6,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
  },
  footerBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 52, borderRadius: Radius.sm,
    borderWidth: 1.5, borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.colorBrandSoft,
  },
  footerBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorBrand },
});
