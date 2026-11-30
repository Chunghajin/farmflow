import { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

type NotifKey = 'notif_daily' | 'notif_news' | 'notif_checklist';

interface NotifSetting {
  key: NotifKey;
  title: string;
  desc: string;
  locked?: boolean;
}

const SETTINGS: NotifSetting[] = [
  {
    key: 'notif_daily',
    title: '일일 방역 알림',
    desc: '오늘 소독·차량 기록이 없을 때 알려드려요',
  },
  {
    key: 'notif_news',
    title: '방역 소식 알림',
    desc: '전국 가축전염병 발생 소식을 알려드려요',
  },
  {
    key: 'notif_checklist',
    title: '체크리스트 알림',
    desc: '미완료 방역 항목이 있을 때 알려드려요',
  },
];

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const [values, setValues] = useState<Record<NotifKey, boolean>>({
    notif_daily:     true,
    notif_news:      true,
    notif_checklist: true,
  });

  useEffect(() => {
    AsyncStorage.multiGet(SETTINGS.map(s => s.key)).then((pairs) => {
      const next = { ...values };
      for (const [key, val] of pairs) {
        if (val !== null) (next as any)[key] = val === 'true';
      }
      setValues(next);
    });
  }, []);

  const toggle = async (key: NotifKey) => {
    const next = { ...values, [key]: !values[key] };
    setValues(next);
    await AsyncStorage.setItem(key, String(next[key]));
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>알림 설정</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={styles.content}>
        <View style={[styles.card, Shadow.sm]}>
          {SETTINGS.map((s, i) => (
            <View
              key={s.key}
              style={[styles.row, i < SETTINGS.length - 1 && styles.rowBorder]}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{s.title}</Text>
                <Text style={styles.rowDesc}>{s.desc}</Text>
              </View>
              <Switch
                value={values[s.key]}
                onValueChange={() => toggle(s.key)}
                trackColor={{
                  false: Semantic.hairline,
                  true: Semantic.colorBrand,
                }}
                thumbColor={Semantic.bgSurface}
              />
            </View>
          ))}
        </View>

        <Text style={styles.notice}>
          긴급 알림(HPAI·구제역 발생 등)은 항상 수신됩니다
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgCanvas },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.s4,
    paddingVertical: Spacing.s3,
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
    backgroundColor: Semantic.bgSurface,
  },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: Typography.h3Size, fontWeight: '700', color: Semantic.fgDefault },

  content: { padding: Spacing.s5, gap: Spacing.s3 },

  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.s5,
    paddingVertical: Spacing.s4,
    gap: Spacing.s4,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Semantic.hairline,
  },
  rowText: { flex: 1 },
  rowTitle: {
    fontSize: Typography.bodySize,
    fontWeight: '600',
    color: Semantic.fgDefault,
  },
  rowDesc: {
    fontSize: Typography.captionSize,
    color: Semantic.fgSubtle,
    marginTop: 2,
    lineHeight: Typography.captionLine,
  },

  notice: {
    fontSize: Typography.captionSize,
    color: Semantic.fgPlaceholder,
    textAlign: 'center',
    paddingTop: Spacing.s2,
  },
});
