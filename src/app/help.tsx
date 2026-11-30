import { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Semantic, Typography, Spacing } from '../lib/theme';
import { useScaledStyles } from '../lib/font-size';
import { ScreenHeader, AccordionItem, Button } from '../components/common/ui';

const FAQS = [
  {
    q: 'CCTV 연동은 어떻게 하나요?',
    a: '설정 없이 앱에서 CCTV 등록 버튼을 누르면 됩니다. 카메라 뒷면의 시리얼 번호(S/N)만 있으면 원격으로 팜플 팀이 도와드려요. 문의: ethajin1203@yonsei.ac.kr',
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
    a: '아래 이메일로 문의해 주세요. 빠르게 도와드리겠습니다.\n\nethajin1203@yonsei.ac.kr',
  },
  {
    q: '내 기록은 안전하게 보관되나요?',
    a: '모든 기록은 국내 서버(Supabase)에 암호화되어 저장됩니다. 본인 계정으로만 접근 가능하며, 제3자에게 공유되지 않습니다.',
  },
];

// 도움말(2026-11-30 개편, 11_faq·12_faq_expanded): 흰 화면에 질문 목록, 누르면 아래로 회색 답이 펼쳐진다
export default function HelpScreen() {
  const styles = useScaledStyles(baseStyles);
  const router = useRouter();
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader title="자주 묻는 질문" onBack={() => router.back()} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {FAQS.map((faq, i) => (
          <AccordionItem
            key={i}
            title={faq.q}
            open={openIdx === i}
            onToggle={() => setOpenIdx(openIdx === i ? null : i)}
          >
            <Text style={styles.answer}>{faq.a}</Text>
          </AccordionItem>
        ))}

        <View style={styles.contact}>
          <Text style={styles.contactLabel}>찾는 답이 없나요?</Text>
          <Button
            label="이메일로 문의하기"
            icon="mail-outline"
            variant="outline"
            onPress={() => Linking.openURL('mailto:ethajin1203@yonsei.ac.kr')}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Semantic.bgSurface },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.s5, paddingTop: Spacing.s2, paddingBottom: Spacing.s10 },
  answer: {
    fontSize: Typography.bodySize,
    lineHeight: 29,
    color: Semantic.fgSubtle,   // 12_faq_expanded 회색 답(대비 4.5 이상으로 진하게)
  },
  contact: { marginTop: Spacing.s8, gap: Spacing.s3 },
  contactLabel: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
});
