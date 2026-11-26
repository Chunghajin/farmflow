import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Size } from '../../lib/theme';

type IoniconsName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IoniconsName, inactive: IoniconsName) {
  return ({ color, focused }: { color: string; focused: boolean }) => (
    <Ionicons name={focused ? active : inactive} size={28} color={color} />
  );
}

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Semantic.colorBrand,
        tabBarInactiveTintColor: Semantic.fgSubtle,
        tabBarStyle: {
          height: Size.hitTab,
          backgroundColor: Semantic.bgSurface,
          borderTopColor: Semantic.hairline,
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {
          fontSize: 13,
          fontWeight: '600',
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
