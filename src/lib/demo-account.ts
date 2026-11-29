// 평가용 데모 계정
// - 로그인 화면에 그대로 노출되는 공개 계정이다. 실제 농가 정보나 개인정보를 이 계정에 넣지 말 것.
// - id는 로그인 화면에 입력하는 아이디 형식(영문·숫자·_ 4자 이상)이다. 앱은 '@'가 없으면 `${id}@farmflow.local`로 로그인한다.
// - 값이 비어 있으면 로그인 화면에 "준비 중"으로 표시된다.
// - 샘플 데이터: supabase/seed/demo.sql
// 2026-11-28 새 Supabase 프로젝트에 만든 계정(demo@farmflow.local). 데이터는 demo.sql·graph-demo.sql로 넣는다.
export const DEMO_ACCOUNT = {
  id: 'demo',
  password: 'farmflow2026',
};

// 데모 계정 로그인 이메일. 공개 계정이라 위치(GPS)를 저장하지 않고, 사진·연락처 화면에 안내를 띄운다(2026-11-30)
export const DEMO_EMAIL = `${DEMO_ACCOUNT.id}@farmflow.local`;
export const isDemoEmail = (email?: string | null): boolean =>
  !!email && DEMO_ACCOUNT.id.trim() !== '' && email.trim().toLowerCase() === DEMO_EMAIL;
export const DEMO_NO_LOCATION = '데모 계정은 위치를 저장하지 않아요';

export const hasDemoAccount = (): boolean =>
  DEMO_ACCOUNT.id.trim() !== '' && DEMO_ACCOUNT.password !== '';
