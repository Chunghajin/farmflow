import { useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius, Size } from '../lib/theme';

// 슬라이드 폭은 실제 슬라이드 영역 폭(onLayout)으로 정한다. 예전에는 웹에서 390px로 고정해서
// 360px 폰에서는 오른쪽이 잘리고, 412px 폰에서는 마지막 장이 22px 밀려 이전 장이 비쳤다(2026-11-30)
const { width: SCREEN_W } = Dimensions.get('window');

type Slide = {
  icon: 'camera' | 'chatbubble-ellipses' | 'notifications';
  iconBg: string;
  tag: string;
  title: string;
  desc: string;
  bg: string;
};

const SLIDES: Slide[] = [
  {
    icon: 'camera',
    iconBg: Semantic.colorBrand,
    tag: '기록',
    // 실제 기능에 맞춤(QA 4, 2026-11-30): CCTV 자동 인식은 제조사 연동이 아직이라, 사진 기록과 방역일지 자동 채우기가 중심이다
    title: '사진 한 장으로\n방역 기록 끝',
    desc: '소독·차량 출입 장면을 찍어 저장하면 기록이 남고, 방역일지 칸은 AI가 사진을 보고 채워 드려요. 남긴 기록은 체크리스트에 바로 반영돼요.',
    bg: Semantic.colorBrandSoft,
  },
  {
    icon: 'chatbubble-ellipses',
    iconBg: Semantic.colorBrand,
    tag: '질문',
    title: '모르는 법령?\n바로 물어보세요',
    desc: '보상금 감액 기준, 과태료, 소독 방법을 물어보면 방역 지침과 법령 문서를 찾아 쉬운 말로 답하고, 참고한 문서도 함께 보여 드려요.',
    bg: Semantic.colorBrandSoft,
  },
  {
    icon: 'notifications',
    iconBg: Semantic.statusCaution,
    tag: '알림',
    // 실제 푸시는 오늘 소독·차량 기록이 없을 때의 알림뿐이다(send-push). 발생 정보는 공지 화면에서 모아 보여 준다
    title: '빠뜨린 기록과\n방역 소식을 챙겨요',
    desc: '오늘 소독·차량 기록이 없으면 알림으로 알려 드리고, 검역본부·농식품부 방역 공지는 앱에서 모아 볼 수 있어요.',
    bg: Semantic.statusCautionBg,
  },
];

export default function FeatureIntroScreen() {
  const router = useRouter();
  // replay=1: 설정 → "앱 소개 다시 보기". 저장값을 바꾸지 않고, 끝나면(시작하기·건너뛰기) 설정으로 돌아간다.
  // 처음 가입한 사용자(파라미터 없음)는 예전처럼 feature_intro_done을 저장하고 농장 설정으로 간다
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const isReplay = replay === '1';
  const scrollRef = useRef<ScrollView>(null);
  const [current, setCurrent] = useState(0);
  const [slideW, setSlideW] = useState(SCREEN_W);

  const goNext = () => {
    if (current < SLIDES.length - 1) {
      const next = current + 1;
      scrollRef.current?.scrollTo({ x: slideW * next, animated: true });
      setCurrent(next);
    } else {
      finish();
    }
  };

  const finish = async () => {
    if (isReplay) {
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/settings' as any);   // 새로고침 등으로 기록이 없을 때
      return;
    }
    await AsyncStorage.setItem('feature_intro_done', '1');
    router.replace('/farm-setup');
  };

  const slide = SLIDES[current];

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>

      {/* 상단 점 + 건너뛰기 */}
      <View style={styles.topBar}>
        <View style={styles.dotRow}>
          {SLIDES.map((_, i) => (
            <View key={i} style={[styles.dot, i === current && styles.dotActive, i === current && { backgroundColor: slide.iconBg }]} />
          ))}
        </View>
        {current < SLIDES.length - 1 && (
          <TouchableOpacity onPress={finish} style={styles.skipBtn} activeOpacity={0.7}>
            <Text style={styles.skipText}>건너뛰기</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 슬라이드 */}
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={false}
        style={styles.scroll}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0 && Math.abs(w - slideW) > 0.5) {
            setSlideW(w);
            scrollRef.current?.scrollTo({ x: w * current, animated: false });   // 화면 폭이 바뀌어도 보던 장 유지
          }
        }}
      >
        {SLIDES.map((s, i) => (
          <View key={i} style={[styles.slide, { width: slideW }]}>
            <View style={[styles.illustBox, { backgroundColor: s.bg }]}>
              <View style={[styles.deco1, { backgroundColor: s.iconBg }]} />
              <View style={[styles.deco2, { backgroundColor: s.iconBg }]} />
              <View style={[styles.iconCircle, { backgroundColor: s.iconBg }]}>
                <Ionicons name={s.icon} size={48} color={Semantic.fgOnBrand} />
              </View>
            </View>
            <View style={styles.textBox}>
              <View style={[styles.tag, { backgroundColor: s.bg }]}>
                <Text style={[styles.tagText, { color: s.iconBg }]}>{s.tag}</Text>
              </View>
              <Text style={styles.title}>{s.title}</Text>
              <Text style={styles.desc}>{s.desc}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      {/* 하단 버튼 */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: slide.iconBg }]}
          onPress={goNext}
          activeOpacity={0.85}
        >
          <Text style={styles.btnText}>
            {current < SLIDES.length - 1 ? '다음' : '시작하기'}
          </Text>
          <Ionicons
            name={current < SLIDES.length - 1 ? 'arrow-forward' : 'checkmark'}
            size={20}
            color={Semantic.fgOnBrand}
          />
        </TouchableOpacity>
      </View>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.s5,
    paddingTop: Spacing.s3,
    paddingBottom: Spacing.s2,
  },
  dotRow: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Semantic.hairline },
  dotActive: { width: 24 },
  skipBtn: { paddingVertical: Spacing.s2, paddingHorizontal: Spacing.s3 },
  skipText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },

  scroll: { flex: 1 },
  slide: { flex: 1 },

  illustBox: {
    height: 280,
    marginHorizontal: Spacing.s5,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deco1: {
    position: 'absolute',
    width: 200, height: 200,
    borderRadius: 999,
    top: -40, right: -40,
    opacity: 0.12,
  },
  deco2: {
    position: 'absolute',
    width: 150, height: 150,
    borderRadius: 999,
    bottom: -30, left: -20,
    opacity: 0.12,
  },
  iconCircle: {
    width: 100, height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.9,
  },

  textBox: {
    paddingHorizontal: Spacing.s6,
    paddingTop: Spacing.s6,
    gap: Spacing.s3,
  },
  tag: {
    alignSelf: 'flex-start',
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  tagText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: Semantic.fgDefault,
    lineHeight: 38,
    letterSpacing: -0.8,
  },
  desc: {
    fontSize: Typography.bodySize,
    color: Semantic.fgSubtle,
    lineHeight: 26,
  },

  bottomBar: {
    paddingHorizontal: Spacing.s5,
    paddingBottom: Spacing.s6,
    paddingTop: Spacing.s4,
  },
  btn: {
    height: Size.hitCta,
    borderRadius: Radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
  },
  btnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand, letterSpacing: -0.3 },
});
