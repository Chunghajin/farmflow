import { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Image, KeyboardAvoidingView, Platform, ActivityIndicator, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { Semantic, Colors, Typography, Spacing, Radius } from '../lib/theme';
import { DEMO_ACCOUNT, hasDemoAccount } from '../lib/demo-account';

// 사용자가 이메일 형식이 아닌 아이디를 입력하면 내부적으로 fake 이메일로 변환
const FAKE_DOMAIN = 'farmflow.local';
function toEmail(input: string): string {
  return input.includes('@') ? input.trim() : `${input.trim()}@${FAKE_DOMAIN}`;
}
function validateId(input: string): string | null {
  if (!input.trim()) return '아이디를 입력해주세요.';
  if (!input.includes('@')) {
    if (input.trim().length < 4) return '아이디는 4자 이상이어야 합니다.';
    if (!/^[a-zA-Z0-9_]+$/.test(input.trim())) return '아이디는 영문, 숫자, _만 사용 가능합니다.';
  }
  return null;
}

export default function LoginScreen() {
  const { login } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [signupDone, setSignupDone] = useState(false);
  const [saveId, setSaveId] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet(['saved_email', 'save_id_checked']).then(([[, email], [, checked]]) => {
      if (checked === 'true' && email) { setId(email); setSaveId(true); }
    });
  }, []);

  const handleLogin = async () => {
    const idErr = validateId(id);
    if (idErr) { setError(idErr); return; }
    if (!pw.trim()) { setError('비밀번호를 입력해주세요.'); return; }
    setError('');
    setLoading(true);
    const errMsg = await login(toEmail(id), pw);
    setLoading(false);
    if (errMsg) {
      setError('아이디 또는 비밀번호가 올바르지 않습니다.');
    } else if (saveId) {
      AsyncStorage.multiSet([['saved_email', id.trim()], ['save_id_checked', 'true']]);
    } else {
      AsyncStorage.multiRemove(['saved_email', 'save_id_checked']);
    }
  };

  const handleSignup = async () => {
    if (!name.trim()) { setError('이름을 입력해주세요.'); return; }
    const idErr = validateId(id);
    if (idErr) { setError(idErr); return; }
    if (pw.length < 6) { setError('비밀번호는 6자 이상이어야 합니다.'); return; }
    setError('');
    setLoading(true);
    const { data, error: signupErr } = await supabase.auth.signUp({
      email: toEmail(id),
      password: pw,
      // DB 트리거(000_base_schema handle_new_user)가 이 이름으로 profiles 행을 만든다
      options: { data: { name: name.trim() } },
    });
    if (signupErr) { setError(signupErr.message); setLoading(false); return; }
    if (data.user) {
      await supabase.from('profiles').upsert({ id: data.user.id, name: name.trim() });
    }
    setLoading(false);
    setSignupDone(true);
  };

  if (signupDone) {
    return (
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={styles.inner}>
          <View style={styles.brand}>
            <Image source={require('../../assets/images/logo.png')} style={styles.logo} resizeMode="contain" />
          </View>
          <View style={styles.doneBox}>
            <Text style={styles.doneTitle}>가입 완료!</Text>
            <Text style={styles.doneDesc}>
              아이디와 비밀번호로 바로 로그인하세요.
            </Text>
            <TouchableOpacity style={styles.btn} onPress={() => { setMode('login'); setSignupDone(false); }} activeOpacity={0.85}>
              <Text style={styles.btnText}>로그인 하러 가기</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.inner} keyboardShouldPersistTaps="handled">
          {/* 로고 + 브랜드 */}
          <View style={styles.brand}>
            <Image source={require('../../assets/images/logo.png')} style={styles.logo} resizeMode="contain" />
          </View>

          {/* 탭 전환 */}
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tab, mode === 'login' && styles.tabActive]}
              onPress={() => { setMode('login'); setError(''); }}
              activeOpacity={0.75}
            >
              <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>로그인</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, mode === 'signup' && styles.tabActive]}
              onPress={() => { setMode('signup'); setError(''); }}
              activeOpacity={0.75}
            >
              <Text style={[styles.tabText, mode === 'signup' && styles.tabTextActive]}>회원가입</Text>
            </TouchableOpacity>
          </View>

          {/* 입력 폼 */}
          <View style={styles.form}>
            {mode === 'signup' && (
              <TextInput
                style={styles.input}
                placeholder="이름 (예: 김복순)"
                placeholderTextColor={Semantic.fgPlaceholder}
                value={name}
                onChangeText={t => { setName(t); setError(''); }}
                autoCorrect={false}
                returnKeyType="next"
              />
            )}
            <TextInput
              style={styles.input}
              placeholder={mode === 'signup' ? '아이디 (영문·숫자·_ 4자 이상)' : '아이디'}
              placeholderTextColor={Semantic.fgPlaceholder}
              value={id}
              onChangeText={t => { setId(t); setError(''); }}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
            />
            <TextInput
              style={styles.input}
              placeholder="비밀번호 (6자 이상)"
              placeholderTextColor={Semantic.fgPlaceholder}
              value={pw}
              onChangeText={t => { setPw(t); setError(''); }}
              secureTextEntry
              returnKeyType="done"
              onSubmitEditing={mode === 'login' ? handleLogin : handleSignup}
            />

            {mode === 'login' && (
              <TouchableOpacity style={styles.saveIdRow} onPress={() => setSaveId(v => !v)} activeOpacity={0.7}>
                <View style={[styles.checkbox, saveId && styles.checkboxActive]}>
                  {saveId && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <Text style={styles.saveIdText}>아이디 저장</Text>
              </TouchableOpacity>
            )}

            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.btn, loading && styles.btnDisabled]}
              onPress={mode === 'login' ? handleLogin : handleSignup}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading
                ? <ActivityIndicator color={Semantic.fgOnBrand} />
                : <Text style={styles.btnText}>{mode === 'login' ? '로그인' : '가입하기'}</Text>
              }
            </TouchableOpacity>
          </View>

          {/* 평가용 데모 계정 안내 */}
          {mode === 'login' && (
            <View style={styles.demoBox}>
              <Text style={styles.demoTitle}>평가용 데모 계정</Text>
              {hasDemoAccount() ? (
                <>
                  <Text style={styles.demoDesc}>샘플 축사와 최근 1주일 방역 기록이 들어 있는 계정입니다.</Text>
                  <View style={styles.demoRow}>
                    <Text style={styles.demoLabel}>아이디</Text>
                    <Text style={styles.demoValue} selectable>{DEMO_ACCOUNT.id}</Text>
                  </View>
                  <View style={styles.demoRow}>
                    <Text style={styles.demoLabel}>비밀번호</Text>
                    <Text style={styles.demoValue} selectable>{DEMO_ACCOUNT.password}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.demoBtn}
                    onPress={() => { setId(DEMO_ACCOUNT.id); setPw(DEMO_ACCOUNT.password); setError(''); }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.demoBtnText}>데모 계정으로 입력</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={styles.demoDesc}>데모 계정을 준비 중입니다.</Text>
              )}
            </View>
          )}

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  demoBox: {
    marginTop: Spacing.s5,
    padding: Spacing.s4,
    gap: Spacing.s2,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.bgSurface,
  },
  demoTitle: { fontSize: Typography.bodySize, fontWeight: '800', color: Semantic.colorBrand },
  demoDesc: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, lineHeight: 18 },
  demoRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3 },
  demoLabel: { width: 64, fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },
  demoValue: { flex: 1, fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  demoBtn: {
    marginTop: Spacing.s1,
    height: 40,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Semantic.colorBrandSoft,
  },
  demoBtnText: { fontSize: Typography.captionSize + 1, fontWeight: '700', color: Semantic.colorBrand },
  root: {
    flex: 1,
    backgroundColor: Semantic.bgCanvas,
  },
  inner: {
    flexGrow: 1,
    paddingHorizontal: Spacing.s6,
    justifyContent: 'center',
    gap: Spacing.s6,
    paddingVertical: Spacing.s10,
  },
  brand: {
    alignItems: 'center',
    gap: Spacing.s2,
  },
  logo: {
    width: 280,
    height: 187,
  },
  form: {
    gap: Spacing.s3,
  },
  input: {
    height: 64,
    borderWidth: 2,
    borderColor: Semantic.borderDefault,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s4,
    fontSize: Typography.bodyLgSize,
    color: Semantic.fgDefault,
    backgroundColor: Semantic.bgSurface,
  },
  errorBox: {
    backgroundColor: Semantic.statusDangerBg,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.s4,
    paddingVertical: Spacing.s2,
  },
  errorText: {
    fontSize: Typography.captionSize,
    fontWeight: '600',
    color: Semantic.statusDanger,
  },
  btn: {
    height: 64,
    borderRadius: Radius.sm,
    backgroundColor: Semantic.colorBrand,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.s2,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  btnText: {
    fontSize: Typography.bodyLgSize,
    fontWeight: '700',
    color: Semantic.fgOnBrand,
  },
  tabRow: {
    flexDirection: 'row',
    borderRadius: Radius.sm,
    backgroundColor: Semantic.bgSubtle,
    padding: 4,
  },
  tab: {
    flex: 1,
    height: 44,
    borderRadius: Radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: Semantic.bgSurface,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  tabText: {
    fontSize: Typography.bodySize,
    fontWeight: '600',
    color: Semantic.fgSubtle,
  },
  tabTextActive: {
    color: Semantic.colorBrand,
    fontWeight: '700',
  },
  doneBox: {
    alignItems: 'center',
    gap: Spacing.s4,
    paddingTop: Spacing.s8,
  },
  doneTitle: {
    fontSize: Typography.h2Size,
    fontWeight: '800',
    color: Semantic.colorBrand,
  },
  doneDesc: {
    fontSize: Typography.bodySize,
    color: Semantic.fgSubtle,
    textAlign: 'center',
    lineHeight: 28,
  },
  saveIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  checkbox: {
    width: 22, height: 22, borderRadius: 6,
    borderWidth: 2, borderColor: Semantic.borderDefault,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: Semantic.bgSurface,
  },
  checkboxActive: {
    borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.colorBrand,
  },
  checkmark: {
    fontSize: 13, fontWeight: '700', color: '#fff', lineHeight: 16,
  },
  saveIdText: {
    fontSize: Typography.bodySize,
    color: Semantic.fgSubtle,
  },
  govBadge: {
    alignItems: 'center',
    paddingVertical: Spacing.s3,
    borderTopWidth: 1,
    borderTopColor: Semantic.hairline,
  },
  govText: {
    fontSize: 12,
    color: Semantic.colorGov,
    fontWeight: '600',
  },
});
