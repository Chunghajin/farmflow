import { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView,
  ActivityIndicator, Image, StatusBar, Animated, Modal, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { AiMediaConsentModal, useAiMediaConsent } from '../components/common/AiMediaConsent';
import { Colors, Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';
import { GUIDED_SITUATIONS, GuidedSituation, GuidedStep } from '../lib/guided-situations';
import { uploadImage, createRecord, stampTxHash, fetchBarns } from '../lib/db';
import type { Barn } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import DemoAccountNotice from '../components/common/DemoAccountNotice';
import { DEMO_NO_LOCATION } from '../lib/demo-account';

// ─── Gyroscope Hook ──────────────────────────────────────────────────────────

function useDeviceTilt() {
  const [beta, setBeta] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: DeviceOrientationEvent) => {
      if (e.beta !== null) setBeta(e.beta);
    };
    const DevOri = DeviceOrientationEvent as any;
    if (typeof DevOri.requestPermission === 'function') {
      DevOri.requestPermission()
        .then((s: string) => { if (s === 'granted') window.addEventListener('deviceorientation', handler); })
        .catch(() => {});
    } else {
      window.addEventListener('deviceorientation', handler);
    }
    return () => window.removeEventListener('deviceorientation', handler);
  }, []);

  return beta;
}

// ─── Overlay Components ───────────────────────────────────────────────────────

function LimeGridOverlay() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[ov.hLine, { top: '55%' }]} />
      <View style={[ov.hLine, { top: '70%' }]} />
      <View style={ov.limeLabel}><Text style={ov.limeLabelText}>← 2m 도포 범위 →</Text></View>
      <View style={ov.gridGuide}>
        {[0, 1, 2, 3, 4].map(i => (
          <View key={i} style={[ov.vLine, { left: `${i * 25}%` }]} />
        ))}
      </View>
    </View>
  );
}

function DoorLockOverlay() {
  return (
    <View style={[StyleSheet.absoluteFill, ov.center]} pointerEvents="none">
      <View style={ov.targetCircle} />
      <View style={[ov.crossH]} />
      <View style={[ov.crossV]} />
      <View style={ov.targetLabel}><Text style={ov.targetLabelText}>잠금장치를 여기에</Text></View>
    </View>
  );
}

function BootLineOverlay() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[ov.hLineBoot, { top: '65%' }]} />
      <View style={ov.bootLabelWrap}>
        <Text style={ov.bootLabelText}>이 선 아래에 두 켤레 신발</Text>
      </View>
    </View>
  );
}

function PPESilhouetteOverlay() {
  return (
    <View style={[StyleSheet.absoluteFill, ov.center]} pointerEvents="none">
      <View style={ov.silhouetteHead} />
      <View style={ov.silhouetteBody} />
      <View style={[ov.silhouetteArm, { left: '28%' }]} />
      <View style={[ov.silhouetteArm, { right: '28%' }]} />
      <Text style={ov.silLabel}>전신이 안에 들어오게</Text>
    </View>
  );
}

function AngleGuideOverlay({
  beta, target, label,
}: { beta: number | null; target: number; label: string }) {
  const tol = 18;
  const inRange = beta !== null && Math.abs(beta - target) < tol;
  const diff = beta !== null ? Math.round(beta - target) : null;

  // Normalize 0-180 to a vertical bar 0-100%
  const currentPct = beta !== null ? Math.max(0, Math.min(100, (beta / 180) * 100)) : null;
  const targetPct = Math.max(0, Math.min(100, (target / 180) * 100));
  const greenTop = Math.max(0, targetPct - 10);
  const greenH = 20;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* Vertical tilt bar on the right */}
      <View style={ov.tiltBarWrap}>
        <Text style={ov.tiltTopLabel}>위</Text>
        <View style={ov.tiltTrack}>
          {/* target green zone */}
          <View style={[ov.tiltGreenZone, { top: `${greenTop}%`, height: `${greenH}%` }]} />
          {/* current dot */}
          {currentPct !== null && (
            <View style={[ov.tiltDot, { top: `${currentPct}%`, backgroundColor: inRange ? Colors.lime500 : '#fff' }]} />
          )}
        </View>
        <Text style={ov.tiltBotLabel}>아래</Text>
      </View>

      {/* Status badge at top */}
      <View style={[ov.angleBadge, inRange && ov.angleBadgeGreen]}>
        <Ionicons name={inRange ? 'checkmark-circle' : 'compass-outline'} size={16} color={inRange ? '#fff' : '#fff'} />
        <View>
          <Text style={ov.angleBadgeTitle}>{label}</Text>
          {!inRange && diff !== null && (
            <Text style={ov.angleBadgeSub}>
              {diff < 0 ? `${Math.abs(diff)}° 더 올려주세요` : `${diff}° 더 내려주세요`}
            </Text>
          )}
          {inRange && <Text style={ov.angleBadgeSub}>촬영 준비 완료</Text>}
          {beta === null && <Text style={ov.angleBadgeSub}>자이로 인식 중…</Text>}
        </View>
      </View>
    </View>
  );
}

function DocumentScanOverlay() {
  return (
    <View style={[StyleSheet.absoluteFill, ov.center]} pointerEvents="none">
      <View style={ov.docRect}>
        <View style={[ov.docCorner, { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4 }]} />
        <View style={[ov.docCorner, { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4 }]} />
        <View style={[ov.docCorner, { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4 }]} />
        <View style={[ov.docCorner, { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4 }]} />
      </View>
      <Text style={ov.docLabel}>문서를 안에 맞추세요</Text>
    </View>
  );
}

function VehicleLowOverlay() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={ov.vehicleWrap}>
        <View style={[ov.tireArc, { left: '15%' }]} />
        <View style={[ov.tireArc, { right: '15%' }]} />
        <Text style={ov.vehicleLabel}>타이어가 화면에 보이게</Text>
        <Text style={ov.vehicleSub}>낮은 각도에서 촬영하세요</Text>
      </View>
    </View>
  );
}

function EarTagOverlay() {
  return (
    <View style={[StyleSheet.absoluteFill, ov.center]} pointerEvents="none">
      <View style={ov.earTagCircle} />
      <View style={[ov.crossH, { width: 30, opacity: 0.8 }]} />
      <View style={[ov.crossV, { height: 30, opacity: 0.8 }]} />
      <Text style={ov.earTagLabel}>이표가 원 안에 오도록</Text>
    </View>
  );
}

function InjectionOverlay() {
  return (
    <View style={[StyleSheet.absoluteFill, ov.center]} pointerEvents="none">
      <View style={ov.injectionRect} />
      <Text style={ov.injectionLabel}>주사기와 동물이 모두 보이게</Text>
    </View>
  );
}

function SealRectOverlay() {
  return (
    <View style={[StyleSheet.absoluteFill, ov.center]} pointerEvents="none">
      <View style={ov.sealRect} />
      <Text style={ov.sealLabel}>포장재 전체를 안에 맞추세요</Text>
    </View>
  );
}

function GPSLocationOverlay({ gps, isDemo }: { gps: { lat: number; lon: number } | null; isDemo?: boolean }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={ov.gpsBadge}>
        <Ionicons name="location" size={14} color={Colors.lime500} />
        <Text style={ov.gpsText}>
          {isDemo ? DEMO_NO_LOCATION : gps ? `${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}` : 'GPS 측위 중…'}
        </Text>
      </View>
    </View>
  );
}

function SituationOverlay({
  step, beta, gps, isDemo,
}: { step: GuidedStep; beta: number | null; gps: { lat: number; lon: number } | null; isDemo?: boolean }) {
  switch (step.overlay) {
    case 'lime_grid': return <LimeGridOverlay />;
    case 'door_lock': return <DoorLockOverlay />;
    case 'boot_line': return <BootLineOverlay />;
    case 'ppe_silhouette': return <PPESilhouetteOverlay />;
    case 'angle_up':
    case 'angle_side':
    case 'angle_down':
      return <AngleGuideOverlay beta={beta} target={step.gyroTarget ?? 90} label={step.gyroLabel ?? ''} />;
    case 'document_scan': return <DocumentScanOverlay />;
    case 'vehicle_low': return <VehicleLowOverlay />;
    case 'ear_tag': return <EarTagOverlay />;
    case 'injection': return <InjectionOverlay />;
    case 'seal_rect': return <SealRectOverlay />;
    case 'gps_location': return <GPSLocationOverlay gps={gps} isDemo={isDemo} />;
    default: return null;
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

type CompletedStep = {
  stepId: string;
  label: string;
  uri: string;
  base64: string;
  feedback: string;
  ocrText?: string;
};

type Phase =
  | 'select'
  | 'camera'
  | 'verifying'
  | { name: 'result'; pass: boolean; feedback: string; ocrText?: string }
  | 'summary'
  | 'saving'
  | 'done';

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function GuidedCaptureScreen() {
  const router = useRouter();
  const { userId, isDemo } = useAuth();
  const { barnId } = useLocalSearchParams<{ barnId?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const beta = useDeviceTilt();

  const [phase, setPhase] = useState<Phase>('select');
  // 찍은 사진은 방역일지 자동 채우기에서 AI로 전송된다 → 처음 한 번 안내 확인
  const consent = useAiMediaConsent();
  const goBackSafe = () => router.canGoBack() ? router.back() : router.replace('/(tabs)' as any);
  const consentModal = (
    <AiMediaConsentModal visible={consent.ready && !consent.consented} onConfirm={consent.confirm} onCancel={goBackSafe} />
  );
  const [sitIdx, setSitIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const [completed, setCompleted] = useState<CompletedStep[]>([]);
  const [captureUri, setCaptureUri] = useState<string | null>(null);
  const [captureB64, setCaptureB64] = useState<string | null>(null);
  const [shooting, setShooting] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lon: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [permBlocked, setPermBlocked] = useState(false);   // 허용을 눌러도 권한이 없을 때 설정 안내
  const [selectedBarnId, setSelectedBarnId] = useState<string | null>(barnId ?? null);
  const [barns, setBarns] = useState<Barn[]>([]);
  const [barnPickerVisible, setBarnPickerVisible] = useState(false);
  const pulse = useRef(new Animated.Value(1)).current;

  const situation: GuidedSituation = GUIDED_SITUATIONS[sitIdx];
  const step: GuidedStep = situation.steps[stepIdx];
  const isLastStep = stepIdx === situation.steps.length - 1;

  useEffect(() => {
    if (userId) fetchBarns(userId).then(setBarns).catch(() => {});
  }, [userId]);

  useEffect(() => {
    if (phase !== 'camera') return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.05, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [phase]);

  useEffect(() => {
    if (phase !== 'camera') return;
    if (step.overlay !== 'gps_location') return;
    if (isDemo) return;   // 공개 데모 계정은 위치를 묻지도 저장하지도 않는다
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      p => setGps({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => {},
      { timeout: 8000, maximumAge: 60000 }
    );
  }, [phase, stepIdx]);

  const takePicture = async () => {
    if (shooting || !cameraRef.current) return;
    setShooting(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.85, base64: true });
      if (!photo?.uri) return;
      setCaptureUri(photo.uri);
      setCaptureB64(photo.base64 ?? '');
      setPhase({ name: 'result', pass: true, feedback: '' });
    } catch {
      /* ignore */
    } finally {
      setShooting(false);
    }
  };

  const handleAccept = () => {
    if (!captureUri || !captureB64) return;
    const newCompleted = [...completed, {
      stepId: step.id,
      label: step.label,
      uri: captureUri,
      base64: captureB64,
      feedback: (phase as any).feedback ?? '',
      ocrText: (phase as any).ocrText,
    }];
    setCompleted(newCompleted);

    if (isLastStep) {
      setPhase('summary');
    } else {
      setStepIdx(s => s + 1);
      setCaptureUri(null);
      setCaptureB64(null);
      setPhase('camera');
    }
  };

  const handleRetry = () => {
    setCaptureUri(null);
    setCaptureB64(null);
    setPhase('camera');
  };

  const getLocation = (): Promise<{ lat: number; lon: number } | null> =>
    new Promise(resolve => {
      if (isDemo) return resolve(null);   // 데모 계정: 위치 저장 안 함
      if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        p => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => resolve(null),
        { timeout: 5000, maximumAge: 60000 }
      );
    });

  const handleSave = async () => {
    if (!userId) return;
    setPhase('saving');
    setSaveError(null);
    const savedStepIds: string[] = [];
    try {
      const loc = await getLocation();
      for (const cs of completed) {
        const imageUrl = await uploadImage(cs.uri, userId, cs.base64);
        const stepDef = situation.steps.find(st => st.id === cs.stepId);
        // 체크리스트 항목 연결(form_data)을 기록과 한 번에 저장(#10)
        const record = await createRecord(userId, {
          barn_id: selectedBarnId,
          type: situation.recordType,
          title: `${situation.title} - ${cs.label}`,
          image_url: imageUrl,
          tx_hash: null,
          lat: loc?.lat ?? null,
          lon: loc?.lon ?? null,
        }, undefined, stepDef?.checklistItemId ? { checklist_item: stepDef.checklistItemId } : undefined);
        savedStepIds.push(cs.stepId);
        stampTxHash(record).catch(() => {});
      }
      setPhase('done');
    } catch (e: any) {
      // 중간에 실패하면 완료 화면 대신 요약 화면에 실패를 보여 준다. 이미 저장된 장은 목록에서 빼서
      // 다시 저장해도 중복되지 않게 한다
      if (savedStepIds.length > 0) {
        setCompleted(prev => prev.filter(c => !savedStepIds.includes(c.stepId)));
      }
      const head = savedStepIds.length > 0 ? `${savedStepIds.length}장은 저장됐고 나머지를 저장하지 못했어요. ` : '';
      setSaveError(head + (e?.message ?? '저장 중 오류가 발생했습니다.'));
      setPhase('summary');
    }
  };

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(tabs)' as any);

  // ── Render: Camera Permission ──
  if (phase === 'camera' && !permission?.granted) {
    return (
      <View style={s.root}>
        <SafeAreaView edges={['top']} style={s.topBar}>
          <TouchableOpacity onPress={goBack} style={s.backBtn}>
            <Ionicons name="arrow-back" size={28} color="#fff" />
          </TouchableOpacity>
          <Text style={s.topTitle}>가이드 촬영</Text>
          <View style={{ width: 48 }} />
        </SafeAreaView>
        <View style={s.permBox}>
          <Ionicons name="camera-outline" size={64} color="#fff" />
          <Text style={s.permText}>카메라 권한이 필요합니다</Text>
          <TouchableOpacity style={s.permBtn} onPress={async () => { const r = await requestPermission(); if (!r.granted) setPermBlocked(true); }}>
            <Text style={s.permBtnText}>권한 허용하기</Text>
          </TouchableOpacity>
          {/* 가이드 촬영은 단계마다 카메라로 찍는다. 카메라를 쓸 수 없으면 일반 촬영 화면의 "갤러리에서 사진 고르기"로(QA D) */}
          <TouchableOpacity style={s.permAltBtn} onPress={() => router.replace('/camera' as any)}>
            <Ionicons name="images" size={18} color="#fff" />
            <Text style={s.permAltText}>갤러리 사진 올리기 화면으로</Text>
          </TouchableOpacity>
          {permBlocked && (
            <Text style={s.permGuideText}>
              {Platform.OS === 'web'
                ? '카메라를 쓸 수 없어요.\n· 아이폰: 설정 → Safari(홈 화면 앱이면 설정 → 팜플) → 카메라 → 허용\n· 안드로이드: 주소창 왼쪽 자물쇠 → 카메라 → 허용'
                : '카메라를 쓸 수 없어요. 휴대폰 설정 → 애플리케이션 → 권한 → 카메라를 허용해 주세요.'}
            </Text>
          )}
        </View>
      </View>
    );
  }

  // ── Render: Situation Selector ──
  if (phase === 'select') {
    return (
      <SafeAreaView style={s.selectRoot} edges={['top', 'bottom']}>
        {consentModal}
        <View style={s.selectHeader}>
          <TouchableOpacity onPress={goBack} style={s.backBtnDark}>
            <Ionicons name="arrow-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.selectTitle}>방역 상황 선택</Text>
            <Text style={s.selectSub}>가축전염병예방법 단계별 촬영 가이드</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={s.selectList} showsVerticalScrollIndicator={false}>
          <DemoAccountNotice />
          {GUIDED_SITUATIONS.map((sit, i) => (
            <TouchableOpacity
              key={sit.id}
              style={[s.sitCard, { borderLeftColor: sit.color }]}
              activeOpacity={0.78}
              onPress={() => {
                setSitIdx(i);
                setStepIdx(0);
                setCompleted([]);
                setCaptureUri(null);
                setCaptureB64(null);
                if (!permission?.granted) requestPermission();
                setPhase('camera');
              }}
            >
              <View style={[s.sitIcon, { backgroundColor: sit.color + '22' }]}>
                <Ionicons name={sit.iconName as any} size={26} color={sit.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.sitTitle}>{sit.title}</Text>
                <Text style={s.sitSub}>{sit.subtitle}</Text>
                <View style={s.stepPills}>
                  {sit.steps.map(st => (
                    <View key={st.id} style={[s.stepPill, { backgroundColor: sit.color + '22' }]}>
                      <Text style={[s.stepPillText, { color: sit.color }]}>{st.label}</Text>
                    </View>
                  ))}
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color={Semantic.fgPlaceholder} />
            </TouchableOpacity>
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Render: Camera + Overlay ──
  if (phase === 'camera') {
    const totalSteps = situation.steps.length;
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />
        {consentModal}

        {/* Situation overlay */}
        <SituationOverlay step={step} beta={beta} gps={gps} isDemo={isDemo} />
        <DemoAccountNotice dark style={s.demoNotice} />

        {/* Top bar */}
        <SafeAreaView edges={['top']} style={s.topBar}>
          <TouchableOpacity onPress={() => setPhase('select')} style={s.backBtn}>
            <Ionicons name="arrow-back" size={28} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.topTitle}>{situation.title}</Text>
            <Text style={s.topSub}>{step.label} ({stepIdx + 1}/{totalSteps})</Text>
          </View>
          <View style={{ width: 48 }} />
        </SafeAreaView>

        {/* Step progress dots */}
        <View style={s.stepDots}>
          {situation.steps.map((_, i) => (
            <View key={i} style={[s.stepDot, i < stepIdx && s.stepDotDone, i === stepIdx && s.stepDotActive]} />
          ))}
        </View>

        {/* Instruction card */}
        <View style={s.instructionCard}>
          <Text style={s.instructionText}>{step.instruction}</Text>
          {step.tip && (
            <View style={s.tipRow}>
              <Ionicons name="bulb-outline" size={14} color={Colors.lime500} />
              <Text style={s.tipText}>{step.tip}</Text>
            </View>
          )}
        </View>

        {/* Shutter */}
        <SafeAreaView edges={['bottom']} style={s.shutterRow}>
          <View style={{ width: 64 }} />
          <Animated.View style={{ transform: [{ scale: pulse }] }}>
            <TouchableOpacity
              style={[s.shutter, shooting && s.shutterDisabled]}
              activeOpacity={0.8}
              onPress={takePicture}
              disabled={shooting}
            >
              <View style={s.shutterInner} />
            </TouchableOpacity>
          </Animated.View>
          <TouchableOpacity style={s.sideBtn} onPress={() => setPhase('select')}>
            <Ionicons name="grid-outline" size={26} color="#fff" />
            <Text style={s.sideBtnLabel}>상황 변경</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </View>
    );
  }

  // ── Render: Result ──
  if (typeof phase === 'object' && phase.name === 'result') {
    return (
      <SafeAreaView style={s.resultRoot} edges={['top', 'bottom']}>
        <View style={s.resultHeader}>
          <Text style={s.resultHeaderTitle}>{step.label} 촬영 완료</Text>
        </View>
        {captureUri && (
          <Image source={{ uri: captureUri }} style={s.resultImage} resizeMode="cover" />
        )}
        <View style={s.resultBody}>
          <View style={s.resultBtns}>
            <TouchableOpacity style={s.retryBtnSecondary} onPress={handleRetry}>
              <Ionicons name="camera-outline" size={18} color={Semantic.colorBrand} />
              <Text style={s.retryBtnSecondaryText}>재촬영</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.nextBtn} onPress={handleAccept}>
              <Ionicons name={isLastStep ? 'save-outline' : 'arrow-forward'} size={20} color="#fff" />
              <Text style={s.nextBtnText}>{isLastStep ? '저장 화면으로' : '다음 단계'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // ── Render: Summary ──
  if (phase === 'summary' || phase === 'saving') {
    const selectedBarn = barns.find(b => b.id === selectedBarnId);
    return (
      <>
        <SafeAreaView style={s.selectRoot} edges={['top', 'bottom']}>
          <View style={s.selectHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.selectTitle}>촬영 완료</Text>
              <Text style={s.selectSub}>
                {situation.title} · {completed.length}장 준비됨
              </Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={{ padding: Spacing.s5, gap: Spacing.s3 }}>
            {completed.map((c, i) => (
              <View key={c.stepId} style={s.summaryRow}>
                <Image source={{ uri: c.uri }} style={s.summaryThumb} />
                <View style={{ flex: 1 }}>
                  <Text style={s.summaryStepLabel}>{i + 1}단계 · {c.label}</Text>
                  <Text style={s.summaryFeedback}>{c.feedback}</Text>
                  {c.ocrText && <Text style={s.summaryOcr}>{c.ocrText}</Text>}
                </View>
                <Ionicons name="checkmark-circle" size={22} color={Semantic.colorBrand} />
              </View>
            ))}

            <TouchableOpacity style={s.barnPickRow} onPress={() => setBarnPickerVisible(true)} activeOpacity={0.75}>
              <Ionicons name="business-outline" size={18} color={selectedBarn ? Semantic.colorBrand : Semantic.fgMuted} />
              <Text style={[s.barnPickValue, !selectedBarn && s.barnPickPlaceholder]}>
                {selectedBarn ? selectedBarn.name : '축사 선택 (선택 사항)'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={Semantic.fgPlaceholder} />
            </TouchableOpacity>

            {saveError && (
              <View style={s.errorBox}>
                <Ionicons name="alert-circle" size={18} color={Semantic.statusDanger} />
                <Text style={s.errorText}>{saveError}</Text>
              </View>
            )}
          </ScrollView>
          <View style={s.summaryFooter}>
            <TouchableOpacity
              style={s.sitCard2}
              onPress={() => {
                setStepIdx(0);
                setCompleted([]);
                setCaptureUri(null);
                setCaptureB64(null);
                setPhase('select');
              }}
            >
              <Text style={s.sitCard2Text}>처음으로</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.saveBtn, phase === 'saving' && s.saveBtnDisabled]}
              onPress={handleSave}
              disabled={phase === 'saving'}
            >
              {phase === 'saving' ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="shield-checkmark" size={20} color="#fff" />
                  <Text style={s.saveBtnText}>방역 기록 저장</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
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
              <Text style={[s.barnOptionText, !selectedBarnId && s.barnOptionTextSelected]}>연결 없음</Text>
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

  // ── Render: Done ──
  if (phase === 'done') {
    return (
      <SafeAreaView style={s.selectRoot} edges={['top', 'bottom']}>
        <View style={s.doneBody}>
          <View style={s.doneCircle}>
            <Ionicons name="checkmark" size={72} color={Semantic.colorGov} />
          </View>
          <Text style={s.doneTitle}>방역 기록 저장 완료!</Text>
          <Text style={s.doneSub}>{completed.length}건의 방역 기록이 저장되었습니다</Text>

          <TouchableOpacity
            style={s.doneBtn}
            onPress={() => router.replace('/(tabs)/records' as any)}
          >
            <Ionicons name="list-outline" size={20} color="#fff" />
            <Text style={s.saveBtnText}>기록 목록 보기</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return null;
}

// ─── Overlay Styles ───────────────────────────────────────────────────────────

// 어두운 카메라 화면 위 테두리·표시는 로고 라임 하나(2026-11-30 개편, 예전 파랑)
const BLUE = Colors.lime500;
const LIME = Colors.lime500;

const ov = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  // Lime grid
  hLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(163,230,53,0.9)' },
  vLine: { position: 'absolute', top: '50%', bottom: 0, width: 1, backgroundColor: 'rgba(163,230,53,0.35)' },
  gridGuide: { position: 'absolute', left: 0, right: 0, top: '50%', bottom: 0 },
  limeLabel: {
    position: 'absolute', top: '52%', alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 4,
  },
  limeLabelText: { fontSize: 13, fontWeight: '700', color: '#fff' },   // 라임은 글씨에 쓰지 않는다(테두리·점만)
  // Door lock
  targetCircle: {
    width: 180, height: 180, borderRadius: 90,
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)',
  },
  crossH: { position: 'absolute', width: 40, height: 2, backgroundColor: 'rgba(255,255,255,0.9)' },
  crossV: { position: 'absolute', width: 2, height: 40, backgroundColor: 'rgba(255,255,255,0.9)' },
  targetLabel: {
    position: 'absolute', bottom: '30%',
    backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 5,
  },
  targetLabelText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  // Boot line
  hLineBoot: { position: 'absolute', left: 0, right: 0, height: 3, backgroundColor: 'rgba(96,165,250,0.9)' },
  bootLabelWrap: {
    position: 'absolute', top: '67%', alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 4,
  },
  bootLabelText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  // PPE silhouette
  silhouetteHead: {
    position: 'absolute', top: '10%',
    width: 70, height: 70, borderRadius: 35,
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.7)', borderStyle: 'dashed',
  },
  silhouetteBody: {
    position: 'absolute', top: '26%',
    width: 130, height: 220,
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.7)', borderRadius: 8, borderStyle: 'dashed',
  },
  silhouetteArm: {
    position: 'absolute', top: '30%',
    width: 40, height: 150, borderRadius: 8,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)', borderStyle: 'dashed',
  },
  silLabel: {
    position: 'absolute', bottom: '10%',
    fontSize: 13, fontWeight: '700', color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 4,
  },
  // Angle guide
  tiltBarWrap: {
    position: 'absolute', right: 16, top: 100, bottom: 100,
    width: 44, alignItems: 'center', justifyContent: 'space-between',
  },
  tiltTopLabel: { fontSize: 11, color: 'rgba(255,255,255,0.7)', fontWeight: '600' },
  tiltBotLabel: { fontSize: 11, color: 'rgba(255,255,255,0.7)', fontWeight: '600' },
  tiltTrack: {
    flex: 1, width: 8, backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 4, marginVertical: 4, position: 'relative',
  },
  tiltGreenZone: {
    position: 'absolute', left: 0, right: 0,
    backgroundColor: 'rgba(163,230,53,0.5)', borderRadius: 4,
  },
  tiltDot: {
    position: 'absolute', left: -4, width: 16, height: 16,
    borderRadius: 8, backgroundColor: '#fff', marginTop: -8,
  },
  angleBadge: {
    position: 'absolute', top: 80, alignSelf: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10,
  },
  angleBadgeGreen: { backgroundColor: 'rgba(22,163,74,0.9)' },
  angleBadgeTitle: { fontSize: 14, fontWeight: '700', color: '#fff' },
  angleBadgeSub: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 1 },
  // Document scan
  docRect: {
    width: 280, height: 180, borderWidth: 0,
  },
  docCorner: {
    position: 'absolute', width: 28, height: 28,
    borderColor: LIME, borderWidth: 0,
  },
  docLabel: {
    marginTop: 16, fontSize: 13, fontWeight: '700', color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  // Vehicle low
  vehicleWrap: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 180, alignItems: 'center' },
  tireArc: {
    position: 'absolute', bottom: 40,
    width: 120, height: 70, borderRadius: 60,
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.7)',
    borderTopWidth: 0, borderLeftWidth: 0, borderRightWidth: 0,
  },
  vehicleLabel: {
    position: 'absolute', bottom: 130,
    fontSize: 13, fontWeight: '700', color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  vehicleSub: {
    position: 'absolute', bottom: 100,
    fontSize: 12, color: 'rgba(255,255,255,0.7)',
  },
  // Ear tag
  earTagCircle: { width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: LIME },
  earTagLabel: {
    position: 'absolute', bottom: '30%',
    fontSize: 13, fontWeight: '700', color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  // Injection
  injectionRect: {
    width: 220, height: 140, borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.75)', borderRadius: 8,
  },
  injectionLabel: {
    marginTop: 12, fontSize: 13, fontWeight: '700', color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  // Seal rect
  sealRect: {
    width: 260, height: 200, borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.8)', borderRadius: 6,
  },
  sealLabel: {
    marginTop: 12, fontSize: 13, fontWeight: '700', color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  // GPS
  gpsBadge: {
    position: 'absolute', top: 80, alignSelf: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  gpsText: { fontSize: 13, fontWeight: '600', color: '#fff' },
});

// ─── Screen Styles ────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  topBar: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 8, paddingVertical: 6,
  },
  topTitle: { fontSize: 18, fontWeight: '700', color: '#fff', textAlign: 'center' },
  topSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginTop: 1 },
  backBtn: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  permText: { fontSize: 18, color: '#fff', textAlign: 'center' },
  permBtn: { backgroundColor: Semantic.colorBrand, borderRadius: Radius.sm, paddingHorizontal: 28, minHeight: 56, justifyContent: 'center' },
  permBtnText: { fontSize: 18, fontWeight: '700', color: '#fff' },
  permAltBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12,
  },
  permAltText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  permGuideText: { fontSize: 14, color: 'rgba(255,255,255,0.85)', lineHeight: 21, paddingHorizontal: 24, textAlign: 'center' },

  demoNotice: { position: 'absolute', top: 96, left: 16, right: 16 },
  stepDots: {
    flexDirection: 'row', justifyContent: 'center', gap: 8,
    position: 'absolute', top: 80, left: 0, right: 0,
  },
  stepDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.3)' },
  stepDotActive: { width: 20, backgroundColor: LIME },
  stepDotDone: { backgroundColor: LIME },

  instructionCard: {
    position: 'absolute', bottom: 100, left: 16, right: 16,
    backgroundColor: 'rgba(0,0,0,0.80)', borderRadius: 14,
    padding: 14, gap: 6,
  },
  instructionText: { fontSize: 14, fontWeight: '600', color: '#fff', lineHeight: 20 },
  tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  tipText: { fontSize: 12, color: 'rgba(255,255,255,0.75)', flex: 1, lineHeight: 17 },

  shutterRow: {
    backgroundColor: '#000',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 24, paddingTop: 16, paddingBottom: 12,
  },
  shutter: {
    width: 78, height: 78, borderRadius: 39,
    borderWidth: 6, borderColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  shutterDisabled: { opacity: 0.4 },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  sideBtn: { width: 64, alignItems: 'center', gap: 4 },
  sideBtnLabel: { fontSize: 12, color: '#fff' },

  // Select screen
  selectRoot: { flex: 1, backgroundColor: Semantic.bgCanvas },
  selectHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: Spacing.s5, paddingBottom: Spacing.s4,
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtnDark: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  selectTitle: { fontSize: Typography.h3Size, fontWeight: Typography.h3Weight, color: Semantic.fgDefault },
  selectSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  selectList: { padding: Spacing.s4, gap: Spacing.s3 },
  sitCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg,
    padding: Spacing.s4, borderLeftWidth: 4, borderLeftColor: Semantic.colorBrand,
    ...Shadow.sm,
  },
  sitIcon: { width: 52, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sitTitle: { fontSize: 16, fontWeight: '700', color: Semantic.fgDefault },
  sitSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 2 },
  stepPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  stepPill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  stepPillText: { fontSize: 11, fontWeight: '600' },

  // Verifying
  verifyOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  verifyCard: {
    backgroundColor: 'rgba(0,0,0,0.85)', borderRadius: 20,
    padding: 32, alignItems: 'center', gap: 14, minWidth: 220,
  },
  verifyTitle: { fontSize: 18, fontWeight: '700', color: '#fff' },
  verifySub: { fontSize: 13, color: 'rgba(255,255,255,0.7)', textAlign: 'center' },

  // Result
  resultRoot: { flex: 1, backgroundColor: Semantic.bgCanvas },
  resultHeader: {
    height: 56, alignItems: 'center', justifyContent: 'center',
    borderBottomWidth: 1, borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  resultHeaderTitle: { fontSize: 17, fontWeight: '700', color: Semantic.fgDefault },
  resultImage: { width: '100%', height: 220 },
  resultBody: { flex: 1, padding: Spacing.s4, gap: Spacing.s3 },
  resultBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    borderRadius: Radius.lg, padding: Spacing.s4,
  },
  resultBannerPass: { backgroundColor: Semantic.colorBrandSoft, borderWidth: 1.5, borderColor: Semantic.colorBrand },
  resultBannerFail: { backgroundColor: Semantic.statusDangerBg, borderWidth: 1.5, borderColor: Semantic.statusDanger },
  resultBannerTitle: { fontSize: 16, fontWeight: '700', marginBottom: 3 },
  passText: { color: Semantic.colorBrand },
  failText: { color: Semantic.statusDanger },
  resultFeedback: { fontSize: 14, color: Semantic.fgMuted, lineHeight: 20 },
  ocrBox: {
    backgroundColor: Semantic.bgSubtle, borderRadius: Radius.md,
    padding: Spacing.s3, gap: 4,
  },
  ocrLabel: { fontSize: 12, fontWeight: '700', color: Semantic.fgMuted },
  ocrText: { fontSize: 13, color: Semantic.fgDefault, lineHeight: 19 },
  resultBtns: { flexDirection: 'row', gap: 10, marginTop: Spacing.s2 },
  retryBtn: {
    flex: 1, height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.statusDanger,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  retryBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  retryBtnSecondary: {
    flex: 0.45, height: 56, borderRadius: Radius.sm,
    borderWidth: 2, borderColor: Semantic.colorBrand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  retryBtnSecondaryText: { fontSize: 15, fontWeight: '700', color: Semantic.colorBrand },
  nextBtn: {
    flex: 1, height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  nextBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },

  // Summary
  summaryRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg,
    padding: Spacing.s3, ...Shadow.sm,
  },
  summaryThumb: { width: 64, height: 64, borderRadius: Radius.md },
  summaryStepLabel: { fontSize: 14, fontWeight: '700', color: Semantic.fgDefault },
  summaryFeedback: { fontSize: 12, color: Semantic.fgMuted, marginTop: 2 },
  summaryOcr: { fontSize: 11, color: Semantic.fgSubtle, marginTop: 2 },
  summaryFooter: {
    flexDirection: 'row', gap: 10, padding: Spacing.s4,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  sitCard2: {
    flex: 0.45, height: 56, borderRadius: Radius.sm,
    borderWidth: 2, borderColor: Semantic.hairline,
    alignItems: 'center', justifyContent: 'center',
  },
  sitCard2Text: { fontSize: 15, fontWeight: '700', color: Semantic.fgMuted },
  saveBtn: {
    flex: 1, height: 56, borderRadius: Radius.sm, backgroundColor: Semantic.colorBrand,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  errorBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Semantic.statusDangerBg, borderRadius: Radius.sm, padding: Spacing.s3,
  },
  errorText: { flex: 1, fontSize: 13, color: Semantic.statusDanger },

  // Barn picker
  barnPickRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: Spacing.s4, marginTop: Spacing.s3,
    backgroundColor: Semantic.bgSurface, borderRadius: Radius.md,
    padding: Spacing.s3, borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  barnPickValue: { flex: 1, fontSize: Typography.bodySize, fontWeight: '600' as any, color: Semantic.fgDefault },
  barnPickPlaceholder: { color: Semantic.fgPlaceholder, fontWeight: '400' as any },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: {
    backgroundColor: Semantic.bgSurface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: Spacing.s5, paddingBottom: Spacing.s8, gap: Spacing.s2,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: Semantic.hairline, alignSelf: 'center', marginBottom: Spacing.s2 },
  modalTitle: { fontSize: Typography.h3Size, fontWeight: '700' as any, color: Semantic.fgDefault, marginBottom: Spacing.s2 },
  barnOption: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: Spacing.s3, borderRadius: Radius.md, borderWidth: 1.5, borderColor: Semantic.hairline,
  },
  barnOptionSelected: { borderColor: Semantic.colorBrand, backgroundColor: Semantic.colorBrandSoft },
  barnOptionText: { fontSize: Typography.bodySize, fontWeight: '600' as any, color: Semantic.fgMuted },
  barnOptionTextSelected: { color: Semantic.colorBrand },
  barnOptionSub: { fontSize: Typography.captionSize, color: Semantic.fgSubtle, marginTop: 1 },

  // Done
  doneBody: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: Spacing.s6, gap: Spacing.s4,
  },
  doneCircle: {
    width: 140, height: 140, borderRadius: 70,
    backgroundColor: Semantic.colorGovSoft, borderWidth: 4, borderColor: Semantic.colorGov,
    alignItems: 'center', justifyContent: 'center',
  },
  doneTitle: { fontSize: 28, fontWeight: '800', color: Semantic.colorGov, textAlign: 'center' },
  doneSub: { fontSize: 15, color: Semantic.fgMuted, textAlign: 'center' },
  doneBtn: {
    width: '100%', height: 64, borderRadius: Radius.sm,
    backgroundColor: Semantic.colorGov,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: Spacing.s2, marginTop: Spacing.s2,
  },
});
