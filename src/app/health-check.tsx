import { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Modal, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '../lib/auth';
import { createRecord, stampTxHash, fetchBarns } from '../lib/db';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import type { Barn } from '../lib/supabase';

type YesNo = 'yes' | 'no' | null;

function YesNoToggle({ value, onChange }: { value: YesNo; onChange: (v: YesNo) => void }) {
  return (
    <View style={s.toggleRow}>
      <TouchableOpacity
        style={[s.toggleBtn, value === 'no' && s.toggleBtnNo]}
        onPress={() => onChange(value === 'no' ? null : 'no')}
        activeOpacity={0.75}
      >
        <Ionicons name="checkmark" size={16} color={value === 'no' ? Semantic.fgOnBrand : Semantic.fgMuted} />
        <Text style={[s.toggleBtnText, value === 'no' && s.toggleBtnTextActive]}>정상</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[s.toggleBtn, value === 'yes' && s.toggleBtnYes]}
        onPress={() => onChange(value === 'yes' ? null : 'yes')}
        activeOpacity={0.75}
      >
        <Ionicons name="alert" size={16} color={value === 'yes' ? Semantic.fgOnBrand : Semantic.fgMuted} />
        <Text style={[s.toggleBtnText, value === 'yes' && s.toggleBtnTextActive]}>이상</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function HealthCheckScreen() {
  const router = useRouter();
  const { userId, userName } = useAuth();

  const [barns, setBarns] = useState<Barn[]>([]);
  const [selectedBarnId, setSelectedBarnId] = useState<string | null>(null);
  const [barnPickerVisible, setBarnPickerVisible] = useState(false);

  const [deadCount, setDeadCount] = useState('0');
  const [abnormalBehavior, setAbnormalBehavior] = useState<YesNo>(null);
  const [appetiteLoss, setAppetiteLoss] = useState<YesNo>(null);
  const [fever, setFever] = useState<YesNo>(null);
  const [cough, setCough] = useState<YesNo>(null);
  const [diarrhea, setDiarrhea] = useState<YesNo>(null);
  const [reportedToAuth, setReportedToAuth] = useState<YesNo>(null);
  const [healthNotes, setHealthNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 저장을 눌렀을 때 고르지 않은 증상을 표시한다(QA F, 2026-11-30: 1개만 골라도 "건강 점검 완료!"가 떴다)
  const [showMissing, setShowMissing] = useState(false);

  const hasSymptom = abnormalBehavior === 'yes' || appetiteLoss === 'yes' ||
    fever === 'yes' || cough === 'yes' || diarrhea === 'yes' || Number(deadCount) > 0;

  useEffect(() => {
    if (userId) fetchBarns(userId).then(setBarns).catch(() => {});
  }, [userId]);

  const selectedBarn = barns.find(b => b.id === selectedBarnId);

  const symptomRows: { label: string; value: YesNo; onChange: (v: YesNo) => void }[] = [
    { label: '이상 행동', value: abnormalBehavior, onChange: setAbnormalBehavior },
    { label: '식욕 저하', value: appetiteLoss, onChange: setAppetiteLoss },
    { label: '발열', value: fever, onChange: setFever },
    { label: '기침', value: cough, onChange: setCough },
    { label: '설사', value: diarrhea, onChange: setDiarrhea },
  ];
  const missing = symptomRows.filter(r => r.value === null).map(r => r.label);
  const markRestNormal = () => {
    symptomRows.forEach(r => { if (r.value === null) r.onChange('no'); });
    setError(null);
  };

  const handleSave = async () => {
    if (!userId || saving) return;
    if (missing.length > 0) {
      setShowMissing(true);
      setError(`아직 고르지 않은 항목이 있어요: ${missing.join(', ')}. 항목마다 '정상' 또는 '이상'을 골라 주세요.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const now = new Date();
      const recDate = now.toLocaleDateString('ko-KR');
      const recTime = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      // 기록과 세부 정보를 한 번에 저장(#10). 실패하면 아래 catch에서 오류를 보여 주고 완료 화면으로 가지 않는다
      const record = await createRecord(userId, {
        barn_id: selectedBarnId,
        type: '건강',
        title: '가축 건강 일일 점검',
        image_url: null,
        tx_hash: null,
        lat: null,
        lon: null,
      }, undefined, {
        barnName: selectedBarn?.name ?? '',
        barnKind: selectedBarn?.kind ?? '',
        barnHeadCount: selectedBarn?.head_count ? String(selectedBarn.head_count) : '',
        recDate, recTime,
        performer: userName ?? '',
        deadCount,
        abnormalBehavior: abnormalBehavior ?? '',
        appetiteLoss: appetiteLoss ?? '',
        fever: fever ?? '',
        cough: cough ?? '',
        diarrhea: diarrhea ?? '',
        reportedToAuth: reportedToAuth ?? '',
        healthNotes,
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
            <Ionicons name="checkmark" size={72} color={Semantic.colorGov} />
          </View>
          <Text style={s.doneTitle}>건강 점검 완료!</Text>
          <Text style={s.doneSub}>오늘의 가축 건강 점검이 기록되었습니다</Text>
          {hasSymptom && (
            <View style={s.warningCard}>
              <Ionicons name="warning" size={18} color={Semantic.statusCaution} />
              <Text style={s.warningText}>이상 증상이 확인되었습니다. 수의사 또는 방역관에게 신고를 검토해 주세요.</Text>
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
          <Text style={s.headerTitle}>가축 건강 일일 점검</Text>
          <View style={{ width: 48 }} />
        </View>

        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {/* 축사 선택 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>축사 선택 (선택 사항)</Text>
            <TouchableOpacity style={s.barnRow} onPress={() => setBarnPickerVisible(true)} activeOpacity={0.75}>
              <View style={s.barnIcon}>
                <Ionicons name="business" size={20} color={selectedBarn ? Semantic.colorBrand : Semantic.fgMuted} />
              </View>
              <Text style={[s.barnValue, !selectedBarn && s.barnPlaceholder]}>
                {selectedBarn ? `${selectedBarn.name} · ${selectedBarn.kind} ${selectedBarn.head_count}두` : '선택 없음'}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={Semantic.fgPlaceholder} />
            </TouchableOpacity>
          </View>

          {/* 폐사 개체 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>폐사 개체 확인</Text>
            <View style={s.fieldRow}>
              <Text style={s.fieldLabel}>폐사 개체 수</Text>
              <TextInput
                style={s.countInput}
                value={deadCount}
                onChangeText={setDeadCount}
                keyboardType="number-pad"
                selectTextOnFocus
              />
              <Text style={s.fieldUnit}>두</Text>
            </View>
            {Number(deadCount) > 0 && (
              <View style={s.alertBanner}>
                <Ionicons name="warning" size={16} color={Semantic.statusDanger} />
                <Text style={s.alertBannerText}>폐사 개체 발생 시 즉시 방역관에게 신고해야 합니다.</Text>
              </View>
            )}
          </View>

          {/* 이상 증상 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>이상 증상 확인</Text>
            {symptomRows.map(({ label, value, onChange }) => {
              const miss = showMissing && value === null;
              return (
                <View key={label} style={[s.checkRow, miss && s.checkRowMissing]}>
                  <Text style={[s.checkLabel, miss && s.checkLabelMissing]}>{label}{miss ? ' (선택 필요)' : ''}</Text>
                  <YesNoToggle value={value} onChange={v => { onChange(v); setError(null); }} />
                </View>
              );
            })}
            {missing.length > 0 && missing.length < symptomRows.length && (
              <TouchableOpacity onPress={markRestNormal} style={s.restNormalBtn} activeOpacity={0.8}>
                <Text style={s.restNormalText}>고르지 않은 {missing.length}개 모두 정상으로</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* 의심 증상 신고 — 이상 있을 때만 표시 */}
          {hasSymptom && (
            <View style={[s.card, s.cardAlert, Shadow.sm]}>
              <View style={s.cardAlertHeader}>
                <Ionicons name="warning" size={18} color={Semantic.statusCaution} />
                <Text style={s.cardAlertTitle}>이상 증상 감지됨</Text>
              </View>
              <View style={s.checkRow}>
                <Text style={s.checkLabel}>신고 완료 여부</Text>
                <View style={s.toggleRow}>
                  <TouchableOpacity
                    style={[s.toggleBtn, reportedToAuth === 'yes' && s.toggleBtnNo]}
                    onPress={() => setReportedToAuth(reportedToAuth === 'yes' ? null : 'yes')}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="call" size={16} color={reportedToAuth === 'yes' ? Semantic.fgOnBrand : Semantic.fgMuted} />
                    <Text style={[s.toggleBtnText, reportedToAuth === 'yes' && s.toggleBtnTextActive]}>신고함</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.toggleBtn, reportedToAuth === 'no' && s.toggleBtnYes]}
                    onPress={() => setReportedToAuth(reportedToAuth === 'no' ? null : 'no')}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="time" size={16} color={reportedToAuth === 'no' ? Semantic.fgOnBrand : Semantic.fgMuted} />
                    <Text style={[s.toggleBtnText, reportedToAuth === 'no' && s.toggleBtnTextActive]}>미신고</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* 비고 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>비고</Text>
            <TextInput
              style={s.notesInput}
              value={healthNotes}
              onChangeText={setHealthNotes}
              placeholder="특이사항을 입력하세요"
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

          <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.7 }]} onPress={handleSave} disabled={saving} activeOpacity={0.85}>
            {saving ? (
              <ActivityIndicator color={Semantic.fgOnBrand} />
            ) : (
              <>
                <Ionicons name="shield-checkmark" size={22} color={Semantic.fgOnBrand} />
                <Text style={s.saveBtnText}>건강 점검 저장</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>

      {/* 축사 선택 모달 */}
      <Modal visible={barnPickerVisible} transparent animationType="slide" onRequestClose={() => setBarnPickerVisible(false)}>
        <TouchableOpacity style={s.modalBackdrop} activeOpacity={1} onPress={() => setBarnPickerVisible(false)} />
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <Text style={s.modalTitle}>축사 선택</Text>
          <TouchableOpacity
            style={[s.barnOption, !selectedBarnId && s.barnOptionSelected]}
            onPress={() => { setSelectedBarnId(null); setBarnPickerVisible(false); }}
            activeOpacity={0.75}
          >
            <Ionicons name="close-circle-outline" size={22} color={!selectedBarnId ? Semantic.colorBrand : Semantic.fgMuted} />
            <Text style={[s.barnOptionText, !selectedBarnId && s.barnOptionTextSelected]}>선택 없음</Text>
            {!selectedBarnId && <Ionicons name="checkmark" size={20} color={Semantic.colorBrand} />}
          </TouchableOpacity>
          {barns.map(b => (
            <TouchableOpacity
              key={b.id}
              style={[s.barnOption, selectedBarnId === b.id && s.barnOptionSelected]}
              onPress={() => { setSelectedBarnId(b.id); setBarnPickerVisible(false); }}
              activeOpacity={0.75}
            >
              <Ionicons name="business" size={22} color={selectedBarnId === b.id ? Semantic.colorBrand : Semantic.fgMuted} />
              <View style={{ flex: 1 }}>
                <Text style={[s.barnOptionText, selectedBarnId === b.id && s.barnOptionTextSelected]}>{b.name}</Text>
                <Text style={s.barnOptionSub}>{b.kind} · {b.head_count}두</Text>
              </View>
              {selectedBarnId === b.id && <Ionicons name="checkmark" size={20} color={Semantic.colorBrand} />}
            </TouchableOpacity>
          ))}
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

  card: {
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md,
    padding: Spacing.s4, gap: Spacing.s3,
  },
  cardAlert: {
    borderWidth: 1, borderColor: Semantic.statusCaution + '55',
    backgroundColor: Semantic.statusCautionBg,
  },
  cardAlertHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardAlertTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.statusCaution },

  sectionLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgMuted, letterSpacing: 0.3 },

  barnRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  barnIcon: {
    width: 36, height: 36, borderRadius: Radius.sm,
    backgroundColor: Semantic.bgSubtle, alignItems: 'center', justifyContent: 'center',
  },
  barnValue: { flex: 1, fontSize: Typography.bodySize, color: Semantic.fgDefault, fontWeight: '600' },
  barnPlaceholder: { color: Semantic.fgPlaceholder, fontWeight: '400' },

  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fieldLabel: { flex: 1, fontSize: Typography.bodySize, color: Semantic.fgDefault },
  countInput: {
    width: 72, height: 44, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Semantic.hairline,
    backgroundColor: Semantic.bgCanvas,
    textAlign: 'center', fontSize: 20, fontWeight: '700', color: Semantic.fgDefault,
  },
  fieldUnit: { fontSize: Typography.bodySize, color: Semantic.fgMuted },

  alertBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm,
    padding: Spacing.s3,
  },
  alertBannerText: { flex: 1, fontSize: 13, color: Semantic.statusDanger, lineHeight: 18 },

  checkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  checkLabel: { fontSize: Typography.bodySize, color: Semantic.fgDefault },
  checkRowMissing: { backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm, paddingHorizontal: 6, marginHorizontal: -6 },
  checkLabelMissing: { color: Semantic.statusDanger, fontWeight: '700' },
  restNormalBtn: { alignSelf: 'flex-end', paddingVertical: 6 },
  restNormalText: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.colorBrand },

  toggleRow: { flexDirection: 'row', gap: 8 },
  toggleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: Radius.pill, borderWidth: 1, borderColor: Semantic.hairline,
    backgroundColor: Semantic.bgCanvas,
  },
  toggleBtnNo: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  toggleBtnYes: { backgroundColor: Semantic.statusDanger, borderColor: Semantic.statusDanger },
  toggleBtnText: { fontSize: 13, fontWeight: '600', color: Semantic.fgMuted },
  toggleBtnTextActive: { color: Semantic.fgOnBrand },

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

  // Done screen
  doneBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.s6, gap: Spacing.s4 },
  doneCircle: {
    width: 140, height: 140, borderRadius: 70,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 4, borderColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center',
  },
  doneTitle: { fontSize: 26, fontWeight: '800', color: Semantic.colorGov, textAlign: 'center' },
  doneSub: { fontSize: 15, color: Semantic.fgMuted, textAlign: 'center' },
  warningCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    backgroundColor: Semantic.statusCautionBg, borderRadius: Radius.sm,
    padding: Spacing.s3, width: '100%',
  },
  warningText: { flex: 1, fontSize: 13, color: Semantic.statusCaution, lineHeight: 18 },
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

  // Modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: {
    backgroundColor: Semantic.bgSurface, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: Spacing.s5, paddingBottom: 40,
  },
  modalHandle: {
    width: 40, height: 4, borderRadius: 2, backgroundColor: Semantic.hairline,
    alignSelf: 'center', marginBottom: Spacing.s4,
  },
  modalTitle: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgDefault, marginBottom: Spacing.s3 },
  barnOption: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
  },
  barnOptionSelected: { backgroundColor: Semantic.colorBrandSoft, marginHorizontal: -Spacing.s5, paddingHorizontal: Spacing.s5 },
  barnOptionText: { flex: 1, fontSize: Typography.bodySize, color: Semantic.fgDefault },
  barnOptionTextSelected: { fontWeight: '700', color: Semantic.colorBrand },
  barnOptionSub: { fontSize: Typography.captionSize, color: Semantic.fgMuted, marginTop: 2 },
});
