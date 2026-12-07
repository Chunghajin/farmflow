// 화면 안내(스포트라이트 튜토리얼, 2026-12-06)
// 화면 전체를 어둡게 덮고 설명할 기능만 밝게 뚫어서 보여 준다. 말풍선에 한두 문장, "다음"·"건너뛰기".
// - 대상 요소는 <SpotlightTarget id="…">로 감싸 등록한다(모듈 안의 표에 View를 보관).
// - 첫 방문 때 한 번만(기기 기준 AsyncStorage 'spotlight_tour_done'). 공개 데모 계정을 여러 사람이 쓰므로 계정 기준이 아니다.
// - 대상을 못 찾으면 그 단계는 건너뛴다. 화면 밖이면 스크롤해서 보이게 한 뒤 강조한다(웹 scrollIntoView).
//   크기가 0이거나, 숨은 화면 안이거나(웹), 스크롤한 뒤에도 화면 밖이면 그 단계도 건너뛴다.
// - 띄우는 쪽(홈)은 화면이 보이고 있을 때만 visible을 켠다. 닫히면 진행 중이던 위치 찾기는 버린다('봤음' 저장 안 함).
// - 창 크기가 바뀌면 위치를 다시 잰다. 어두운 영역을 눌러도 뒤쪽 버튼은 눌리지 않는다(전체를 덮는 Modal).
// - 키보드: Enter 다음, Esc 건너뛰기(웹). 새 라이브러리 없이 RN 기본 컴포넌트만 쓴다.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, ScrollView, Text, TouchableOpacity, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius } from './theme';
import { useFontSize } from './font-size';

export const SPOTLIGHT_DONE_KEY = 'spotlight_tour_done';

const registry = new Map<string, View>();

export function SpotlightTarget({ id, children, style }: { id: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<View>(null);
  useEffect(() => {
    const node = ref.current;
    if (node) registry.set(id, node);
    return () => { if (registry.get(id) === node) registry.delete(id); };
  }, [id]);
  return <View ref={ref} collapsable={false} style={style}>{children}</View>;
}

type Rect = { x: number; y: number; w: number; h: number };

// 웹: 숨은 화면(display:none·visibility:hidden 조상) 안의 요소는 대상이 아니다
function hiddenOnWeb(node: View): boolean {
  if (Platform.OS !== 'web') return false;
  const el = node as unknown as { checkVisibility?: (o: object) => boolean; isConnected?: boolean };
  if (el.isConnected === false) return true;
  try { return el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false; } catch { return false; }
}

// 대상이 창 안에 다 들어와 있는지(1px 오차 허용). 크기 0은 measure에서 이미 null
function onScreen(r: Rect, W: number, H: number): boolean {
  return r.x >= -1 && r.y >= -1 && r.x + r.w <= W + 1 && r.y + r.h <= H + 1;
}

function measure(id: string): Promise<Rect | null> {
  const node = registry.get(id);
  if (!node || hiddenOnWeb(node)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 600);
    try {
      node.measureInWindow((x, y, w, h) => {
        clearTimeout(timer);
        resolve(w > 0 && h > 0 ? { x, y, w, h } : null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

function scrollIntoView(id: string) {
  if (Platform.OS !== 'web') return;
  const node = registry.get(id) as unknown as { scrollIntoView?: (o: object) => void } | undefined;
  try { node?.scrollIntoView?.({ block: 'center', inline: 'nearest' }); } catch { /* 스크롤 실패는 무시 */ }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function isSpotlightDone(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(SPOTLIGHT_DONE_KEY)) === '1'; } catch { return true; }   // 읽기 실패면 띄우지 않는다
}
async function markSpotlightDone() {
  try { await AsyncStorage.setItem(SPOTLIGHT_DONE_KEY, '1'); } catch { /* 저장 실패해도 앱은 계속 */ }
}

export type TourStep = { target: string; text: string };

const PAD = 8;          // 강조 구멍 여백
const EDGE = 16;        // 화면 가장자리 여백
const DIM = 'rgba(0, 0, 0, 0.72)';

export function SpotlightTour({ visible, steps, onFinish }: { visible: boolean; steps: TourStep[]; onFinish: () => void }) {
  const { width: W, height: H } = useWindowDimensions();
  const { scale } = useFontSize();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  // 안내를 열 때마다 1씩 올린다. 닫힌 뒤(visible=false)에 끝난 locate는 결과를 버린다
  const session = useRef(0);
  const busy = useRef(0);   // 위치를 찾는 중인 session 번호(0 = 없음). "다음" 연타 막기
  const primaryRef = useRef<View>(null);

  const finish = useCallback(() => {
    markSpotlightDone();
    setRect(null);
    setIndex(0);
    onFinish();
  }, [onFinish]);

  // index부터 찾을 수 있는 대상이 나올 때까지 찾는다. 크기 0·숨은 화면·스크롤해도 화면 밖이면 그 단계는 건너뛴다.
  // 하나도 없으면 끝낸다
  const locate = useCallback(async (from: number) => {
    const s = session.current;
    if (busy.current === s) return;
    busy.current = s;
    try {
      for (let i = from; i < steps.length; i++) {
        let r = await measure(steps[i].target);
        if (session.current !== s) return;
        if (r && !onScreen(r, W, H)) {
          scrollIntoView(steps[i].target);
          await wait(350);
          if (session.current !== s) return;
          r = await measure(steps[i].target);
          if (session.current !== s) return;
          if (r && !onScreen(r, W, H)) r = null;
        }
        if (r) { setIndex(i); setRect(r); return; }
      }
      finish();
    } finally {
      if (busy.current === s) busy.current = 0;
    }
  }, [steps, W, H, finish]);

  // 열 때마다 1단계부터. 닫히면(완료가 아니라 화면을 떠나 닫힌 경우 포함) 지난 위치를 지워
  // 다시 열 때 예전 구멍이 잠깐 보이지 않게 한다
  useEffect(() => {
    session.current += 1;
    setRect(null);
    setIndex(0);
    if (visible) locate(0);
  }, [visible]);   // eslint-disable-line react-hooks/exhaustive-deps

  // 창 크기·회전이 바뀌면 지금 단계 위치를 다시 잰다
  useEffect(() => {
    if (!visible || !rect) return;
    measure(steps[index].target).then((r) => { if (r) setRect(r); });
  }, [W, H]);   // eslint-disable-line react-hooks/exhaustive-deps

  const isLast = index >= steps.length - 1;
  const next = useCallback(() => { if (isLast) finish(); else locate(index + 1); }, [isLast, finish, locate, index]);

  // 웹 키보드: Enter 다음, Esc 건너뛰기
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      else if (e.key === 'Enter') { e.preventDefault(); next(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, next, finish]);

  // 단계가 바뀌면 "다음" 버튼에 초점(스크린리더·키보드)
  useEffect(() => {
    if (!rect || Platform.OS !== 'web') return;
    const n = primaryRef.current as unknown as { focus?: () => void } | null;
    setTimeout(() => n?.focus?.(), 50);
  }, [rect, index]);

  if (!visible || !rect) return null;

  // 탭 아이콘처럼 작은 대상은 여백을 넓혀 눈에 잘 띄게 한다
  const pad = Math.min(rect.w, rect.h) < 48 ? 14 : PAD;
  const hole = {
    x: Math.max(0, rect.x - pad),
    y: Math.max(0, rect.y - pad),
    w: Math.min(W, rect.w + pad * 2),
    h: Math.min(H, rect.h + pad * 2),
  };
  const bubbleW = Math.min(380, W - EDGE * 2);
  const cx = hole.x + hole.w / 2;
  const left = Math.min(Math.max(EDGE, cx - bubbleW / 2), W - EDGE - bubbleW);
  const below = hole.y + hole.h / 2 < H / 2;
  const spaceBelow = H - (hole.y + hole.h) - EDGE * 2;
  const spaceAbove = hole.y - EDGE * 2;
  const space = below ? spaceBelow : spaceAbove;
  // 대상이 너무 커서 위아래 공간이 모자라면 화면 아래에 겹쳐 띄운다
  const bubblePos: ViewStyle = space >= 180
    ? (below ? { top: hole.y + hole.h + EDGE, maxHeight: spaceBelow } : { bottom: H - hole.y + EDGE, maxHeight: spaceAbove })
    : { bottom: EDGE, maxHeight: H * 0.5 };

  const step = steps[index];
  const total = steps.length;
  const bodySize = Math.round(Typography.bodySize * scale);
  const capSize = Math.round(Typography.captionSize * scale);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={finish} statusBarTranslucent>
      <View style={{ flex: 1 }} accessibilityViewIsModal>
        {/* 어두운 영역 4조각(구멍 둘레). 눌러도 아무 일도 없다 */}
        <View style={{ position: 'absolute', left: 0, top: 0, width: W, height: hole.y, backgroundColor: DIM }} />
        <View style={{ position: 'absolute', left: 0, top: hole.y + hole.h, width: W, height: Math.max(0, H - hole.y - hole.h), backgroundColor: DIM }} />
        <View style={{ position: 'absolute', left: 0, top: hole.y, width: hole.x, height: hole.h, backgroundColor: DIM }} />
        <View style={{ position: 'absolute', left: hole.x + hole.w, top: hole.y, width: Math.max(0, W - hole.x - hole.w), height: hole.h, backgroundColor: DIM }} />
        {/* 구멍 테두리. 구멍 안도 눌리지 않게 덮는다 */}
        <View
          style={{
            position: 'absolute', left: hole.x, top: hole.y, width: hole.w, height: hole.h,
            borderRadius: Radius.md, borderWidth: 3, borderColor: Semantic.bgSurface,
          }}
        />

        {/* 말풍선 */}
        <View
          style={[{
            position: 'absolute', left, width: bubbleW,
            backgroundColor: Semantic.bgSurface, borderRadius: Radius.lg,
            paddingTop: Spacing.s5, paddingHorizontal: Spacing.s5, paddingBottom: Spacing.s4,
          }, bubblePos]}
          accessibilityRole="alert"
          accessibilityLabel={`화면 안내 ${index + 1} / ${total}. ${step.text}`}
        >
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: Spacing.s3 }}>
            <Text style={{ fontSize: capSize, lineHeight: Math.round(capSize * 1.5), fontWeight: '700', color: Semantic.colorBrandStrong }}>
              {index + 1} / {total}
            </Text>
            <Text style={{ fontSize: bodySize, lineHeight: Math.round(bodySize * 1.5), fontWeight: '600', color: Semantic.fgDefault }}>
              {step.text}
            </Text>
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: Spacing.s3, marginTop: Spacing.s4 }}>
            <TouchableOpacity
              onPress={finish}
              accessibilityRole="button"
              accessibilityLabel="화면 안내 건너뛰기"
              style={{
                flex: 1, minHeight: 56, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center',
                borderWidth: 1.5, borderColor: Semantic.hairline, backgroundColor: Semantic.bgSurface,
              }}
            >
              <Text style={{ fontSize: bodySize, fontWeight: '700', color: Semantic.fgMuted }}>건너뛰기</Text>
            </TouchableOpacity>
            <TouchableOpacity
              ref={primaryRef as any}
              onPress={next}
              accessibilityRole="button"
              accessibilityLabel={isLast ? '시작하기' : '다음 안내 보기'}
              style={{
                flex: 1.4, minHeight: 56, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center',
                backgroundColor: Semantic.colorBrand,
              }}
            >
              <Text style={{ fontSize: bodySize, fontWeight: '800', color: Semantic.fgOnBrand }}>{isLast ? '시작하기' : '다음'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
