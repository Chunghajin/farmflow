import { useEffect, useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView,
  Image, ActivityIndicator, Alert, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  fetchRecord, recordMeta, uploadImage,
  fetchAttachments, addAttachment, deleteAttachment,
  type DbRecord, type DbAttachment,
} from '../lib/db';
import { supabase } from '../lib/supabase';
import { Semantic, Typography, Spacing, Radius } from '../lib/theme';
import { useScaledStyles } from '../lib/font-size';
import { ScreenHeader, Stepper, Button, Card, InfoRow, StatusHead, SectionBand, SectionTitle, ListRow } from '../components/common/ui';
import { recordEmoji } from '../lib/record-emoji';
import { useSignedImageUrls } from '../lib/storage-image';
import LoadingImage from '../components/common/LoadingImage';

const ACCENT_COLOR: Record<string, string> = {
  forest:  Semantic.colorBrand,
  info:    Semantic.statusInfo,
  caution: Semantic.statusCaution,
  danger:  Semantic.statusDanger,
};
const ACCENT_BG: Record<string, string> = {
  forest:  Semantic.colorBrandSoft,
  info:    Semantic.statusInfoBg,
  caution: Semantic.statusCautionBg,
  danger:  Semantic.statusDangerBg,
};

export default function RecordDetailScreen() {
  const styles = useScaledStyles(baseStyles);   // 설정의 글자 크기 배율 적용
  const router = useRouter();
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(tabs)/records');
  const { id } = useLocalSearchParams<{ id: string }>();
  const [record, setRecord] = useState<DbRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [attachments, setAttachments] = useState<DbAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  // 비공개 버킷: 사진·첨부는 서명 URL로 보여 주고, 화면에 다시 들어오면 새로 받는다(만료 10분)
  const { urlFor, retry: retryPhotos, signing: photosSigning } = useSignedImageUrls([record?.image_url, ...attachments.map(a => a.url)]);
  const photoUri = urlFor(record?.image_url);
  const [photoRetried, setPhotoRetried] = useState(false);

  useEffect(() => {
    if (!id) return;
    fetchRecord(id).then(setRecord).finally(() => setLoading(false));
    fetchAttachments(id).then(setAttachments).catch(() => {});
  }, [id]);

  const handleAddReceipt = useCallback(async () => {
    if (!record) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('권한 필요', '사진 라이브러리 접근 권한이 필요합니다.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      base64: Platform.OS === 'web',
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    try {
      setUploading(true);
      const url = await uploadImage(asset.uri, user.id, asset.base64 ?? null);
      const att = await addAttachment(record.id, user.id, url, '영수증');
      setAttachments(prev => [...prev, att]);
    } catch {
      Alert.alert('업로드 실패', '사진을 업로드하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setUploading(false);
    }
  }, [record]);

  const handleDeleteReceipt = useCallback((att: DbAttachment) => {
    Alert.alert('첨부 자료 삭제', '이 영수증을 삭제할까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제', style: 'destructive',
        onPress: async () => {
          await deleteAttachment(att.id);
          setAttachments(prev => prev.filter(a => a.id !== att.id));
        },
      },
    ]);
  }, []);

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader onBack={goBack} />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      </SafeAreaView>
    );
  }

  if (!record) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader onBack={goBack} />
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color={Semantic.fgPlaceholder} />
          <Text style={styles.notFound}>기록을 찾을 수 없습니다.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const { icon, accent } = recordMeta(record.type);
  const fg = ACCENT_COLOR[accent];
  const bg = ACCENT_BG[accent];
  const timeStr = new Date(record.created_at).toLocaleString('ko-KR', {
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

  // 상태 문장 + 단계 표시(2026-11-30 개편): 기록 저장 → 확인 코드 → 확인서
  // 확인 코드는 기록 ID·저장 시각·사진 주소로 계산한 값이다. "위변조되지 않음"·"블록체인" 같은 표현은 쓰지 않는다
  const hasCode = !!record.tx_hash;
  const stepNow = hasCode ? 2 : 1;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader onBack={goBack} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 09_detail_stepper: 상태 문장 + 회색 설명 + 1~3 단계 + 꽉 찬 파랑 버튼 */}
        <View style={styles.top}>
          <StatusHead
            title={hasCode ? '기록 확인 코드가 저장됐어요' : '기록이 저장됐어요'}
            sub={hasCode
              ? '확인서를 열어 공무원에게 보여 주거나 PDF로 출력할 수 있어요.'
              : '아직 기록 확인 코드가 없어요. 확인서 화면에서 "확인 코드 만들기"를 누르면 만들어져요.'}
          />
          <Stepper steps={['기록 저장', '확인 코드', '확인서']} current={stepNow} />
          <Button label="기록 확인서 보기" onPress={() => router.push(`/authenticity-report?id=${record.id}` as any)} />
        </View>

        <SectionBand />

        {/* 기록 서류(09 "받은 진료 서류") */}
        <View style={styles.section}>
          <SectionTitle>기록 서류</SectionTitle>
          <View>
            <ListRow
              emoji="📄"
              title="법정 양식 · PDF"
              sub={record.form_data ? '작성된 양식 보기 · 수정' : 'AI가 자동으로 채워드립니다'}
              onPress={() => router.push(`/form-fill?id=${record.id}` as any)}
            />
            <ListRow
              emoji="🧾"
              title="영수증 · 증빙 자료"
              sub={attachments.length > 0 ? `${attachments.length}장 · 길게 누르면 삭제` : '소독약·백신 구매 영수증 등'}
              divider={false}
            />
          </View>
          {attachments.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.receiptScroll}>
              {attachments.map(att => (
                <TouchableOpacity
                  key={att.id}
                  onLongPress={() => handleDeleteReceipt(att)}
                  activeOpacity={0.85}
                  style={styles.receiptThumb}
                >
                  <LoadingImage uri={urlFor(att.url)} pending={photosSigning} style={styles.receiptImg} onError={retryPhotos}
                    fallback={<View style={styles.receiptImg} />} />
                  <View style={styles.receiptLabel}>
                    <Text style={styles.receiptLabelText} numberOfLines={1}>{att.label}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          <Button
            label={uploading ? '업로드 중…' : '영수증 사진 추가'}
            emoji="📷"
            variant="outline"
            onPress={handleAddReceipt}
            loading={uploading}
          />
        </View>

        <SectionBand />

        {/* 기록 정보(09 "병원 정보" 카드 + 회색 라벨 | 값) */}
        <View style={styles.section}>
          <SectionTitle>기록 정보</SectionTitle>
          <Card outlined style={styles.photoCard}>
            {record.image_url && !imageError && (photoUri || photosSigning) ? (
              <LoadingImage
                uri={photoUri}
                pending={photosSigning}
                style={styles.image}
                // 만료 등으로 실패하면 한 번 새 서명 URL을 받아 보고, 그래도 안 되면 자리표시자
                onError={() => { if (photoRetried) setImageError(true); else { setPhotoRetried(true); retryPhotos(); } }}
              />
            ) : (
              <View style={styles.imagePlaceholder}>
                <Text style={styles.placeholderEmoji}>{recordEmoji(record.type)}</Text>
                <Text style={styles.imagePlaceholderText}>사진 없는 {record.type} 기록</Text>
              </View>
            )}
          </Card>
          <View>
            <InfoRow label="기록 유형" value={record.title} />
            <InfoRow label="기록 시각" value={timeStr} />
            <InfoRow
              label="확인 코드"
              value={hasCode ? `${record.tx_hash!.slice(0, 8)}…${record.tx_hash!.slice(-4)}` : '없음'}
              valueStyle={hasCode ? undefined : { color: Semantic.fgSubtle }}
            />
          </View>
          {hasCode && (
            <Text style={styles.hashNote}>확인 코드는 기록 ID·저장 시각·사진 주소로 계산한 값이에요.</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgSurface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.s3 },
  notFound: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },
  content: { flexGrow: 1, paddingBottom: Spacing.s10 },

  top: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s4, paddingBottom: Spacing.s6, gap: Spacing.s6 },
  section: { paddingHorizontal: Spacing.s4, paddingTop: Spacing.s6, paddingBottom: Spacing.s6, gap: Spacing.s3 },

  photoCard: { padding: 0, overflow: 'hidden' },
  image: { width: '100%', height: 220 },
  imagePlaceholder: { height: 150, alignItems: 'center', justifyContent: 'center', gap: Spacing.s2, backgroundColor: Semantic.bgInfoBox },
  placeholderEmoji: { fontSize: 48 },
  imagePlaceholderText: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },
  hashNote: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle },

  receiptScroll: { gap: 10, paddingVertical: 4 },
  receiptThumb: { width: 100, borderRadius: 12, overflow: 'hidden' },
  receiptImg: { width: 100, height: 100, backgroundColor: Semantic.bgSubtle },
  receiptLabel: {
    backgroundColor: Semantic.overlay, position: 'absolute',
    bottom: 0, left: 0, right: 0, paddingVertical: 4, paddingHorizontal: 6,
  },
  receiptLabelText: { fontSize: 13, color: Semantic.fgOnBrand, fontWeight: '700' },
});
