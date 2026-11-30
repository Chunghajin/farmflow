import { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Video, ResizeMode } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Spacing, Radius } from '../lib/theme';

export default function CameraViewScreen() {
  const router = useRouter();
  const { name, sub, hlsUrl, status } = useLocalSearchParams<{
    name: string;
    sub: string;
    hlsUrl: string;
    status: string;
  }>();

  const videoRef = useRef<any>(null);
  const [muted, setMuted] = useState(true);

  const isOffline = status === 'offline';

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />

      {/* 비디오 영역 */}
      <View style={styles.videoWrap}>
        {!isOffline && hlsUrl ? (
          <Video
            ref={videoRef}
            source={{ uri: hlsUrl }}
            style={StyleSheet.absoluteFill}
            resizeMode={ResizeMode.CONTAIN}
            shouldPlay
            isLooping
            isMuted={muted}
          />
        ) : (
          <View style={styles.offlineWrap}>
            <Ionicons name="videocam-off" size={48} color="#475569" />
            <Text style={styles.offlineText}>연결이 끊어진 카메라입니다</Text>
          </View>
        )}

        {/* 상단 오버레이: 뒤로가기 + LIVE 뱃지 */}
        <SafeAreaView style={styles.topOverlay} edges={['top']}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.8}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>

          {!isOffline && (
            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          )}

          <TouchableOpacity
            style={styles.muteBtn}
            onPress={() => setMuted(m => !m)}
            activeOpacity={0.8}
          >
            <Ionicons
              name={muted ? 'volume-mute' : 'volume-high'}
              size={22}
              color="#fff"
            />
          </TouchableOpacity>
        </SafeAreaView>
      </View>

      {/* 하단 정보 패널 */}
      <View style={styles.infoPanel}>
        <View style={styles.infoHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.camName}>{name}</Text>
            <Text style={styles.camSub}>{sub}</Text>
          </View>
          <View style={[styles.statusBadge, isOffline ? styles.statusOffline : styles.statusOnline]}>
            <Text style={[styles.statusText, isOffline ? styles.statusTextOffline : styles.statusTextOnline]}>
              {isOffline ? '연결 끊김' : '감지 중'}
            </Text>
          </View>
        </View>

        {/* 감지 기록 */}
        {!isOffline && (
          <View style={styles.detectSection}>
            <Text style={styles.detectTitle}>오늘 감지 기록</Text>
            <View style={styles.detectList}>
              {[
                { time: '09:14', label: '소독 작업 감지' },
                { time: '08:30', label: '차량 출입 감지' },
              ].map((item, i) => (
                <View key={i} style={styles.detectRow}>
                  <View style={styles.detectDot} />
                  <Text style={styles.detectTime}>{item.time}</Text>
                  <Text style={styles.detectLabel}>{item.label}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },

  /* 비디오 */
  videoWrap: {
    flex: 1,
    backgroundColor: Semantic.fgDefault,
  },
  offlineWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  offlineText: {
    fontSize: Typography.bodySize,
    color: '#64748b',
  },

  /* 상단 오버레이 */
  topOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4,
    paddingBottom: Spacing.s3,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  backBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center', justifyContent: 'center',
  },
  liveBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Semantic.statusDanger,
  },
  liveDot: {
    width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff',
  },
  liveText: {
    fontSize: 12, fontWeight: '800', color: '#fff',
  },
  muteBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center', justifyContent: 'center',
  },

  /* 하단 패널 */
  infoPanel: {
    backgroundColor: Semantic.bgSurface,
    padding: Spacing.s5,
    gap: Spacing.s4,
    minHeight: 200,
  },
  infoHeader: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
  },
  camName: {
    fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault,
  },
  camSub: {
    fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2,
  },
  statusBadge: {
    borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 5,
  },
  statusOnline: { backgroundColor: Semantic.colorBrandSoft },
  statusOffline: { backgroundColor: Semantic.bgSubtle },
  statusText: { fontSize: Typography.captionSize, fontWeight: '700' },
  statusTextOnline: { color: Semantic.colorBrand },
  statusTextOffline: { color: Semantic.fgPlaceholder },

  /* 감지 기록 */
  detectSection: { gap: Spacing.s2 },
  detectTitle: {
    fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault,
  },
  detectList: { gap: Spacing.s2 },
  detectRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Semantic.bgCanvas, borderRadius: Radius.md,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s3,
  },
  detectDot: {
    width: 8, height: 8, borderRadius: 4, backgroundColor: Semantic.colorBrand,
  },
  detectTime: {
    fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgMuted,
    width: 40,
  },
  detectLabel: {
    fontSize: Typography.captionSize, color: Semantic.fgDefault, fontWeight: '600',
  },
});
