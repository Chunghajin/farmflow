export type RagCategory = {
  id: string;
  title: string;
  description: string;
  icon: string;
  accent: string;
  accentSoft: string;
  suggestions: string[];
};

export const RAG_CATEGORIES: RagCategory[] = [
  {
    id: 'legal',
    title: '법령·보상금 안내',
    description: '보상 기준·지원 제도·방역 의무를 법령으로 확인',
    icon: 'library',
    accent: '#2563eb',
    accentSoft: '#eff6ff',
    suggestions: [
      '닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?',
      '가축 질병은 얼마나 빨리 신고해야 하나요?',
      '보상금 신청할 때 필요한 서류가 뭐예요?',
      '백신 접종 비용은 누가 부담하나요?',
    ],
  },
  {
    id: 'epidemiology',
    title: '감염 전파 경로 확인',
    description: '주변 농장 발생 현황과 우리 농장 감염 위험 분석',
    icon: 'git-network',
    accent: '#7c3aed',
    accentSoft: '#f5f3ff',
    suggestions: [
      '최근 2주 내에 확진 농장과 연결된 차량이 우리 농장 근처에 왔나요?',
      '조류독감은 주로 어떻게 전파되나요?',
      '우리 농장 감염 위험이 어느 정도인지 알 수 있나요?',
      '아프리카돼지열병 잠복기는 얼마나 되나요?',
    ],
  },
  {
    id: 'consultant',
    title: '방역 도우미',
    description: '우리 농장 맞춤 방역 순서와 예상 보상금 안내',
    icon: 'person-circle',
    accent: '#059669',
    accentSoft: '#ecfdf5',
    suggestions: [
      '소독은 얼마나 자주 해야 하나요?',
      'AI 발생 지역이면 추가로 뭘 해야 하나요?',
      '구제역 예방 백신은 언제 맞혀야 하나요?',
      '방역 진입로에 꼭 있어야 할 것들이 뭔가요?',
    ],
  },
  {
    id: 'defense',
    title: '과태료 대응 안내',
    description: '행정처분 이의신청 방법과 과태료 감경 사유 확인',
    icon: 'shield-half',
    accent: '#dc2626',
    accentSoft: '#fef2f2',
    suggestions: [
      '과태료 통지서를 받았는데 어떻게 대응해야 하나요?',
      '소독 기록을 제때 못 냈을 때 이의신청이 되나요?',
      '이의신청 기한이 얼마나 되나요?',
      '소독 불이행 과태료가 얼마나 나오나요?',
    ],
  },
  {
    id: 'multimodal',
    title: 'CCTV·방역일지 찾기',
    description: 'CCTV·방역일지 작성 기준과 보관 의무 확인',
    icon: 'videocam',
    accent: '#0891b2',
    accentSoft: '#ecfeff',
    suggestions: [
      '방역일지에 꼭 적어야 하는 항목이 뭔가요?',
      'CCTV 영상은 얼마나 오래 보관해야 하나요?',
      '출입자 이름과 연락처를 꼭 기록해야 하나요?',
      '방역일지를 잘못 작성하거나 안 쓰면 어떻게 되나요?',
    ],
  },
];
