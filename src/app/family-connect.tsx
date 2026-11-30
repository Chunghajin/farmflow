import { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Linking, Alert, KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius, Shadow, Size } from '../lib/theme';
import DemoAccountNotice from '../components/common/DemoAccountNotice';

const KEY_NAME  = 'family_name';
const KEY_PHONE = 'family_phone';

export default function FamilyConnectScreen() {
  const router = useRouter();
  const [name,  setName]  = useState('');
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([KEY_NAME, KEY_PHONE]).then((pairs) => {
      setName(pairs[0][1]  ?? '');
      setPhone(pairs[1][1] ?? '');
    });
  }, []);

  const handleSave = async () => {
    if (!name.trim() || !phone.trim()) {
      Alert.alert('입력 필요', '이름과 전화번호를 모두 입력해 주세요.');
      return;
    }
    await AsyncStorage.multiSet([[KEY_NAME, name.trim()], [KEY_PHONE, phone.trim()]]);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleCall = () => {
    if (!phone.trim()) return;
    Linking.openURL(`tel:${phone.replace(/[^0-9]/g, '')}`);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>가족 연결</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <DemoAccountNotice />
          <View style={[styles.card, Shadow.sm]}>
            <Text style={styles.cardDesc}>
              방역 기록을 함께 확인할 가족 구성원을 등록해 두세요. 긴급 상황 시 바로 연락할 수 있어요.
            </Text>

            <View style={styles.field}>
              <Text style={styles.label}>이름</Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder="예: 김민수 (아들)"
                placeholderTextColor={Semantic.fgPlaceholder}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>전화번호</Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="예: 010-9876-5432"
                placeholderTextColor={Semantic.fgPlaceholder}
                keyboardType="phone-pad"
              />
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, saved && styles.saveBtnDone]}
              onPress={handleSave}
              activeOpacity={0.8}
            >
              <Ionicons
                name={saved ? 'checkmark' : 'save-outline'}
                size={20}
                color={Semantic.fgOnBrand}
              />
              <Text style={styles.saveBtnText}>{saved ? '저장됨' : '저장하기'}</Text>
            </TouchableOpacity>
          </View>

          {phone.trim() ? (
            <TouchableOpacity
              style={[styles.callBtn, Shadow.sm]}
              onPress={handleCall}
              activeOpacity={0.8}
            >
              <Ionicons name="call" size={24} color={Semantic.fgOnBrand} />
              <Text style={styles.callBtnText}>{name || '가족'}에게 전화하기</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4,
    paddingVertical: Spacing.s3,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },

  content: { padding: Spacing.s5, gap: Spacing.s4 },

  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    padding: Spacing.s5,
    gap: Spacing.s4,
  },
  cardDesc: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    lineHeight: Typography.captionLine,
  },

  field: { gap: Spacing.s2 },
  label: { fontSize: Typography.labelSize, fontWeight: '600', color: Semantic.fgDefault },
  input: {
    height: Size.hitMin,
    borderWidth: 1.5,
    borderColor: Semantic.borderDefault,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s4,
    fontSize: Typography.bodySize,
    color: Semantic.fgDefault,
    backgroundColor: Semantic.bgSurface,
  },

  saveBtn: {
    height: Size.hitCta,
    backgroundColor: Semantic.colorBrand,
    borderRadius: Radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
    marginTop: Spacing.s2,
  },
  saveBtnDone: { backgroundColor: Semantic.statusSuccess },
  saveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },

  callBtn: {
    height: Size.hitCta,
    backgroundColor: Semantic.colorBrand,
    borderRadius: Radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
  },
  callBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
});
