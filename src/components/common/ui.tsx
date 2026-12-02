// 공통 부품(2026-11-30 UI 개편 2차): design/reference 캡처를 재서 맞춘 치수.
// 카드: 흰색·모서리 20·그림자 없음. 목록: 흰 바탕 + 얇은 구분선(10·11). 버튼: 초록 꽉 찬·연한 초록·회색 테두리(09·04·10).
// 아이콘은 레퍼런스 3D 그림 대신 컬러 이모지를 크게 쓴다. 모든 글씨는 useScaledStyles로 설정의 글자 크기 배율을 따른다.
import { ReactNode } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ActivityIndicator,
  StyleProp, ViewStyle, TextStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Semantic, Typography, Spacing, Radius, Size } from '../../lib/theme';
import { useFontSize, useScaledStyles } from '../../lib/font-size';

type IconName = keyof typeof Ionicons.glyphMap;

// ── Card ─────────────────────────────────────────────
export function Card({ children, style, onPress, accessibilityLabel, outlined }: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** 흰 화면 위 카드(05 "자주 찾는 서비스")는 회색 테두리 */
  outlined?: boolean;
}) {
  const st = [cardStyles.card, outlined && cardStyles.outlined, style];
  if (onPress) {
    return (
      <TouchableOpacity style={st} onPress={onPress} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={st}>{children}</View>;
}

const cardStyles = StyleSheet.create({
  card: { backgroundColor: Semantic.bgSurface, borderRadius: Radius.md, padding: Spacing.s5 },
  outlined: { borderWidth: 1.5, borderColor: Semantic.borderDefault },
});

// ── StatusLabel: 카드 맨 위 작은 초록 상태 글씨(04 "약 수령완료") ───────
export type Tone = 'brand' | 'caution' | 'danger' | 'neutral';

export const TONE_COLOR: Record<Tone, string> = {
  brand:   Semantic.colorBrand,
  caution: Semantic.statusCaution,
  danger:  Semantic.statusDanger,
  neutral: Semantic.fgSubtle,
};

export const TONE_BG: Record<Tone, string> = {
  brand:   Semantic.colorBrandSoft,
  caution: Semantic.statusCautionBg,
  danger:  Semantic.statusDangerBg,
  neutral: Semantic.bgSubtle,
};

export function StatusLabel({ children, tone = 'brand', icon, style }: {
  children: ReactNode;
  tone?: Tone;
  icon?: IconName;
  style?: StyleProp<TextStyle>;
}) {
  const s = useScaledStyles(labelStyles);
  const { scale } = useFontSize();
  return (
    <View style={s.row}>
      {icon && <Ionicons name={icon} size={Math.round(18 * scale)} color={TONE_COLOR[tone]} />}
      <Text style={[s.text, { color: TONE_COLOR[tone] }, style]}>{children}</Text>
    </View>
  );
}

const labelStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { fontSize: Typography.captionSize, lineHeight: 22, fontWeight: '600' },
});

// ── Chip: 연한 초록 바탕 작은 칩(01 "매일 포인트박스") ─────────────────
export function Chip({ children, emoji }: { children: ReactNode; emoji?: string }) {
  const s = useScaledStyles(chipStyles);
  return (
    <View style={s.chip}>
      {emoji ? <Text style={s.emoji}>{emoji}</Text> : null}
      <Text style={s.text}>{children}</Text>
    </View>
  );
}

const chipStyles = StyleSheet.create({
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
    backgroundColor: Semantic.colorBrandSoft, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
  },
  emoji: { fontSize: 18 },
  text: { fontSize: Typography.captionSize, lineHeight: 22, fontWeight: '600', color: Semantic.colorBrandStrong },
});

// ── InfoBox: 카드 안 회색 정보 박스(04) ───────────────────
export function InfoBox({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[infoStyles.box, style]}>{children}</View>;
}

const infoStyles = StyleSheet.create({
  box: { backgroundColor: Semantic.bgInfoBox, borderRadius: 14, padding: Spacing.s4, gap: Spacing.s2 },
});

// "회색 라벨 | 값" 한 줄(09 "예약번호 6F95B158")
export function InfoRow({ label, value, valueStyle, right }: {
  label: string;
  value: ReactNode;
  valueStyle?: StyleProp<TextStyle>;
  right?: ReactNode;
}) {
  const s = useScaledStyles(infoRowStyles);
  return (
    <View style={s.row}>
      <Text style={s.label}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number'
        ? <Text style={[s.value, valueStyle]}>{value}</Text>
        : <View style={{ flex: 1 }}>{value}</View>}
      {right}
    </View>
  );
}

const infoRowStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.s4, paddingVertical: 8 },
  label: { width: 104, fontSize: Typography.bodySize, lineHeight: 27, color: Semantic.fgSubtle },
  value: { flex: 1, fontSize: Typography.bodySize, lineHeight: 27, color: Semantic.fgDefault, fontWeight: '600' },
});

// ── Button: 초록 꽉 찬(primary)·연한 초록(soft)·회색 테두리(outline) ──────
export type ButtonVariant = 'primary' | 'soft' | 'outline' | 'danger';

export function Button({
  label, onPress, variant = 'primary', icon, emoji, iconColor, disabled, loading, block = true, compact, style, accessibilityLabel, accessibilityRole, accessibilityState,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  emoji?: string;
  iconColor?: string;
  disabled?: boolean;
  loading?: boolean;
  /** true면 가로로 꽉 차게(기본). 카드 오른쪽 작은 버튼은 false */
  block?: boolean;
  /** 카드 오른쪽 작은 버튼(03 "등록하기", 높이 48) */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'checkbox';
  accessibilityState?: { checked?: boolean };
}) {
  const s = useScaledStyles(btnStyles);
  const { scale } = useFontSize();
  const v = BTN_VARIANT[variant];
  const off = disabled || loading;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={off}
      activeOpacity={0.85}
      accessibilityRole={accessibilityRole ?? 'button'}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!off, ...accessibilityState }}
      aria-disabled={!!off}
      aria-checked={accessibilityState?.checked}
      style={[
        s.base,
        { backgroundColor: v.bg, borderColor: v.border, borderWidth: variant === 'outline' ? 1.5 : 0 },
        block ? s.block : s.inline,
        compact && s.compact,
        off && s.disabled,
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator color={v.fg} />
        : (
          <>
            {emoji ? <Text style={s.emoji}>{emoji}</Text> : null}
            {icon && <Ionicons name={icon} size={Math.round(22 * scale)} color={iconColor ?? v.fg} />}
            <Text style={[s.label, compact && s.labelCompact, { color: v.fg }]}>{label}</Text>
          </>
        )}
    </TouchableOpacity>
  );
}

const BTN_VARIANT: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: Semantic.colorBrand,     fg: Semantic.fgOnBrand,        border: Semantic.colorBrand },
  soft:    { bg: Semantic.colorBrandSoft, fg: Semantic.colorBrandStrong, border: Semantic.colorBrandSoft },
  outline: { bg: Semantic.bgSurface,      fg: Semantic.fgDefault,        border: Semantic.borderDefault },
  danger:  { bg: Semantic.statusDangerBg, fg: Semantic.statusDanger,     border: Semantic.statusDangerBg },
};

const btnStyles = StyleSheet.create({
  base: {
    minHeight: Size.btn,
    borderRadius: Radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
  },
  block: { alignSelf: 'stretch', paddingHorizontal: Spacing.s5 },
  inline: { paddingHorizontal: Spacing.s4 },
  compact: { minHeight: 48, borderRadius: 12, paddingHorizontal: Spacing.s4 },
  disabled: { opacity: 0.45 },
  emoji: { fontSize: 22 },
  label: { fontSize: Typography.bodySize, lineHeight: 24, fontWeight: '700', textAlign: 'center' },
  labelCompact: { fontSize: 17 },
});

// ── BottomCTA: 화면 아래쪽 꽉 찬 핵심 버튼 자리 ─────────
export function BottomCTA({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[ctaStyles.bar, { paddingBottom: Spacing.s4 + insets.bottom }, style]}>
      {children}
    </View>
  );
}

const ctaStyles = StyleSheet.create({
  bar: {
    backgroundColor: Semantic.bgSurface,
    borderTopWidth: 1,
    borderTopColor: Semantic.hairline,
    paddingHorizontal: Spacing.s4,
    paddingTop: Spacing.s3,
    gap: Spacing.s2,
  },
});

// ── SegmentedTabs: 알약 탭(10 "작성 가능 | 작성 완료", 01 "비대면 진료 | 최저가 병원 예약") ──
export type Segment<K extends string> = { key: K; label: string; badge?: string };

export function SegmentedTabs<K extends string>({ items, value, onChange, onCanvas, activeBlue, style }: {
  items: Segment<K>[];
  value: K;
  onChange: (k: K) => void;
  /** 연회색 화면 바탕 위에 놓을 때 true(바깥을 조금 더 진하게) */
  onCanvas?: boolean;
  /** 고른 칸 글씨를 초록으로(01_home). 기본은 검정(10) */
  activeBlue?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useScaledStyles(segStyles);
  return (
    <View style={[s.track, onCanvas && s.trackOnCanvas, style]} accessibilityRole="tablist">
      {items.map(it => {
        const on = it.key === value;
        return (
          <TouchableOpacity
            key={it.key}
            style={[s.seg, on && s.segOn]}
            onPress={() => onChange(it.key)}
            activeOpacity={0.85}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
          >
            <Text style={[s.label, on && (activeBlue ? s.labelOnBlue : s.labelOn)]}>
              {it.label}{it.badge != null ? ` ${it.badge}` : ''}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const segStyles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 16, padding: 4, gap: 4, backgroundColor: Semantic.bgSubtle },
  trackOnCanvas: { backgroundColor: '#DCDFE3' },
  seg: {
    flex: 1, minHeight: 52, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: Spacing.s2, paddingVertical: 4,
  },
  segOn: { backgroundColor: Semantic.bgSurface },
  label: { fontSize: Typography.bodySize, lineHeight: 24, fontWeight: '600', color: Semantic.fgSubtle, textAlign: 'center' },
  labelOn: { color: Semantic.fgDefault, fontWeight: '700' },
  labelOnBlue: { color: Semantic.colorBrand, fontWeight: '700' },
});

// ── UnderlineTabs: 밑줄 탭(04 "전체 | 비대면 진료 | 대면 진료") ───────────
export function UnderlineTabs<K extends string>({ items, value, onChange }: {
  items: Segment<K>[];
  value: K;
  onChange: (k: K) => void;
}) {
  const s = useScaledStyles(ulStyles);
  // 글자 "더 크게"에서는 360px 폭에 탭 세 개(이름 + 개수)가 들어가지 않아 간격·여백을 줄인다(2026-12-03 줄바꿈 점검)
  const { scale } = useFontSize();
  return (
    <View style={[s.row, scale > 1.3 && { gap: Spacing.s3, paddingHorizontal: Spacing.s3 }]} accessibilityRole="tablist">
      {items.map(it => {
        const on = it.key === value;
        return (
          <TouchableOpacity
            key={it.key}
            style={[s.tab, on && s.tabOn]}
            onPress={() => onChange(it.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
          >
            <Text style={[s.label, on && s.labelOn]}>
              {it.label}{it.badge != null ? ` ${it.badge}` : ''}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const ulStyles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.s5, paddingHorizontal: Spacing.s4, backgroundColor: Semantic.bgSurface },
  tab: { minHeight: 52, justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent', paddingHorizontal: 4 },
  tabOn: { borderBottomColor: Semantic.fgDefault },
  label: { fontSize: Typography.bodySize + 1, fontWeight: '600', color: Semantic.fgSubtle },
  labelOn: { color: Semantic.fgDefault, fontWeight: '700' },
});

// ── ScreenHeader: 뒤로(←) + 가운데 제목 ───────────────────
export function ScreenHeader({ title, onBack, right, background = Semantic.bgSurface, align = 'center' }: {
  title?: string;
  onBack?: () => void;
  right?: ReactNode;
  background?: string;
  /** 'left'면 03_health·05_mypage처럼 왼쪽에 큰 제목 */
  align?: 'center' | 'left';
}) {
  const s = useScaledStyles(headerStyles);
  if (align === 'left') {
    return (
      <View style={[s.header, { backgroundColor: background }]}>
        {onBack && (
          <TouchableOpacity onPress={onBack} style={s.side} accessibilityRole="button" accessibilityLabel="뒤로 가기">
            <Ionicons name="arrow-back" size={28} color={Semantic.fgDefault} />
          </TouchableOpacity>
        )}
        <Text style={[s.titleLeft, !onBack && { paddingLeft: Spacing.s1 }]} numberOfLines={1}>{title ?? ''}</Text>
        <View style={{ alignItems: 'flex-end' }}>{right}</View>
      </View>
    );
  }
  return (
    <View style={[s.header, { backgroundColor: background }]}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={s.side} accessibilityRole="button" accessibilityLabel="뒤로 가기">
          <Ionicons name="arrow-back" size={28} color={Semantic.fgDefault} />
        </TouchableOpacity>
      ) : <View style={s.side} />}
      <Text style={s.title} numberOfLines={1}>{title ?? ''}</Text>
      <View style={[s.side, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

const headerStyles = StyleSheet.create({
  header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.s3 },
  side: { width: 56, minHeight: 56, justifyContent: 'center', paddingHorizontal: 4 },
  title: { flex: 1, textAlign: 'center', fontSize: Typography.h3Size, lineHeight: 28, fontWeight: '700', color: Semantic.fgDefault },
  titleLeft: { flex: 1, fontSize: Typography.h2Size, lineHeight: 32, fontWeight: '800', color: Semantic.fgDefault },
});

// ── StatusHead: 큰 상태 문장 + 회색 설명(09) ───────────────
export function StatusHead({ title, sub, titleColor }: { title: string; sub?: string; titleColor?: string }) {
  const s = useScaledStyles(statusHeadStyles);
  return (
    <View style={s.wrap}>
      <Text style={[s.title, titleColor ? { color: titleColor } : null]} accessibilityRole="header">{title}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

const statusHeadStyles = StyleSheet.create({
  wrap: { gap: 8 },
  title: { fontSize: Typography.h1Size, lineHeight: Typography.h1Line, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.6 },
  sub: { fontSize: Typography.bodySize, lineHeight: 27, color: Semantic.fgSubtle },
});

// ── Stepper: 번호 점과 선(09). 지난 단계는 회색, 지금 단계는 초록 ─────────
const STEP_PAST = '#8D97A5';   // 09 지난 단계 점(글씨가 아니라 장식이므로 레퍼런스 색 그대로)

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  const s = useScaledStyles(stepStyles);
  const { scale } = useFontSize();
  const dot = Math.round(30 * Math.min(scale, 1.3));
  return (
    <View style={s.row} accessibilityLabel={`${steps.length}단계 중 ${current + 1}단계: ${steps[current] ?? ''}`}>
      {steps.map((label, i) => {
        const now = i === current;
        const past = i < current;
        const color = now ? Semantic.colorBrand : past ? STEP_PAST : Semantic.borderDefault;
        return (
          <View key={label} style={s.col}>
            <View style={s.dotRow}>
              <View style={[s.line, i === 0 && s.hidden, { backgroundColor: i <= current ? STEP_PAST : Semantic.borderDefault }]} />
              <View style={[s.dot, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }]}>
                <Text style={s.num}>{i + 1}</Text>
              </View>
              <View style={[s.line, i === steps.length - 1 && s.hidden, { backgroundColor: i < current ? STEP_PAST : Semantic.borderDefault }]} />
            </View>
            <Text style={[s.label, now && s.labelNow]} numberOfLines={2}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const stepStyles = StyleSheet.create({
  row: { flexDirection: 'row' },
  col: { flex: 1, alignItems: 'center', gap: 8 },
  dotRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  line: { flex: 1, height: 2 },
  hidden: { opacity: 0 },
  dot: { alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 16, fontWeight: '700', color: Semantic.fgOnBrand },
  label: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, textAlign: 'center' },
  labelNow: { color: Semantic.colorBrand, fontWeight: '700' },
});

// ── SectionBand: 구역 사이 굵은 회색 띠(09) ──────────────────
export function SectionBand() {
  return <View style={{ height: 8, backgroundColor: Semantic.bgSubtle }} />;
}

// ── AccordionItem: 접고 펴는 질문 한 줄(11·12) ─────────────
export function AccordionItem({ title, open, onToggle, children }: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const s = useScaledStyles(accStyles);
  return (
    <View>
      <TouchableOpacity
        style={s.head}
        onPress={onToggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
      >
        <Text style={s.title}>{title}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color="#2F2F2F" />
      </TouchableOpacity>
      {open && <View style={s.body}>{children}</View>}
    </View>
  );
}

const accStyles = StyleSheet.create({
  head: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, paddingVertical: 18 },
  title: { flex: 1, fontSize: Typography.bodySize, lineHeight: 27, color: Semantic.fgDefault },
  body: { paddingBottom: Spacing.s4, paddingRight: Spacing.s6 },
});

// ── ListRow: 흰 바탕 + 얇은 구분선 목록 한 줄(05 "진료리뷰", 09 "처방전") ──────
export function ListRow({ emoji, title, sub, onPress, right, divider = true, titleColor }: {
  emoji?: string;
  title: string;
  titleColor?: string;
  sub?: string;
  onPress?: () => void;
  right?: ReactNode;
  divider?: boolean;
}) {
  const s = useScaledStyles(listStyles);
  return (
    <TouchableOpacity
      style={[s.row, divider && s.divider]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
    >
      {emoji ? <Text style={s.emoji}>{emoji}</Text> : null}
      <View style={{ flex: 1 }}>
        <Text style={[s.title, titleColor ? { color: titleColor } : null]}>{title}</Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={24} color="#2F2F2F" /> : null)}
    </TouchableOpacity>
  );
}

const listStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.s3, minHeight: 64, paddingVertical: 14 },
  divider: { borderBottomWidth: 1, borderBottomColor: Semantic.hairline },
  emoji: { fontSize: 28, width: 36, textAlign: 'center' },
  title: { fontSize: Typography.bodySize + 1, lineHeight: 27, fontWeight: '500', color: Semantic.fgDefault },
  sub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: 2 },
});

// ── ServiceGrid: 4열 이모지 아이콘 줄(01 "비대면 진료", 05 "자주 찾는 서비스") ──
export type ServiceItem = { key: string; emoji: string; label: string; onPress: () => void; badge?: string };

export function ServiceGrid({ items, columns = 4 }: { items: ServiceItem[]; columns?: number }) {
  const s = useScaledStyles(gridStyles);
  return (
    <View style={s.grid}>
      {items.map(it => (
        <TouchableOpacity
          key={it.key}
          style={[s.cell, { width: `${100 / columns}%` }]}
          onPress={it.onPress}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={it.label.replace('\n', ' ')}
        >
          <Text style={s.emoji}>{it.emoji}</Text>
          <Text style={s.label} numberOfLines={2}>{it.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const gridStyles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: Spacing.s5 },
  cell: { alignItems: 'center', gap: 6, paddingHorizontal: 2, minHeight: 92 },
  emoji: { fontSize: 38, lineHeight: 48 },
  label: { fontSize: Typography.captionSize + 1, lineHeight: 23, color: Semantic.fgMuted, textAlign: 'center' },
});

// ── SelectTile: 2열 이모지 타일(06 "어떤 수액을 찾으시나요?") ──────────────
export function SelectTile({ emoji, label, selected, onPress, wide, sub }: {
  emoji: string;
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** 마지막 홀수 칸처럼 가로로 꽉 차게 */
  wide?: boolean;
  sub?: string;
}) {
  const s = useScaledStyles(tileStyles);
  return (
    <TouchableOpacity
      style={[s.tile, wide ? s.wide : s.half, selected && s.tileOn]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected: !!selected, checked: !!selected }}
      aria-checked={!!selected}
      accessibilityLabel={label}
    >
      <Text style={s.emoji}>{emoji}</Text>
      <Text style={[s.label, selected && s.labelOn]}>{label}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </TouchableOpacity>
  );
}

export function SelectGrid({ children }: { children: ReactNode }) {
  return <View style={tileStyles.grid}>{children}</View>;
}

const tileStyles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  tile: {
    minHeight: 108, borderRadius: 16, borderWidth: 1.5, borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface, paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4,
    justifyContent: 'space-between', gap: Spacing.s2,
  },
  half: { width: '48.6%' },
  wide: { width: '100%' },
  tileOn: { borderColor: Semantic.colorBrand, borderWidth: 2, backgroundColor: Semantic.colorBrandTint },
  emoji: { fontSize: 34, lineHeight: 42 },
  label: { fontSize: Typography.bodySize, lineHeight: 26, fontWeight: '700', color: Semantic.fgDefault },
  labelOn: { color: Semantic.colorBrandStrong },
  sub: { fontSize: Typography.captionSize - 1, lineHeight: 20, color: Semantic.fgSubtle },
});

// ── SectionTitle: 구역 제목(09 "받은 진료 서류", 05 "자주 찾는 서비스") ──────
export function SectionTitle({ children, right, small }: { children: ReactNode; right?: ReactNode; small?: boolean }) {
  const s = useScaledStyles(secStyles);
  return (
    <View style={s.row}>
      <Text style={small ? s.small : s.title}>{children}</Text>
      {right}
    </View>
  );
}

const secStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: Typography.h2Size, lineHeight: Typography.h2Line, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.3 },
  small: { fontSize: Typography.bodyLgSize, lineHeight: 28, fontWeight: '700', color: Semantic.fgDefault },
});

// ── MoreLink: "자세히 보기 ›"(04, 검정 동그라미 화살표) ──────────────────
export function MoreLink({ label = '자세히 보기', onPress }: { label?: string; onPress?: () => void }) {
  const s = useScaledStyles(moreStyles);
  return (
    <TouchableOpacity style={s.row} onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={s.text}>{label}</Text>
      <View style={s.circle}><Ionicons name="chevron-forward" size={16} color={Semantic.fgOnBrand} /></View>
    </TouchableOpacity>
  );
}

const moreStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, minHeight: 48 },
  text: { fontSize: Typography.bodySize, fontWeight: '700', color: Semantic.fgDefault },
  circle: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#2F2F2F', alignItems: 'center', justifyContent: 'center' },
});
