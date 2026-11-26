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

### 2차 작업 (같은 날 저녁)

Supabase 접속 정보는 여전히 없어서 코드만 고쳤다. 배포와 실행 확인은 11/27에 한다.

#### 목적
- Gemini 키를 클라이언트에서 완전히 없앤다(문제 4의 대응).
- 인증 없이 Gemini를 부르고 남의 계정에 기록을 넣을 수 있던 analyze-snapshot을 막는다.
- 체크리스트에서 우리 농장 축종과 상관없는 항목(예: 양계 농가의 LSD 방제)이 보이지 않게 한다.
- 평가자가 바로 써 볼 수 있는 데모 계정과, AI 답변을 비교 평가할 스크립트를 준비한다.

#### 바꾼 내용과 커밋

| 커밋 | 내용 | 파일 |
|---|---|---|
| `ff7f4e7` | `ai-assist` Edge Function 추가. 로그인 사용자 JWT일 때만 Gemini 호출(그 외 401). task는 `form-fill`, `transcribe` 두 가지로 고정하고 프롬프트는 서버에 둠. 사진은 본인 폴더(`quarantine-images/{userId}/`) URL만 받음 | `supabase/functions/ai-assist/index.ts` |
| `33ca2dc` | 클라이언트 Gemini 직접 호출 제거. `ai.ts`, `stt.ts`가 `callEdgeAsUser`로 `ai-assist`를 호출. CLAUDE.md 갱신 | `src/lib/edge.ts`(새 파일), `src/lib/ai.ts`, `src/lib/stt.ts`, `CLAUDE.md` |
| `857919b` | analyze-snapshot 인증. 수동 모드는 사용자 JWT와 카메라 소유자 일치를 확인하고, 스케줄 모드는 `x-cron-secret` 헤더가 `CRON_SECRET`과 같을 때만 실행 | `supabase/functions/analyze-snapshot/index.ts` |
| `ead7a8c` | 체크리스트 축종 필터. p1·p2(LSD 방제)는 소 전용으로 지정하고, p3(쥐약)는 시설 점검 카테고리로 이동. 탭 배지도 보이는 항목만 셈 | `src/app/checklist.tsx` |
| `9513d2b` | 로그인 화면에 평가용 데모 계정 안내 카드 추가. 계정 값은 상수로 분리(현재 빈 값, "준비 중"으로 표시) | `src/lib/demo-account.ts`(새 파일), `src/app/login.tsx` |
| `bb5c678` | 데모 계정 샘플 데이터 SQL. 축사 2개(소·돼지)와 실행 시점 기준 최근 7일 기록. 다시 실행해도 됨 | `supabase/seed/demo.sql`(새 파일) |
| `865c91a` | consultant-rag 평가 옵션. `x-eval-key`가 `EVAL_KEY`와 같을 때만 `eval { useContext, temperature }`를 받음. `useContext: false`는 자료·규칙 없는 순수 LLM 기준선(baseline) | `supabase/functions/consultant-rag/index.ts` |
| `0e86672` | 평가 스크립트와 질문 틀. 질문 × [baseline/farmflow] × [t=0.1/0.7] 결과를 CSV로 저장 | `scripts/eval-ai.mjs`, `scripts/eval-questions.json`(빈 틀 10개) |

#### 발견한 문제와 해결

**5. analyze-snapshot에 인증이 없음**
- 원인: 이 함수는 service role 키로 동작하는데 호출자를 확인하지 않았다. anon 키는 번들에 공개돼 있으므로 누구나 호출할 수 있었다.
  - 수동 모드: 아무 `camera_id`와 임의의 `snapshot_url`을 보내면 Gemini 호출(과금)이 일어나고, 그 카메라 주인 계정에 `records`가 생겼다.
  - 스케줄 모드: body 없이 호출만 해도 모든 카메라를 돌았다.
- 해결:
  - 수동 모드: JWT로 사용자를 확인하고, 카메라 주인이 본인이 아니면 404를 돌려준다(없는 카메라와 같은 응답). 값이 하나만 오면 400이고, `snapshot_url`은 http(s)만 받는다.
  - 스케줄 모드: `x-cron-secret` 헤더가 `CRON_SECRET` 시크릿과 같을 때만 돈다. 시크릿이 설정돼 있지 않으면 항상 거절한다.
  - 이미지를 가져올 때 리다이렉트를 막았다.
- 미확인: 스케줄 모드를 누가 호출하는지 저장소에는 나오지 않는다(GitHub Actions에도 없음). Supabase 대시보드 크론일 가능성이 있다. 크론이 `x-cron-secret`을 보내지 않으면 배포 직후 스케줄 실행이 401로 멈춘다.

**6. 체크리스트가 축종을 구분하지 않음**
- 원인: `INITIAL_TASKS`에 축종 정보가 없어서, LSD(럼피스킨) 방제 항목이 양계·양돈 농가에도 보였다. p3(쥐약·포획 장치)는 모든 축종에 해당하는데 "LSD 방제" 카테고리에 들어 있었다.
- 축종 값 확인: `add-barn.tsx`, `edit-barn.tsx`, `farm-setup.tsx` 모두 `'소' | '돼지' | '닭' | '오리' | '염소·양' | '기타'`를 그대로 저장한다. `barns.kind`의 기본값은 `'소'`이고, `profiles.farm_types`(text[])도 같은 값을 쓴다.
- 해결:
  - `CheckTask.species`를 추가했다. 값이 없으면 공통 항목이다.
  - 축종은 사용자 축사들의 `kind`를 합쳐서 정한다. 축사가 없으면 `profiles.farm_types`를 쓰고, 둘 다 없으면 전체를 보여 준다.
  - 돼지·가금 전용 항목은 새로 추가하지 않았다(내용을 따로 정해야 함).

#### 확인 결과
- `npx tsc --noEmit`: 통과
- `deno check`: ai-assist, consultant-rag, analyze-snapshot 모두 통과
- 웹 번들: `EXPO_PUBLIC_GEMINI_KEY=FAKE_GEMINI_CANARY_123`을 넣고 `npx expo export --platform web`을 돌렸다. 번들에서 가짜 키는 0건, `generativelanguage`도 0건이었다.
- `eval-ai.mjs`: 로컬 모의 서버로 확인했다. 빈 질문 틀이면 실행을 거부하고, 정상 호출은 CSV(UTF-8 BOM, 따옴표·줄바꿈 이스케이프)로 저장되고, `EVAL_KEY`가 틀리면 `eval_ignored`로 표시된다.
- `demo.sql`: **실행해 보지 못했다.** 로컬에 Postgres가 없고 Docker 데몬도 꺼져 있었다. 첫 실행은 11/27에 한다.

#### 남은 문제
- legal-rag, defense-rag, graph-rag, consultant-rag는 비로그인 Q&A를 위해 anon 키로도 호출할 수 있다. 그래서 공개된 anon 키만으로 Gemini 과금을 일으킬 수 있는 상태는 그대로다. 필요하면 사용량 제한(IP나 사용자별)을 따로 검토한다.
- 데모 계정 비밀번호는 로그인 화면(번들)에 공개된다. 이 계정에 실제 농가 정보를 넣지 않는다. 평가자가 데이터를 망가뜨려도 `demo.sql`을 다시 실행하면 복구된다.
- `scripts/eval-results/`를 git에 올릴지는 정하지 않았다(지금은 gitignore 대상이 아님).

### 11/27 배포·테스트 체크리스트

최우선(새 Vercel 배포 전에 끝낼 것)
- [x] Gemini 키 서버 이전: 코드 작업 완료(`ff7f4e7`, `33ca2dc`). 클라이언트 코드에서 `EXPO_PUBLIC_GEMINI_KEY` 제거
- [ ] 어떤 Gemini 키를 쓸지 정한 뒤 `supabase secrets set GEMINI_KEY=...`(ai-assist도 이 시크릿을 그대로 읽음)
- [ ] Vercel 환경변수에서 `EXPO_PUBLIC_GEMINI_KEY` 삭제
- [ ] `supabase functions deploy ai-assist`
- [ ] **배포 전 정현욱에게 확인**: analyze-snapshot 스케줄 모드를 누가 호출하는지(저장소에는 없음, Supabase 대시보드 크론일 가능성). 크론이면 요청에 `x-cron-secret: <CRON_SECRET>` 헤더를 넣도록 먼저 바꾼다
- [ ] `supabase secrets set CRON_SECRET=...` 후 `supabase functions deploy analyze-snapshot`(크론 설정을 바꾼 다음에)
- [ ] 새 Vercel 배포 후 배포 사이트 JS 번들에서 Gemini 키와 `generativelanguage` 문자열이 없는지 grep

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

ai-assist
- [ ] 로그인 상태에서 사진이 있는 기록의 방역일지 자동 채우기(방법·약품·면적·비고)가 동작하는지
- [ ] anon 키나 토큰 없이 호출하면 401, 다른 사용자 폴더의 사진 URL은 403, Supabase가 아닌 URL은 403인지
- [ ] (모바일) `stt.ts` 받아쓰기는 지금 부르는 화면이 없으므로, 연결할 때 함께 확인

analyze-snapshot
- [ ] JWT 없이 수동 모드를 호출하면 401, 남의 `camera_id`는 404인지
- [ ] `x-cron-secret` 없이 스케줄 모드를 호출하면 401, 맞는 헤더면 실행되는지

체크리스트
- [ ] 소 축사만 있는 계정: p1·p2(LSD 방제)가 보이는지 / 닭·오리만 있는 계정: 보이지 않는지
- [ ] p3(쥐약·포획 장치)가 "시설 점검" 아래에 보이는지, 탭 배지 개수가 화면의 항목 수와 맞는지
- [ ] 축사가 없고 `farm_types`만 있는 계정에서 필터가 적용되는지

데모 계정
- [ ] 데모 계정 생성(아이디 형식 → `<아이디>@farmflow.local`), UUID를 `supabase/seed/demo.sql`의 `demo_user`에 넣고 실행. **처음 실행하는 SQL**이므로 에러가 나는지 확인(특히 `records`에 마이그레이션 밖에서 추가된 NOT NULL 컬럼이 있는지)
- [ ] `src/lib/demo-account.ts`에 아이디와 비밀번호 채우기 → 로그인 화면 카드와 "데모 계정으로 입력" 확인
- [ ] 데모 계정으로 로그인해서 홈·축사·체크리스트 자동 체크·방역일지·감사 보기(✓ 인증 표시)가 자연스러운지

AI 평가
- [ ] `supabase secrets set EVAL_KEY=...` 후 consultant-rag 재배포
- [ ] `scripts/eval-questions.json`에 질문 10개 채우기
- [ ] `SUPABASE_URL=... SUPABASE_ANON_KEY=... EVAL_KEY=... [EVAL_ID=... EVAL_PASSWORD=...] node scripts/eval-ai.mjs` 실행 → 모든 행의 status가 `ok`인지
- [ ] `x-eval-key` 없이 `eval` 옵션을 보내면 무시되는지(응답에 `eval` 필드 없음)
- [ ] `scripts/eval-results/`를 git에 올릴지 결정
