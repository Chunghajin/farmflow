import { useState, type ComponentProps } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ScrollView, useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius, Size } from '../lib/theme';
import { useFontSize, useScaledStyles } from '../lib/font-size';

type Slide = {
  icon: ComponentProps<typeof Ionicons>['name'];
  tag: string;
  title: string;
  desc: string;
};

const SLIDES: Slide[] = [
  {
    icon: 'shield-checkmark',
    tag: '축산 방역',
    title: '팜플을 소개해요',
    desc: '축산 농가의 매일 방역과 기록을 돕는 AI 도우미예요\n방역 누락을 줄여 질병 유입과 살처분 보상금 감액을 막도록 도와요',
  },
  {
    icon: 'checkbox',
    tag: '체크리스트',
    title: '오늘 할 일',
    desc: '기록을 남기면 체크리스트에 자동으로 표시돼요. CCTV 점검처럼 직접 확인하는 항목은 정상·이상을 골라 저장해요',
  },
  {
    icon: 'camera',
    tag: '직접 촬영',
    title: '기록 남기기',
    desc: '홈의 ‘직접 촬영’에서 소독·차량 출입 사진을 찍고 저장해요\n기록 상세의 \'법정 양식 · PDF\'에서 AI 분석에 동의하면 사진을 보고 칸을 채워 줘요',
  },
  {
    icon: 'chatbubble-ellipses',
    tag: 'AI 질문',
    title: 'AI에게 묻기',
    desc: '법령·과태료·보상금은 공식 자료를 찾아 답하고 출처를 보여 줘요\n근거를 찾지 못하면 ‘일반 안내’로 표시해요',
  },
  {
    icon: 'document-text',
    tag: '점검 대비',
    title: '보상금 계산·확인서',
    desc: '홈의 ‘보상금 계산’에서 감액 위험을 미리 계산해 봐요\n점검 때는 기록 상세 화면에서 ‘기록 확인서 보기’를 눌러 보여 줄 수 있어요',
  },
  {
    icon: 'play-circle',
    tag: '따라 하기',
    title: '이렇게 해 보세요',
    desc: '1. ‘AI 질문’에서 “오늘 뭐부터 해야 해?” 묻기\n2. 체크리스트 저장하기\n3. 홈에서 ‘보상금 계산’ 열기',
  },
];

export default function FeatureIntroScreen() {
  const styles = useScaledStyles(baseStyles);
  const { scale } = useFontSize();
  const { height, fontScale } = useWindowDimensions();
  const router = useRouter();
  // replay=1: 설정 → "앱 소개 다시 보기". 저장값을 바꾸지 않고, 끝나면(시작하기·건너뛰기) 설정으로 돌아간다.
  // 처음 가입한 사용자(파라미터 없음)는 예전처럼 feature_intro_done을 저장하고 농장 설정으로 간다
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const isReplay = replay === '1';
  const [current, setCurrent] = useState(0);
  const useLargeText = scale > 1 || fontScale > 1;
  const illustrationHeight = useLargeText ? 128 : Math.min(280, Math.round(height * 0.32));

  const goNext = () => {
    if (current < SLIDES.length - 1) {
      setCurrent(current + 1);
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
        <View style={styles.dotRow} accessible accessibilityLabel={`${SLIDES.length}장 중 ${current + 1}장`}>
          {SLIDES.map((_, i) => (
            <View key={i} style={[styles.dot, i === current && styles.dotActive]} />
          ))}
        </View>
        {current < SLIDES.length - 1 && (
          <TouchableOpacity onPress={finish} style={styles.skipBtn} activeOpacity={0.7} accessibilityRole="button">
            <Text style={styles.skipText}>건너뛰기</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 슬라이드 */}
      <ScrollView key={current} style={styles.scroll}>
        <View style={[styles.illustBox, { height: illustrationHeight }]}>
          <View style={styles.deco1} />
          <View style={styles.deco2} />
          <View style={styles.iconCircle}>
            <Ionicons name={slide.icon} size={48} color={Semantic.fgOnBrand} />
          </View>
        </View>
        <View style={[styles.textBox, useLargeText && styles.textBoxCompact]}>
          <View style={styles.tag}>
            <Text style={styles.tagText}>{slide.tag}</Text>
          </View>
          <Text style={styles.title} accessibilityRole="header">{slide.title}</Text>
          <Text style={styles.desc}>{slide.desc}</Text>
        </View>
      </ScrollView>

      {/* 하단 버튼 */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={styles.btn}
          onPress={goNext}
          activeOpacity={0.85}
          accessibilityRole="button"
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

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: Size.btn + Spacing.s3 + Spacing.s2,
    paddingHorizontal: Spacing.s5,
    paddingTop: Spacing.s3,
    paddingBottom: Spacing.s2,
  },
  dotRow: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Semantic.borderDefault },
  dotActive: { width: 24, backgroundColor: Semantic.colorBrand },
  skipBtn: { minHeight: Size.btn, justifyContent: 'center', paddingVertical: Spacing.s2, paddingHorizontal: Spacing.s3 },
  skipText: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },

  scroll: { flex: 1 },

  illustBox: {
    marginHorizontal: Spacing.s5,
    backgroundColor: Semantic.colorBrandSoft,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deco1: {
    position: 'absolute',
    backgroundColor: Semantic.colorBrand,
    width: 200, height: 200,
    borderRadius: 999,
    top: -40, right: -40,
    opacity: 0.12,
  },
  deco2: {
    position: 'absolute',
    backgroundColor: Semantic.colorBrand,
    width: 150, height: 150,
    borderRadius: 999,
    bottom: -30, left: -20,
    opacity: 0.12,
  },
  iconCircle: {
    width: 100, height: 100,
    borderRadius: 50,
    backgroundColor: Semantic.colorBrand,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.9,
  },

  textBox: {
    paddingHorizontal: Spacing.s6,
    paddingTop: Spacing.s6,
    paddingBottom: Spacing.s2,
    gap: Spacing.s3,
  },
  textBoxCompact: { paddingTop: Spacing.s3 },
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: Semantic.colorBrandSoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  tagText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: Semantic.colorBrand },
  title: {
    fontSize: Typography.h1Size,
    fontWeight: Typography.h1Weight,
    color: Semantic.fgDefault,
    lineHeight: Typography.h1Line,
    letterSpacing: -0.8,
  },
  desc: {
    fontSize: Typography.bodySize,
    color: Semantic.fgSubtle,
    lineHeight: Typography.bodyLine,
  },

  bottomBar: {
    paddingHorizontal: Spacing.s5,
    paddingBottom: Spacing.s6,
    paddingTop: Spacing.s4,
  },
  btn: {
    minHeight: Size.hitCta,
    backgroundColor: Semantic.colorBrand,
    borderRadius: Radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
  },
  btnText: { fontSize: Typography.bodyLgSize, fontWeight: '700', color: Semantic.fgOnBrand, letterSpacing: -0.3 },
});
