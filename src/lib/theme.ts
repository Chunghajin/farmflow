// FarmFlow 디자인 토큰

// 2026-11-30 UI 개편 2차: 구조·크기·간격·글꼴은 design/reference 캡처에서 잰 값, 색은 팜플 로고(assets/images/logo.png)에서 뽑은 값.
// 강조색은 로고의 진한 초록 #1E6E3E 하나(흰 바탕 6.3:1, 연회색 바탕 5.2:1). 라임 #9AD227은 글씨에 쓰지 않고 알림 점 같은 포인트에만.
// 글씨는 거의 검정 #151719, 바탕은 화면에 따라 흰색 또는 연회색 #E8EAED.
// 예외(접근성, 50~60대 사용자): 보조 회색 글씨는 레퍼런스 #8D97A5(흰 바탕 3.0:1)보다 진한 #5B6470(흰 6.0, 연회색 5.0).
// 토큰 이름은 예전 그대로다(green·lime·blue·stone 이름의 지금 값은 로고 초록·라임·회색).

export const Colors = {
  // 로고 초록
  green50:  '#F2F9EC',  // 라디오 카드·타일 선택 바탕
  green100: '#E7F4DD',  // 연한 버튼·칩 바탕
  green200: '#C5E3A8',
  green400: '#6CB437',  // 로고 F 가운데
  green600: '#1E6E3E',  // 강조(흰 바탕 6.3:1, 흰 글씨 6.3:1)
  green700: '#1E5932',  // 로고 F 진한 쪽. 연한 초록 위 글씨(7.5:1)
  green800: '#164327',

  // 로고 라임: 글씨에는 쓰지 않는다(흰 바탕 1.7:1). 알림 점·작은 배지·어두운 카메라 화면 표시에만
  lime50:  '#F2F9EC',
  lime200: '#C5E3A8',
  lime500: '#9AD227',   // 로고 "Flow"
  lime700: '#1E6E3E',

  // 예전 이름 blue*: 값은 초록(강조색 하나)
  blue50:  '#F2F9EC',
  blue100: '#E7F4DD',
  blue200: '#C5E3A8',
  blue400: '#6CB437',
  blue500: '#1E6E3E',
  blue600: '#1E6E3E',
  blue700: '#1E5932',
  blue900: '#164327',

  // 바탕
  cream:   '#E8EAED',   // 연회색 화면 바탕(01_home·03·04)
  paper:   '#F3F5F6',   // 세그먼트 탭 바탕·굵은 구분 띠(09·10)
  ivory:   '#FFFFFF',
  bark:    '#5B6470',

  // 회색
  stone50:  '#FAFAFA',  // 카드 안 회색 정보 박스(04)
  stone100: '#E8EAED',  // 얇은 구분선(10)
  stone200: '#D1D5DB',  // 회색 테두리 버튼·타일(06·10)
  stone300: '#5F6875',  // 입력 안내 글씨(대비 4.5 이상)
  stone500: '#5B6470',  // 보조 회색 글씨(예외: 레퍼런스보다 진하게)
  stone700: '#3A4049',
  stone900: '#151719',  // 본문·제목

  // 상태
  amber100: '#FFF4E5',
  amber500: '#B54708',  // 경고·감액
  red100:   '#FDECEC',
  red500:   '#C62828',  // 위험(연한 빨강 바탕 위 4.9:1)
  blueInfo:    '#5B6470',
  blueInfo100: '#F3F5F6',
  greenOk:     '#1E6E3E',
  greenOk100:  '#E7F4DD',
} as const;

export const Semantic = {
  // 강조색 (로고 초록 하나) + 라임 포인트
  colorBrand:      Colors.green600,
  colorBrandStrong: Colors.green700,
  colorBrandSoft:  Colors.green100,
  colorBrandTint:  Colors.green50,
  colorAccent:     Colors.green600,
  colorGov:        Colors.green600,
  colorGovSoft:    Colors.green100,
  colorLime:       Colors.lime500,   // 포인트(알림 점·작은 배지)만. 글씨 금지
  fgOnLime:        Colors.green700,  // 라임 위 글씨(로고 진한 초록)

  // 글씨
  fgDefault:     Colors.stone900,
  fgMuted:       Colors.stone700,
  fgSubtle:      Colors.stone500,
  fgPlaceholder: Colors.stone300,
  fgOnBrand:     Colors.ivory,
  fgOnAccent:    Colors.ivory,
  fgOnGov:       Colors.ivory,
  fgLink:        Colors.green600,
  fgTabIdle:     '#9AA2AD',   // 하단 탭바 안 고른 아이콘(01_home #C4C4C4보다 조금 진하게)
  fgTabActive:   '#2F2F2F',   // 하단 탭바 고른 아이콘·글씨(01_home)

  // 바탕
  bgCanvas:   Colors.cream,
  bgSubtle:   Colors.paper,
  bgInfoBox:  Colors.stone50,
  bgSurface:  Colors.ivory,
  bgElevated: Colors.ivory,
  overlay:    'rgba(0,0,0,0.45)',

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

// 글자 크기: 레퍼런스 한글 글자 높이 ÷ 0.78(Pretendard)로 잰 값. 본문 18 이상(고령 사용자 기준과 같다)
export const Typography = {
  fontSans: 'Pretendard',   // 웹은 _layout.tsx에서 Pretendard를 불러와 모든 글자에 적용
  fontMono: 'monospace',

  displaySize: 34,  displayLine: 44,  displayWeight: '800' as const,
  h1Size:      28,  h1Line:      38,  h1Weight:      '800' as const,  // 상태 문장(09 "약 수령이 완료되었어요")
  h2Size:      23,  h2Line:      32,  h2Weight:      '800' as const,  // 카드 제목·구역 제목(04·09)
  h3Size:      20,  h3Line:      28,  h3Weight:      '700' as const,  // 화면 제목·항목 제목(03·04 헤더)
  bodyLgSize:  20,  bodyLgLine:  30,  bodyLgWeight:  '500' as const,
  bodySize:    18,  bodyLine:    27,  bodyWeight:    '400' as const,  // 본문·질문(11)
  labelSize:   17,  labelLine:   24,  labelWeight:   '600' as const,
  captionSize: 16,  captionLine: 24,  captionWeight: '500' as const,  // 상태 라벨·보조(04·12)
  numLgSize:   56,  numLgLine:   60,  numLgWeight:   '800' as const,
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
  sm:   14,   // 버튼(09 꽉 찬 버튼), 입력
  md:   20,   // 카드(01·03·04)
  lg:   24,   // 바텀시트, 하단 탭바 위 모서리
  pill: 999,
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
