import { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Semantic, Typography, Spacing, Radius, Shadow } from '../lib/theme';

const FAQS = [
  {
    q: 'CCTV 연동은 어떻게 하나요?',
    a: '설정 없이 앱에서 CCTV 등록 버튼을 누르면 됩니다. 카메라 뒷면의 시리얼 번호(S/N)만 있으면 원격으로 팜플 팀이 도와드려요. 문의: ook1119@yonsei.ac.kr',
  },
  {
    q: 'AI가 방역 장면을 못 잡으면 어떻게 하나요?',
    a: '홈 화면 > 직접 촬영 버튼으로 스마트폰 카메라로 직접 찍어서 기록할 수 있어요. 소독, 차량, 접종 장면을 찍으면 AI가 자동으로 분류해 드립니다.',
  },
  {
    q: '기록이 법적 효력이 있나요?',
    a: '팜플에 저장된 기록은 날짜·시간·장면이 모두 기록되므로 역학조사관 방문 시 근거 자료로 활용할 수 있습니다. 단, 공식 법정 서류 제출은 관할 기관에 별도 신고가 필요합니다.',
  },
  {
    q: '보상금 계산은 어떻게 하나요?',
    a: '홈 화면 > 보상금 계산에서 해당하는 위반 행위(소독 미실시 등)를 고르면 가축전염병 예방법 시행령 별표 2 기준으로 예상 보상 비율과 금액을 볼 수 있어요. 참고용 추정이며, 방역 기록이 없으면 실제 평가에서 미실시로 판단될 수 있어요.',
  },
  {
    q: '앱 사용 중 문제가 생겼어요',
    a: '아래 이메일로 문의해 주세요. 빠르게 도와드리겠습니다.\n\nook1119@yonsei.ac.kr',
  },
  {
    q: '내 기록은 안전하게 보관되나요?',
    a: '모든 기록은 국내 서버(Supabase)에 암호화되어 저장됩니다. 본인 계정으로만 접근 가능하며, 제3자에게 공유되지 않습니다.',
  },
];

export default function HelpScreen() {
  const router = useRouter();
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>도움말</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {FAQS.map((faq, i) => {
          const open = openIdx === i;
          return (
            <TouchableOpacity
              key={i}
              style={[styles.item, Shadow.sm]}
              onPress={() => setOpenIdx(open ? null : i)}
              activeOpacity={0.8}
            >
              <View style={styles.itemHeader}>
                <Text style={styles.question}>{faq.q}</Text>
                <Ionicons
                  name={open ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={Semantic.fgSubtle}
                />
              </View>
              {open && (
                <Text style={styles.answer}>{faq.a}</Text>
              )}
            </TouchableOpacity>
          );
        })}

        <TouchableOpacity
          style={styles.contactBtn}
          onPress={() => Linking.openURL('mailto:ook1119@yonsei.ac.kr')}
          activeOpacity={0.8}
        >
          <Ionicons name="mail-outline" size={20} color={Semantic.colorBrand} />
          <Text style={styles.contactText}>이메일로 문의하기</Text>
        </TouchableOpacity>
      </ScrollView>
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

  scroll: { flex: 1 },
  content: { padding: Spacing.s5, gap: Spacing.s3, paddingBottom: Spacing.s10 },

  item: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    padding: Spacing.s4,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.s3,
  },
  question: {
    flex: 1,
    fontSize: Typography.bodySize,
    fontWeight: '600',
    color: Semantic.fgDefault,
    lineHeight: Typography.bodyLine,
  },
  answer: {
    fontSize: Typography.captionSize,
    color: Semantic.fgMuted,
    lineHeight: Typography.captionLine + 2,
    marginTop: Spacing.s3,
    paddingTop: Spacing.s3,
    borderTopWidth: 1,
    borderTopColor: Semantic.hairline,
  },

  contactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
    paddingVertical: Spacing.s4,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Semantic.colorBrand,
    backgroundColor: Semantic.bgSurface,
    marginTop: Spacing.s2,
  },
  contactText: {
    fontSize: Typography.bodySize,
    fontWeight: '600',
    color: Semantic.colorBrand,
  },
});
