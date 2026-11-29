// 사진이 뜨기 전 로딩 표시 (QA 12, 2026-11-30)
// uri가 아직 없으면(서명 URL을 받는 중, pending) 또는 이미지가 내려받아지는 동안 가운데에 스피너를 보여 준다.
// uri도 없고 받는 중도 아니면 fallback(자리표시자)을 보여 준다.
import { useState, type ReactNode } from 'react';
import { View, Image, ActivityIndicator, StyleSheet, type ImageStyle, type StyleProp } from 'react-native';
import { Semantic } from '../../lib/theme';

export default function LoadingImage({ uri, pending = false, style, resizeMode = 'cover', onError, fallback }: {
  uri?: string;
  pending?: boolean;
  style?: StyleProp<ImageStyle>;
  resizeMode?: 'cover' | 'contain';
  onError?: () => void;
  fallback?: ReactNode;
}) {
  // 다 받은 주소를 기억한다. 주소가 바뀌면 자동으로 다시 로딩 표시.
  // (useEffect로 false로 되돌리면, 캐시된 사진은 onLoad가 먼저 와서 로딩 표시가 남았다)
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const loaded = !!uri && loadedUri === uri;
  if (!uri) {
    if (!pending) return <>{fallback ?? null}</>;
    return (
      <View style={[style as any, st.center]} accessibilityLabel="사진 불러오는 중">
        <ActivityIndicator color={Semantic.colorBrand} />
      </View>
    );
  }
  return (
    <View style={style as any}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        resizeMode={resizeMode}
        onLoad={() => setLoadedUri(uri)}
        onError={() => { setLoadedUri(uri); onError?.(); }}
      />
      {!loaded && (
        <View style={[StyleSheet.absoluteFill, st.center]} pointerEvents="none" accessibilityLabel="사진 불러오는 중">
          <ActivityIndicator color={Semantic.colorBrand} />
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', backgroundColor: Semantic.bgSubtle },
});
