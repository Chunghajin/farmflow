// FarmFlow 디자인 토큰

// 2026-11-30 UI 개편: 연회색 바탕 + 흰 카드, 강조색은 팜플 초록 하나(경고·감액 주황, 위험 빨강), 나머지는 검정·회색.
// 크림·베이지 계열은 없앴다. 토큰 이름은 그대로 두고 값만 바꿨다(예전 이름 stone·cream·blue·lime도 회색·초록 값을 가리킨다).
// 글씨 색은 흰 바탕·연회색 바탕·연한 상태 바탕 위에서 모두 명도 대비 4.5:1 이상(보조 글씨 fgSubtle 6.2 이상, fgPlaceholder 5.1 이상).

export const Colors = {
  // 팜플 초록
  green50:  '#E9F5EC',
  green100: '#D3EBDA',
  green200: '#A9D7B6',
  green400: '#2A8A4A',
  green600: '#1A7337',  // 브랜드 기본 (흰 바탕 5.9:1, 흰 글씨 5.9:1)
  green700: '#15602D',
  green800: '#0F4721',

  // 예전 라임 → 초록 (lime500은 카메라 화면처럼 어두운 바탕 위에서 쓰는 밝은 초록)
  lime50:  '#E9F5EC',
  lime200: '#A9D7B6',
  lime500: '#4CD07D',
  lime700: '#1A7337',

  // 예전 정부 파랑 → 초록 (강조색을 초록 하나로)
  blue50:  '#E9F5EC',
  blue100: '#D3EBDA',
  blue200: '#A9D7B6',
  blue400: '#2A8A4A',
  blue500: '#1A7337',
  blue600: '#1A7337',
  blue700: '#15602D',
  blue900: '#0F4721',

  // 바탕 (예전 크림·종이 → 연회색)
  cream:   '#F2F4F6',
  paper:   '#F7F8FA',
  ivory:   '#FFFFFF',
  bark:    '#4E5968',

  // 회색 (예전 stone)
  stone50:  '#F7F8FA',
  stone100: '#EEF0F3',
  stone200: '#E5E8EB',
  stone300: '#5C6674',  // 예전엔 연한 베이지였지만 글씨 색(fgPlaceholder)으로 많이 쓰여 대비 4.5:1 이상으로
  stone500: '#4E5968',
  stone700: '#333D4B',
  stone900: '#191F28',

  // 상태
  amber100: '#FFF1E8',
  amber500: '#C2410C',  // 경고·감액 주황 (흰 바탕 5.2:1)
  red100:   '#FDECEC',
  red500:   '#C62828',  // 위험 빨강 (흰 바탕 5.6:1)
  blueInfo:    '#4E5968',
  blueInfo100: '#F2F4F6',
  greenOk:     '#1A7337',
  greenOk100:  '#E9F5EC',
} as const;

export const Semantic = {
  // 강조색 (초록 하나)
  colorBrand:      Colors.green600,
  colorBrandStrong: Colors.green700,
  colorBrandSoft:  Colors.green50,
  colorAccent:     Colors.green600,
  colorGov:        Colors.green600,
  colorGovSoft:    Colors.green50,

  // 글씨
  fgDefault:     Colors.stone900,
  fgMuted:       Colors.stone700,
  fgSubtle:      Colors.stone500,
  fgPlaceholder: Colors.stone300,
  fgOnBrand:     Colors.ivory,
  fgOnAccent:    Colors.ivory,
  fgOnGov:       Colors.ivory,
  fgLink:        Colors.green600,

  // 바탕
  bgCanvas:   Colors.cream,     // 연회색 화면 바탕
  bgSubtle:   Colors.paper,     // 카드 안 회색 정보 박스
  bgSurface:  Colors.ivory,     // 흰 카드
  bgElevated: Colors.ivory,
  overlay:    'rgba(0,0,0,0.45)',  // 바텀시트·모달 뒤

  // 선
  borderDefault: Colors.stone200,
  borderStrong:  Colors.green600,
  borderFocus:   Colors.green600,
  hairline:      Colors.stone100,

  // 상태
  statusSuccess:   Colors.greenOk,
  statusSuccessBg: Colors.greenOk100,
  statusCaution:   Colors.amber500,
  statusCautionBg: Colors.amber100,
  statusDanger:    Colors.red500,
  statusDangerBg:  Colors.red100,
  statusInfo:      Colors.blueInfo,
  statusInfoBg:    Colors.blueInfo100,
} as const;

export const Typography = {
  fontSans: 'System',  // Pretendard는 추후 expo-font로 로드
  fontMono: 'monospace',

  // 글자 크기 (고령 사용자 기준 18px 이상)
  displaySize: 40,  displayLine: 48,  displayWeight: '800' as const,
  h1Size:      32,  h1Line:      40,  h1Weight:      '700' as const,
  h2Size:      26,  h2Line:      34,  h2Weight:      '700' as const,
  h3Size:      22,  h3Line:      30,  h3Weight:      '600' as const,
  bodyLgSize:  20,  bodyLgLine:  30,  bodyLgWeight:  '500' as const,
  bodySize:    18,  bodyLine:    28,  bodyWeight:    '400' as const,
  labelSize:   17,  labelLine:   22,  labelWeight:   '600' as const,
  captionSize: 16,  captionLine: 22,  captionWeight: '500' as const,
  numLgSize:   56,  numLgLine:   60,  numLgWeight:   '700' as const,
} as const;

export const Spacing = {
  s1:  4,   s2:  8,   s3:  12,  s4:  16,
  s5:  20,  s6:  24,  s8:  32,  s10: 40,
  s12: 48,  s16: 64,  s20: 80,
} as const;

export const Size = {
  hitMin: 64,   // 고령 사용자 최소 터치 영역
  hitCta: 72,   // 주요 CTA 버튼
  hitTab: 80,   // 하단 탭 바
  barGov: 36,   // 정부 신원 바
  btn:    56,   // 버튼 최소 높이(개편 원칙)
} as const;

export const Radius = {
  xs:   8,
  sm:   14,   // 버튼, 인풋
  md:   20,   // 카드
  lg:   24,   // 시트, 모달, 하단 탭바 위 모서리
  pill: 999,  // 상태 배지, 세그먼트 탭
} as const;

// 그림자는 쓰지 않는다(개편 원칙). 기존 화면이 Shadow.sm 등을 펼쳐 쓰므로 이름은 남기고 값을 비운다.
const NO_SHADOW = {
  shadowColor: 'transparent',
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0,
  shadowRadius: 0,
  elevation: 0,
};

export const Shadow = {
  sm: NO_SHADOW,
  md: NO_SHADOW,
  lg: NO_SHADOW,
} as const;
