// 바텀시트 + 라디오 카드(2026-11-30 개편, 08_bottomsheet_radio). 고르면 파랑 테두리와 연한 파랑 바탕.
// 웹에서도 동작하도록 RN Modal(transparent)로 띄우고, 바깥을 누르거나 뒤로 가기로 닫는다.
import { ReactNode } from 'react';
import { Modal, View, Text, TouchableOpacity, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Semantic, Typography, Spacing, Radius } from '../../lib/theme';
import { useFontSize, useScaledStyles } from '../../lib/font-size';

type IconName = keyof typeof Ionicons.glyphMap;

export function BottomSheet({ visible, onClose, title, children, footer }: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** 아래쪽 꽉 찬 버튼 자리 */
  footer?: ReactNode;
}) {
  const s = useScaledStyles(sheetStyles);
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.root}>
        <Pressable style={s.overlay} onPress={onClose} accessibilityLabel="닫기" />
        <View style={[s.sheet, { paddingBottom: Spacing.s4 + insets.bottom }]} accessibilityViewIsModal>
          <View style={s.handle} />
          <View style={s.titleRow}>
            <Text style={s.title} accessibilityRole="header">{title}</Text>
            <TouchableOpacity onPress={onClose} style={s.close} accessibilityRole="button" accessibilityLabel="닫기">
              <Ionicons name="close" size={28} color={Semantic.fgSubtle} />
            </TouchableOpacity>
          </View>
          <ScrollView style={s.body} contentContainerStyle={s.bodyContent} bounces={false}>
            {children}
          </ScrollView>
          {footer && <View style={s.footer}>{footer}</View>}
        </View>
      </View>
    </Modal>
  );
}

const sheetStyles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: Semantic.overlay },
  sheet: {
    backgroundColor: Semantic.bgSurface,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    maxHeight: '88%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  handle: {
    alignSelf: 'center', width: 44, height: 5, borderRadius: 3,
    backgroundColor: Semantic.borderDefault, marginTop: Spacing.s3,
  },
  titleRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingLeft: Spacing.s5, paddingRight: Spacing.s3, paddingTop: Spacing.s4, paddingBottom: Spacing.s3,
  },
  title: { flex: 1, fontSize: Typography.h1Size, lineHeight: Typography.h1Line, fontWeight: '800', color: Semantic.fgDefault, letterSpacing: -0.5 },
  close: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0 },
  bodyContent: { paddingHorizontal: Spacing.s5, paddingBottom: Spacing.s4, gap: Spacing.s3 },
  footer: {
    paddingHorizontal: Spacing.s5, paddingTop: Spacing.s3,
    borderTopWidth: 1, borderTopColor: Semantic.hairline,
  },
});

export function RadioCard({ label, sub, icon, emoji, selected, onPress, disabled }: {
  label: string;
  sub?: string;
  icon?: IconName;
  emoji?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const s = useScaledStyles(radioStyles);
  const { scale } = useFontSize();
  return (
    <TouchableOpacity
      style={[s.card, selected && s.cardOn, disabled && s.cardOff]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected, disabled: !!disabled }}
      aria-checked={selected}
      accessibilityLabel={sub ? `${label}, ${sub}` : label}
    >
      {emoji ? <Text style={s.emoji}>{emoji}</Text> : null}
      {!emoji && icon && (
        <View style={[s.iconWrap, selected && s.iconWrapOn]}>
          <Ionicons name={icon} size={Math.round(26 * scale)} color={selected ? Semantic.colorBrand : Semantic.fgMuted} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{label}</Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
      <View style={[s.radio, selected && s.radioOn]}>
        {selected && <View style={s.radioDot} />}
      </View>
    </TouchableOpacity>
  );
}

const radioStyles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.s4,
    minHeight: 76,
    paddingHorizontal: Spacing.s4, paddingVertical: Spacing.s4,
    borderRadius: Radius.md,
    borderWidth: 1.5, borderColor: Semantic.borderDefault,
    backgroundColor: Semantic.bgSurface,
  },
  cardOn: { borderColor: Semantic.colorBrand, borderWidth: 2, backgroundColor: Semantic.colorBrandTint },
  emoji: { fontSize: 34, width: 48, textAlign: 'center' },
  cardOff: { opacity: 0.45 },
  iconWrap: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: Semantic.bgCanvas, alignItems: 'center', justifyContent: 'center',
  },
  iconWrapOn: { backgroundColor: Semantic.bgSurface },
  label: { fontSize: Typography.bodySize + 1, lineHeight: 27, fontWeight: '700', color: Semantic.fgDefault },
  sub: { fontSize: Typography.captionSize, lineHeight: 22, color: Semantic.fgSubtle, marginTop: 2 },
  radio: {
    width: 28, height: 28, borderRadius: 14,
    borderWidth: 2, borderColor: Semantic.borderDefault,
    alignItems: 'center', justifyContent: 'center',
  },
  radioOn: { borderColor: Semantic.colorBrand, borderWidth: 3 },
  radioDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: Semantic.colorBrand },
});
