import { Stack, useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View, Text, StyleSheet, Dimensions } from 'react-native';
import { Semantic } from '../lib/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, useAuth } from '../lib/auth';
import { FontSizeProvider } from '../lib/font-size';

if (typeof document !== 'undefined') {
  // 한글 어절 단위 줄바꿈
  if (!document.getElementById('__ff_wb')) {
    const s = document.createElement('style');
    s.id = '__ff_wb';
    s.textContent = '* { word-break: keep-all; overflow-wrap: break-word; }';
    document.head.appendChild(s);
  }
  // 글꼴: Pretendard v1.3.9(SIL OFL 1.1, 무료)를 앱에 넣었다(public/fonts/pretendard, 라이선스 LICENSE.txt). 외부 CDN 없이 같은 주소에서 받는다.
  // 화면에 나온 글자 조각만 받는 동적 서브셋(woff2 92개, 모두 3MB 중 필요한 것만)이다(2026-11-30 UI 개편 2차).
  // RN Web은 글자(Text)에 css-text-* 클래스로 시스템 글꼴을 준다. 그 클래스에만 Pretendard를 덮어쓰므로,
  // 인라인으로 font-family를 주는 아이콘(ionicons)과 fontFamily를 따로 지정한 글자(r-fontFamily-*, 예: 확인 코드 고정폭)는 그대로다.
  if (!document.getElementById('__ff_font')) {
    const l = document.createElement('link');
    l.id = '__ff_font';
    l.rel = 'stylesheet';
    l.href = '/fonts/pretendard/pretendardvariable-dynamic-subset.css';
    document.head.appendChild(l);
    const f = document.createElement('style');
    f.id = '__ff_font_rule';
    f.textContent = 'html [class*="css-text-"]:not([class*="r-fontFamily-"]), html [class*="css-textinput-"]:not([class*="r-fontFamily-"]) '
      + '{ font-family: "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; }';
    document.head.appendChild(f);
  }
  // iOS Safari PWA 홈화면 추가 지원
  const setMeta = (name: string, content: string) => {
    if (!document.querySelector(`meta[name="${name}"]`)) {
      const m = document.createElement('meta');
      m.name = name; m.content = content;
      document.head.appendChild(m);
    }
  };
  setMeta('apple-mobile-web-app-capable', 'yes');
  setMeta('apple-mobile-web-app-status-bar-style', 'black-translucent');
  setMeta('apple-mobile-web-app-title', '팜플');
  // iOS 홈화면 아이콘
  if (!document.querySelector('link[rel="apple-touch-icon"]')) {
    const link = document.createElement('link');
    link.rel = 'apple-touch-icon';
    link.setAttribute('sizes', '180x180');
    link.href = '/apple-touch-icon.png';
    document.head.appendChild(link);
  }
  // manifest 교체 (Expo 자동생성 → public/manifest.json)
  const mf = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (mf) mf.href = '/manifest.json';
  else {
    const ml = document.createElement('link');
    ml.rel = 'manifest'; ml.href = '/manifest.json';
    document.head.appendChild(ml);
  }
}

function NavigationGuard() {
  const { isLoggedIn, isLoading, farmSetupDone } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  // 설정 → "앱 소개 다시 보기"는 /feature-intro?replay=1로 연다. 이때는 소개를 이미 본 사용자도 홈으로 돌려보내지 않는다
  const { replay } = useGlobalSearchParams<{ replay?: string }>();
  const replaying = replay === '1';

  useEffect(() => {
    if (isLoading || !segments.length) return;
    const seg = segments[0];
    AsyncStorage.multiGet(['onboarding_done', 'feature_intro_done']).then(([[, ob], [, fi]]) => {
      const onboardingDone   = !!ob;
      const featureIntroDone = !!fi;
      const inOnboarding    = seg === 'onboarding';
      const inLogin         = seg === 'login';
      const inFeatureIntro  = (seg as string) === 'feature-intro';
      const inFarmSetup     = seg === 'farm-setup';

      if (!onboardingDone && !inOnboarding) {
        router.replace('/onboarding');
      } else if (onboardingDone && !isLoggedIn && !inLogin) {
        router.replace('/login');
      } else if (onboardingDone && isLoggedIn && !featureIntroDone && !inFeatureIntro) {
        router.replace('/feature-intro' as any);
      } else if (onboardingDone && isLoggedIn && featureIntroDone && !farmSetupDone && !inFarmSetup) {
        router.replace('/farm-setup');
      } else if (onboardingDone && isLoggedIn && featureIntroDone && farmSetupDone && (inLogin || inFarmSetup || (inFeatureIntro && !replaying))) {
        router.replace('/(tabs)');
      }
    });
  }, [segments[0], isLoggedIn, isLoading, farmSetupDone, replaying]);

  return null;
}

const AppContent = () => (
  <FontSizeProvider>
    <AuthProvider>
      <NavigationGuard />
      <Stack screenOptions={{ headerShown: false }} />
    </AuthProvider>
  </FontSizeProvider>
);

export default function RootLayout() {
  if (Platform.OS !== 'web') return <AppContent />;

  // 모바일 브라우저(사파리·크롬)에서는 폰 프레임 없이 풀스크린으로 렌더
  const { width: winW, height: winH } = Dimensions.get('window');
  if (winW < 480) return <AppContent />;

  return (
    <View style={web.desktop}>
      {/* 상단 브랜드 */}
      <View style={web.brand}>
        <Text style={web.brandName}>팜플</Text>
        <Text style={web.brandSub}>AI 축산 방역 관리 플랫폼 · 시연 데모</Text>
      </View>

      {/* 폰 프레임 */}
      <View style={web.shell}>
        {/* Dynamic Island */}
        <View style={web.island} />
        {/* 앱 화면 */}
        <View style={web.screen}>
          <AppContent />
        </View>
        {/* 홈 인디케이터 */}
        <View style={web.homeBar} />
      </View>

      {/* 하단 힌트 */}
      <Text style={web.hint}>휴대폰 브라우저에서 홈 화면에 추가하면 앱처럼 쓸 수 있어요</Text>
    </View>
  );
}

const web = StyleSheet.create({
  desktop: {
    flex: 1,
    backgroundColor: Semantic.borderDefault,   // PC 화면 바깥(밝은 회색)
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  } as any,
  brand: {
    alignItems: 'center',
    gap: 6,
  },
  brandName: {
    fontSize: 28,
    fontWeight: '800',
    color: Semantic.colorBrand,
    letterSpacing: -0.5,
  },
  brandSub: {
    fontSize: 14,
    color: Semantic.fgSubtle,
    fontWeight: '500',
  },
  shell: {
    width: 390,
    height: Math.min(844, Dimensions.get('window').height - 120),
    backgroundColor: '#000',
    borderRadius: 52,
    borderWidth: 10,
    borderColor: '#1e293b',
    overflow: 'hidden',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 40 },
    shadowOpacity: 0.7,
    shadowRadius: 80,
    elevation: 30,
  } as any,
  island: {
    width: 120,
    height: 32,
    backgroundColor: '#000',
    borderRadius: 20,
    marginTop: 12,
    zIndex: 10,
  },
  screen: {
    flex: 1,
    alignSelf: 'stretch',
    overflow: 'hidden',
  } as any,
  homeBar: {
    width: 130,
    height: 5,
    backgroundColor: '#334155',
    borderRadius: 3,
    marginBottom: 10,
  },
  hint: {
    fontSize: 14,
    color: Semantic.fgSubtle,
  },
});
