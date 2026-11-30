import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Size, Radius } from '../../lib/theme';
import { useFontSize } from '../../lib/font-size';

type IoniconsName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IoniconsName, inactive: IoniconsName) {
  return ({ color, focused }: { color: string; focused: boolean }) => (
    <Ionicons name={focused ? active : inactive} size={28} color={color} />
  );
}

// 하단 탭바(2026-11-30 개편): 위 모서리 둥글게, 선 아이콘, 선택된 탭만 채운 아이콘(검정).
// 강조색 초록은 화면의 핵심 버튼에만 쓰고 탭바는 검정·회색으로 둔다.
// 둥근 모서리 뒤로 화면 바탕(연회색)이 보이도록 배경을 직접 그린다.
function TabBarBackground() {
  return (
    <View style={{ flex: 1, backgroundColor: Semantic.bgCanvas }}>
      <View
        style={{
          flex: 1,
          backgroundColor: Semantic.bgSurface,
          borderTopLeftRadius: Radius.lg,
          borderTopRightRadius: Radius.lg,
          borderWidth: 1,
          borderBottomWidth: 0,
          borderColor: Semantic.hairline,
        }}
      />
    </View>
  );
}

export default function TabLayout() {
  const { scale } = useFontSize();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Semantic.fgDefault,
        tabBarInactiveTintColor: Semantic.fgSubtle,
        tabBarBackground: () => <TabBarBackground />,
        tabBarStyle: {
          height: Size.hitTab,
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontSize: Math.round(14 * Math.min(scale, 1.2)),
          fontWeight: '700',
          marginBottom: 6,
        },
        tabBarIconStyle: {
          marginTop: 6,
        },
      }}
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
        options={{ title: '기록', tabBarIcon: tabIcon('document-text', 'document-text-outline') }}
      />
      <Tabs.Screen
        name="questions"
        options={{ title: 'AI 질문', tabBarIcon: tabIcon('chatbubble-ellipses', 'chatbubble-ellipses-outline') }}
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
