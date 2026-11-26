// FarmFlow 디자인 토큰 — colors_and_type.css 기반 React Native 변환

export const Colors = {
  // Brand greens
  green50:  '#E8F0E9',
  green100: '#D4E3D7',
  green200: '#B8D2BD',
  green400: '#2E6B40',
  green600: '#205030',  // Forest — primary brand
  green700: '#1A4226',
  green800: '#102D18',

  // Lime — action accent
  lime50:  '#F0F6D8',
  lime200: '#D7E89A',
  lime500: '#90C020',
  lime700: '#6FA014',

  // KRDS Blue — government/institutional
  blue50:  '#EAF2FC',
  blue100: '#D0E1F8',
  blue200: '#A5C5F0',
  blue400: '#2B6FCE',
  blue500: '#1A5BBA',
  blue600: '#0F4DA6',
  blue700: '#0A3B82',
  blue900: '#06245A',

  // Warm neutrals
  cream:   '#FBF7EE',
  paper:   '#F2EBD8',
  ivory:   '#FFFFFF',
  bark:    '#5B4A36',

  stone50:  '#F7F3E8',
  stone100: '#EFE8D4',
  stone200: '#E5DDC7',
  stone300: '#BFB6A0',
  stone500: '#7D7460',
  stone700: '#4A4232',
  stone900: '#1F1B12',

  // Status
  amber100: '#FCE9C7',
  amber500: '#D97706',
  red100:   '#F7D9D5',
  red500:   '#B91C1C',
  blueInfo:    '#1D4E89',
  blueInfo100: '#DCE6F2',
  greenOk:     '#2E6B40',
  greenOk100:  '#DCEBDE',
} as const;

export const Semantic = {
  // Brand
  colorBrand:      Colors.green600,
  colorBrandStrong: Colors.green700,
  colorBrandSoft:  Colors.green50,
  colorAccent:     Colors.lime500,
  colorGov:        Colors.blue600,
  colorGovSoft:    Colors.blue50,

  // Foreground
  fgDefault:     Colors.stone900,
  fgMuted:       Colors.stone700,
  fgSubtle:      Colors.stone500,
  fgPlaceholder: Colors.stone300,
  fgOnBrand:     Colors.cream,
  fgOnAccent:    Colors.green700,
  fgOnGov:       Colors.ivory,
  fgLink:        Colors.blue600,

  // Background
  bgCanvas:   Colors.cream,
  bgSubtle:   Colors.paper,
  bgSurface:  Colors.ivory,
  bgElevated: Colors.ivory,

  // Border
  borderDefault: Colors.stone200,
  borderStrong:  Colors.green600,
  borderFocus:   Colors.blue500,
  hairline:      Colors.stone100,

  // Status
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
  captionSize: 15,  captionLine: 20,  captionWeight: '500' as const,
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
} as const;

export const Radius = {
  xs:   4,
  sm:   8,    // 버튼, 인풋
  md:   12,   // 카드
  lg:   16,   // 시트, 모달
  pill: 999,  // 상태 배지
} as const;

export const Shadow = {
  sm: {
    shadowColor: '#3C321E',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: '#3C321E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  lg: {
    shadowColor: '#3C321E',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.10,
    shadowRadius: 28,
    elevation: 8,
  },
} as const;
