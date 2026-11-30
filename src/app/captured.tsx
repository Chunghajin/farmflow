import { useEffect, useState } from 'react';
import { kstDateString } from '../lib/kst';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Image, ActivityIndicator, Modal, TextInput, FlatList, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../lib/auth';
import DemoAccountNotice from '../components/common/DemoAccountNotice';
import { uploadImage, createRecord, stampTxHash, fetchBarns, type RecordFormData } from '../lib/db';
import { useNotifStore } from '../lib/notification-store';
import { getCaptureUri, getCaptureBase64, getCaptureBarnId, getCaptureChecklistItem, clearCaptureUri } from '../lib/capture-store';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { BottomSheet, RadioCard } from '../components/common/BottomSheet';
import { Button } from '../components/common/ui';
import type { Barn } from '../lib/supabase';

const TYPES = [
  { key: '소독',   icon: 'water',        title: '소독 방역'       },
  { key: '차량',   icon: 'car',          title: '방역 차량 출입'  },
  { key: '방문자', icon: 'person',       title: '방문자 기록'     },
  { key: '접종',   icon: 'medkit',       title: '예방 접종'       },
  { key: '점검',   icon: 'alert-circle', title: '시설 점검'       },
  { key: '긴급',   icon: 'warning',      title: '긴급 방역'       },
  { key: '교육',   icon: 'school',       title: '방역 교육'       },   // 교육 관리 → 교육 현장 사진(QA C, 2026-11-30)
] as const;

type TypeKey = typeof TYPES[number]['key'];

const ITEM_TO_TYPE: Record<string, TypeKey> = {
  d1: '소독', d2: '소독', d3: '소독', d4: '소독', r2: '소독',
  v1: '차량', v2: '차량',
  v3: '방문자',
  f2: '점검', f3: '점검', f4: '점검', f5: '점검', f6: '점검', f7: '점검',
  m1: '점검', m2: '점검', m3: '점검',
  p1: '점검', p2: '점검', p3: '점검',
};

const ITEM_LABELS: Record<string, string> = {
  d1: '소독조 소독액 농도 확인',
  d2: '출입구 소독시설 가동 기록',
  d3: '전실(前室) 소독 현황 점검',
  d4: '축사 내부 분무 소독',
  r2: '소독 일지 작성',
  v1: '사료 차량 출입 기록',
  v2: '차량 하부 소독 실시',
  v3: '수의사·외부 방문자 기록',
  f2: '울타리·방조망 파손 여부 확인',
  f3: '오폐수 처리시설 점검',
  f4: '신발소독조·대인소독시설 점검',
  f5: '분뇨 적치 상태 확인',
  f6: '사료 유출·야생동물 흔적 확인',
  f7: '차량소독시설 상태 점검',
  m1: '방역 자체점검',
  m2: '전실·소독시설 유지보수',
  p1: '모기·파리 방충망 점검',
  p2: '살충제 살포',
  p3: '쥐약·포획 장치 점검',
};

const TYPE_TO_ITEMS: Partial<Record<TypeKey, string[]>> = {
  '소독':   ['d1', 'd2', 'd3', 'd4', 'r2'],
  '차량':   ['v1', 'v2'],
  '방문자': ['v3'],
  '점검':   ['f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'm1', 'm2', 'p1', 'p2', 'p3'],
};

export default function CapturedScreen() {
  const router = useRouter();
  const { userId, isDemo } = useAuth();
  const upsertNotif = useNotifStore(s => s.upsertNotif);
  const [uri] = useState<string | null>(() => getCaptureUri());
  const [base64] = useState<string | null>(() => getCaptureBase64());
  const [storeChecklistItem] = useState<string | null>(() => getCaptureChecklistItem());
  const [checklistItem, setChecklistItem] = useState<string | null>(() => getCaptureChecklistItem());
  const { type: typeParam } = useLocalSearchParams<{ type?: string }>();
  const [selectedType, setSelectedType] = useState<TypeKey>(() => {
    const item = getCaptureChecklistItem();
    if (item && ITEM_TO_TYPE[item]) return ITEM_TO_TYPE[item];
    if (typeParam && TYPES.some(t => t.key === typeParam)) return typeParam as TypeKey;
    return '소독';
  });
  const [typeSheet, setTypeSheet] = useState(false);
  const [typeDraft, setTypeDraft] = useState<TypeKey>(selectedType);
  // 유형을 바꾸면 예전 칩을 누를 때와 같이 체크리스트 항목·차량 입력을 비운다
  const selectType = (key: TypeKey) => {
    setSelectedType(key);
    if (!storeChecklistItem) setChecklistItem(null);
    if (key !== '차량') { setCertStatus(null); setVehicleNum(''); setCertIssuer(''); setCertImageUri(null); }
  };
  const [selectedBarnId, setSelectedBarnId] = useState<string | null>(() => getCaptureBarnId());
  const [barns, setBarns] = useState<Barn[]>([]);
  const [barnPickerVisible, setBarnPickerVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [count, setCount] = useState(3);
  const [error, setError] = useState<string | null>(null);
  // 소독필증 (차량 타입 전용)
  const todayStr = kstDateString();   // 한국 시간 기준 오늘
  const [recordedAt, setRecordedAt] = useState(todayStr);
  const [certStatus, setCertStatus] = useState<'confirmed' | 'no_photo' | 'unconfirmed' | null>(null);
  const [vehicleNum, setVehicleNum] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certImageUri, setCertImageUri] = useState<string | null>(null);

  const pickCertImage = async (source: 'camera' | 'gallery') => {
    if (source === 'camera') {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) return;
      const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
      if (!result.canceled) setCertImageUri(result.assets[0].uri);
    } else {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!granted) return;
      const result = await ImagePicker.launchImageLibraryAsync({ quality: 0.8 });
      if (!result.canceled) setCertImageUri(result.assets[0].uri);
    }
  };

  useEffect(() => {
    if (userId) {
      fetchBarns(userId).then(setBarns).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!saved) return;
    if (count <= 0) { router.replace('/(tabs)'); return; }
    const t = setTimeout(() => setCount(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [saved, count]);

  const getLocation = (): Promise<{ lat: number; lon: number } | null> =>
    new Promise(resolve => {
      if (isDemo) return resolve(null);   // 공개 데모 계정은 위치를 묻지도 저장하지도 않는다
      if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
        () => resolve(null),
        { timeout: 20000, maximumAge: 60000 }
      );
    });

  const handleSave = async () => {
    if (!userId || saving) return;
    setSaving(true);
    setError(null);
    try {
      const [imageUrl, loc] = await Promise.all([
        uri ? uploadImage(uri, userId, base64) : Promise.resolve(null),
        getLocation(),
      ]);
      const { title } = TYPES.find(t => t.key === selectedType)!;
      const isToday = recordedAt === todayStr;
      const createdAt = isToday ? undefined : `${recordedAt}T03:00:00.000Z`;
      // 세부 정보를 먼저 다 만든 뒤 기록과 한 번에 저장(#10). 소독필증 사진은 기록보다 먼저 올린다
      const baseFormData = checklistItem ? { checklist_item: checklistItem } : {};
      let formData: Partial<RecordFormData> | undefined = checklistItem ? baseFormData : undefined;
      if (selectedType === '차량') {
        // 소독필증 사진 업로드 실패도 저장 실패로 본다(예전에는 조용히 빼고 "사진 첨부"로 저장했다)
        const certImageUrl = (certStatus === 'confirmed' && certImageUri)
          ? await uploadImage(certImageUri, userId, null)
          : undefined;
        formData = {
          ...baseFormData,
          vehicleNumber: vehicleNum.trim(),
          vehicleOrg: certIssuer.trim(),
          disinfected: certStatus === 'confirmed' ? '소독필증 확인(사진 첨부)'
                     : certStatus === 'no_photo'  ? '소독필증 확인(사진 없음)'
                     : certStatus === 'unconfirmed' ? '소독필증 미확인'
                     : '미입력',
          ...(certImageUrl ? { certImageUrl } : {}),
        };
      }
      const record = await createRecord(userId, {
        barn_id: selectedBarnId, type: selectedType, title,
        image_url: imageUrl, tx_hash: null,
        lat: loc?.lat ?? null, lon: loc?.lon ?? null,
      }, createdAt, formData);
      stampTxHash(record).catch(() => {});
      if (selectedType === '긴급') {
        upsertNotif({
          id: `emergency-${record.id}`,
          level: 3,
          type: 'alert',
          title: '🚨 긴급 방역 상황 기록됨',
          body: '긴급 방역 기록이 저장되었습니다. 관련 조치를 즉시 확인하세요.',
          route: '/(tabs)/records',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
      }
      clearCaptureUri();
      setSaved(true);
    } catch (e: any) {
      setError(e?.message ?? '저장 중 오류가 발생했습니다.');
      setSaving(false);
    }
  };

  const selectedBarn = barns.find(b => b.id === selectedBarnId);

  if (saved) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
<View style={styles.successBody}>
          <View style={styles.checkCircle}>
            <Ionicons name="checkmark" size={80} color={Semantic.colorGov} />
          </View>
          <Text style={styles.successTitle}>기록 완료!</Text>
          <Text style={styles.successSub}>방역 기록이 저장되었습니다.</Text>
          <View style={styles.hashBadge}>
            <Ionicons name="shield-checkmark" size={18} color={Semantic.colorGov} />
            <Text style={styles.hashBadgeText}>기록 확인 코드 저장됨</Text>
          </View>
          <TouchableOpacity style={styles.homeBtn} onPress={() => router.replace('/(tabs)')} activeOpacity={0.85}>
            <Text style={styles.homeBtnText}>홈으로 이동 ({count}초 후)</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/camera')} style={styles.backBtn} accessibilityLabel="뒤로">
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>촬영 확인</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DemoAccountNotice />
        {/* 체크리스트 컨텍스트 배너 */}
        {checklistItem && ITEM_LABELS[checklistItem] && (
          <View style={styles.checklistBanner}>
            <Ionicons name="checkmark-circle" size={18} color={Semantic.colorGov} />
            <Text style={styles.checklistBannerText}>
              이 사진은 <Text style={styles.checklistBannerBold}>{ITEM_LABELS[checklistItem]}</Text> 항목 증빙으로 저장됩니다
            </Text>
          </View>
        )}

        {/* 촬영 이미지 */}
        <View style={styles.imageBox}>
          {uri ? (
            <Image source={{ uri }} style={styles.image} resizeMode="cover" />
          ) : (
            <View style={styles.imagePlaceholder}>
              <Ionicons name="image-outline" size={48} color={Semantic.fgPlaceholder} />
              <Text style={styles.imagePlaceholderText}>이미지 없음</Text>
            </View>
          )}
        </View>

        {/* 기록 유형: 지금 유형을 한 줄로 보여 주고, 누르면 바텀시트에서 고른다(2026-11-30 개편) */}
        <View style={[styles.card, Shadow.sm]}>
          <TouchableOpacity
            style={styles.typeRow}
            onPress={() => { setTypeDraft(selectedType); setTypeSheet(true); }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`기록 유형: ${selectedType}. 눌러서 바꾸기`}
          >
            <View style={styles.typeIcon}>
              <Ionicons name={TYPES.find(t => t.key === selectedType)!.icon as any} size={26} color={Semantic.colorBrand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.typeRowLabel}>기록 유형</Text>
              <Text style={styles.typeRowValue}>{TYPES.find(t => t.key === selectedType)!.title}</Text>
            </View>
            <View style={styles.typeChange}>
              <Text style={styles.typeChangeText}>바꾸기</Text>
              <Ionicons name="chevron-down" size={20} color={Semantic.colorBrandStrong} />
            </View>
          </TouchableOpacity>
        </View>

        {/* 체크리스트 항목 선택 (직접 촬영 시) */}
        {!storeChecklistItem && (TYPE_TO_ITEMS[selectedType]?.length ?? 0) > 0 && (
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.sectionLabel}>어떤 항목의 증빙인가요?</Text>
            <Text style={styles.itemPickerHint}>선택하면 체크리스트가 자동으로 완료돼요</Text>
            <FlatList
              data={[null, ...(TYPE_TO_ITEMS[selectedType] ?? [])]}
              keyExtractor={item => item ?? '__none'}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.itemChipRow}
              renderItem={({ item: id }) => {
                const active = checklistItem === id;
                return (
                  <TouchableOpacity
                    style={[styles.itemChip, active && styles.itemChipSelected]}
                    onPress={() => setChecklistItem(id)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.itemChipText, active && styles.itemChipTextSelected]}>
                      {id === null ? '해당 없음' : ITEM_LABELS[id]}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        )}

        {/* 기록 날짜 선택 */}
        <View style={[styles.card, Shadow.sm]}>
          <Text style={styles.sectionLabel}>기록 날짜</Text>
          <View style={styles.dateRow}>
            <View style={styles.barnIcon}>
              <Ionicons name="calendar" size={20} color={Semantic.colorBrand} />
            </View>
            <Text style={styles.barnValue}>
              {(() => { const [y, m, d] = recordedAt.split('-').map(Number); return `${y}년 ${m}월 ${d}일`; })()}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={Semantic.fgPlaceholder} />
            {Platform.OS === 'web' && (
              // @ts-ignore
              <input
                type="date"
                value={recordedAt}
                max={todayStr}
                onChange={(e: any) => setRecordedAt(e.target.value)}
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
              />
            )}
          </View>
          {recordedAt !== todayStr && (
            <View style={styles.dateWarning}>
              <Ionicons name="information-circle" size={15} color={Semantic.colorBrand} />
              <Text style={styles.dateWarningText}>
                사진에 해당 날짜({recordedAt})가 보여야 증빙 효력이 있습니다.{'\n'}
                CCTV 화면 캡처 시 날짜·시각이 보이게, 현장 사진은 날짜 표시판을 함께 촬영하세요.
              </Text>
            </View>
          )}
        </View>

        {/* 축사 선택 */}
        <View style={[styles.card, Shadow.sm]}>
          <Text style={styles.sectionLabel}>축사 선택</Text>
          <TouchableOpacity style={styles.barnRow} onPress={() => setBarnPickerVisible(true)} activeOpacity={0.75}>
            <View style={styles.barnIcon}>
              <Ionicons name="business" size={20} color={selectedBarn ? Semantic.colorBrand : Semantic.fgMuted} />
            </View>
            <Text style={[styles.barnValue, !selectedBarn && styles.barnPlaceholder]}>
              {selectedBarn ? selectedBarn.name : '선택 없음 (선택 사항)'}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={Semantic.fgPlaceholder} />
          </TouchableOpacity>
        </View>

        {/* 소독필증 확인 (차량 타입 선택 시만) */}
        {selectedType === '차량' && (
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.sectionLabel}>소독필증 확인 여부</Text>
            <View style={styles.certRow}>
              {([
                { key: 'confirmed',   icon: 'checkmark-circle', label: '확인\n사진 첨부',  color: Semantic.colorBrand },
                { key: 'no_photo',    icon: 'checkmark-done',   label: '확인\n사진 없음',  color: Semantic.colorGov   },
                { key: 'unconfirmed', icon: 'close-circle',     label: '미확인\n입장',     color: Semantic.statusDanger },
              ] as const).map(opt => {
                const active = certStatus === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.certChip, active && { borderColor: opt.color, backgroundColor: opt.color + '18' }]}
                    onPress={() => setCertStatus(opt.key)}
                    activeOpacity={0.75}
                  >
                    <Ionicons name={opt.icon} size={22} color={active ? opt.color : Semantic.fgPlaceholder} />
                    <Text style={[styles.certChipText, active && { color: opt.color, fontWeight: '700' }]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {certStatus === 'confirmed' && (
              <View style={styles.certImageSection}>
                {certImageUri ? (
                  <View style={styles.certImagePreviewBox}>
                    <Image source={{ uri: certImageUri }} style={styles.certImagePreview} resizeMode="cover" />
                    <TouchableOpacity style={styles.certImageRetake} onPress={() => setCertImageUri(null)} activeOpacity={0.8}>
                      <Ionicons name="refresh" size={14} color={Semantic.fgOnBrand} />
                      <Text style={styles.certImageRetakeText}>다시 선택</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.certImagePickerRow}>
                    <TouchableOpacity style={styles.certImageBtn} onPress={() => pickCertImage('camera')} activeOpacity={0.75}>
                      <Ionicons name="camera" size={20} color={Semantic.colorBrand} />
                      <Text style={styles.certImageBtnText}>지금 촬영</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.certImageBtn} onPress={() => pickCertImage('gallery')} activeOpacity={0.75}>
                      <Ionicons name="images" size={20} color={Semantic.colorBrand} />
                      <Text style={styles.certImageBtnText}>갤러리 선택</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {(certStatus === 'confirmed' || certStatus === 'no_photo') && (
              <View style={styles.certFields}>
                <TextInput
                  style={styles.certInput}
                  placeholder="차량번호 (예: 12가 3456)"
                  placeholderTextColor={Semantic.fgPlaceholder}
                  value={vehicleNum}
                  onChangeText={setVehicleNum}
                  autoCapitalize="none"
                />
                <TextInput
                  style={styles.certInput}
                  placeholder="발급기관 (예: ○○ 거점소독시설, 선택)"
                  placeholderTextColor={Semantic.fgPlaceholder}
                  value={certIssuer}
                  onChangeText={setCertIssuer}
                />
              </View>
            )}

            {certStatus === 'unconfirmed' && (
              <View style={styles.certWarning}>
                <Ionicons name="warning" size={15} color={Semantic.statusDanger} />
                <Text style={styles.certWarningText}>
                  소독필증 미확인 입장은 과태료 부과 및 살처분 보상금 감액 위험이 있습니다.
                </Text>
              </View>
            )}
          </View>
        )}

        {error && (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={18} color={Semantic.statusDanger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {/* 저장 버튼 */}
        <TouchableOpacity style={[styles.saveBtn, saving && { opacity: 0.7 }]} onPress={handleSave} disabled={saving} activeOpacity={0.85}>
          {saving ? (
            <ActivityIndicator color={Semantic.fgOnBrand} />
          ) : (
            <>
              <Ionicons name="shield-checkmark" size={22} color={Semantic.fgOnBrand} />
              <Text style={styles.saveBtnText}>방역 기록 저장</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>

      {/* 축사 선택 모달 */}
      <Modal visible={barnPickerVisible} transparent animationType="slide" onRequestClose={() => setBarnPickerVisible(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setBarnPickerVisible(false)} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>축사 선택</Text>

          <TouchableOpacity
            style={[styles.barnOption, !selectedBarnId && styles.barnOptionSelected]}
            onPress={() => { setSelectedBarnId(null); setBarnPickerVisible(false); }}
            activeOpacity={0.75}
          >
            <Ionicons name="close-circle-outline" size={22} color={!selectedBarnId ? Semantic.colorBrand : Semantic.fgMuted} />
            <Text style={[styles.barnOptionText, !selectedBarnId && styles.barnOptionTextSelected]}>연결 없음</Text>
            {!selectedBarnId && <Ionicons name="checkmark" size={20} color={Semantic.colorBrand} />}
          </TouchableOpacity>

          {barns.map(b => (
            <TouchableOpacity
              key={b.id}
              style={[styles.barnOption, selectedBarnId === b.id && styles.barnOptionSelected]}
              onPress={() => { setSelectedBarnId(b.id); setBarnPickerVisible(false); }}
              activeOpacity={0.75}
            >
              <Ionicons name="business" size={22} color={selectedBarnId === b.id ? Semantic.colorBrand : Semantic.fgMuted} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.barnOptionText, selectedBarnId === b.id && styles.barnOptionTextSelected]}>{b.name}</Text>
                <Text style={styles.barnOptionSub}>{b.kind} · {b.head_count}두</Text>
              </View>
              {selectedBarnId === b.id && <Ionicons name="checkmark" size={20} color={Semantic.colorBrand} />}
            </TouchableOpacity>
          ))}
        </View>
      </Modal>
      <BottomSheet
        visible={typeSheet}
        onClose={() => setTypeSheet(false)}
        title="어떤 기록인가요?"
        footer={<Button label="이 유형으로 기록" onPress={() => { selectType(typeDraft); setTypeSheet(false); }} />}
      >
        {TYPES.map(t => (
          <RadioCard
            key={t.key}
            icon={(t.icon + '-outline') as any}
            label={t.title}
            selected={typeDraft === t.key}
            onPress={() => setTypeDraft(t.key)}
          />
        ))}
      </BottomSheet>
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
  headerTitle: { flex: 1, textAlign: 'center', fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, letterSpacing: -0.3 },
  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: Spacing.s4 },
  imageBox: { borderRadius: Radius.lg, overflow: 'hidden' },
  image: { width: '100%', height: 260 },
  imagePlaceholder: { height: 200, backgroundColor: Semantic.bgSubtle, alignItems: 'center', justifyContent: 'center', gap: 12, borderRadius: Radius.lg },
  imagePlaceholderText: { fontSize: Typography.bodySize, color: Semantic.fgPlaceholder },
  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s4, gap: Spacing.s3 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionLabel: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  aiBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Semantic.colorBrandSoft, borderRadius: Radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  aiBadgeText: { fontSize: 13, fontWeight: '600', color: Semantic.colorBrand },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, minHeight: 64 },
  typeIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: Semantic.colorBrandSoft, alignItems: 'center', justifyContent: 'center' },
  typeRowLabel: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle },
  typeRowValue: { fontSize: Typography.bodyLgSize, lineHeight: 28, fontWeight: '800', color: Semantic.fgDefault },
  typeChange: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    minHeight: 48, paddingHorizontal: Spacing.s4, borderRadius: Radius.pill,
    backgroundColor: Semantic.colorBrandSoft,
  },
  typeChangeText: { fontSize: Typography.captionSize, fontWeight: '800', color: Semantic.colorBrandStrong },

  dateRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgCanvas, borderRadius: Radius.md,
    padding: Spacing.s3, borderWidth: 1.5, borderColor: Semantic.colorBrand + '66',
    position: 'relative',
  },
  dateWarning: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    backgroundColor: Semantic.colorBrandSoft, borderRadius: Radius.sm,
    padding: Spacing.s3,
  },
  dateWarningText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.colorBrand, lineHeight: 18 },
  barnRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgCanvas, borderRadius: Radius.md,
    padding: Spacing.s3, borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  barnIcon: { width: 36, height: 36, borderRadius: Radius.sm, backgroundColor: Semantic.bgSubtle, alignItems: 'center', justifyContent: 'center' },
  barnValue: { flex: 1, fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  barnPlaceholder: { color: Semantic.fgPlaceholder, fontWeight: '400' },

  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm, padding: Spacing.s3 },
  errorText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.statusDanger },
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    height: 64, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
  },
  saveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },

  // 저장 완료 화면
  successBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.s6, gap: Spacing.s5 },
  checkCircle: {
    width: 140, height: 140, borderRadius: 70,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 4, borderColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center',
  },
  successTitle: { fontSize: 36, fontWeight: '800', color: Semantic.colorGov, letterSpacing: -0.5 },
  successSub: { fontSize: Typography.bodySize, color: Semantic.fgMuted, textAlign: 'center' },
  hashBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.colorGovSoft, paddingHorizontal: 16, paddingVertical: 10, borderRadius: Radius.pill,
  },
  hashBadgeText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.colorGov },
  homeBtn: {
    width: '100%', height: 64, borderRadius: Radius.sm, backgroundColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center', marginTop: Spacing.s4,
  },
  homeBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnGov },

  itemPickerHint: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: -4 },
  itemChipRow: { gap: 8, paddingVertical: 4 },
  itemChip: {
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: Radius.pill, borderWidth: 1.5,
    borderColor: Semantic.hairline, backgroundColor: Semantic.bgSubtle,
  },
  itemChipSelected: { borderColor: Semantic.colorGov, backgroundColor: Semantic.colorGovSoft },
  itemChipText: { fontSize: 13, fontWeight: '600', color: Semantic.fgMuted, ...({ whiteSpace: 'nowrap' } as any) },
  itemChipTextSelected: { color: Semantic.colorGov },

  checklistBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.colorGovSoft, borderRadius: Radius.md,
    padding: Spacing.s3, borderWidth: 1, borderColor: Semantic.colorGov + '44',
  },
  checklistBannerText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.colorGov, lineHeight: 18 },
  checklistBannerBold: { fontWeight: '700' },

  // 소독필증
  certRow: { flexDirection: 'row', gap: 8 },
  certChip: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4,
    paddingVertical: 12, borderRadius: Radius.md,
    borderWidth: 1.5, borderColor: Semantic.hairline, backgroundColor: Semantic.bgSubtle,
  },
  certChipText: { fontSize: 12, fontWeight: '500', color: Semantic.fgMuted, textAlign: 'center' },
  certFields: { gap: Spacing.s2, marginTop: Spacing.s1 },
  certInput: {
    height: 48, borderWidth: 1.5, borderColor: Semantic.borderDefault,
    borderRadius: Radius.sm, paddingHorizontal: Spacing.s3,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
    backgroundColor: Semantic.bgCanvas,
  },
  certWarning: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm,
    padding: Spacing.s3, marginTop: Spacing.s1,
  },
  certWarningText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.statusDanger, lineHeight: 18 },
  certImageSection: { marginTop: Spacing.s1 },
  certImagePickerRow: { flexDirection: 'row', gap: Spacing.s2 },
  certImageBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 14, borderRadius: Radius.md,
    borderWidth: 1.5, borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.colorBrandSoft,
  },
  certImageBtnText: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.colorBrand },
  certImagePreviewBox: { borderRadius: Radius.md, overflow: 'hidden', position: 'relative' },
  certImagePreview: { width: '100%', height: 140 },
  certImageRetake: {
    position: 'absolute', bottom: 8, right: 8,
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: Radius.pill,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  certImageRetakeText: { fontSize: 12, fontWeight: '600', color: Semantic.fgOnBrand },

  // 축사 모달
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: {
    backgroundColor: Semantic.bgSurface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: Spacing.s5, paddingBottom: Spacing.s8, gap: Spacing.s2,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: Semantic.hairline, alignSelf: 'center', marginBottom: Spacing.s2 },
  modalTitle: { fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, marginBottom: Spacing.s2 },
  barnOption: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s3, borderRadius: Radius.md, borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  barnOptionSelected: { borderColor: Semantic.colorBrand, backgroundColor: Semantic.colorBrandSoft },
  barnOptionText: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgMuted },
  barnOptionTextSelected: { color: Semantic.colorBrand },
  barnOptionSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 1 },
});
