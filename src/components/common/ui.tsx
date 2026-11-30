// 개편 공통 부품(2026-11-30): 연회색 바탕 위 흰 카드, 강조색은 초록 하나, 그림자 없음.
// 카드 구조는 "작은 상태 라벨 → 굵은 큰 제목 → 회색 정보 박스 → 넓은 버튼" 순서로 쓴다.
// 화면마다 진한 버튼(primary)은 핵심 행동 하나만, 보조 버튼은 soft(연한 초록 바탕)나 outline을 쓴다.
// 모든 글씨는 useScaledStyles로 설정의 글자 크기 배율을 따른다.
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
export function Card({ children, style, onPress, accessibilityLabel }: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (onPress) {
    return (
      <TouchableOpacity
        style={[cardStyles.card, style]}
        onPress={onPress}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={[cardStyles.card, style]}>{children}</View>;
}

const cardStyles = StyleSheet.create({
  card: {
    backgroundColor: Semantic.bgSurface,
    borderRadius: Radius.md,
    padding: Spacing.s5,
  },
});

// ── StatusLabel: 카드 맨 위 작은 상태 글씨 ─────────────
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
  neutral: Semantic.bgCanvas,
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
  text: { fontSize: Typography.captionSize, lineHeight: Typography.captionLine, fontWeight: '700' },
});

// ── InfoBox: 카드 안 회색 정보 박스 ────────────────────
export function InfoBox({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[infoStyles.box, style]}>{children}</View>;
}

const infoStyles = StyleSheet.create({
  box: {
    backgroundColor: Semantic.bgSubtle,
    borderRadius: Radius.sm,
    padding: Spacing.s4,
    gap: Spacing.s2,
  },
});

// 회색 박스 안 "라벨 | 값" 한 줄
export function InfoRow({ label, value, valueStyle }: {
  label: string;
  value: ReactNode;
  valueStyle?: StyleProp<TextStyle>;
}) {
  const s = useScaledStyles(infoRowStyles);
  return (
    <View style={s.row}>
      <Text style={s.label}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number'
        ? <Text style={[s.value, valueStyle]}>{value}</Text>
        : <View style={{ flex: 1 }}>{value}</View>}
    </View>
  );
}

const infoRowStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.s3 },
  label: { width: 96, fontSize: Typography.captionSize, lineHeight: 26, color: Semantic.fgSubtle, fontWeight: '500' },
  value: { flex: 1, fontSize: Typography.bodySize, lineHeight: 26, color: Semantic.fgDefault, fontWeight: '600' },
});

// ── Button ──────────────────────────────────────────
export type ButtonVariant = 'primary' | 'soft' | 'outline' | 'danger';

export function Button({
  label, onPress, variant = 'primary', icon, disabled, loading, block = true, style, accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  /** true면 가로로 꽉 차게(기본). 카드 오른쪽 작은 버튼은 false */
  block?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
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
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!off }}
      style={[
        s.base,
        { backgroundColor: v.bg, borderColor: v.border },
        block ? s.block : s.inline,
        off && s.disabled,
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator color={v.fg} />
        : (
          <>
            {icon && <Ionicons name={icon} size={Math.round(22 * scale)} color={v.fg} />}
            <Text style={[s.label, { color: v.fg }]}>{label}</Text>
          </>
        )}
    </TouchableOpacity>
  );
}

const BTN_VARIANT: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: Semantic.colorBrand,     fg: Semantic.fgOnBrand,  border: Semantic.colorBrand },
  soft:    { bg: Semantic.colorBrandSoft, fg: Semantic.colorBrandStrong, border: Semantic.colorBrandSoft },
  outline: { bg: Semantic.bgSurface,      fg: Semantic.fgDefault,  border: Semantic.borderDefault },
  danger:  { bg: Semantic.statusDangerBg, fg: Semantic.statusDanger, border: Semantic.statusDangerBg },
};

const btnStyles = StyleSheet.create({
  base: {
    minHeight: Size.btn,
    borderRadius: Radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.s2,
  },
  block: { alignSelf: 'stretch', paddingHorizontal: Spacing.s5 },
  inline: { paddingHorizontal: Spacing.s4 },
  disabled: { opacity: 0.45 },
  label: { fontSize: Typography.bodySize, lineHeight: 24, fontWeight: '700', textAlign: 'center' },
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
    paddingHorizontal: Spacing.s5,
    paddingTop: Spacing.s3,
    gap: Spacing.s2,
  },
});

// ── SegmentedTabs: 알약 모양 세그먼트 탭 ───────────────
export type Segment<K extends string> = { key: K; label: string; badge?: string };

export function SegmentedTabs<K extends string>({ items, value, onChange, onWhite, style }: {
  items: Segment<K>[];
  value: K;
  onChange: (k: K) => void;
  /** 흰 카드 위에 놓을 때 true(바깥 바탕을 더 연하게) */
  onWhite?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useScaledStyles(segStyles);
  return (
    <View
      style={[s.track, { backgroundColor: onWhite ? Semantic.bgCanvas : Semantic.borderDefault }, style]}
      accessibilityRole="tablist"
    >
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
          >
            <Text style={[s.label, on && s.labelOn]}>{it.label}</Text>
            {it.badge != null && <Text style={[s.badge, on && s.badgeOn]}>{it.badge}</Text>}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const segStyles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: Radius.pill, padding: 4, gap: 4 },
  seg: {
    flex: 1,
    minHeight: 52,
    borderRadius: Radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',          // 큰 글자에서는 이름 아래로 개수가 내려간다(잘리지 않게)
    columnGap: 6,
    paddingHorizontal: Spacing.s2,
    paddingVertical: 4,
  },
  segOn: { backgroundColor: Semantic.bgSurface },
  label: { fontSize: Typography.bodySize, fontWeight: '600', color: Semantic.fgSubtle },
  labelOn: { color: Semantic.colorBrand, fontWeight: '800' },
  badge: { fontSize: Typography.captionSize, fontWeight: '600', color: Semantic.fgSubtle },
  badgeOn: { color: Semantic.colorBrand, fontWeight: '700' },
});

// ── ScreenHeader: 뒤로 + 가운데 제목 ───────────────────
export function ScreenHeader({ title, onBack, right, background = Semantic.bgSurface }: {
  title?: string;
  onBack?: () => void;
  right?: ReactNode;
  background?: string;
}) {
  const s = useScaledStyles(headerStyles);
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
  header: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.s3,
  },
  side: { width: 56, minHeight: 56, justifyContent: 'center', paddingHorizontal: 6 },
  title: { flex: 1, textAlign: 'center', fontSize: 20, lineHeight: 28, fontWeight: '800', color: Semantic.fgDefault },
});

// ── Stepper: 점과 선 단계 표시 ─────────────────────────
/** current: 지금 단계(0부터). current보다 앞 단계는 완료(체크), current는 진행 중. */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  const s = useScaledStyles(stepStyles);
  const { scale } = useFontSize();
  const dot = Math.round(34 * Math.min(scale, 1.3));
  return (
    <View style={s.row} accessibilityLabel={`${steps.length}단계 중 ${current + 1}단계: ${steps[current] ?? ''}`}>
      {steps.map((label, i) => {
        const done = i < current;
        const now = i === current;
        const leftOn = i <= current;
        const rightOn = i < current;
        return (
          <View key={label} style={s.col}>
            <View style={s.dotRow}>
              <View style={[s.line, i === 0 && s.hidden, { backgroundColor: leftOn ? Semantic.colorBrand : Semantic.borderDefault }]} />
              <View style={[s.dot, { width: dot, height: dot, borderRadius: dot / 2 }, (done || now) ? s.dotOn : s.dotOff]}>
                {done
                  ? <Ionicons name="checkmark" size={18} color={Semantic.fgOnBrand} />
                  : <Text style={[s.num, (now) ? s.numOn : s.numOff]}>{i + 1}</Text>}
              </View>
              <View style={[s.line, i === steps.length - 1 && s.hidden, { backgroundColor: rightOn ? Semantic.colorBrand : Semantic.borderDefault }]} />
            </View>
            <Text style={[s.label, now ? s.labelNow : done ? s.labelDone : null]} numberOfLines={2}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const stepStyles = StyleSheet.create({
  row: { flexDirection: 'row' },
  col: { flex: 1, alignItems: 'center', gap: 6 },
  dotRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  line: { flex: 1, height: 3 },
  hidden: { opacity: 0 },
  dot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: Semantic.colorBrand },
  dotOff: { backgroundColor: Semantic.borderDefault },
  num: { fontSize: 16, fontWeight: '800' },
  numOn: { color: Semantic.fgOnBrand },
  numOff: { color: Semantic.fgSubtle },
  label: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, fontWeight: '500', textAlign: 'center' },
  labelNow: { color: Semantic.colorBrand, fontWeight: '800' },
  labelDone: { color: Semantic.fgMuted, fontWeight: '600' },
});

// ── AccordionItem: 접고 펴는 질문 한 줄(도움말) ─────────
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
      >
        <Text style={[s.title, open && s.titleOpen]}>{title}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={24} color={Semantic.fgSubtle} />
      </TouchableOpacity>
      {open && <View style={s.body}>{children}</View>}
    </View>
  );
}

const accStyles = StyleSheet.create({
  head: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.s3,
    paddingVertical: Spacing.s4,
  },
  title: { flex: 1, fontSize: Typography.bodySize, lineHeight: 28, color: Semantic.fgDefault, fontWeight: '500' },
  titleOpen: { fontWeight: '800' },
  body: { paddingBottom: Spacing.s5, paddingRight: Spacing.s6 },
});

// ── ServiceGrid: 아이콘 + 이름 줄 ──────────────────────
export type ServiceItem = { key: string; icon: IconName; label: string; onPress: () => void; badge?: string };

export function ServiceGrid({ items, columns = 3 }: { items: ServiceItem[]; columns?: number }) {
  const s = useScaledStyles(gridStyles);
  const { scale } = useFontSize();
  return (
    <View style={s.grid}>
      {items.map(it => (
        <TouchableOpacity
          key={it.key}
          style={[s.cell, { width: `${100 / columns}%` }]}
          onPress={it.onPress}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={it.label}
        >
          <View style={s.iconWrap}>
            <Ionicons name={it.icon} size={30} color={Semantic.colorBrand} />
            {it.badge && (
              <View style={s.badge}><Text style={[s.badgeText, { fontSize: Math.round(12 * scale) }]}>{it.badge}</Text></View>
            )}
          </View>
          <Text style={s.label} numberOfLines={2}>{it.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const gridStyles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: Spacing.s4 },
  cell: { alignItems: 'center', gap: Spacing.s2, paddingHorizontal: 2, minHeight: 104 },
  iconWrap: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: Semantic.colorBrandSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  badge: {
    position: 'absolute', top: -2, right: -6,
    minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5,
    backgroundColor: Semantic.statusDanger, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: Semantic.fgOnBrand, fontWeight: '800' },
  label: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgDefault, fontWeight: '600', textAlign: 'center' },
});

// ── SectionTitle: 카드 밖 구역 제목 ────────────────────
export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const s = useScaledStyles(secStyles);
  return (
    <View style={s.row}>
      <Text style={s.title}>{children}</Text>
      {right}
    </View>
  );
}

const secStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.s2 },
  title: { fontSize: Typography.h3Size, lineHeight: Typography.h3Line, fontWeight: '800', color: Semantic.fgDefault },
});
