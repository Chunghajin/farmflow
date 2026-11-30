import { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Modal, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../lib/auth';
import { createRecord, stampTxHash } from '../lib/db';
import { setCaptureBarnId } from '../lib/capture-store';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

const EDU_TYPES = [
  { key: '방역교육', icon: 'shield-checkmark', desc: '가축전염병 예방 및 방역 절차 교육' },
  { key: '안전교육', icon: 'warning',           desc: '농작업 안전사고 예방 교육' },
  { key: '신규직원교육', icon: 'person-add',    desc: '신규 채용자 대상 기본 방역 교육' },
] as const;

type EduType = typeof EDU_TYPES[number]['key'];

export default function EducationScreen() {
  const router = useRouter();
  const { userId, userName } = useAuth();

  const [eduType, setEduType] = useState<EduType | null>(null);
  const [educationDate, setEducationDate] = useState(() => new Date().toLocaleDateString('ko-KR'));
  const [educationTime, setEducationTime] = useState(() =>
    new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
  );
  const [educatorName, setEducatorName] = useState('');
  const [attendees, setAttendees] = useState('');
  const [educationNotes, setEducationNotes] = useState('');

  // 전자서명
  const [signModalVisible, setSignModalVisible] = useState(false);
  const [signingName, setSigningName] = useState('');
  const [signedBy, setSignedBy] = useState('');

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSign = () => {
    if (!signingName.trim()) return;
    setSignedBy(signingName.trim());
    setSignModalVisible(false);
    setSigningName('');
  };

  const handleSave = async () => {
    if (!userId || !eduType || saving) return;
    setSaving(true);
    setError(null);
    try {
      // 기록과 세부 정보를 한 번에 저장(#10)
      const record = await createRecord(userId, {
        barn_id: null,
        type: '교육',
        title: eduType,
        image_url: null, tx_hash: null, lat: null, lon: null,
      }, undefined, {
        recDate: educationDate,
        recTime: educationTime,
        performer: userName ?? '',
        educationType: eduType,
        educationDate,
        educationTime,
        educatorName,
        attendees,
        signedBy,
        educationNotes,
      });
      stampTxHash(record).catch(() => {});
      setSaved(true);
    } catch (e: any) {
      setError(e?.message ?? '저장 중 오류가 발생했습니다.');
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return (
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <View style={s.doneBody}>
          <View style={s.doneCircle}>
            <Ionicons name="school" size={64} color={Semantic.colorGov} />
          </View>
          <Text style={s.doneTitle}>교육 기록 저장 완료!</Text>
          <Text style={s.doneSub}>{eduType} 교육 기록이 저장되었습니다</Text>
          {signedBy && (
            <View style={s.signedBadge}>
              <Ionicons name="create" size={16} color={Semantic.colorGov} />
              <Text style={s.signedBadgeText}>{signedBy} 서명 완료</Text>
            </View>
          )}
          <TouchableOpacity style={s.doneBtn} onPress={() => router.replace('/(tabs)/records' as any)}>
            <Ionicons name="list-outline" size={20} color={Semantic.fgOnBrand} />
            <Text style={s.doneBtnText}>기록 목록 보기</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.doneBtnSecondary} onPress={() => router.back()}>
            <Text style={s.doneBtnSecondaryText}>홈으로</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <>
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <Text style={s.headerTitle}>교육 관리</Text>
          <View style={{ width: 48 }} />
        </View>

        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {/* 교육 종류 선택 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>교육 종류 선택</Text>
            {EDU_TYPES.map(et => (
              <TouchableOpacity
                key={et.key}
                style={[s.eduTypeCard, eduType === et.key && s.eduTypeCardSelected]}
                onPress={() => setEduType(et.key)}
                activeOpacity={0.75}
              >
                <View style={[s.eduTypeIcon, eduType === et.key && s.eduTypeIconSelected]}>
                  <Ionicons name={et.icon as any} size={22} color={eduType === et.key ? Semantic.fgOnBrand : Semantic.fgMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.eduTypeTitle, eduType === et.key && s.eduTypeTitleSelected]}>{et.key}</Text>
                  <Text style={s.eduTypeDesc}>{et.desc}</Text>
                </View>
                {eduType === et.key && <Ionicons name="checkmark-circle" size={22} color={Semantic.colorGov} />}
              </TouchableOpacity>
            ))}
          </View>

          {/* 교육 정보 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>교육 정보</Text>
            <View style={s.fieldRow}>
              <Text style={s.fieldLabel}>교육 일자</Text>
              <TextInput
                style={s.fieldInput}
                value={educationDate}
                onChangeText={setEducationDate}
                placeholder="YYYY년 MM월 DD일"
                placeholderTextColor={Semantic.fgPlaceholder}
              />
            </View>
            <View style={s.fieldRow}>
              <Text style={s.fieldLabel}>교육 시간</Text>
              <TextInput
                style={s.fieldInput}
                value={educationTime}
                onChangeText={setEducationTime}
                placeholder="00:00"
                placeholderTextColor={Semantic.fgPlaceholder}
              />
            </View>
            <View style={s.fieldRow}>
              <Text style={s.fieldLabel}>강사/교육자</Text>
              <TextInput
                style={s.fieldInput}
                value={educatorName}
                onChangeText={setEducatorName}
                placeholder="이름 입력"
                placeholderTextColor={Semantic.fgPlaceholder}
              />
            </View>
          </View>

          {/* 참석자 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>참석자 (출석부)</Text>
            <TextInput
              style={s.attendeesInput}
              value={attendees}
              onChangeText={setAttendees}
              placeholder={'참석자 이름을 입력하세요\n예: 홍길동, 김철수, 이영희'}
              placeholderTextColor={Semantic.fgPlaceholder}
              multiline
              numberOfLines={4}
            />
            <Text style={s.attendeesHint}>쉼표(,)로 구분하여 입력하세요</Text>
          </View>

          {/* 증빙 사진 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>증빙 사진</Text>
            <TouchableOpacity
              style={s.photoBtn}
              onPress={() => {
                setCaptureBarnId(null);
                router.push('/camera?type=교육' as any);
              }}
              activeOpacity={0.75}
            >
              <Ionicons name="camera-outline" size={24} color={Semantic.colorGov} />
              <Text style={s.photoBtnText}>교육 현장 사진 촬영</Text>
              <Text style={s.photoBtnSub}>촬영하면 '교육' 기록으로 저장돼요</Text>
            </TouchableOpacity>
          </View>

          {/* 전자서명 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>전자서명</Text>
            {signedBy ? (
              <View style={s.signedCard}>
                <View style={s.signedIconWrap}>
                  <Ionicons name="create" size={28} color={Semantic.colorGov} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.signedName}>{signedBy}</Text>
                  <Text style={s.signedMeta}>서명 완료 · {new Date().toLocaleDateString('ko-KR')}</Text>
                </View>
                <TouchableOpacity onPress={() => setSignedBy('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={20} color={Semantic.fgPlaceholder} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={s.signBtn} onPress={() => setSignModalVisible(true)} activeOpacity={0.75}>
                <Ionicons name="create-outline" size={22} color={Semantic.colorGov} />
                <Text style={s.signBtnText}>서명하기</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* 비고 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>비고</Text>
            <TextInput
              style={s.notesInput}
              value={educationNotes}
              onChangeText={setEducationNotes}
              placeholder="교육 내용 요약 또는 특이사항"
              placeholderTextColor={Semantic.fgPlaceholder}
              multiline
              numberOfLines={3}
            />
          </View>

          {error && (
            <View style={s.errorBox}>
              <Ionicons name="alert-circle" size={18} color={Semantic.statusDanger} />
              <Text style={s.errorText}>{error}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[s.saveBtn, (!eduType || saving) && { opacity: 0.5 }]}
            onPress={handleSave}
            disabled={!eduType || saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color={Semantic.fgOnBrand} />
            ) : (
              <>
                <Ionicons name="shield-checkmark" size={22} color={Semantic.fgOnBrand} />
                <Text style={s.saveBtnText}>교육 기록 저장</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>

      {/* 전자서명 모달 */}
      <Modal visible={signModalVisible} transparent animationType="slide" onRequestClose={() => setSignModalVisible(false)}>
        <TouchableOpacity style={s.modalBackdrop} activeOpacity={1} onPress={() => setSignModalVisible(false)} />
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <Text style={s.modalTitle}>전자서명</Text>
          <Text style={s.modalSubtitle}>서명자 이름을 입력하고 서명 완료를 눌러주세요</Text>
          <View style={s.signInputWrap}>
            <Ionicons name="create-outline" size={20} color={Semantic.colorGov} />
            <TextInput
              style={s.signInput}
              value={signingName}
              onChangeText={setSigningName}
              placeholder="이름 입력"
              placeholderTextColor={Semantic.fgPlaceholder}
              autoFocus
            />
          </View>
          <TouchableOpacity
            style={[s.signConfirmBtn, !signingName.trim() && { opacity: 0.5 }]}
            onPress={handleSign}
            disabled={!signingName.trim()}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark-circle" size={20} color={Semantic.fgOnBrand} />
            <Text style={s.signConfirmBtnText}>서명 완료</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    flexDirection: 'row', alignItems: 'center', height: 56,
    paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgDefault },

  content: { padding: Spacing.s4, gap: Spacing.s3, paddingBottom: Spacing.s10 },

  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s4, gap: Spacing.s3 },
  sectionLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgMuted, letterSpacing: 0.3 },

  eduTypeCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s3, borderRadius: Radius.sm,
    borderWidth: 1.5, borderColor: Semantic.hairline,
    backgroundColor: Semantic.bgCanvas,
  },
  eduTypeCardSelected: { borderColor: Semantic.colorGov, backgroundColor: Semantic.colorGovSoft },
  eduTypeIcon: {
    width: 44, height: 44, borderRadius: Radius.sm,
    backgroundColor: Semantic.bgSubtle, alignItems: 'center', justifyContent: 'center',
  },
  eduTypeIconSelected: { backgroundColor: Semantic.colorGov },
  eduTypeTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault, marginBottom: 2 },
  eduTypeTitleSelected: { color: Semantic.colorGov },
  eduTypeDesc: { fontSize: 12, color: Semantic.fgMuted },

  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fieldLabel: { width: 80, fontSize: Typography.bodySize, color: Semantic.fgDefault },
  fieldInput: {
    flex: 1, height: 44, borderWidth: 1, borderColor: Semantic.hairline, borderRadius: Radius.sm,
    backgroundColor: Semantic.bgCanvas, paddingHorizontal: Spacing.s3,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
  },

  attendeesInput: {
    borderWidth: 1, borderColor: Semantic.hairline, borderRadius: Radius.sm,
    backgroundColor: Semantic.bgCanvas, padding: Spacing.s3,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
    minHeight: 96, textAlignVertical: 'top',
  },
  attendeesHint: { fontSize: 12, color: Semantic.fgPlaceholder },

  photoBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s4, borderRadius: Radius.sm,
    borderWidth: 1.5, borderColor: Semantic.colorGov,
    borderStyle: 'dashed', backgroundColor: Semantic.colorGovSoft,
  },
  photoBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov, flex: 1 },
  photoBtnSub: { fontSize: 11, color: Semantic.colorGov, opacity: 0.7 },

  signBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 56, borderRadius: Radius.sm,
    borderWidth: 2, borderColor: Semantic.colorGov, borderStyle: 'dashed',
    backgroundColor: Semantic.colorGovSoft,
  },
  signBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov },

  signedCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s3, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 1, borderColor: Semantic.colorGov + '44',
  },
  signedIconWrap: {
    width: 48, height: 48, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGov + '22', alignItems: 'center', justifyContent: 'center',
  },
  signedName: { fontSize: Typography.bodyLgSize, fontWeight: '800', color: Semantic.colorGov },
  signedMeta: { fontSize: 12, color: Semantic.colorGov, opacity: 0.7, marginTop: 2 },

  notesInput: {
    borderWidth: 1, borderColor: Semantic.hairline, borderRadius: Radius.sm,
    backgroundColor: Semantic.bgCanvas, padding: Spacing.s3,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
    minHeight: 80, textAlignVertical: 'top',
  },

  errorBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm, padding: Spacing.s3,
  },
  errorText: { flex: 1, fontSize: 13, color: Semantic.statusDanger },

  saveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.colorGov,
  },
  saveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },

  doneBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.s6, gap: Spacing.s4 },
  doneCircle: {
    width: 140, height: 140, borderRadius: 70,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 4, borderColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center',
  },
  doneTitle: { fontSize: 26, fontWeight: '800', color: Semantic.colorGov, textAlign: 'center' },
  doneSub: { fontSize: 15, color: Semantic.fgMuted, textAlign: 'center' },
  signedBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: Radius.pill,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 1, borderColor: Semantic.colorGov + '44',
  },
  signedBadgeText: { fontSize: 13, fontWeight: '700', color: Semantic.colorGov },
  doneBtn: {
    width: '100%', height: 56, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGov,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  doneBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
  doneBtnSecondary: {
    width: '100%', height: 48, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Semantic.hairline,
    alignItems: 'center', justifyContent: 'center',
  },
  doneBtnSecondaryText: { fontSize: Typography.bodySize, color: Semantic.fgMuted },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: {
    backgroundColor: Semantic.bgSurface, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: Spacing.s5, paddingBottom: 40, gap: Spacing.s3,
  },
  modalHandle: {
    width: 40, height: 4, borderRadius: 2, backgroundColor: Semantic.hairline,
    alignSelf: 'center', marginBottom: Spacing.s2,
  },
  modalTitle: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgDefault },
  modalSubtitle: { fontSize: 13, color: Semantic.fgMuted },
  signInputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    height: 54, borderWidth: 1.5, borderColor: Semantic.colorGov, borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s3, backgroundColor: Semantic.colorGovSoft,
  },
  signInput: { flex: 1, fontSize: Typography.bodyLgSize, fontWeight: '600', color: Semantic.fgDefault },
  signConfirmBtn: {
    height: 54, borderRadius: Radius.sm, backgroundColor: Semantic.colorGov,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  signConfirmBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
});
