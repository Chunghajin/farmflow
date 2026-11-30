import { View, Text } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Semantic } from '../../lib/theme';

type Props = {
  value: number;
  total: number;
  size?: number;
};

export default function DailyRing({ value, total, size = 88 }: Props) {
  const stroke = Math.max(8, Math.round(size / 12));
  const r = (size - stroke - 4) / 2;
  const circumference = 2 * Math.PI * r;
  const frac = total > 0 ? Math.max(0, Math.min(1, value / total)) : 0;
  const cx = size / 2;
  const cy = size / 2;

  const numSize = Math.round(size * 0.34);
  const denSize = Math.round(size * 0.18);

  return (
    <View style={{ width: size, height: size, flexShrink: 0 }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle
          cx={cx} cy={cy} r={r}
          stroke={Semantic.borderDefault}
          strokeWidth={stroke}
          fill="none"
        />
        {frac > 0 && <Circle
          cx={cx} cy={cy} r={r}
          stroke={Semantic.colorBrand}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={[circumference * frac, circumference]}
          rotation={-90}
          originX={cx}
          originY={cy}
        />}
      </Svg>

      <View style={{
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        alignItems: 'center', justifyContent: 'center',
      }}>
        <Text style={{ fontSize: numSize, fontWeight: '700', color: Semantic.fgDefault, lineHeight: numSize * 1.1 }}>
          {value}
          <Text style={{ fontSize: denSize, color: Semantic.fgSubtle }}>/{total}</Text>
        </Text>
      </View>
    </View>
  );
}
