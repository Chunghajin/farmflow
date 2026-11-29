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
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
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
  const router = useRouter();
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
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/records')} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>기록 상세</Text>
          <View style={{ width: 48 }} />
        </View>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Semantic.colorBrand} />
        </View>
      </SafeAreaView>
    );
  }

  if (!record) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/records')} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>기록 상세</Text>
          <View style={{ width: 48 }} />
        </View>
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

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/records')}
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>기록 상세</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 이미지 영역 */}
        <View style={styles.imageBox}>
          {record.image_url && !imageError && (photoUri || photosSigning) ? (
            <LoadingImage
              uri={photoUri}
              pending={photosSigning}
              style={styles.image}
              // 만료 등으로 실패하면 한 번 새 서명 URL을 받아 보고, 그래도 안 되면 자리표시자
              onError={() => { if (photoRetried) setImageError(true); else { setPhotoRetried(true); retryPhotos(); } }}
            />
          ) : (
            <View style={[styles.imagePlaceholder, { backgroundColor: bg }]}>
              <Ionicons name={icon} size={64} color={fg} />
              <Text style={[styles.imagePlaceholderText, { color: fg }]}>{record.type} 방역</Text>
            </View>
          )}
        </View>

        {/* 기록 정보 카드 */}
        <View style={[styles.card, Shadow.sm]}>
          <View style={styles.row}>
            <View style={[styles.iconBox, { backgroundColor: bg }]}>
              <Ionicons name={icon} size={26} color={fg} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>기록 유형</Text>
              <Text style={styles.rowValue}>{record.title}</Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={[styles.iconBox, { backgroundColor: Semantic.bgSubtle }]}>
              <Ionicons name="time-outline" size={26} color={Semantic.fgSubtle} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>기록 시각</Text>
              <Text style={styles.rowValue}>{timeStr}</Text>
            </View>
          </View>
        </View>

        {/* 기록 확인 코드 (SHA-256: 기록 ID·저장 시각·사진 주소. 블록체인·외부 인증 아님) */}
        {/* 예전에는 바깥 링크 아이콘이 있었지만 누를 수 없었다(QA 9, 2026-11-30) → 카드를 누르면 확인서로 */}
        <TouchableOpacity
          style={[styles.hashCard, Shadow.sm]}
          disabled={!record.tx_hash}
          onPress={() => router.push(`/authenticity-report?id=${record.id}` as any)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="기록 확인서 보기"
        >
          <Ionicons
            name={record.tx_hash ? 'shield-checkmark' : 'shield-outline'}
            size={20}
            color={record.tx_hash ? Semantic.colorGov : Semantic.fgSubtle}
          />
          <View style={styles.hashText}>
            {record.tx_hash ? (
              <>
                <Text style={styles.hashTitle}>기록 확인 코드 저장됨</Text>
                <Text style={styles.hashSub} numberOfLines={1}>
                  {record.tx_hash.slice(0, 6)}...{record.tx_hash.slice(-4)} · 기록 ID·저장 시각·사진 주소로 계산한 값
                </Text>
              </>
            ) : (
              <Text style={[styles.hashTitle, { color: Semantic.fgSubtle }]}>기록 확인 코드 없음</Text>
            )}
          </View>
          {record.tx_hash && <Ionicons name="chevron-forward" size={18} color={Semantic.colorGov} />}
        </TouchableOpacity>

        {/* 기록 확인서 버튼 */}
        <TouchableOpacity
          style={[styles.certBtn, Shadow.sm]}
          onPress={() => router.push(`/authenticity-report?id=${record.id}` as any)}
          activeOpacity={0.85}
        >
          <Ionicons name="shield-checkmark" size={20} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={styles.certBtnTitle}>기록 확인서 발급</Text>
            <Text style={styles.certBtnSub}>
              {record.tx_hash ? '확인 코드 저장됨 · 공무원 제시용 문서 바로 출력' : '사진 + GPS + QR코드 포함 문서'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,.7)" />
        </TouchableOpacity>

        {/* 법정 양식 작성 버튼 */}
        <TouchableOpacity
          style={[styles.formBtn, Shadow.sm]}
          onPress={() => router.push(`/form-fill?id=${record.id}` as any)}
          activeOpacity={0.85}
        >
          <Ionicons name="document-text-outline" size={20} color={Semantic.colorGov} />
          <View style={{ flex: 1 }}>
            <Text style={styles.formBtnTitle}>법정 양식 작성 · PDF 내보내기</Text>
            <Text style={styles.formBtnSub}>
              {record.form_data ? '작성된 양식 보기 · 수정' : 'AI가 자동으로 채워드립니다'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Semantic.colorGov} />
        </TouchableOpacity>

        {/* 영수증 / 증빙 자료 */}
        <View style={[styles.card, Shadow.sm]}>
          <View style={styles.receiptHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>영수증 · 증빙 자료</Text>
              <Text style={styles.cardSub}>소독약·백신 구매 영수증 등 증빙 사진을 첨부하세요</Text>
            </View>
            <TouchableOpacity
              style={[styles.addBtn, uploading && { opacity: 0.5 }]}
              onPress={handleAddReceipt}
              disabled={uploading}
              activeOpacity={0.8}
            >
              {uploading
                ? <ActivityIndicator size="small" color={Semantic.colorBrand} />
                : <Ionicons name="add" size={20} color={Semantic.colorBrand} />
              }
              <Text style={styles.addBtnText}>{uploading ? '업로드 중…' : '사진 추가'}</Text>
            </TouchableOpacity>
          </View>

          {attachments.length === 0 ? (
            <View style={styles.receiptEmpty}>
              <Ionicons name="receipt-outline" size={32} color={Semantic.fgPlaceholder} />
              <Text style={styles.receiptEmptyText}>첨부된 영수증이 없습니다</Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.receiptScroll}
            >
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

          {attachments.length > 0 && (
            <Text style={styles.receiptHint}>길게 누르면 삭제됩니다</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.s3 },
  notFound: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, letterSpacing: -0.3 },
  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: Spacing.s4 },
  imageBox: { borderRadius: Radius.lg, overflow: 'hidden' },
  image: { width: '100%', height: 220 },
  imagePlaceholder: {
    height: 220, alignItems: 'center', justifyContent: 'center',
    gap: Spacing.s2, borderRadius: Radius.lg,
  },
  imagePlaceholderText: { fontSize: Typography.labelSize, fontWeight: '600' },
  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s4, gap: Spacing.s3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  iconBox: { width: 48, height: 48, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  rowText: { flex: 1 },
  rowLabel: { fontSize: 13, color: Semantic.fgSubtle },
  rowValue: { fontSize: Typography.bodyLgSize - 1, fontWeight: '600', color: Semantic.fgDefault, marginTop: 2 },
  divider: { height: 1, backgroundColor: Semantic.hairline },
  hashCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.colorGovSoft, borderRadius: Radius.md, padding: Spacing.s4,
  },
  hashText: { flex: 1 },
  hashTitle: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.colorGov },
  hashSub: { fontSize: 12, color: Semantic.colorGov, opacity: 0.75, marginTop: 2 },
  certBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s4, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGov,
  },
  certBtnTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: '#fff' },
  certBtnSub: { fontSize: Typography.captionSize, color: 'rgba(255,255,255,.75)', marginTop: 2 },
  formBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s4, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGovSoft,
    borderWidth: 1.5, borderColor: Semantic.colorGov + '44',
  },
  formBtnTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov },
  formBtnSub: { fontSize: Typography.captionSize, color: Semantic.colorGov, opacity: 0.75, marginTop: 2 },

  receiptHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  cardTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  cardSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 3 },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.pill,
    borderWidth: 1.5, borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.colorBrandSoft,
    flexShrink: 0,
  },
  addBtnText: { fontSize: 13, fontWeight: '700', color: Semantic.colorBrand },
  receiptEmpty: { alignItems: 'center', paddingVertical: Spacing.s5, gap: Spacing.s2 },
  receiptEmptyText: { fontSize: Typography.captionSize, color: Semantic.fgPlaceholder },
  receiptScroll: { gap: 10, paddingVertical: 4 },
  receiptThumb: { width: 100, borderRadius: Radius.md, overflow: 'hidden' },
  receiptImg: { width: 100, height: 100 },
  receiptLabel: {
    backgroundColor: 'rgba(0,0,0,0.55)', position: 'absolute',
    bottom: 0, left: 0, right: 0, paddingVertical: 4, paddingHorizontal: 6,
  },
  receiptLabelText: { fontSize: 11, color: '#fff', fontWeight: '600' },
  receiptHint: { fontSize: 11, color: Semantic.fgPlaceholder, textAlign: 'center', marginTop: 4 },
});
