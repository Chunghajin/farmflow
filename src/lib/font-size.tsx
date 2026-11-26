import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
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
