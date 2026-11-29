import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseUrl = SUPABASE_URL;
// publishable 키(sb_publishable_...)를 넣는다. 변수 이름은 예전 anon 키 시절 그대로 둔다(legacy anon JWT도 동작).
// 번들에 그대로 들어가는 공개 값이다. secret 키는 절대 넣지 말 것.
export const SUPABASE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: AsyncStorage,       // 로그인 세션을 기기에 저장 (앱 재시작해도 유지)
    autoRefreshToken: true,      // 토큰 자동 갱신
    persistSession: true,        // 세션 유지
    detectSessionInUrl: false,   // React Native에서는 URL 감지 불필요
  },
});

// DB 타입 헬퍼 ─────────────────────────────────────────────────
export type Profile = {
  id: string;
  name: string;
  farm_name: string | null;
  region: string | null;
  livestock_type: string | null;
  created_at: string;
};

export type Barn = {
  id: string;
  user_id: string;
  name: string;
  kind: string;
  head_count: number;
  status: 'safe' | 'due' | 'alert';
  address: string | null;
  farm_code: string | null;
  last_clean_at: string | null;
  created_at: string;
};

export type Record = {
  id: string;
  user_id: string;
  barn_id: string | null;
  type: string;
  title: string;
  image_url: string | null;
  tx_hash: string | null;
  created_at: string;
};

export type Notice = {
  id: string;
  tag: string;
  title: string;
  body: string;
  created_at: string;
};

export type Notification = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  target: 'camera' | 'records' | 'notices';
  read: boolean;
  created_at: string;
};
