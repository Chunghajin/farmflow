import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Semantic, Radius, Shadow } from '../../lib/theme';

type Tone = 'brand' | 'accent' | 'success' | 'warm' | 'gov';

type Props = {
  size?: 'hero' | 'half';
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  sub?: string;
  tone?: Tone;
  onPress?: () => void;
};

const PALETTE: Record<Tone, { bg: string; fg: string; sub: string }> = {
  brand:   { bg: Semantic.colorBrand,  fg: Semantic.fgOnBrand, sub: 'rgba(251,247,238,0.85)' },
  accent:  { bg: Colors.lime500,       fg: Colors.green700,    sub: Colors.green700 },
  success: { bg: Colors.greenOk,       fg: Colors.ivory,       sub: 'rgba(255,255,255,0.85)' },
  warm:    { bg: Colors.amber500,      fg: Colors.ivory,       sub: 'rgba(255,255,255,0.90)' },
  gov:     { bg: Semantic.colorGov,    fg: Semantic.fgOnGov,   sub: 'rgba(255,255,255,0.85)' },
};

export default function BigTile({ size = 'half', icon, title, sub, tone = 'brand', onPress }: Props) {
  const pal = PALETTE[tone];
  const hero = size === 'hero';

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[
        styles.container,
        Shadow.sm,
        {
          backgroundColor: pal.bg,
          minHeight: hero ? 220 : 168,
          padding: hero ? 24 : 20,
        },
      ]}
    >
      {/* Watermark icon — top-right corner */}
      <View
        style={[
          styles.iconBox,
          {
            width: hero ? 72 : 56,
            height: hero ? 72 : 56,
            borderRadius: hero ? 20 : 16,
            top: hero ? 20 : 16,
            right: hero ? 20 : 16,
          },
        ]}
      >
        <Ionicons name={icon} size={hero ? 44 : 32} color={pal.fg} />
      </View>

      {/* Push text to bottom */}
      <View style={{ height: hero ? 80 : 56 }} />

      <View>
        <Text style={[styles.title, { fontSize: hero ? 30 : 22, color: pal.fg }]}>
          {title}
        </Text>
        {sub && (
          <Text style={[styles.sub, { fontSize: hero ? 16 : 14, color: pal.sub, marginTop: hero ? 8 : 4 }]}>
            {sub}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    width: '100%',
    borderRadius: Radius.lg,
    flexDirection: 'column',
    overflow: 'hidden',
  },
  iconBox: {
    position: 'absolute',
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontWeight: '800',
    letterSpacing: -0.2,
    lineHeight: 30,
  },
  sub: {
    fontWeight: '600',
  },
});
