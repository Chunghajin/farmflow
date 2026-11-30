import { useState, useEffect, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Modal, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../lib/auth';
import { createRecord, stampTxHash } from '../lib/db';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

const HAS_WORKERS_KEY = 'farm_has_foreign_workers';
const WORKERS_LIST_KEY = 'farm_workers_list';

type Worker = { id: string; name: string; nationality: string; contact: string };
type DailyStatus = { workerId: string; entered: boolean | null; educated: boolean | null; compliant: boolean | null };

function StatusToggle({
  label, value, onChange,
}: { label: string; value: boolean | null; onChange: (v: boolean | null) => void }) {
  return (
    <View style={s.statusRow}>
      <Text style={s.statusLabel}>{label}</Text>
      <View style={s.toggleRow}>
        <TouchableOpacity
          style={[s.toggleBtn, value === true && s.toggleBtnOk]}
          onPress={() => onChange(value === true ? null : true)}
          activeOpacity={0.75}
        >
          <Ionicons name="checkmark" size={14} color={value === true ? Semantic.fgOnBrand : Semantic.fgMuted} />
          <Text style={[s.toggleBtnText, value === true && s.toggleBtnTextActive]}>예</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.toggleBtn, value === false && s.toggleBtnNo]}
          onPress={() => onChange(value === false ? null : false)}
          activeOpacity={0.75}
        >
          <Ionicons name="close" size={14} color={value === false ? Semantic.fgOnBrand : Semantic.fgMuted} />
          <Text style={[s.toggleBtnText, value === false && s.toggleBtnTextActive]}>아니오</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function WorkersScreen() {
  const router = useRouter();
  const { userId, userName } = useAuth();

  const [hasWorkers, setHasWorkers] = useState<boolean | null>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [dailyStatus, setDailyStatus] = useState<DailyStatus[]>([]);
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNationality, setNewNationality] = useState('');
  const [newContact, setNewContact] = useState('');
  const [dailyNotes, setDailyNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    AsyncStorage.getItem(HAS_WORKERS_KEY).then(v => {
      if (v !== null) setHasWorkers(v === 'true');
    });
    AsyncStorage.getItem(WORKERS_LIST_KEY).then(v => {
      if (v) {
        const list: Worker[] = JSON.parse(v);
        setWorkers(list);
        setDailyStatus(list.map(w => ({ workerId: w.id, entered: null, educated: null, compliant: null })));
      }
    });
  }, []));

  const setHasWorkersAndSave = async (val: boolean) => {
    setHasWorkers(val);
    await AsyncStorage.setItem(HAS_WORKERS_KEY, String(val));
  };

  const updateStatus = (workerId: string, field: keyof Omit<DailyStatus, 'workerId'>, val: boolean | null) => {
    setDailyStatus(prev => prev.map(s => s.workerId === workerId ? { ...s, [field]: val } : s));
  };

  const handleAddWorker = async () => {
    if (!newName.trim()) return;
    const worker: Worker = {
      id: Date.now().toString(),
      name: newName.trim(),
      nationality: newNationality.trim(),
      contact: newContact.trim(),
    };
    const updated = [...workers, worker];
    setWorkers(updated);
    setDailyStatus(prev => [...prev, { workerId: worker.id, entered: null, educated: null, compliant: null }]);
    await AsyncStorage.setItem(WORKERS_LIST_KEY, JSON.stringify(updated));
    setNewName(''); setNewNationality(''); setNewContact('');
    setAddModalVisible(false);
  };

  const handleDeleteWorker = (id: string) => {
    Alert.alert('근로자 삭제', '이 근로자를 목록에서 삭제할까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제', style: 'destructive', onPress: async () => {
          const updated = workers.filter(w => w.id !== id);
          setWorkers(updated);
          setDailyStatus(prev => prev.filter(s => s.workerId !== id));
          await AsyncStorage.setItem(WORKERS_LIST_KEY, JSON.stringify(updated));
        },
      },
    ]);
  };

  const handleSave = async () => {
    if (!userId || saving) return;
    setSaving(true);
    setError(null);
    try {
      const now = new Date();
      const recDate = now.toLocaleDateString('ko-KR');
      const recTime = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

      const entries = workers.map(w => {
        const st = dailyStatus.find(s => s.workerId === w.id);
        return { name: w.name, nationality: w.nationality, ...st };
      });

      // 기록과 세부 정보를 한 번에 저장(#10)
      const record = await createRecord(userId, {
        barn_id: null,
        type: '근로자',
        title: '외국인 근로자 일일 확인',
        image_url: null, tx_hash: null, lat: null, lon: null,
      }, undefined, {
        recDate, recTime,
        performer: userName ?? '',
        workerEntries: JSON.stringify(entries),
        workerDailyNotes: dailyNotes,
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
          <Text style={s.doneTitle}>확인 완료!</Text>
          <Text style={s.doneSub}>오늘의 외국인 근로자 확인이 기록되었습니다</Text>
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
          <Text style={s.headerTitle}>외국인 근로자 관리</Text>
          <View style={{ width: 48 }} />
        </View>

        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {/* 외국인 근로자 여부 선택 */}
          <View style={[s.card, Shadow.sm]}>
            <Text style={s.sectionLabel}>우리 농장 외국인 근로자 여부</Text>
            <View style={s.bigToggleRow}>
              <TouchableOpacity
                style={[s.bigToggleBtn, hasWorkers === false && s.bigToggleBtnSelected]}
                onPress={() => setHasWorkersAndSave(false)}
                activeOpacity={0.75}
              >
                <Ionicons name="close-circle" size={24} color={hasWorkers === false ? Semantic.colorGov : Semantic.fgMuted} />
                <Text style={[s.bigToggleBtnText, hasWorkers === false && s.bigToggleBtnTextSelected]}>없음</Text>
                <Text style={s.bigToggleBtnSub}>외국인 근로자가 없습니다</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.bigToggleBtn, hasWorkers === true && s.bigToggleBtnSelected]}
                onPress={() => setHasWorkersAndSave(true)}
                activeOpacity={0.75}
              >
                <Ionicons name="people" size={24} color={hasWorkers === true ? Semantic.colorGov : Semantic.fgMuted} />
                <Text style={[s.bigToggleBtnText, hasWorkers === true && s.bigToggleBtnTextSelected]}>있음</Text>
                <Text style={s.bigToggleBtnSub}>외국인 근로자가 있습니다</Text>
              </TouchableOpacity>
            </View>
          </View>

          {hasWorkers === false && (
            <View style={[s.infoCard, Shadow.sm]}>
              <Ionicons name="information-circle" size={22} color={Semantic.colorGov} />
              <View style={{ flex: 1 }}>
                <Text style={s.infoTitle}>외국인 근로자 없음으로 등록됨</Text>
                <Text style={s.infoSub}>외국인 근로자가 채용되면 위에서 '있음'으로 변경해 주세요.</Text>
              </View>
            </View>
          )}

          {hasWorkers === true && (
            <>
              {/* 근로자 목록 */}
              <View style={[s.card, Shadow.sm]}>
                <View style={s.sectionHeaderRow}>
                  <Text style={s.sectionLabel}>근로자 목록</Text>
                  <TouchableOpacity style={s.addBtn} onPress={() => setAddModalVisible(true)} activeOpacity={0.75}>
                    <Ionicons name="add" size={16} color={Semantic.colorGov} />
                    <Text style={s.addBtnText}>추가</Text>
                  </TouchableOpacity>
                </View>

                {workers.length === 0 ? (
                  <View style={s.emptyState}>
                    <Ionicons name="people-outline" size={40} color={Semantic.fgPlaceholder} />
                    <Text style={s.emptyStateText}>등록된 근로자가 없습니다{'\n'}'추가' 버튼으로 근로자를 등록해 주세요</Text>
                  </View>
                ) : (
                  workers.map(worker => {
                    const st = dailyStatus.find(s => s.workerId === worker.id);
                    return (
                      <View key={worker.id} style={s.workerCard}>
                        <View style={s.workerCardHeader}>
                          <View style={s.workerIcon}>
                            <Ionicons name="person" size={20} color={Semantic.colorGov} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.workerName}>{worker.name}</Text>
                            <Text style={s.workerMeta}>{worker.nationality}{worker.contact ? ` · ${worker.contact}` : ''}</Text>
                          </View>
                          <TouchableOpacity onPress={() => handleDeleteWorker(worker.id)} hitSlop={8}>
                            <Ionicons name="trash-outline" size={18} color={Semantic.fgPlaceholder} />
                          </TouchableOpacity>
                        </View>
                        <View style={s.workerDivider} />
                        <Text style={s.dailyCheckLabel}>오늘 일일 확인</Text>
                        <StatusToggle label="입장 여부" value={st?.entered ?? null} onChange={v => updateStatus(worker.id, 'entered', v)} />
                        <StatusToggle label="교육 이수 여부" value={st?.educated ?? null} onChange={v => updateStatus(worker.id, 'educated', v)} />
                        <StatusToggle label="방역수칙 준수" value={st?.compliant ?? null} onChange={v => updateStatus(worker.id, 'compliant', v)} />
                      </View>
                    );
                  })
                )}
              </View>

              {/* 비고 */}
              <View style={[s.card, Shadow.sm]}>
                <Text style={s.sectionLabel}>비고</Text>
                <TextInput
                  style={s.notesInput}
                  value={dailyNotes}
                  onChangeText={setDailyNotes}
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

              <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.7 }]} onPress={handleSave} disabled={saving || workers.length === 0} activeOpacity={0.85}>
                {saving ? (
                  <ActivityIndicator color={Semantic.fgOnBrand} />
                ) : (
                  <>
                    <Ionicons name="shield-checkmark" size={22} color={Semantic.fgOnBrand} />
                    <Text style={s.saveBtnText}>오늘 확인 기록 저장</Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}

          {hasWorkers === null && (
            <View style={[s.infoCard, Shadow.sm]}>
              <Ionicons name="help-circle" size={22} color={Semantic.fgMuted} />
              <Text style={s.infoSub}>외국인 근로자 여부를 선택해 주세요.</Text>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>

      {/* 근로자 추가 모달 */}
      <Modal visible={addModalVisible} transparent animationType="slide" onRequestClose={() => setAddModalVisible(false)}>
        <TouchableOpacity style={s.modalBackdrop} activeOpacity={1} onPress={() => setAddModalVisible(false)} />
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <Text style={s.modalTitle}>근로자 추가</Text>
          <View style={s.modalField}>
            <Text style={s.modalFieldLabel}>이름 *</Text>
            <TextInput
              style={s.modalInput}
              value={newName}
              onChangeText={setNewName}
              placeholder="홍길동"
              placeholderTextColor={Semantic.fgPlaceholder}
            />
          </View>
          <View style={s.modalField}>
            <Text style={s.modalFieldLabel}>국적</Text>
            <TextInput
              style={s.modalInput}
              value={newNationality}
              onChangeText={setNewNationality}
              placeholder="예: 베트남"
              placeholderTextColor={Semantic.fgPlaceholder}
            />
          </View>
          <View style={s.modalField}>
            <Text style={s.modalFieldLabel}>연락처</Text>
            <TextInput
              style={s.modalInput}
              value={newContact}
              onChangeText={setNewContact}
              placeholder="010-0000-0000"
              placeholderTextColor={Semantic.fgPlaceholder}
              keyboardType="phone-pad"
            />
          </View>
          <TouchableOpacity
            style={[s.modalSaveBtn, !newName.trim() && { opacity: 0.5 }]}
            onPress={handleAddWorker}
            disabled={!newName.trim()}
            activeOpacity={0.85}
          >
            <Text style={s.modalSaveBtnText}>추가</Text>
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
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },

  bigToggleRow: { flexDirection: 'row', gap: Spacing.s3 },
  bigToggleBtn: {
    flex: 1, alignItems: 'center', gap: 4, padding: Spacing.s4,
    borderRadius: Radius.md, borderWidth: 2, borderColor: Semantic.hairline,
    backgroundColor: Semantic.bgCanvas,
  },
  bigToggleBtnSelected: { borderColor: Semantic.colorGov, backgroundColor: Semantic.colorGovSoft },
  bigToggleBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgMuted },
  bigToggleBtnTextSelected: { color: Semantic.colorGov },
  bigToggleBtnSub: { fontSize: 11, color: Semantic.fgPlaceholder, textAlign: 'center' },

  infoCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    backgroundColor: Semantic.colorGovSoft, borderRadius: Radius.md, padding: Spacing.s4,
  },
  infoTitle: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.colorGov, marginBottom: 4 },
  infoSub: { fontSize: 13, color: Semantic.colorGov, lineHeight: 18 },

  addBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: Radius.pill, borderWidth: 1, borderColor: Semantic.colorGov,
  },
  addBtnText: { fontSize: 13, fontWeight: '700', color: Semantic.colorGov },

  emptyState: { alignItems: 'center', paddingVertical: Spacing.s6, gap: Spacing.s2 },
  emptyStateText: { fontSize: 13, color: Semantic.fgPlaceholder, textAlign: 'center', lineHeight: 20 },

  workerCard: {
    borderWidth: 1, borderColor: Semantic.hairline, borderRadius: Radius.sm,
    padding: Spacing.s3, gap: Spacing.s2,
  },
  workerCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  workerIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: Semantic.colorGovSoft, alignItems: 'center', justifyContent: 'center',
  },
  workerName: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  workerMeta: { fontSize: Typography.captionSize, color: Semantic.fgMuted },
  workerDivider: { height: 1, backgroundColor: Semantic.hairline, marginVertical: 4 },
  dailyCheckLabel: { fontSize: 12, fontWeight: '700', color: Semantic.fgMuted, marginBottom: 2 },

  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusLabel: { fontSize: 13, color: Semantic.fgDefault },

  toggleRow: { flexDirection: 'row', gap: 6 },
  toggleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: Radius.pill, borderWidth: 1, borderColor: Semantic.hairline,
    backgroundColor: Semantic.bgCanvas,
  },
  toggleBtnOk: { backgroundColor: Semantic.colorBrand, borderColor: Semantic.colorBrand },
  toggleBtnNo: { backgroundColor: Semantic.statusDanger, borderColor: Semantic.statusDanger },
  toggleBtnText: { fontSize: 12, fontWeight: '600', color: Semantic.fgMuted },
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

  doneBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.s6, gap: Spacing.s4 },
  doneCircle: {
    width: 140, height: 140, borderRadius: 70,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 4, borderColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center',
  },
  doneTitle: { fontSize: 26, fontWeight: '800', color: Semantic.colorGov, textAlign: 'center' },
  doneSub: { fontSize: 15, color: Semantic.fgMuted, textAlign: 'center' },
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
  modalField: { gap: 6 },
  modalFieldLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgMuted },
  modalInput: {
    height: 48, borderWidth: 1, borderColor: Semantic.hairline, borderRadius: Radius.sm,
    backgroundColor: Semantic.bgCanvas, paddingHorizontal: Spacing.s3,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
  },
  modalSaveBtn: {
    height: 52, borderRadius: Radius.sm, backgroundColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center', marginTop: Spacing.s2,
  },
  modalSaveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
});
