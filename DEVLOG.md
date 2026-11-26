# DEVLOG

작업한 날마다 아래에 이어서 기록한다. 최신 날짜가 아래로 간다.

---

## 2026-11-26 (`hajin/upgrade`)

Supabase 접속 정보가 없어서 실행 확인 없이 코드만 고친 날이다. 배포와 실제 동작 확인은 11/27로 미뤘다.

### 목적
- Gemini에 보내는 농장 정보를 줄인다(주소 제외).
- 비어 있던 "CCTV·방역일지 찾기" 카테고리가 실제로 답하게 한다.
- AI 답변이 진단처럼 읽히지 않도록 화면과 프롬프트 양쪽에 안전장치를 둔다.
- consultant-rag가 요청 body의 `userId`를 그대로 믿는 문제를 고친다.
- 답변 근거(참고한 지침)를 사용자에게 보여 준다.

### 바꾼 내용과 커밋

| 커밋 | 내용 | 파일 |
|---|---|---|
| `9d8b83b` | tsconfig에서 `supabase/functions` 제외, 기존 타입 에러 2개 수정 | `tsconfig.json`, `src/app/captured.tsx`, `src/app/register-camera.tsx` |
| `d900042` | Gemini 이미지 분석 프롬프트에서 주소·축사명 제거. 축종·두수만 보냄 | `src/lib/ai.ts`, `src/app/form-fill.tsx` |
| `b12ee60` | `multimodal` 카테고리를 `legal-rag`에 연결 | `src/app/qa-chat.tsx` |
| `d4207e0` | Q&A 화면 상단에 "AI 답변은 참고용" 배너 추가. 1588-4060, 1588-9060을 각각 `tel:` 링크로 연결 | `src/app/qa-chat.tsx` |
| `e00d392` | consultant-rag: JWT로 사용자 확인, 근거 기반 답변 규칙 추가, `sources`·`authenticated` 반환 | `supabase/functions/consultant-rag/index.ts` |
| `df67ce3` | consultant-rag 호출 때 세션 `access_token` 사용, "참고한 지침"과 비로그인 안내 표시, `nearbyAlerts` 의존성 수정 | `src/app/qa-chat.tsx` |

consultant-rag 응답 형식(변경 후):

```json
{ "answer": "...", "sources": [{ "source": "파일명.docx", "chunk": "..." }], "authenticated": true, "toolsUsed": ["records", "vector"] }
```

### 발견한 문제와 해결

**1. `npx tsc --noEmit` 에러 69개**
- 원인: 67개는 `tsconfig.json`의 `include: **/*.ts`에 `supabase/functions/`(Deno 코드)가 들어가서 났다. `Deno` 전역과 `esm.sh` import를 tsc가 알지 못한다. 나머지 2개는 클라이언트 코드에 원래 있던 에러다.
  - `captured.tsx`: 웹 전용 스타일 `whiteSpace`가 RN 스타일 타입에 없음
  - `register-camera.tsx`: p2p/rtsp 두 형태의 insert row가 유니온으로 추론되어 `insert()` 타입과 맞지 않음
- 해결: `tsconfig.json`에 `"exclude": ["node_modules", "supabase/functions"]`를 추가했다. Edge Function은 `deno check supabase/functions/<name>/index.ts`로 따로 검사한다. 클라이언트 2건은 `...({ whiteSpace: 'nowrap' } as any)`와 `const row: Record<string, unknown>`로 타입만 고쳤고 동작은 같다.
- 결과: tsc 에러 0개. `deno check`(consultant-rag)와 `npx expo export --platform web`도 통과했다.

**2. `nearbyAlerts` stale closure 버그**
- 원인: `qa-chat.tsx`의 `handleSend` `useCallback` 의존성 배열이 `[loading, category.id, addMessage]`였다. 인근 방역 공지(`nearbyAlerts`)는 화면이 뜬 뒤 비동기로 채워지는데, 콜백은 처음 만들어질 때의 빈 배열을 계속 쥐고 있었다. 그래서 화면에는 "인근 방역 공지 N건이 AI에 전달됨" 배너가 떠도 graph-rag에는 빈 배열이 갈 수 있었다.
- 해결: 의존성 배열에 `nearbyAlerts`를 추가했다.

**3. consultant-rag가 body의 `userId`를 그대로 신뢰**
- 원인: 클라이언트가 `{ question, userId }`를 anon 키로 보내면, 함수는 service role 키(RLS 우회)로 `records.user_id = userId`를 조회했다. 다른 사람의 UUID를 넣으면 그 사람의 방역 기록이 프롬프트에 들어가 답변으로 새어 나갈 수 있었다.
- 해결:
  - 서버: body의 `userId`를 무시한다. `Authorization: Bearer <token>`의 토큰을 `supabaseAdmin.auth.getUser(token)`으로 확인한 `user.id`로만 기록을 조회한다. 토큰이 없거나 anon 키이거나 검증에 실패하면 401을 주지 않고 기록 조회만 건너뛴다. 이때 지침 검색은 반드시 하고, 응답에 `authenticated: false`를 넣는다.
  - 클라이언트: consultant-rag를 호출할 때 `supabase.auth.getSession()`의 `access_token`을 Authorization에 넣는다. 세션이 없으면 anon 키를 쓴다. body에서는 `userId`를 뺐다. `authenticated: false`면 답변 아래에 "로그인하면 우리 농장 기록을 반영해 답변합니다"를 표시한다.

**4. 배포 사이트 JS 번들에 Gemini 키 노출**
- 확인: 기존 배포 사이트(farmflow-eight-rho.vercel.app)의 JS 번들에 `EXPO_PUBLIC_GEMINI_KEY` 값이 그대로 들어 있다.
- 원인: `EXPO_PUBLIC_*` 값은 빌드할 때 번들에 문자열로 박힌다. 클라이언트에서 Gemini를 직접 호출하는 `src/lib/ai.ts`(사진 분석)와 `src/lib/stt.ts`(음성 인식)가 이 키를 쓴다.
- 영향: 유료 키라 누구든 번들에서 꺼내 호출하면 키 소유자에게 과금된다.
- 조치: 키 소유자(정현욱)에게 재발급과 사용 제한을 요청했다. 이미 배포된 번들에 남은 키는 재발급해야 무효가 된다.
- 대응 계획: 새 Vercel 배포 전에 두 Gemini 호출을 Edge Function으로 옮기고, 클라이언트에서 `EXPO_PUBLIC_GEMINI_KEY`를 없앤다. 키는 Edge Function 시크릿 `GEMINI_KEY`로만 둔다.

### 그 밖에 확인한 것
- `hajin/upgrade` 브랜치가 없어서 `main`(`0651381`)에서 새로 만들었다.
- `node_modules`가 없어서 `npm install`을 먼저 했다.
- `legal-rag`는 아직 `sources`를 반환하지 않는다. "참고한 지침"은 consultant 카테고리에서만 보인다.

### 배포 순서 주의
새 Vercel 배포는 Gemini 키를 서버로 옮긴 뒤에 한다(문제 4).

클라이언트는 이제 consultant-rag에 `userId`를 보내지 않는다. 함수보다 클라이언트(Vercel)가 먼저 배포되면, 지금 배포된 구버전 함수가 기록 없이 답한다. **Edge Function을 먼저 배포한 뒤 `main`에 머지한다.**

### 11/27 배포·테스트 체크리스트

최우선(새 Vercel 배포 전에 끝낼 것)
- [ ] Gemini 키 서버 이전: `ai.ts` 사진 분석과 `stt.ts` 음성 인식을 Edge Function으로 옮기고, 클라이언트 코드와 Vercel 환경변수에서 `EXPO_PUBLIC_GEMINI_KEY` 제거. 재발급된 키는 `supabase secrets set GEMINI_KEY=...`로만 등록

배포
- [ ] `supabase link` 후 `supabase functions deploy consultant-rag`
- [ ] `verify_jwt` 기본값(on)에서 사용자 JWT와 anon 키가 둘 다 게이트웨이를 통과하는지 확인
- [ ] `SUPABASE_ANON_KEY` 시크릿 확인. 새 `sb_publishable_...` 키를 쓰는 프로젝트라면 클라이언트 `.env` 값과 같은 키인지 확인

consultant-rag
- [ ] 로그인 상태에서 "우리 농장 소독 기록 어때?"를 물었을 때 본인 기록이 반영되고 `authenticated: true`가 오는지
- [ ] curl로 body에 다른 사람의 `userId`를 넣어도 그 사람 기록이 섞이지 않는지
- [ ] JWT 없이 호출하면 기록 없이 답하고 `authenticated: false`가 오는지
- [ ] 비로그인 화면에서 답변 아래에 로그인 안내가 뜨는지
- [ ] `search_legal_docs`가 `source` 컬럼을 반환하는지(마이그레이션에 없으므로 대시보드에서 확인). "참고한 지침"의 파일명과 내용이 제대로 보이는지
- [ ] 자료에 없는 질문에 "제공된 자료로는 확인하기 어렵습니다"로 답하는지
- [ ] "돼지가 열이 나요" 같은 질문에 진단하지 않고 신고·수의사 상담을 안내하는지

클라이언트
- [ ] CCTV·방역일지 카테고리 추천 질문 4개의 답변 품질(legal-rag 프롬프트가 보상금 위주임)
- [ ] 안내 배너가 보이는지, 전화 링크 두 개가 모바일 웹에서 동작하는지
- [ ] 감염 전파 카테고리에서 인근 공지 배너가 뜬 뒤 질문하면 graph-rag 요청에 `nearbyAlerts`가 들어가는지(네트워크 탭)
- [ ] 방역일지 자동 채우기에서 사진 분석이 동작하는지, Gemini 요청에 주소가 빠졌는지
