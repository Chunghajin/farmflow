import { useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView,
  TextInput, Linking, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import DemoAccountNotice from '../components/common/DemoAccountNotice';

const STORAGE_KEY = 'contacts_v1';

const CATEGORIES = ['가족', '수의사', '방역관', '공무원', '기타'];
const CAT_COLORS: Record<string, { bg: string; text: string }> = {
  // 분류별 색은 없앴다(강조색은 초록 하나). 분류 이름은 글자로 보인다
  가족:   { bg: Semantic.colorBrandSoft, text: Semantic.colorBrandStrong },
  수의사: { bg: Semantic.colorBrandSoft, text: Semantic.colorBrandStrong },
  방역관: { bg: Semantic.colorBrandSoft, text: Semantic.colorBrandStrong },
  공무원: { bg: Semantic.colorBrandSoft, text: Semantic.colorBrandStrong },
  기타:   { bg: Semantic.bgCanvas,       text: Semantic.fgMuted },
};

type Contact = { id: string; name: string; phone: string; category: string };

function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

export default function ContactsScreen() {
  const router = useRouter();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState('기타');

  useFocusEffect(
    useCallback(() => {
      AsyncStorage.getItem(STORAGE_KEY).then(raw => {
        try { setContacts(raw ? JSON.parse(raw) : []); } catch { setContacts([]); }
      });
    }, [])
  );

  const save = async (list: Contact[]) => {
    setContacts(list);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  };

  const handleAdd = async () => {
    if (!name.trim() || !phone.trim()) return;
    const updated = [...contacts, { id: newId(), name: name.trim(), phone: phone.trim(), category }];
    await save(updated);
    setName(''); setPhone(''); setCategory('기타'); setShowForm(false);
  };

  const handleDelete = (id: string) => {
    Alert.alert('삭제', '이 연락처를 삭제할까요?', [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => save(contacts.filter(c => c.id !== id)) },
    ]);
  };

  const handleCall = (p: string) => {
    Linking.openURL(`tel:${p.replace(/[^0-9+]/g, '')}`);
  };

  const grouped = CATEGORIES.map(cat => ({
    cat,
    items: contacts.filter(c => c.category === cat),
  })).filter(g => g.items.length > 0);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/settings' as any)} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>전화번호부</Text>
        <TouchableOpacity style={styles.addBtn} onPress={() => setShowForm(v => !v)}>
          <Ionicons name={showForm ? 'close' : 'add'} size={26} color={Semantic.colorGov} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <DemoAccountNotice />

        {/* 추가 폼 */}
        {showForm && (
          <View style={[styles.formCard, Shadow.sm]}>
            <Text style={styles.formTitle}>새 연락처 추가</Text>
            <TextInput
              style={styles.input}
              placeholder="이름"
              placeholderTextColor={Semantic.fgPlaceholder}
              value={name}
              onChangeText={setName}
            />
            <TextInput
              style={styles.input}
              placeholder="전화번호"
              placeholderTextColor={Semantic.fgPlaceholder}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll} contentContainerStyle={styles.catRow}>
              {CATEGORIES.map(cat => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.catChip, category === cat && styles.catChipActive]}
                  onPress={() => setCategory(cat)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.catChipText, category === cat && styles.catChipTextActive]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={[styles.saveBtn, (!name.trim() || !phone.trim()) && { opacity: 0.4 }]}
              onPress={handleAdd}
              disabled={!name.trim() || !phone.trim()}
              activeOpacity={0.85}
            >
              <Text style={styles.saveBtnText}>저장</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 연락처 없음 */}
        {contacts.length === 0 && !showForm && (
          <View style={styles.emptyBox}>
            <Ionicons name="book-outline" size={52} color={Semantic.fgPlaceholder} />
            <Text style={styles.emptyText}>저장된 연락처가 없습니다</Text>
            <TouchableOpacity style={styles.emptyAddBtn} onPress={() => setShowForm(true)} activeOpacity={0.85}>
              <Ionicons name="add" size={18} color={Semantic.fgOnBrand} />
              <Text style={styles.emptyAddText}>연락처 추가</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 카테고리별 목록 */}
        {grouped.map(({ cat, items }) => (
          <View key={cat} style={styles.group}>
            <Text style={styles.groupLabel}>{cat}</Text>
            <View style={[styles.card, Shadow.sm]}>
              {items.map((c, i) => (
                <View key={c.id} style={[styles.row, i < items.length - 1 && styles.rowBorder]}>
                  <View style={[styles.avatar, { backgroundColor: CAT_COLORS[c.category]?.bg ?? Semantic.bgCanvas }]}>
                    <Text style={[styles.avatarText, { color: CAT_COLORS[c.category]?.text ?? Semantic.fgMuted }]}>
                      {c.name.charAt(0)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.contactName}>{c.name}</Text>
                    <Text style={styles.contactPhone}>{c.phone}</Text>
                  </View>
                  <TouchableOpacity style={styles.callBtn} onPress={() => handleCall(c.phone)} activeOpacity={0.75}>
                    <Ionicons name="call" size={18} color={Semantic.colorGov} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDelete(c.id)} activeOpacity={0.75}>
                    <Ionicons name="trash-outline" size={18} color={Semantic.fgPlaceholder} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },
  header: {
    height: 64, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.s2,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1, textAlign: 'center',
    fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault,
  },
  addBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },

  content: { padding: Spacing.s4, paddingBottom: 60, gap: Spacing.s4 },

  formCard: {
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg,
    padding: Spacing.s4, gap: Spacing.s3,
  },
  formTitle: { fontSize: Typography.labelSize, fontWeight: '700', color: Semantic.fgDefault },
  input: {
    height: 48, borderWidth: 1, borderColor: Semantic.hairline,
    borderRadius: Radius.md, paddingHorizontal: Spacing.s3,
    fontSize: Typography.bodySize, color: Semantic.fgDefault,
    backgroundColor: Semantic.bgCanvas,
  },
  catScroll: { marginHorizontal: -Spacing.s4 },
  catRow: { paddingHorizontal: Spacing.s4, gap: 8 },
  catChip: {
    paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: Radius.pill, borderWidth: 1,
    borderColor: Semantic.hairline, backgroundColor: Semantic.bgCanvas,
  },
  catChipActive: { backgroundColor: Semantic.colorGov, borderColor: Semantic.colorGov },
  catChipText: { fontSize: 13, fontWeight: '600', color: Semantic.fgSubtle },
  catChipTextActive: { color: Semantic.fgOnBrand },
  saveBtn: {
    height: 48, backgroundColor: Semantic.colorGov,
    borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center',
  },
  saveBtnText: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgOnBrand },

  emptyBox: { alignItems: 'center', paddingVertical: 60, gap: Spacing.s3 },
  emptyText: { fontSize: Typography.bodySize, color: Semantic.fgSubtle },
  emptyAddBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: Semantic.colorGov, borderRadius: Radius.pill,
    paddingHorizontal: 20, paddingVertical: 10, marginTop: 4,
  },
  emptyAddText: { fontSize: 14, fontWeight: '700', color: Semantic.fgOnBrand },

  group: { gap: Spacing.s2 },
  groupLabel: { fontSize: 13, fontWeight: '700', color: Semantic.fgSubtle, paddingLeft: 4 },
  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: Spacing.s4, paddingVertical: 12,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: Semantic.hairline },
  avatar: {
    width: 40, height: 40, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 17, fontWeight: '700' },
  contactName: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgDefault },
  contactPhone: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  callBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: Semantic.colorGovSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  deleteBtn: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
  },
});
