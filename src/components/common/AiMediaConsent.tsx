// 사진·음성 AI 전송 안내 (처음 한 번 확인 버튼을 눌러야 넘어감) — 2026-11-29
// 사진은 방역일지 자동 채우기(ai-assist → 교내 LLM·Gemini)로, 음성은 받아쓰기(ai-assist → Gemini)로 외부 모델에 전송된다.
// 쓰는 곳: 촬영(camera, guided-capture), 양식 자동 채우기(form-fill). 음성 입력 화면을 만들면 같은 훅을 쓸 것.
// 확인 여부는 기기(AsyncStorage)에 저장한다. 안내 문구를 바꾸면 KEY 버전을 올려 다시 묻는다.
import { useCallback, useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Spacing, Radius, Size } from '../../lib/theme';

const KEY = 'ai_media_consent_v1';
export const AI_MEDIA_NOTICE = '사진과 음성은 AI 분석을 위해 외부 모델로 전송됩니다. 사람 얼굴·차량번호가 나오지 않게 찍어 주세요';

// ready: 저장값을 읽었는지, consented: 확인했는지
export function useAiMediaConsent() {
  const [state, setState] = useState<{ ready: boolean; consented: boolean }>({ ready: false, consented: false });
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then(v => setState({ ready: true, consented: v === 'yes' }))
      .catch(() => setState({ ready: true, consented: false }));
  }, []);
  const confirm = useCallback(async () => {
    setState({ ready: true, consented: true });
    await AsyncStorage.setItem(KEY, 'yes').catch(() => {});
  }, []);
  return { ...state, confirm };
}

// 확인 전에는 화면 위를 덮는다. 취소하면 onCancel(보통 뒤로 가기)
export function AiMediaConsentModal({ visible, onConfirm, onCancel, cancelLabel = '돌아가기' }: {
  visible: boolean; onConfirm: () => void; onCancel: () => void; cancelLabel?: string;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={st.backdrop}>
        <View style={st.card} accessibilityRole="alert">
          <View style={st.iconBox}>
            <Ionicons name="cloud-upload-outline" size={28} color={Semantic.colorBrand} />
          </View>
          <Text style={st.title}>AI 분석 안내</Text>
          <Text style={st.body}>{AI_MEDIA_NOTICE}</Text>
          <TouchableOpacity style={st.okBtn} onPress={onConfirm} activeOpacity={0.85} accessibilityLabel="안내를 확인했어요">
            <Text style={st.okText}>확인했어요</Text>
          </TouchableOpacity>
          <TouchableOpacity style={st.cancelBtn} onPress={onCancel} activeOpacity={0.7}>
            <Text style={st.cancelText}>{cancelLabel}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: Semantic.overlay, alignItems: 'center', justifyContent: 'center', padding: Spacing.s5 },
  card: { width: '100%', maxWidth: 380, backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg, padding: Spacing.s5, alignItems: 'center', gap: Spacing.s3 },
  iconBox: { width: 52, height: 52, borderRadius: 26, backgroundColor: Semantic.colorBrandSoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: Typography.bodyLgSize, fontWeight: '800', color: Semantic.fgDefault },
  body: { fontSize: Typography.bodySize, color: Semantic.fgDefault, lineHeight: 28, textAlign: 'center' },
  okBtn: { alignSelf: 'stretch', minHeight: Size.btn, backgroundColor: Semantic.colorBrand, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.s2 },
  okText: { color: Semantic.fgOnBrand, fontSize: Typography.bodySize, fontWeight: '700' },
  cancelBtn: { alignSelf: 'stretch', minHeight: Size.btn, borderRadius: Radius.sm, backgroundColor: Semantic.bgSubtle, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: Semantic.fgMuted, fontSize: Typography.bodySize, fontWeight: '700' },
});
