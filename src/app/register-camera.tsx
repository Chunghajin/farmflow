import { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

type Method = 'p2p' | 'rtsp';

const MANUFACTURERS = [
  { key: 'hikvision', label: '하이크비전',  hint: 'Hik-Connect P2P' },
  { key: 'dahua',     label: '다화',        hint: 'DMSS P2P' },
  { key: 'hanwha',    label: '한화비전',     hint: 'Wisenet P2P' },
  { key: 'xmeye',    label: '기타 (Xmeye)', hint: 'Xmeye P2P' },
];

function buildRtspUrl(ip: string, port: string, path: string, user: string, pw: string) {
  if (!ip) return '';
  const auth = user ? `${encodeURIComponent(user)}:${encodeURIComponent(pw)}@` : '';
  return `rtsp://${auth}${ip}:${port || '554'}${path || '/stream'}`;
}

export default function RegisterCameraScreen() {
  const router = useRouter();
  const { userId } = useAuth();

  const [method, setMethod] = useState<Method>('p2p');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // 공통
  const [name, setName] = useState('');
  const [sub, setSub] = useState('');

  // P2P 전용
  const [manufacturer, setManufacturer] = useState('');
  const [serial, setSerial] = useState('');
  const [p2pUser, setP2pUser] = useState('admin');
  const [p2pPw, setP2pPw] = useState('');

  // RTSP 전용
  const [ip, setIp] = useState('');
  const [port, setPort] = useState('554');
  const [path, setPath] = useState('/stream');
  const [rtspUser, setRtspUser] = useState('');
  const [rtspPw, setRtspPw] = useState('');

  const rtspPreview = buildRtspUrl(ip, port, path, rtspUser, rtspPw);

  const handleSave = async () => {
    if (!name.trim()) { setError('카메라 이름을 입력해주세요.'); return; }

    if (method === 'p2p') {
      if (!manufacturer) { setError('제조사를 선택해주세요.'); return; }
      if (!serial.trim()) { setError('시리얼 번호를 입력해주세요.'); return; }
    } else {
      if (!ip.trim()) { setError('IP 주소를 입력해주세요.'); return; }
    }

    setError('');
    setLoading(true);

    const row: Record<string, unknown> = method === 'p2p'
      ? {
          user_id: userId,
          name: name.trim(),
          sub: sub.trim() || null,
          connection_type: 'p2p',
          manufacturer,
          serial_number: serial.trim(),
          p2p_user: p2pUser || 'admin',
          p2p_password: p2pPw || null,
          status: 'idle',
        }
      : {
          user_id: userId,
          name: name.trim(),
          sub: sub.trim() || null,
          connection_type: 'rtsp',
          rtsp_url: buildRtspUrl(ip, port, path, rtspUser, rtspPw),
          status: 'idle',
        };

    const { error: dbErr } = await supabase.from('cameras').insert(row);

    if (dbErr) {
      setError('저장에 실패했습니다. 다시 시도해주세요.');
      setLoading(false);
      return;
    }

    await AsyncStorage.setItem('cctv_registered', '1');
    setLoading(false);
    router.replace('/(tabs)/cctv');
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {/* 헤더 */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={24} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>CCTV 등록</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {/* 방법 선택 탭 */}
          <View style={styles.methodRow}>
            <TouchableOpacity
              style={[styles.methodBtn, method === 'p2p' && styles.methodBtnActive]}
              onPress={() => { setMethod('p2p'); setError(''); }}
              activeOpacity={0.8}
            >
              <Ionicons name="wifi" size={18} color={method === 'p2p' ? Semantic.colorBrand : Semantic.fgSubtle} />
              <View>
                <Text style={[styles.methodLabel, method === 'p2p' && styles.methodLabelActive]}>시리얼 번호</Text>
                <Text style={styles.methodSub}>대부분의 농가에 권장</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.methodBtn, method === 'rtsp' && styles.methodBtnActive]}
              onPress={() => { setMethod('rtsp'); setError(''); }}
              activeOpacity={0.8}
            >
              <Ionicons name="link" size={18} color={method === 'rtsp' ? Semantic.colorBrand : Semantic.fgSubtle} />
              <View>
                <Text style={[styles.methodLabel, method === 'rtsp' && styles.methodLabelActive]}>IP 직접 연결</Text>
                <Text style={styles.methodSub}>IP 주소를 아는 경우</Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* 안내 */}
          <View style={[styles.infoCard, Shadow.sm]}>
            <Ionicons name="information-circle" size={20} color={Semantic.statusInfo} />
            <Text style={styles.infoText}>
              {method === 'p2p'
                // 용어 풀이를 붙이고, 앱에 없는 "FarmFlow 채팅" 안내는 뺐다(QA I, 2026-11-30)
                ? 'CCTV 녹화기(DVR/NVR: 여러 카메라 영상을 모아 저장하는 상자) 뒷면 스티커나 설정 메뉴의 "시스템 정보"에서 시리얼 번호를 확인해 주세요. 시리얼 번호 방식(P2P: 제조사 서버를 거쳐 연결하는 방식)은 공유기 설정이 필요 없어요. 찾기 어려우면 CCTV를 설치한 업체에 시리얼 번호를 물어보세요.'
                : 'IP 직접 연결(RTSP: 카메라 영상을 주소로 받아 보는 방식)은 공유기에 포트포워딩(밖에서 들어오는 연결을 녹화기로 넘겨 주는 설정)이 되어 있을 때만 됩니다. 잘 모르시면 시리얼 번호 방식을 쓰세요.'}
            </Text>
          </View>

          {/* 공통 필드 */}
          <View style={[styles.formCard, Shadow.sm]}>
            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>카메라 이름 *</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="예: 1축사 입구"
                placeholderTextColor={Semantic.fgPlaceholder}
                value={name}
                onChangeText={t => { setName(t); setError(''); }}
                autoCorrect={false}
              />
              <Text style={styles.fieldHint}>나중에 구분하기 쉬운 이름으로 지어주세요</Text>
            </View>
            <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
              <Text style={styles.fieldLabel}>설치 위치</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="예: 1축사 · 돼지"
                placeholderTextColor={Semantic.fgPlaceholder}
                value={sub}
                onChangeText={t => { setSub(t); setError(''); }}
                autoCorrect={false}
              />
            </View>
          </View>

          {/* P2P 전용 필드 */}
          {method === 'p2p' && (
            <>
              {/* 제조사 선택 */}
              <Text style={styles.sectionLabel}>제조사 선택 *</Text>
              <View style={styles.mfgGrid}>
                {MANUFACTURERS.map(m => (
                  <TouchableOpacity
                    key={m.key}
                    style={[styles.mfgBtn, manufacturer === m.key && styles.mfgBtnActive]}
                    onPress={() => { setManufacturer(m.key); setError(''); }}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.mfgLabel, manufacturer === m.key && styles.mfgLabelActive]}>
                      {m.label}
                    </Text>
                    <Text style={styles.mfgHint}>{m.hint}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={[styles.formCard, Shadow.sm]}>
                <View style={styles.fieldWrap}>
                  <Text style={styles.fieldLabel}>시리얼 번호 *</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="예: DS-2CD2143G2-I"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={serial}
                    onChangeText={t => { setSerial(t); setError(''); }}
                    autoCapitalize="characters"
                    autoCorrect={false}
                  />
                  <Text style={styles.fieldHint}>녹화기(DVR/NVR) 뒷면 스티커 또는 설정 → 시스템 정보</Text>
                </View>
                <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
                  <Text style={styles.fieldLabel}>녹화기(DVR) 아이디</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="admin"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={p2pUser}
                    onChangeText={t => { setP2pUser(t); setError(''); }}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
                <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
                  <Text style={styles.fieldLabel}>녹화기(DVR) 비밀번호</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="비밀번호"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={p2pPw}
                    onChangeText={t => { setP2pPw(t); setError(''); }}
                    secureTextEntry
                    autoCapitalize="none"
                  />
                </View>
              </View>
            </>
          )}

          {/* RTSP 전용 필드 */}
          {method === 'rtsp' && (
            <>
              <View style={[styles.formCard, Shadow.sm]}>
                <View style={styles.fieldWrap}>
                  <Text style={styles.fieldLabel}>IP 주소 *</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="예: 192.168.1.100"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={ip}
                    onChangeText={t => { setIp(t); setError(''); }}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
                <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
                  <Text style={styles.fieldLabel}>포트 번호</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="554"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={port}
                    onChangeText={t => { setPort(t); setError(''); }}
                    keyboardType="numeric"
                  />
                  <Text style={styles.fieldHint}>대부분의 CCTV는 554입니다</Text>
                </View>
                <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
                  <Text style={styles.fieldLabel}>RTSP 경로</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="/stream"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={path}
                    onChangeText={t => { setPath(t); setError(''); }}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
                <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
                  <Text style={styles.fieldLabel}>카메라 아이디 (선택)</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="admin"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={rtspUser}
                    onChangeText={t => { setRtspUser(t); setError(''); }}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
                <View style={[styles.fieldWrap, styles.fieldBorderTop]}>
                  <Text style={styles.fieldLabel}>카메라 비밀번호 (선택)</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="비밀번호"
                    placeholderTextColor={Semantic.fgPlaceholder}
                    value={rtspPw}
                    onChangeText={t => { setRtspPw(t); setError(''); }}
                    secureTextEntry
                    autoCapitalize="none"
                  />
                </View>
              </View>

              {rtspPreview ? (
                <View style={[styles.previewCard, Shadow.sm]}>
                  <Text style={styles.previewLabel}>생성된 RTSP 주소</Text>
                  <Text style={styles.previewUrl} numberOfLines={2}>{rtspPreview}</Text>
                </View>
              ) : null}
            </>
          )}

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.saveBtn, loading && styles.saveBtnDisabled]}
            onPress={handleSave}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading
              ? <ActivityIndicator color={Semantic.fgOnBrand} />
              : <>
                  <Ionicons name="checkmark-circle" size={22} color={Semantic.fgOnBrand} />
                  <Text style={styles.saveBtnText}>등록 완료</Text>
                </>
            }
          </TouchableOpacity>

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  header: {
    height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 40, height: 40, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault, letterSpacing: -0.3 },

  content: { padding: Spacing.s5, paddingBottom: Spacing.s10, gap: Spacing.s4 },

  /* 방법 선택 */
  methodRow: { flexDirection: 'row', gap: Spacing.s3 },
  methodBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: Radius.md, padding: Spacing.s4,
    borderWidth: 2, borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface,
  },
  methodBtnActive: {
    borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.colorBrandSoft,
  },
  methodLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgMuted },
  methodLabelActive: { color: Semantic.colorBrand },
  methodSub: { fontSize: 12, color: Semantic.fgPlaceholder, marginTop: 1 },

  /* 안내 */
  infoCard: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    backgroundColor: Semantic.statusInfoBg, borderRadius: Radius.md, padding: Spacing.s4,
  },
  infoText: { flex: 1, fontSize: Typography.captionSize, color: Semantic.statusInfo, lineHeight: 22 },

  /* 폼 */
  sectionLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgSubtle, paddingHorizontal: Spacing.s1 },
  formCard: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, overflow: 'hidden' },
  fieldWrap: { paddingHorizontal: Spacing.s5, paddingVertical: Spacing.s4, gap: 6 },
  fieldBorderTop: { borderTopWidth: 1, borderTopColor: Semantic.hairline },
  fieldLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgSubtle },
  fieldInput: { fontSize: Typography.bodySize, color: Semantic.fgDefault, paddingVertical: 4 },
  fieldHint: { fontSize: 13, color: Semantic.fgPlaceholder },

  /* 제조사 그리드 */
  mfgGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.s2 },
  mfgBtn: {
    flex: 1, minWidth: '45%',
    borderRadius: Radius.md, padding: Spacing.s3,
    borderWidth: 2, borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface, gap: 2,
  },
  mfgBtnActive: { borderColor: Semantic.colorBrand, backgroundColor: Semantic.colorBrandSoft },
  mfgLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgMuted },
  mfgLabelActive: { color: Semantic.colorBrand },
  mfgHint: { fontSize: 12, color: Semantic.fgPlaceholder },

  /* RTSP 미리보기 */
  previewCard: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s4, gap: 6 },
  previewLabel: { fontSize: Typography.captionSize, fontWeight: '700', color: Semantic.fgSubtle },
  previewUrl: { fontSize: 13, color: Semantic.colorBrand, fontFamily: 'monospace' },

  /* 에러 */
  errorBox: { backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm, padding: Spacing.s3 },
  errorText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.statusDanger },

  /* 저장 버튼 */
  saveBtn: {
    height: 64, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand },
});
