import { useRef, useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StatusBar, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { CameraView, CameraType, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Colors, Semantic, Radius } from '../lib/theme';
import { setCaptureUri, setCaptureBase64, setCaptureChecklistItem } from '../lib/capture-store';
import { AiMediaConsentModal, useAiMediaConsent } from '../components/common/AiMediaConsent';
import DemoAccountNotice from '../components/common/DemoAccountNotice';

export default function CameraScreen() {
  const router = useRouter();
  // type: 저장 화면에서 미리 고를 기록 유형(교육 화면에서 '교육'으로 연다, 2026-11-30)
  const { checklist_item, type } = useLocalSearchParams<{ checklist_item?: string; type?: string }>();
  const capturedPath = type ? `/captured?type=${encodeURIComponent(type)}` : '/captured';
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [shooting, setShooting] = useState(false);
  // 찍은 사진은 방역일지 자동 채우기에서 AI로 전송된다 → 처음 한 번 안내 확인
  const consent = useAiMediaConsent();
  // 허용하기를 눌렀는데도 권한이 없으면(거부됨·카메라 없음) 설정 방법을 보여 준다(QA D, 2026-11-30)
  const [permBlocked, setPermBlocked] = useState(false);
  const handleAllow = async () => {
    const r = await requestPermission();
    if (!r.granted) setPermBlocked(true);
  };

  // iOS PWA는 매 실행마다 카메라 권한 초기화 → 마운트 시 자동 요청
  useEffect(() => {
    if (permission !== null && !permission.granted) {
      requestPermission();
    }
  }, [permission?.granted]);

  const pickFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setCaptureUri(asset.uri);
      if (asset.base64) setCaptureBase64(asset.base64);
      setCaptureChecklistItem(checklist_item ?? null);
      router.replace(capturedPath as any);
    }
  };

  const takePicture = async () => {
    if (shooting || !cameraRef.current) return;
    setShooting(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8, base64: true });
      if (photo?.uri) {
        setCaptureUri(photo.uri);
        if (photo.base64) setCaptureBase64(photo.base64);
        setCaptureChecklistItem(checklist_item ?? null);
        router.replace(capturedPath as any);
      } else {
        setShooting(false);
      }
    } catch {
      setShooting(false);
    }
  };

  if (!permission) return <View style={styles.root} />;

  // 권한이 없어도 갤러리에서 고르기는 쓸 수 있게 한다. 예전에는 이 화면에 "허용하기"만 있어서
  // 카메라를 쓸 수 없는 환경(거부, PC 등)에서는 사진을 올릴 방법이 없었다
  if (!permission.granted) {
    return (
      <View style={styles.root}>
        <AiMediaConsentModal
          visible={consent.ready && !consent.consented}
          onConfirm={consent.confirm}
          onCancel={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}
        />
        <SafeAreaView edges={['top']} style={styles.topBar}>
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={28} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.topTitle}>방역 촬영</Text>
          <View style={{ width: 48 }} />
        </SafeAreaView>
        <View style={styles.permBox}>
          <Ionicons name="camera-outline" size={64} color="#fff" />
          <Text style={styles.permText}>카메라 권한이 필요합니다</Text>
          <Text style={styles.permSub}>아이폰 홈 화면 앱은 열 때마다{'\n'}카메라 허용이 필요해요 (iOS 정책)</Text>
          <DemoAccountNotice dark style={{ alignSelf: 'stretch' }} />
          <TouchableOpacity style={styles.permBtn} onPress={handleAllow} accessibilityRole="button">
            <Text style={styles.permBtnText}>허용하기</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.permGalleryBtn} onPress={pickFromGallery} accessibilityRole="button">
            <Ionicons name="images" size={20} color="#fff" />
            <Text style={styles.permGalleryText}>갤러리에서 사진 고르기</Text>
          </TouchableOpacity>
          {permBlocked && (
            <View style={styles.permGuide} accessibilityRole="alert">
              <Text style={styles.permGuideTitle}>카메라를 쓸 수 없어요</Text>
              <Text style={styles.permGuideText}>
                {Platform.OS === 'web'
                  ? '· 아이폰: 설정 → Safari(홈 화면 앱이면 설정 → 팜플) → 카메라 → 허용\n· 안드로이드: 주소창 왼쪽 자물쇠(또는 ⋮ → 설정 → 사이트 설정) → 카메라 → 허용\n· 카메라가 없는 PC라면 위의 "갤러리에서 사진 고르기"를 써 주세요'
                  : '휴대폰 설정 → 애플리케이션 → 팜플(또는 Expo Go) → 권한 → 카메라를 허용해 주세요. 그동안은 "갤러리에서 사진 고르기"를 쓸 수 있어요.'}
              </Text>
            </View>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />

      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} />
      <AiMediaConsentModal
        visible={consent.ready && !consent.consented}
        onConfirm={consent.confirm}
        onCancel={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}
      />

      <SafeAreaView edges={['top']} style={styles.topBar}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} style={styles.backBtn} accessibilityLabel="뒤로">
          <Ionicons name="chevron-back" size={28} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.topTitle}>방역 촬영</Text>
        <TouchableOpacity
          style={styles.guideBtn}
          onPress={() => router.push('/guided-capture' as any)}
          accessibilityLabel="가이드 촬영"
        >
          <Ionicons name="list" size={18} color="#fff" />
          <Text style={styles.guideBtnText}>가이드</Text>
        </TouchableOpacity>
      </SafeAreaView>

      <View style={styles.viewfinder}>
        <DemoAccountNotice dark style={styles.demoNotice} />
        <View style={styles.target}>
          <View style={[styles.corner, { top: 0,    left: 0,  borderTopWidth: 4,    borderLeftWidth: 4  }]} />
          <View style={[styles.corner, { top: 0,    right: 0, borderTopWidth: 4,    borderRightWidth: 4 }]} />
          <View style={[styles.corner, { bottom: 0, left: 0,  borderBottomWidth: 4, borderLeftWidth: 4  }]} />
          <View style={[styles.corner, { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 }]} />
          <View style={[styles.circle, styles.circleDone]} />
        </View>
      </View>

      <SafeAreaView edges={['bottom']} style={styles.shutterRow}>
        <TouchableOpacity style={styles.sideBtn} onPress={pickFromGallery} accessibilityLabel="갤러리">
          <Ionicons name="images" size={28} color="#fff" />
          <Text style={styles.sideBtnLabel}>업로드</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.shutter, shooting && { opacity: 0.5 }]} activeOpacity={0.8} onPress={takePicture} disabled={shooting} accessibilityLabel="촬영">
          <View style={styles.shutterInner} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.sideBtn} onPress={() => setFacing(f => f === 'back' ? 'front' : 'back')} accessibilityLabel="전환">
          <Ionicons name="camera-reverse" size={28} color="#fff" />
          <Text style={styles.sideBtnLabel}>전환</Text>
        </TouchableOpacity>
      </SafeAreaView>
    </View>
  );
}

// 어두운 카메라 화면 위 테두리·표시는 밝은 초록 하나(2026-11-30 개편, 예전 파랑)
const BLUE = Colors.lime500;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  backBtn: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  topTitle: { flex: 1, textAlign: 'center', fontSize: 20, fontWeight: '700', color: '#fff' },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingHorizontal: 32 },
  permText: { fontSize: 18, color: '#fff', textAlign: 'center', fontWeight: '700' },
  permSub: { fontSize: 13, color: 'rgba(255,255,255,0.6)', textAlign: 'center', lineHeight: 20 },
  permBtn: { backgroundColor: Semantic.colorBrand, borderRadius: Radius.sm, paddingHorizontal: 28, minHeight: 56, justifyContent: 'center' },
  permBtnText: { fontSize: 18, fontWeight: '700', color: '#fff' },
  permGalleryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 12, paddingHorizontal: 22, paddingVertical: 12,
  },
  permGalleryText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  permGuide: { alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 12, padding: 14, gap: 6 },
  permGuideTitle: { fontSize: 15, fontWeight: '800', color: '#fff' },
  permGuideText: { fontSize: 14, color: 'rgba(255,255,255,0.85)', lineHeight: 21 },
  guideBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 20,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  guideBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  viewfinder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  demoNotice: { position: 'absolute', top: 8, left: 16, right: 16 },
  target: { width: 260, height: 260, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 40, height: 40, borderColor: BLUE, borderWidth: 0 },
  circle: { width: 228, height: 228, borderRadius: 114, borderWidth: 3, borderColor: BLUE },
  circleActive: { shadowColor: BLUE, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.6, shadowRadius: 16, elevation: 8 },
  circleDone: { borderColor: Colors.lime500, shadowColor: Colors.lime500, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 12, elevation: 6 },
  shutterRow: { backgroundColor: '#000', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 20, paddingBottom: 12 },
  sideBtn: { width: 64, alignItems: 'center', gap: 4 },
  sideBtnLabel: { fontSize: 13, color: '#fff' },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 6, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
});
