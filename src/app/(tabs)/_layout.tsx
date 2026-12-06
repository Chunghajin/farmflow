import { Tabs } from 'expo-router';
import { View, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Size, Radius } from '../../lib/theme';
import { useFontSize } from '../../lib/font-size';
import { SpotlightTarget } from '../../lib/spotlight';

type IoniconsName = keyof typeof Ionicons.glyphMap;

// spotlightId: 홈 화면 안내(스포트라이트)가 이 탭 아이콘을 강조할 때 쓰는 이름
function tabIcon(active: IoniconsName, inactive: IoniconsName, spotlightId?: string) {
  return ({ color, focused }: { color: string; focused: boolean }) => {
    const icon = <Ionicons name={focused ? active : inactive} size={30} color={focused ? color : Semantic.fgTabIdle} />;
    return spotlightId ? <SpotlightTarget id={spotlightId}>{icon}</SpotlightTarget> : icon;
  };
}

// 하단 탭바(2026-11-30 개편 2차, 01_home과 같게): 흰색, 위 모서리 둥글게, 회색 선 아이콘, 선택된 탭만 검정으로 채운 아이콘.
// 둥근 모서리 뒤로 화면 바탕(연회색)이 보이도록 배경을 직접 그린다.
// corner: 둥근 모서리 바깥에 보일 색(그 화면의 바탕색). 설정(05_mypage)은 흰 화면이다
function TabBarBackground({ corner }: { corner: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: corner }}>
      <View
        style={{
          flex: 1,
          backgroundColor: Semantic.bgSurface,
          borderTopLeftRadius: Radius.lg,
          borderTopRightRadius: Radius.lg,
        }}
      />
    </View>
  );
}

const WHITE_SCREENS = ['settings'];

export default function TabLayout() {
  const { scale } = useFontSize();
  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: Semantic.fgTabActive,
        tabBarInactiveTintColor: Semantic.fgSubtle,   // 글씨는 대비 4.5 이상(아이콘 색은 tabIcon에서 따로)
        tabBarBackground: () => <TabBarBackground corner={WHITE_SCREENS.includes(route.name) ? Semantic.bgSurface : Semantic.bgCanvas} />,
        tabBarStyle: {
          height: Size.hitTab,
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontSize: Math.round(14 * Math.min(scale, 1.2)),
          fontWeight: '500',
          // react-navigation이 글꼴을 따로 지정해서 _layout의 Pretendard 규칙이 닿지 않는다 → 웹에서는 직접 지정
          ...(Platform.OS === 'web' ? { fontFamily: '"Pretendard Variable", Pretendard, -apple-system, system-ui, sans-serif' } : null),
          marginBottom: 6,
        },
        tabBarIconStyle: {
          marginTop: 6,
        },
      })}
    >
      <Tabs.Screen
        name="index"
        options={{ title: '오늘', tabBarIcon: tabIcon('home', 'home-outline') }}
      />
      <Tabs.Screen
        name="barns"
        options={{ title: '축사', tabBarIcon: tabIcon('business', 'business-outline') }}
      />
      <Tabs.Screen
        name="records"
        options={{ title: '기록', tabBarIcon: tabIcon('document-text', 'document-text-outline', 'tab-records') }}
      />
      <Tabs.Screen
        name="questions"
        options={{ title: 'AI 질문', tabBarIcon: tabIcon('chatbubble-ellipses', 'chatbubble-ellipses-outline', 'tab-questions') }}
      />
      <Tabs.Screen
        name="cctv"
        options={{
          title: 'CCTV',
          tabBarButton: () => null,
          tabBarItemStyle: { display: 'none' },
          tabBarIcon: tabIcon('videocam', 'videocam-outline'),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: '설정', tabBarIcon: tabIcon('settings', 'settings-outline') }}
      />
    </Tabs>
  );
}
