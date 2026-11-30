import { useEffect, useState, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Video, ResizeMode, AVPlaybackStatus } from 'expo-av';
import { fetchRecord, recordMeta, type DbRecord } from '../lib/db';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { useSignedImageUrls } from '../lib/storage-image';

export default function RecordVideoScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const videoRef = useRef<Video>(null);

  const [record, setRecord] = useState<DbRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [feedback, setFeedback] = useState<'yes' | 'no' | null>(null);
  // video_url이 우리 버킷이면 서명 URL로, 외부 주소면 그대로 (지금은 영상을 올리는 코드가 없다)
  const { urlFor } = useSignedImageUrls([record?.video_url]);
  const videoUri = urlFor(record?.video_url);

  useEffect(() => {
    if (!id) return;
    fetchRecord(id).then(setRecord).finally(() => setLoading(false));
  }, [id]);

  const onPlaybackUpdate = (status: AVPlaybackStatus) => {
    if (!status.isLoaded) return;
    setPlaying(status.isPlaying);
    setPosition(status.positionMillis ?? 0);
    setDuration(status.durationMillis ?? 0);
  };

  const togglePlay = async () => {
    if (!videoRef.current) return;
    playing ? await videoRef.current.pauseAsync() : await videoRef.current.playAsync();
  };

  const formatMs = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m.toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
  };

  const progress = duration > 0 ? position / duration : 0;

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>감지된 영상</Text>
          <View style={{ width: 48 }} />
        </View>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      </SafeAreaView>
    );
  }

  const { icon, accent } = recordMeta(record?.type ?? '');
  const timeStr = record
    ? new Date(record.created_at).toLocaleString('ko-KR', {
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
      })
    : '';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>감지된 영상</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 영상 플레이어 */}
        <View style={styles.player}>
          {record?.video_url && videoUri ? (
            <Video
              ref={videoRef}
              source={{ uri: videoUri }}
              style={StyleSheet.absoluteFill}
              resizeMode={ResizeMode.CONTAIN}
              onPlaybackStatusUpdate={onPlaybackUpdate}
              useNativeControls={false}
            />
          ) : null}

          {/* 재생 오버레이 */}
          {(!record?.video_url || !playing) && (
            <TouchableOpacity
              style={styles.playBtn}
              activeOpacity={0.8}
              onPress={record?.video_url ? togglePlay : undefined}
            >
              {record?.video_url ? (
                <Ionicons name={playing ? 'pause' : 'play'} size={38} color="#fff" />
              ) : (
                <Ionicons name="videocam-off-outline" size={38} color="rgba(255,255,255,0.4)" />
              )}
            </TouchableOpacity>
          )}

          {/* 재생 중일 때 탭하면 일시정지 */}
          {record?.video_url && playing && (
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={togglePlay}
            />
          )}

          <Text style={styles.duration}>
            {record?.video_url ? `${formatMs(position)} / ${formatMs(duration)}` : '영상 없음'}
          </Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
          </View>
        </View>

        {/* 자동 분류 결과 */}
        {record && (
          <View style={[styles.card, Shadow.sm]}>
            <View style={styles.cardTopRow}>
              <Text style={styles.cardLabel}>자동 분류 결과</Text>
              <View style={styles.confidenceBadge}>
                <Text style={styles.confidenceText}>AI 감지</Text>
              </View>
            </View>
            <Text style={styles.classLabel}>{record.title}</Text>
            <View style={styles.divider} />
            <Text style={styles.infoLabel}>기록 시각</Text>
            <Text style={styles.infoValue}>{timeStr}</Text>
          </View>
        )}

        {/* 영상 없을 때 안내 */}
        {!record?.video_url && (
          <View style={[styles.noVideoCard, Shadow.sm]}>
            <Ionicons name="information-circle-outline" size={22} color={Semantic.fgSubtle} />
            <Text style={styles.noVideoText}>
              CCTV가 연결되면 이 기록에 영상이 자동으로 첨부됩니다.
            </Text>
          </View>
        )}

        {/* 피드백 */}
        <View style={[styles.feedbackCard, Shadow.sm]}>
          <Text style={styles.feedbackTitle}>분류가 맞나요?</Text>
          <Text style={styles.feedbackSub}>알려주시면 더 정확히 기록해 드려요.</Text>
          <View style={styles.feedbackRow}>
            <TouchableOpacity
              style={[styles.feedbackBtn, feedback === 'yes' && styles.feedbackYesActive]}
              onPress={() => setFeedback('yes')}
              activeOpacity={0.8}
            >
              <Ionicons name="thumbs-up" size={20} color={feedback === 'yes' ? '#fff' : Semantic.fgMuted} />
              <Text style={[styles.feedbackBtnText, feedback === 'yes' && styles.feedbackBtnTextActive]}>
                맞아요
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.feedbackBtn, feedback === 'no' && styles.feedbackNoActive]}
              onPress={() => setFeedback('no')}
              activeOpacity={0.8}
            >
              <Ionicons name="thumbs-down" size={20} color={feedback === 'no' ? '#fff' : Semantic.fgMuted} />
              <Text style={[styles.feedbackBtnText, feedback === 'no' && styles.feedbackBtnTextActive]}>
                아니에요
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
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
  headerTitle: {
    flex: 1, textAlign: 'center',
    fontSize: Typography.h3Size, fontWeight: Typography.h3Weight,
    color: Semantic.fgDefault, letterSpacing: -0.3,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingBottom: Spacing.s10 },

  player: {
    height: 224, backgroundColor: Semantic.fgDefault,
    alignItems: 'center', justifyContent: 'center', position: 'relative',
  },
  playBtn: {
    width: 68, height: 68, borderRadius: 34,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  duration: {
    position: 'absolute', bottom: 30, right: 16,
    fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.8)',
    fontVariant: ['tabular-nums'] as any,
  },
  progressTrack: {
    position: 'absolute', bottom: 14, left: 14, right: 14,
    height: 3, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 2,
  },
  progressFill: { height: 3, backgroundColor: '#fff', borderRadius: 2 },

  card: {
    backgroundColor: Semantic.bgSurface, margin: Spacing.s5, marginBottom: 0,
    borderRadius: Radius.lg, padding: Spacing.s5, gap: Spacing.s2,
  },
  cardTopRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: Spacing.s1,
  },
  cardLabel: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },
  confidenceBadge: {
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: Radius.pill, backgroundColor: Semantic.statusInfoBg,
  },
  confidenceText: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.statusInfo },
  classLabel: { fontSize: Typography.h2Size, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.4 },
  divider: { height: 1, backgroundColor: Semantic.hairline, marginVertical: Spacing.s2 },
  infoLabel: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },
  infoValue: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },

  noVideoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: Semantic.bgSurface, margin: Spacing.s5, marginBottom: 0,
    borderRadius: Radius.md, padding: Spacing.s4,
  },
  noVideoText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.fgSubtle, lineHeight: 20 },

  feedbackCard: {
    backgroundColor: Semantic.bgSurface, margin: Spacing.s5, marginBottom: 0,
    borderRadius: Radius.lg, padding: Spacing.s5, gap: Spacing.s3,
  },
  feedbackTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  feedbackSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: -Spacing.s1 },
  feedbackRow: { flexDirection: 'row', gap: 12 },
  feedbackBtn: {
    flex: 1, height: 54, borderRadius: Radius.sm,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: Semantic.bgSubtle, borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  feedbackYesActive: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  feedbackNoActive: { backgroundColor: Semantic.statusDanger, borderColor: Semantic.statusDanger },
  feedbackBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgMuted },
  feedbackBtnTextActive: { color: '#fff' },
});
