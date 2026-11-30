import { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type FontSizeKey = 'small' | 'medium' | 'large';

export const FONT_SCALE: Record<FontSizeKey, number> = {
  small:  1.0,
  medium: 1.2,
  large:  1.45,
};

const STORAGE_KEY = 'app_font_size';

type Ctx = {
  fontSize: FontSizeKey;
  scale: number;
  setFontSize: (s: FontSizeKey) => void;
};

const FontSizeContext = createContext<Ctx>({
  fontSize: 'small',
  scale: 1,
  setFontSize: () => {},
});

export function FontSizeProvider({ children }: { children: ReactNode }) {
  const [fontSize, setFontSizeState] = useState<FontSizeKey>('small');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(v => {
      if (v === 'small' || v === 'medium' || v === 'large') {
        setFontSizeState(v);
      }
    });
  }, []);

  function setFontSize(s: FontSizeKey) {
    setFontSizeState(s);
    AsyncStorage.setItem(STORAGE_KEY, s);
  }

  return (
    <FontSizeContext.Provider value={{ fontSize, scale: FONT_SCALE[fontSize], setFontSize }}>
      {children}
    </FontSizeContext.Provider>
  );
}

export const useFontSize = () => useContext(FontSizeContext);

// 스타일 묶음(StyleSheet.create 결과)의 fontSize·lineHeight에 글자 크기 배율을 곱한다(QA H, 2026-11-30).
// 예전에는 홈 인사말 두 줄에만 배율을 손으로 곱해서, 설정의 "더 크게"가 홈 보상금 타일·AI 질문 제목 등에 적용되지 않았다.
// 화면 컴포넌트 안에서 `const styles = useScaledStyles(baseStyles)`로 쓴다. 배율 1이면 원래 객체를 그대로 돌려준다
export function scaleStyles<T extends Record<string, any>>(base: T, scale: number): T {
  if (scale === 1) return base;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const st = { ...v };
      if (typeof st.fontSize === 'number') st.fontSize = Math.round(st.fontSize * scale);
      if (typeof st.lineHeight === 'number') st.lineHeight = Math.round(st.lineHeight * scale);
      out[k] = st;
    } else out[k] = v;
  }
  return out as T;
}

export function useScaledStyles<T extends Record<string, any>>(base: T): T {
  const { scale } = useFontSize();
  return useMemo(() => scaleStyles(base, scale), [base, scale]);
}
