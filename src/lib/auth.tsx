import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { supabase } from './supabase';
import type { Session } from '@supabase/supabase-js';
import { isDemoEmail } from './demo-account';

type AuthCtx = {
  isLoggedIn: boolean;
  isLoading: boolean;
  userId: string | null;
  userName: string;
  isDemo: boolean;          // 공개 데모 계정으로 로그인했는지 (GPS 저장 안 함, 개인정보 안내)
  farmSetupDone: boolean;
  refreshFarmSetup: () => Promise<void>;
  login: (email: string, pw: string) => Promise<string | null>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [userName, setUserName] = useState('');
  const [farmSetupDone, setFarmSetupDone] = useState(false);

  useEffect(() => {
    // 앱 시작 시 저장된 세션 복원
    // 세션 있으면 프로필까지 로드한 뒤 isLoading 해제 (farm-setup 플래시 방지)
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        loadProfile(session.user.id).then(() => setIsLoading(false));
      } else {
        setIsLoading(false);
      }
    });

    // 로그인/로그아웃 이벤트 감지
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) loadProfile(session.user.id);
      else setUserName('');
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadProfile = async (userId: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('name, farm_setup_done')
      .eq('id', userId)
      .single();
    if (data?.name) setUserName(data.name);
    setFarmSetupDone(!!data?.farm_setup_done);
  };

  const refreshFarmSetup = async () => {
    if (!session?.user.id) return;
    const { data } = await supabase
      .from('profiles')
      .select('farm_setup_done')
      .eq('id', session.user.id)
      .single();
    setFarmSetupDone(!!data?.farm_setup_done);
  };

  const login = async (email: string, pw: string): Promise<string | null> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    if (error) return error.message;
    return null;
  };

  const logout = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{
      isLoggedIn: !!session,
      isLoading,
      userId: session?.user.id ?? null,
      userName,
      isDemo: isDemoEmail(session?.user.email),
      farmSetupDone,
      refreshFarmSetup,
      login,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
