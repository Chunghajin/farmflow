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
- [ ] `supabase link` 후 함수 배포. **순서는 아래 2026-11-27 섹션의 "배포 순서"를 따른다**(클라이언트 먼저)
- [ ] `verify_jwt` 기본값(on)에서 사용자 JWT와 anon 키가 둘 다 게이트웨이를 통과하는지 확인
- [ ] `SUPABASE_ANON_KEY` 시크릿 확인. 새 `sb_publishable_...` 키를 쓰는 프로젝트라면 클라이언트 `.env` 값과 같은 키인지 확인

consultant-rag
- [ ] 로그인 상태에서 "우리 농장 소독 기록 어때?"를 물었을 때 본인 기록이 반영되는지
- [ ] curl로 body에 다른 사람의 `userId`를 넣어도 그 사람 기록이 섞이지 않는지
- [ ] ~~JWT 없이 호출하면 기록 없이 답하고 `authenticated: false`가 오는지~~ → 11/27 변경으로 401이 맞음(아래 "Q&A 로그인 필수"에서 확인)
- [ ] ~~비로그인 화면에서 답변 아래에 로그인 안내가 뜨는지~~ → 안내 제거됨(11/27)
- [ ] `search_legal_docs`가 `source` 컬럼을 반환하는지(마이그레이션에 없으므로 대시보드에서 확인). "참고한 지침"의 파일명과 내용이 제대로 보이는지
- [ ] 자료에 없는 질문에 "제공된 자료로는 확인하기 어렵습니다"로 답하는지
- [ ] "돼지가 열이 나요" 같은 질문에 진단하지 않고 신고·수의사 상담을 안내하는지

클라이언트
- [ ] CCTV·방역일지 카테고리 추천 질문 4개의 답변 품질. 11/27부터 전용 프롬프트(`category: 'multimodal'`)를 쓰므로 보상금 얘기 없이 기록 의무에 답하는지, 자료에 없으면 "확인하기 어렵습니다"로 답하는지
- [ ] 법령·보상금 카테고리 답변이 이전과 같은지(`category` 없음/`legal` → 기존 프롬프트)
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
- [x] `scripts/eval-questions.json`에 질문 10개 채우기(11/27, `4b25ab8`)
- [ ] 평가 직전에 `demo.sql`을 다시 실행해 NOTICE로 나오는 q01 정답(오늘 미완료 필수 항목)과 q03 정답 날짜를 기록
- [ ] `SUPABASE_URL=... SUPABASE_ANON_KEY=... EVAL_KEY=... EVAL_ID=... EVAL_PASSWORD=... node scripts/eval-ai.mjs` 실행(로그인 정보 필수) → 40행 모두 status `ok`인지
- [x] ~~블라인드 채점용 사본 만들기~~ → `eval-ai.mjs`가 자동 생성(`5fa1ceb`)
- [ ] 채점자에게는 `eval-<시각>-blind.csv`만 전달하고, 채점이 끝난 뒤 `-key.csv`로 맞춰 보기
- [ ] `x-eval-key` 없이 `eval` 옵션을 보내면 무시되는지(응답에 `eval` 필드 없음)
- [ ] `scripts/eval-results/`를 git에 올릴지 결정

Q&A 로그인 필수 (11/27 추가)
- [ ] graph-rag·legal-rag·defense-rag·consultant-rag를 anon 키로 curl 호출하면 모두 401인지(Gemini 호출 전에 끊기는지: 함수 로그에서 Gemini 요청이 없어야 함)
- [ ] 로그인 상태에서 Q&A 5개 카테고리(감염 전파, 법령·보상금, 방역 도우미, 과태료, CCTV·방역일지)가 모두 답하는지
- [ ] 세션이 만료된 상태에서 질문하면 "로그인이 만료되었어요…" 안내가 뜨는지

consultant-rag 농장 context (11/27 추가)
- [ ] 데모 계정으로 q01("오늘 아직 못 한 방역 항목…")을 물었을 때, 앱 체크리스트 화면의 오늘 미완료 항목·seed NOTICE의 q01 정답과 같은 항목을 말하고, 소독조 농도·전실 소독(감액 20%)을 먼저 말하는지
- [ ] q03("이번 주에 출입 차량 소독 기록이 빠진 날…")에 seed의 누락일(실행일 기준 3일 전) 하나만 답하는지
- [ ] 닭·오리만 있는 계정에서 LSD 방제 항목이 context에 들어가지 않는지(함수 로그나 답변으로 확인)
- [ ] 답변에 축사명·주소가 나오지 않는지(context에 축종·두수만 넣음)

## 2026-11-27 (`hajin/upgrade`)

이번에도 Supabase 접속 정보 없이 코드만 고쳤다. 11/26 저녁 작업에 이어 자정을 넘겨 진행했다.

### 목적
- 방역 도우미가 "오늘 뭘 먼저 해야 하나"에 우리 농장 기준으로 답하게 한다(평가 문항 q01, q10).
- 평가 문항 q03의 정답이 하나로 정해지도록 데모 seed를 고친다.
- 공개된 anon 키로 Gemini 비용을 일으킬 수 있는 남은 경로(RAG 함수 3개)를 막는다(11/26 2차 "남은 문제" 첫 항목).

### 바꾼 내용과 커밋

| 커밋 | 내용 | 파일 |
|---|---|---|
| `267b742` | 체크리스트 정의·완료 판정을 공유 모듈로 분리. 앱과 consultant-rag가 같은 기준을 씀 | `supabase/functions/_shared/checklist.ts`(새 파일), `src/app/checklist.tsx` |
| `b455dba` | 공용 인증 모듈 추가. legal-rag·defense-rag·graph-rag를 로그인 필수로(없으면 401) | `supabase/functions/_shared/auth.ts`(새 파일), `legal-rag`, `defense-rag`, `graph-rag` |
| `55da358` | consultant-rag를 로그인 필수로 통일. 축종·두수, 체크리스트 현황, 최근 7일 날짜별 기록을 context로 추가 | `supabase/functions/consultant-rag/index.ts` |
| `3012f97` | Q&A 모든 카테고리 호출에 세션 access_token 사용. 비로그인 안내 제거 | `src/app/qa-chat.tsx` |
| `4569764` | 데모 seed: 실행일 기준 3일 전 차량 소독 기록만 뺌(q03 정답). 시각을 KST 날짜 기준으로 고정 | `supabase/seed/demo.sql` |
| `4b25ab8` | 평가 질문 10개·채점 기준표 추가. 평가 스크립트를 로그인 필수로, CSV에 `condition_id`·`notes` 열 추가 | `scripts/eval-questions.json`, `scripts/eval-rubric.md`(새 파일), `scripts/eval-ai.mjs` |
| `7255378` | CLAUDE.md에 공유 모듈·인증 방식·평가 구성 반영 | `CLAUDE.md` |

### q03 정답 기준 (데모 seed)
- 차량(사료 차량 출입·차량 소독) 기록은 최근 7일 중 매일 있고, **seed 실행일 기준 3일 전(KST) 하루만 없다.**
- 예: 2026-11-27(금)에 실행하면 **2026-11-24(화)**만 차량 기록이 없다.
- 날짜가 실행일에 따라 바뀌므로, 평가 직전에 `demo.sql`을 다시 실행하고 끝에 출력되는 NOTICE("q03 정답: 차량 기록이 없는 날 = …")를 채점표에 적는다.
- 3일 전에도 소독·건강 점검·교육 기록은 있다. 그래서 "그날 아무 기록도 없다"가 아니라 "차량 기록만 없다"고 답해야 정답이다.

### 발견한 문제와 해결

**7. 체크리스트 정의가 클라이언트에만 있음**
- 원인: 항목 정의(`INITIAL_TASKS`)와 완료 판정이 `checklist.tsx` 안에만 있었다. consultant-rag에 같은 내용을 복사하면 앱 화면과 AI 답변의 기준이 어긋날 수 있다.
- 해결: `supabase/functions/_shared/checklist.ts`로 옮겼다(Supabase CLI가 지원하는 `_shared` 폴더). 클라이언트는 `../../supabase/functions/_shared/checklist`, Edge Function은 `../_shared/checklist.ts`로 import한다. 이 파일에는 외부 import와 플랫폼 전역을 쓰지 않는다.
- 검증: 옛 정의와 기계적으로 비교해 30개 항목과 `AUTO_CHECK_MAP`이 일치했다. 옛 화면 로직과 새 `computeAutoCheckedIds`를 무작위 기록 2만 건으로 비교해 KST와 UTC에서 결과가 완전히 일치했다. 미국 동부 시간에서는 서머타임이 바뀌는 날 주변에서만 7건이 달랐는데, 한국은 서머타임이 없어 영향이 없다. 웹 빌드 번들에도 공유 모듈이 들어간 것을 확인했다.

**8. consultant-rag의 날짜가 UTC 기준**
- 원인: Edge Function 런타임은 UTC다. 기록 날짜를 `toLocaleDateString('ko-KR')`로 만들어서, 한국 시간 00~09시 기록은 하루 전 날짜로 표시될 수 있었다. 최근 기록도 15건으로 잘려서 데모 seed(7일 24건)에서는 4일 전 이전이 보이지 않았다. 이대로면 q03에 정확히 답할 수 없다.
- 해결: 날짜와 기간(오늘, 이번 주 월요일부터, 이번 달)을 KST로 계산한다. 기록은 최근 7일을 날짜별로 모두 보여 주고, 기록이 없는 날은 "기록 없음"으로 적는다.

**9. 데모 seed의 차량 기록이 격일**
- 원인: 11/26 seed는 차량 기록을 격일로 넣어서 1·3·5일 전이 모두 비어 있었다. 그러면 q03 정답이 하루로 정해지지 않는다. 기록 시각도 "현재 − N일 − M시간"이라, 새벽에 실행하면 한국 날짜가 하루 밀렸다.
- 해결: 차량 기록을 매일 넣고 3일 전만 뺐다. 시각은 "N일 전 00:00(KST) + 하루 중 시각"으로 고정했다.

**10. RAG 함수가 anon 키로 호출 가능 (11/26 2차 "남은 문제" 해결)**
- 해결: `_shared/auth.ts`의 `requireUser`로 graph-rag·legal-rag·defense-rag·consultant-rag 모두 Gemini를 부르기 전에 사용자 JWT를 확인한다. 없으면 401이다. 앱은 로그인해야 Q&A 화면에 들어갈 수 있어 사용자 쪽 불편은 없다.
- consultant-rag의 "비로그인이면 기록만 건너뛰고 답하기"(11/26)와 응답의 `authenticated` 필드, 앱의 "로그인하면 우리 농장 기록을 반영해 답변합니다" 안내는 모두 없앴다.

### consultant-rag context 구성 (변경 후)
- 항상 넣음: 우리 농장 정보(축종별 두수 합계, 축사가 없으면 `profiles.farm_types`), 체크리스트 현황(일간·주간·월간별 완료/미완료, 필수·감액 위험 표시)
- 질문에 따라 넣음: 최근 7일 날짜별 기록, 지침 검색(`sources`로도 반환), KAHIS 발생 정보
- 넣지 않음: 축사명·주소
- 체크리스트 기준은 앱과 같다. 다만 앱 기기에만 저장되는 두 값은 서버가 알 수 없다. 외국인 근로자 고용 여부는 앱 기본값처럼 "없음"으로 보고 근로자 항목을 빼고, f1(CCTV 육안 확인) 수동 체크는 반영하지 않는다. "오늘 차량 출입 없음"은 앱이 `차량없음` 기록을 남기므로 서버도 반영한다.

### 확인 결과
- `npx tsc --noEmit`: 통과
- `deno check`: consultant-rag, legal-rag, defense-rag, graph-rag, ai-assist, analyze-snapshot 모두 통과
- 웹 빌드(`npx expo export --platform web`): 성공. 가짜 Gemini 키 0건, `generativelanguage` 0건
- consultant-rag의 context 생성 함수: seed와 같은 모양의 데이터로 Deno에서 실행했다. 3일 전만 차량 기록이 비고, 닭 농가에서는 LSD 항목이 빠지고, `checklist_item` 기록은 그 항목만 완료로 잡혔다.
- `eval-ai.mjs`: 실제 질문 파일로 모의 서버에 40회 호출해 모두 `ok`가 나왔고, `condition_id` 4가지가 기준표의 조건 이름과 일치했다. 로그인 정보가 없으면 실행을 거부한다.
- `demo.sql`: 여전히 **실행해 보지 못했다**(로컬 DB 없음).

### 배포 순서 (11/26의 "함수 먼저"를 대체)
지금 배포된 클라이언트는 RAG 함수를 anon 키로 부른다. 새 함수부터 배포하면 그 순간부터 Q&A가 모두 401로 멈춘다. 반대로 새 클라이언트는 사용자 JWT를 보내고, 지금 배포된 함수들은 JWT를 확인하지 않을 뿐 받아들이므로 클라이언트를 먼저 올려도 문제가 없다.
1. 시크릿: `GEMINI_KEY`(어떤 키를 쓸지 결정), `CRON_SECRET`, `EVAL_KEY`
2. `supabase functions deploy ai-assist`(새 함수라 기존 동작에 영향 없음)
3. Vercel에 새 클라이언트 배포(`main` 머지). 배포 사이트 번들에서 Gemini 키 grep
4. `graph-rag`, `legal-rag`, `defense-rag`, `consultant-rag` 배포(`_shared`가 함께 묶임)
5. 정현욱에게 analyze-snapshot 스케줄 호출 주체를 확인하고 크론 헤더를 바꾼 뒤 `analyze-snapshot` 배포

### 남은 문제
- ~~`scripts/eval-questions copy.json`이 커밋되지 않은 채 남아 있다~~ → 삭제함(아래 추가 작업)
- 돼지·가금 전용 체크리스트 항목(ASF 울타리, 가금 방조망 등)은 아직 없다. 내용을 정하면 `_shared/checklist.ts`에 `species`를 달아 추가한다.

### 추가 작업 (같은 날)

#### 바꾼 내용과 커밋

| 커밋 | 내용 | 파일 |
|---|---|---|
| `9a10d76` | 데모 seed에서 오늘 소독 기록만 뺌(q01 정답 기준). 실행 끝에 q01 정답(오늘 미완료 필수 항목)을 q03 정답과 함께 출력 | `supabase/seed/demo.sql` |
| `b1f5abf` | 기준표의 블라인드 채점 안내 보강, seed 기준 정답 표(q01·q03) 추가. q01 expected를 seed 기준으로 수정 | `scripts/eval-rubric.md`, `scripts/eval-questions.json`, `scripts/eval-ai.mjs`(주석) |
| 커밋 없음 | `scripts/eval-questions copy.json` 삭제(커밋된 적 없는 파일) | — |

#### q01 정답 기준 (데모 seed)
- 오늘(seed 실행일) **소독 기록만** 일부러 넣지 않는다. 오늘 가축 건강 점검과 차량 기록은 있으므로 q03 정답(3일 전 하루만 차량 기록 없음)은 그대로다.
- 그래서 오늘 미완료 필수 항목은 감액 위험이 큰 순으로 다음과 같다.
  1. 소독조 소독액 농도 확인(감액 위험 20%)
  2. 전실(前室) 소독 현황 점검(감액 위험 20%)
  3. 출입구 소독시설 가동 기록
  4. CCTV 정상 작동 확인
  5. 소독 일지 작성
- CCTV 정상 작동 확인(f1)은 기록 type으로 자동 체크되지 않는 항목이다. 앱에서 수동으로 체크해도 서버에는 저장되지 않아서 항상 미완료로 나온다.
- 축사 내부 분무 소독 같은 필수가 아닌 미완료 항목은 정답 목록에 넣지 않았다.
- seed는 실행 끝에 이 목록을 실제로 넣은 기록에서 계산해 NOTICE로 출력한다. 판정용 항목 표는 `_shared/checklist.ts`의 일간 필수 항목과 `AUTO_CHECK_MAP`을 옮긴 것이다. 10개 항목을 기계적으로 대조해 제목·감액률·매핑이 일치하는 것을 확인했다. 체크리스트 항목을 바꾸면 seed의 표도 같이 고쳐야 한다.

#### 블라인드 채점 보강
- 숨길 열: 조건 열(`condition_id`, `condition`, `use_context`, `temperature`), `sources`, `tools_used`, `latency_ms`
  - `sources`와 `tools_used`는 farmflow 조건에서만 값이 있어서 보이면 조건이 드러난다.
  - `latency_ms`는 farmflow가 검색을 거쳐 더 느려서 조건을 짐작할 수 있다.
- CSV는 질문마다 조건 순서대로 저장되므로 행을 섞은 사본으로 채점한다.

#### 확인 결과
- `demo.sql`: 여전히 **실행해 보지 못했다**(로컬 DB 없음). 첫 실행 때 NOTICE 두 줄(q01, q03 정답)이 나오는지 확인한다.
- `eval-ai.mjs`: `node --check` 통과(주석만 바뀜)
- tsc·deno check: 이번 변경은 SQL·JSON·Markdown·주석뿐이라 대상 코드가 없다. 앞선 11/27 작업의 확인 결과가 그대로 유효하다.

### 추가 작업 2 (같은 날)

| 커밋 | 내용 | 파일 |
|---|---|---|
| `5fa1ceb` | 평가 스크립트가 블라인드 채점 사본과 정답 키 파일을 함께 생성. 기준표 안내 수정 | `scripts/eval-ai.mjs`, `scripts/eval-rubric.md` |
| `2dbcf31` | CLAUDE.md에 작업 규칙 추가: 응답은 한국어로, 작업마다 DEVLOG 기록 | `CLAUDE.md` |

#### 평가 결과 파일 (`scripts/eval-results/`)
- `eval-<시각>.csv`: 조건이 모두 들어 있는 전체 결과. 채점이 끝날 때까지 채점자에게 주지 않는다.
- `eval-<시각>-blind.csv`: 블라인드 채점용
  - 빠진 열: 조건 열(`condition_id`, `condition`, `use_context`, `temperature`), `sources`, `tools_used`, `latency_ms`, `status`, `error`
  - 행 순서: 무작위로 섞었다(crypto.randomInt 기반 Fisher–Yates).
  - `answer_id`(A01~A40): 섞은 순서대로 매겨서 id로도 조건을 짐작할 수 없다.
  - 채점 칸: 기준별 빈 칸(정확성, 근거제시, 환각억제, 농장맞춤성, 안전(q04), 채점메모)
- `eval-<시각>-key.csv`: 정답 키. `answer_id`별 질문·조건과 숨긴 열 전부. 채점 후 `answer_id`로 blind 파일과 맞춰 본다.

#### 확인 결과
- 모의 서버로 실제 질문 파일 40회 호출: 세 파일 모두 40행
- 블라인드 파일에 조건을 드러내는 열이 없음
- 행 순서가 원래 순서와 다름
- 정답 키로 맞추면 질문·조건별 답변이 원래 결과와 정확히 일치

#### 남은 문제
- 답변 문체로 조건을 짐작할 수 있다. 예를 들어 baseline은 마크다운 기호를 쓰고 farmflow는 금지돼 있다. 답변 내용을 고치면 평가가 왜곡되므로 손대지 않았고, 기준표에 "짐작이 되더라도 기준표대로만 채점"을 적었다.

Gemini 429 처리 (11/27 추가 작업 3)
- [ ] Gemini 한도를 넘겼을 때(또는 잘못된 키로 429를 재현할 수 없으면, 짧은 시간에 연속 호출) 각 함수가 HTTP 429와 `{ code: 'rate_limited' }`를 돌려주는지
- [ ] Q&A 화면에 "지금 요청이 많아요. 잠시 후 다시 시도해 주세요."가 뜨고, 다른 오류("지금 연결이 어려워요…")와 구분되는지
- [ ] 평가 스크립트 실행 중 429가 나면 해당 행 status가 `http_429`로 남는지(이 경우 `--delay`를 늘려 다시 실행)
- [ ] `realtime-notices` 배포 후 홈 공지가 그대로 보이는지(429면 요약 대신 본문 앞부분, 응답에 `rateLimited: true`)

제출
- [ ] README.md의 배포 URL·데모 계정 칸 채우기

### 추가 작업 3 (같은 날)

| 커밋 | 내용 | 파일 |
|---|---|---|
| `afeb7fd` | Gemini 429를 다른 오류와 구분해 처리. 모든 Gemini 호출 함수가 HTTP 429 + `code: 'rate_limited'`로 응답하고, Q&A 화면은 "지금 요청이 많아요…"로 안내 | `supabase/functions/_shared/gemini.ts`(새 파일), Gemini를 부르는 함수 7개, `src/lib/edge.ts`, `src/app/qa-chat.tsx` |
| `81958ed` | legal-rag에 CCTV·방역일지(multimodal) 전용 프롬프트 추가. `body.category`로 분기하고 legal은 기존 그대로 | `supabase/functions/legal-rag/index.ts`, `src/app/qa-chat.tsx` |
| `45b885c` | 제출용 README 작성(교수님·다른 조 평가자 대상). 배포 URL·데모 계정 칸은 비워 둠 | `README.md`(새 파일) |

#### 429 처리 방식
- `_shared/gemini.ts`의 `assertGeminiOk`는 Gemini 응답이 429면 `GeminiRateLimitError`를 던진다. 그 밖의 실패는 기존처럼 일반 오류다.
- 각 핸들러는 이 오류를 잡아 `rateLimitResponse`로 응답한다: HTTP 429, `{ error: "지금 요청이 많아요. 잠시 후 다시 시도해 주세요.", code: "rate_limited" }`. Gemini가 `Retry-After`를 주면 그대로 전달한다.
- 함수별 처리
  - legal-rag, graph-rag, consultant-rag, ai-assist: 생성·임베딩 호출 모두 대상
  - defense-rag: 관련성 평가·질의 재작성 같은 보조 단계도 429면 바로 멈춘다(다음 호출도 실패할 것이므로). 그 밖의 실패는 기존처럼 대체값으로 넘어간다.
  - analyze-snapshot: 429면 남은 카메라 처리를 멈추고, 지금까지의 결과와 함께 429를 돌려준다.
  - realtime-notices: 홈 화면 공지 목록이 비면 안 되므로 실패로 돌려주지 않는다. 요약만 본문 앞부분으로 대체하고 응답에 `rateLimited: true`를 붙인다.
- 클라이언트: `edge.ts`의 `callEdgeAsUser`가 429를 `EdgeRateLimitError`로 던진다. qa-chat은 이 오류, 로그인 만료(401), 그 밖의 오류를 서로 다른 문구로 안내한다. 사진 자동 채우기(`ai.ts`)는 기존처럼 조용히 건너뛴다.
- 확인: Deno에서 429(`Retry-After` 있음/없음), 500, 200 응답으로 공용 모듈을 직접 실행했다. 429만 HTTP 429 응답이 되고 500은 일반 오류로 남았다.

#### multimodal 전용 프롬프트
- `legal-rag`가 `body.category`를 받는다. `multimodal`이면 새 프롬프트를 쓰고, 값이 없거나 다른 값이면 기존 legal 프롬프트를 그대로 쓴다. 기존 프롬프트 본문은 한 글자도 바꾸지 않았다.
- 초점은 방역일지(소독 기록) 작성 항목, CCTV 설치·영상 보관 기준, 출입자·출입 차량 기록 의무다. 보상금·과태료는 질문이 직접 묻지 않으면 다루지 않는다.
- 근거가 없으면 "제공된 자료로는 확인하기 어렵습니다"로 답하는 규칙은 consultant-rag와 같다. 기존 legal 프롬프트처럼 법령 수치를 박아 두지 않았다. 자료에 있을 때만 수치를 말하게 하려는 것이다.
- 지침 검색이 기록 의무 문서를 찾도록, multimodal 질문은 주제어("방역일지·출입기록·CCTV 기록 의무")를 붙여 임베딩한다.

#### README
- 대상: 교수님과 다른 조 평가자
- 내용: 소개, 주요 기능, AI 상담 5개 분야, 시스템 구조 흐름도, 기술 스택, 로컬 실행 방법과 환경변수(이름만), 프로토타입 기반 문구, 이번 개선 내역, 알려진 한계, 저장소 구성
- 법령 수치(감액률 등)는 코드에서 확인할 수 없어 README에 넣지 않았다.
- Node 요구 버전은 React Native 0.81 기준 20.19.4 이상으로 적었다.

#### 확인 결과
- `npx tsc --noEmit`: 통과
- `deno check`: consultant-rag, legal-rag, defense-rag, graph-rag, ai-assist, analyze-snapshot, realtime-notices 모두 통과
- 웹 빌드: 성공, 가짜 Gemini 키 0건

#### 남은 문제
- ~~`realtime-notices`가 로그인 확인 없이 anon 키로 호출되고, 최대 5건의 Gemini 요약을 부른다~~ → **해결**(아래 추가 작업 4)

realtime-notices 로그인 필수 (11/27 추가 작업 4)
- [ ] `realtime-notices` 배포는 새 클라이언트(Vercel)를 올린 **다음에** 한다. 지금 배포된 클라이언트는 이 함수를 anon 키로 부르므로, 함수를 먼저 올리면 홈·공지 화면의 실시간 공지가 빠진다(DB 공지는 그대로 보임)
- [ ] anon 키로 curl 호출하면 401이고, 함수 로그에 Gemini 요청이 없는지
- [ ] 로그인 상태에서 홈 공지 바와 공지 화면에 질병 발생·방역 법령 공지(요약 포함)가 보이는지
- [ ] 세션을 만료시킨 상태(또는 함수가 401을 돌려줄 때) 홈 공지 바에 DB 공지 제목이 보이고, 공지 화면에 DB 공지 목록이 보이는지

### 추가 작업 4 (같은 날)

| 커밋 | 내용 | 파일 |
|---|---|---|
| `ccdac6a` | `realtime-notices` 로그인 필수. 클라이언트는 세션 access_token으로 호출하고, 401이면 요약 없이 DB 공지 목록만 표시 | `supabase/functions/realtime-notices/index.ts`, `src/lib/realtime-notices.ts`, `src/app/(tabs)/index.tsx` (README·CLAUDE.md는 문서 커밋) |

#### 문제 11: 공지 요약 함수가 로그인 없이 Gemini 호출 (해결)
- 원인: `realtime-notices`는 홈 공지 바와 공지 화면에 쓰는 실시간 공지를 만든다. 질병 발생은 검역본부 API, 방역 법령은 법령해석 API에서 가져오고, 법령해석은 최대 5건을 Gemini로 요약한다. 클라이언트가 이 함수를 anon 키로 불렀고 함수도 인증을 확인하지 않았다. 그래서 공개된 anon 키만으로 Gemini 비용을 일으킬 수 있는 마지막 경로였다.
- 해결
  - 함수: 다른 AI 함수처럼 `_shared/auth.ts`의 `requireUser`로, Gemini를 부르기 전에 사용자 JWT를 확인한다. 없거나 anon 키면 401이다.
  - 클라이언트(`src/lib/realtime-notices.ts`): anon 키 대신 `callEdgeAsUser`로 세션 access_token을 보낸다. 401이면 빈 목록과 `unauthorized: true`를 돌려주고 캐시하지 않는다. 그 밖의 실패도 지금처럼 빈 목록이다.
  - 401일 때 화면 처리. 함수가 401을 주면 실시간 공지 자체를 받을 수 없으므로, 크롤러가 미리 모아 둔 `notices` DB 공지를 보여 준다. 이 공지는 GitHub Actions가 미리 요약해 두므로 화면을 볼 때 Gemini를 부르지 않는다.
    - 공지 화면(`notices.tsx`): 원래 실시간 공지와 DB 공지를 합쳐 보여 주므로 고칠 것이 없다. DB 공지 목록만 보인다.
    - 홈(`(tabs)/index.tsx`): 실시간 공지가 비면 하드코딩된 고정 공지를 보여 주던 것을, 401일 때는 최근 DB 공지 제목 5개로 바꿨다. DB도 비어 있으면 기존 고정 공지를 보여 준다. 401이 아닌 경우(7일 내 발생 없음 등)는 기존 동작 그대로다.
- 호출하는 곳: 저장소 전체를 검색해 `src/app/(tabs)/index.tsx`와 `src/app/notices.tsx` 두 곳뿐임을 확인했다. 둘 다 로그인 후 화면이다.
- 결과
  - `src`에서 Edge Function을 anon 키로 부르는 코드가 없어졌다.
  - Gemini를 부르는 함수 7개(ai-assist, analyze-snapshot, consultant-rag, defense-rag, graph-rag, legal-rag, realtime-notices)가 모두 사용자 JWT나 CRON_SECRET을 확인한다.

#### 확인 결과
- `npx tsc --noEmit`: 통과
- `deno check supabase/functions/realtime-notices/index.ts`: 통과

#### 배포 순서에 추가
- 11/27의 "클라이언트 먼저" 순서를 따른다. 4단계(RAG 함수 배포) 때 `realtime-notices`도 함께 배포한다.


### 추가 작업 5 (같은 날): 새 Supabase 프로젝트로 처음부터 세우기

정현욱의 Supabase 프로젝트가 응답하지 않는다. 그래서 새 프로젝트에서도 저장소만으로 DB·함수·데이터를 처음부터 세울 수 있게 준비했다. 실제 프로젝트에는 아무것도 적용하지 않았다. 대신 PGlite(WASM Postgres + pgvector)로 migration과 seed를 적용해 확인했다.

| 커밋 | 내용 | 파일 |
|---|---|---|
| `d7d02b8` | 기본 스키마 000: profiles, cameras, records, notices, notifications, legal_docs(+barns) 테이블과 RLS, `search_legal_docs`, `quarantine-images` 버킷·정책, 가입 트리거. 가입할 때 이름을 메타데이터로 전달 | `supabase/migrations/000_base_schema.sql`, `src/app/login.tsx` |
| `4f29fb9` | 그래프 테이블 RLS, `get_subgraph`는 service_role 전용 | `supabase/migrations/012_graph_rls.sql` |
| `be66c06` | 감염 전파 그래프 데모 seed (상대 날짜, ASF 시나리오) | `supabase/seed/graph-demo.sql` |
| `0c753a5` | PGlite migration 테스트 (`npm run test:db`) | `scripts/test-migrations.mjs`, `package.json` |
| `f28f9d7` | ingest-legal: 환경변수·인자, PDF 지원, source = 문서 제목 | `scripts/ingest-legal.mjs`, `package.json` |
| `a71f1cc` | keep-alive의 하드코딩된 프로젝트 URL을 시크릿으로 | `.github/workflows/keep-alive.yml` |
| `2ab6517` | SETUP.md, README·CLAUDE.md 갱신 | `SETUP.md`, `README.md`, `CLAUDE.md` |

#### 000 migration 설계
- 001~011이 나중에 `ADD COLUMN IF NOT EXISTS`로 붙이는 컬럼은 000에 넣지 않았다. 대상은 profiles 확장(003), notices `source_url`(005), records `video_url`·`form_data`·`lat/lon`(006·008·010)이다. 그래서 000 → 012를 순서대로 적용해도 충돌하지 않는다.
- barns는 records.barn_id FK 때문에 000에서 004와 같은 정의로 먼저 만든다. 004의 `CREATE TABLE IF NOT EXISTS`는 건너뛰고, 정책은 004가 만든다.
- 컬럼 근거
  - 타입: `src/lib/supabase.ts`, `db.ts`
  - insert 코드: `register-camera.tsx`, `analyze-snapshot`
  - 크롤러: `scrape_notices.py`
- 추측한 부분은 `[추측]` 주석으로 표시했다.
  - profiles의 `farm_name`·`region`·`livestock_type`: 타입에만 있다.
  - cameras의 `hls_url`: 읽기만 하고 쓰는 곳이 없다.
  - records의 `source` 기본값 `'app'`
  - notifications 테이블 전체: insert하는 코드가 없다.
  - 버킷 용량·형식 제한
- RLS
  - profiles, cameras, records: 본인만 접근한다.
  - notices: 로그인 사용자만 읽고, 쓰기는 service_role만 한다.
  - notifications: 본인만 읽고 읽음 처리한다.
  - legal_docs: 정책 없이 RLS만 켜서 service_role만 접근한다.
- `search_legal_docs(query_embedding vector(768), match_count)`: 코사인 유사도 순으로 `id, source, chunk, similarity`를 돌려준다. 실행 권한은 service_role에만 있다.
- 스토리지: 공개 버킷이고, 업로드·수정·삭제는 `{userId}/` 폴더만 허용한다. 앱의 `uploadImage` 경로와 `ai-assist`의 허용 경로에 맞췄다.
- 회원가입 트리거 `handle_new_user`: `raw_user_meta_data.name`으로 profiles 행을 만든다.

#### 발견한 문제와 해결
- **문제 12: 기본 테이블이 migration에 없음 (해결)**
  - 원인: profiles·records·notices·notifications·cameras·legal_docs, `search_legal_docs`, 스토리지 버킷은 대시보드에서 손으로 만들어졌다. 그래서 저장소만으로는 새 프로젝트를 세울 수 없었다.
  - 해결: `000_base_schema.sql`
- **문제 13: 가입 직후 profiles 저장이 조용히 실패할 수 있음 (해결)**
  - 원인: `login.tsx`는 `signUp` 직후 클라이언트에서 profiles를 upsert하고 에러를 확인하지 않는다. 새 프로젝트는 이메일 확인이 기본으로 켜져 있어 가입 직후 세션이 없고, 그러면 upsert가 RLS에 막힌다. 앱은 `@farmflow.local` 가짜 이메일을 쓰므로 확인 메일도 받을 수 없다.
  - 해결: 가입 트리거로 profiles를 서버에서 만든다. 이름은 `signUp`의 `options.data.name`으로 넘긴다. SETUP.md에 "Confirm email 끄기"를 필수 단계로 적었다.
- **문제 14: 감염 전파 그래프 테이블이 공개 (해결)**
  - 원인: 001의 `graph_nodes`·`graph_edges`에 RLS가 없어서 anon 키로 PostgREST를 통해 누구나 읽고 쓸 수 있었다.
  - 해결: 012에서 RLS를 켰다. `get_subgraph` 실행 권한은 service_role에만 준다. graph-rag는 service_role로 읽으므로 영향이 없다.
- **문제 15: 그래프 시드가 늘 빈 결과 (해결)**
  - 원인: `get_subgraph`는 최근 14일 이벤트만 보는데, 001의 시드는 2025-05로 날짜가 고정돼 있다. 새 프로젝트에서는 감염경로 Q&A가 늘 "관련 이동 기록이 없습니다"가 된다.
  - 해결: `graph-demo.sql`은 실행 시점 기준 상대 날짜를 쓴다. 다시 실행해도 되도록 `metadata.seed='graph-demo'` 행만 교체한다.
  - 시나리오: 여주 ASF 확진 농장 → 확진 전날 들른 사료차 → 같은 날 데모 농장(경기 이천)·이천 한우농장 방문. 컨설턴트 경로도 있다. 연결 없는 분뇨수거차와 20일 전 기록은 결과에서 빠지는지 확인하는 비교용이다.
- **문제 16: 옛 프로젝트 주소·로컬 경로 하드코딩 (해결)**
  - `ingest-legal.mjs`: 프로젝트 URL과 Windows 경로가 하드코딩돼 있었다. 이제 `SUPABASE_URL` 환경변수와 파일 인자를 받는다.
  - `keep-alive.yml`: 옛 프로젝트 URL을 `secrets.SUPABASE_URL`로 바꿨다.
  - 저장소 전체를 검색해 남은 곳이 없음을 확인했다.

#### ingest-legal.mjs
- 지원 형식은 `.pdf`(unpdf), `.docx`, `.txt`, `.md`이고 파일을 여러 개 넣을 수 있다. HWP는 PDF로 바꾸라고 안내한다. 글자가 거의 없는 PDF는 스캔본으로 보고 건너뛴다.
- source: `--title`을 쓰고, 없으면 PDF 메타데이터 제목, 그것도 없으면 파일명을 쓴다. "Microsoft Word - …", "제목 없음", `.hwp` 파일명 같은 메타데이터 제목은 버린다.
- 같은 source로 다시 넣으면 기존 청크를 지우고 새로 넣는다(`--append`이면 추가). 임베딩을 모두 만든 뒤에 DB를 바꾸므로, 중간에 실패해도 기존 데이터는 남는다.
- 임베딩 429·5xx는 Retry-After 값만큼, 또는 지수 백오프로 기다렸다가 최대 5번 다시 시도한다.
- 청크(500자/겹침 50)와 임베딩(`gemini-embedding-001`, 768차원)은 함수 쪽 질의 임베딩과 같게 유지했다.
- 확인: puppeteer로 만든 한국어 PDF(2쪽, 쪽 번호 포함)를 `--dry-run`으로 돌렸다.
  - 한글 추출, 메타데이터 제목, 쪽 번호 줄 제거, `--title`이 정상이었다.
  - 환경변수 누락, `--title`에 파일 여러 개, 없는 파일도 의도한 에러로 끝났다.
  - **DB 저장과 Gemini 임베딩 경로는 실제 프로젝트가 없어서 돌리지 못했다.**

#### PGlite 테스트 (`npm run test:db`)
- 구성
  - PGlite 0.6.0(Postgres 19 WASM)과 `@electric-sql/pglite-pgvector`를 쓴다.
  - Supabase에만 있는 것은 스크립트 안의 stub으로 흉내 낸다. 대상은 `anon`·`authenticated`·`service_role` 역할, `auth.users`, `auth.uid()`(request.jwt.claim.sub), `storage.buckets/objects`, `storage.foldername()`이다. stub은 migration 파일에 넣지 않았다.
  - 역할을 바꿔 실행할 때는 트랜잭션 안에서 `set_config('request.jwt.claim.sub')`와 `SET LOCAL ROLE`을 쓴다.
- 결과: **49/49 통과**
  - migration 13개(000~012)를 순서대로 적용했을 때 에러가 없다. 000과 012는 다시 실행해도 에러가 없다.
  - 가입 트리거가 profiles를 만들고 메타데이터 이름을 반영한다.
  - profiles, records, barns, cameras, attachments: 본인 것만 보이고 고칠 수 있다. 남의 user_id로 insert하면 거절된다. 축사를 지우면 기록의 barn_id는 NULL로 남는다.
  - notices: 로그인 사용자는 읽기만 되고 anon은 0행이다. service_role insert와 source_url UNIQUE가 동작한다.
  - notifications: 본인 것만 보이고 읽음 처리가 된다.
  - storage: 본인 폴더 업로드는 되고, 남의 폴더·루트·anon 업로드는 거절된다.
  - search_legal_docs
    - service_role로 source·chunk가 반환되고, 유사도 순 정렬과 match_count가 맞다.
    - PostgREST처럼 JSON 배열 문자열을 vector로 캐스팅해도 동작한다.
    - authenticated·anon은 permission denied다.
    - HNSW 인덱스가 생성된다.
  - 그래프
    - 001 시드만 있으면 `get_subgraph`가 0행이다(문제 15를 재현).
    - anon은 graph_nodes가 0행이고 graph_edges 쓰기가 거절된다.
    - authenticated는 `get_subgraph` 실행 권한이 없다.
  - graph-demo.sql: 두 번 실행해도 노드는 8개다. `get_subgraph`는 중복을 빼고 5개 연결을 돌려주고, 비교용과 20일 전 기록은 빠진다.
  - demo.sql
    - UUID가 기본값이면 중단된다. 두 번 실행해도 되고, 데모 계정으로 기록과 축사 2개가 보인다.
    - 오늘 소독 0건, 3일 전 차량 0건, 2일 전 차량 1건이고 tx_hash는 모두 64자다.
    - NOTICE: 기록 23건, q03 정답 2026-11-24, q01 정답 5개 항목(앞의 목록과 같음).
- 테스트를 만들면서 테스트 쪽 버그 1건을 고쳤다. anon 쓰기 테스트를 `INSERT … SELECT FROM graph_nodes`로 짰더니, RLS 때문에 0행이 insert되어 "성공"으로 보였다. 노드 id를 직접 지정하게 바꿨다.
- 이 테스트로 확인하지 못하는 것
  - Supabase 실제 auth·storage 스키마와의 차이(stub은 컬럼 일부만 있다)
  - Postgres 버전 차이: PGlite는 19, Supabase는 15/17
  - PostgREST·Storage API·GoTrue를 거치는 동작: 공개 URL 읽기, signUp 메타데이터 전달 등

#### SETUP.md
- 순서: 프로젝트 생성(서울 리전, legacy JWT 키 사용) → Confirm email 끄기 → migration 000~012(SQL Editor 붙여넣기 또는 psql)와 확인 쿼리 → 시크릿 → 함수 9개 배포 → 지침 문서 적재 → 데모 계정·seed 2개 → Vercel 환경변수와 재배포 → GitHub Actions 시크릿 → 확인 체크리스트와 자주 나는 문제
- 시크릿 표에는 필수/선택, 없을 때 동작, 발급처, 걸리는 시간을 적었다. 필수는 `GEMINI_KEY` 하나다. 나머지는 없어도 에러 없이 기능이 빠지는 방식이고, 그 내용은 코드에서 확인했다.
  - `MAFRA_API_KEY`: 발생 정보 없이 답한다.
  - `LAW_OC`: 법령해석례 없이 답한다.
  - `VAPID_*`: 푸시만 실패한다.
  - `CRON_SECRET`: 스케줄 모드만 401이다.
  - `EVAL_KEY`: eval 옵션을 무시한다.
- MAFRA·LAW_OC 발급 소요 시간은 확실하지 않아 "확인 필요"로 적었다.
- GitHub Actions 시크릿 누락을 바로잡았다. `daily-push.yml`은 `SUPABASE_SERVICE_ROLE_KEY`, `scrape-notices.yml`은 `SUPABASE_SERVICE_KEY`를 쓰는데, CLAUDE.md·README에는 뒤의 것만 있었다. 둘 다 적었다.

#### 남은 문제 (이번에 고치지 않음)
- `send-push`는 Authorization 토큰의 payload만 디코드해 `role === 'service_role'`을 확인하고, 서명은 검증하지 않는다. 지금은 Supabase 게이트웨이의 JWT 검증이 앞에서 막아 주므로 안전하다. 그래서 SETUP.md에 "`--no-verify-jwt`로 배포하지 말 것"을 적었다.
- ~~`send-push`의 "오늘"이 UTC 날짜다. 10:00 KST에 실행되면 "오늘"이 09:00 KST부터라서, 그 전 새벽 기록은 빠진다. 새벽에 소독한 농가에도 "오늘 소독기록 미작성" 푸시가 갈 수 있다.~~ → **해결**(아래 추가 작업 6)
- `send-push`의 VAPID subject에 팀원 개인 이메일이 하드코딩돼 있다. 시크릿으로 옮기는 것을 검토한다.
- cameras의 `p2p_password`와 `rtsp_url`(계정 포함)이 평문으로 저장된다. RLS로 본인만 읽지만 암호화는 아니다.

#### 새 프로젝트 구축 체크리스트 (SETUP.md 순서)
- [ ] 새 프로젝트 생성, legacy anon·service_role 키 확인, Confirm email 끄기
- [ ] migration 000~012 적용 후 테이블 11개와 `quarantine-images` 버킷 확인
- [ ] 시크릿: `GEMINI_KEY`(필수), `MAFRA_API_KEY`·`LAW_OC`(신청 필요, 오늘 신청), `VAPID_*`, `CRON_SECRET`, `EVAL_KEY`
- [ ] 함수 9개 배포, 비로그인 호출 401 확인
- [ ] 농식품부 SOP PDF `--dry-run`으로 한글 추출 확인 → 적재 → `legal_docs` source별 개수 확인
- [ ] 데모 계정 생성 → demo.sql → graph-demo.sql → `demo-account.ts` 채우기
- [ ] Vercel 환경변수 3개 교체 후 재배포, GitHub Actions 시크릿 5개 교체 후 Scrape Notices 수동 실행
- [ ] 실제 프로젝트에서 처음 확인할 것: 앱 회원가입 시 트리거가 이름을 넣는지(PGlite로는 GoTrue 메타데이터 전달을 확인 못 함), 사진 업로드와 공개 URL 읽기, ingest-legal 실제 저장

### 추가 작업 6 (같은 날): send-push "오늘"을 한국 시간 기준으로

| 커밋 | 내용 | 파일 |
|---|---|---|
| `a6b003a` | send-push의 오늘 기록 조회를 KST 기준으로 바꿨다. `_shared`의 `periodStarts`를 재사용하고, `KST_OFFSET_MIN`을 공유 모듈로 옮겼다 | `supabase/functions/send-push/index.ts`, `supabase/functions/_shared/checklist.ts`, `supabase/functions/consultant-rag/index.ts` |

#### 문제 17: 푸시 알림의 "오늘"이 UTC 날짜 (해결)
- 원인: `send-push`가 `new Date().toISOString().slice(0, 10)`(UTC 날짜)로 `T00:00Z~T23:59Z` 범위를 조회했다. daily-push는 01:00 UTC(10:00 KST)에 실행되므로 "오늘"이 09:00 KST부터였다. 그 전 새벽(00:00~08:59 KST)에 남긴 소독·차량 기록이 빠져서, 이미 기록한 농가에도 "오늘 소독기록 미작성" 푸시가 갈 수 있었다.
- 해결
  - 체크리스트와 consultant-rag가 쓰는 `periodStarts(now, KST_OFFSET_MIN)`로 `[오늘 00:00 KST, 내일 00:00 KST)`를 구해 `gte`/`lt`로 조회한다.
  - consultant-rag에만 있던 `KST_OFFSET_MIN = 540`을 `_shared/checklist.ts`로 옮겨 두 함수가 같은 값을 쓴다.
  - `checklist.ts`에는 상수만 추가했으므로 Deno·Metro 양쪽 import 조건(외부 import·플랫폼 전역 없음)을 그대로 지킨다.
- 경계값 확인: `deno run`으로 `periodStarts`를 돌렸다.
  - 01:00 UTC(10:00 KST, 실제 실행 시각): 11/26 15:00Z~11/27 15:00Z, 곧 11/27 하루 전체(KST)
  - 15:00:00Z(00:00 KST): 그날부터 시작
  - 14:59:59Z(23:59:59 KST): 전날로 계산

#### 확인 결과
- `deno check supabase/functions/consultant-rag/index.ts`: 통과
- `npx tsc --noEmit`: 통과. 클라이언트도 `checklist.ts`를 import한다.
- `deno check supabase/functions/send-push/index.ts`: **에러 11개, 변경 전과 같다.** 모두 Web Push 암호화 코드(VAPID 서명, aes128gcm 암호화)의 `Uint8Array<ArrayBufferLike>` → `ArrayBuffer`/`BufferSource` 타입 불일치(TS2345, TS2769)다. Deno의 최신 TypeScript 타입에서 생기는 기존 에러이고, 이번에 바꾼 줄에서 난 에러는 없다. 범위 밖이라 고치지 않았다. 고칠 때는 런타임을 바꾸지 않는 타입 단언으로 정리하고 실제 푸시 발송으로 확인해야 한다.

#### 배포 후 확인
- [ ] `send-push` 재배포 후 GitHub Actions `Daily Push Notifications`를 수동 실행했을 때, 그날 새벽(KST)에 소독 기록을 남긴 계정에는 "오늘 소독기록 미작성" 푸시가 가지 않는지

### 추가 작업 7 (같은 날): 지침 문서 5개 적재 전 점검 (`--dry-run`)

`../sop-docs/`(저장소 밖)에 있는 SOP PDF 4개와 `살처분보상금_감액기준.txt`를 `scripts/ingest-legal.mjs --dry-run`으로 점검했다. DB 저장과 Gemini 임베딩은 하지 않았다. 환경변수 `SUPABASE_URL`·`SUPABASE_SERVICE_KEY`·`GEMINI_KEY`를 비운 상태로 실행했다. 문서 파일은 저장소에 넣지 않았다.

| 커밋 | 내용 | 파일 |
|---|---|---|
| `4f25d81` | 점검 중 발견한 문제 2건 수정: HWP PDF의 16진수 메타데이터 제목 디코딩, PUA 기호 문자 제거 | `scripts/ingest-legal.mjs` |

#### 파일별 결과 (수정 후 재실행 기준)

| 파일 | 쪽 | 추출 글자 수 | 청크 | 지금 잡히는 source | 스캔본 여부 |
|---|---|---|---|---|---|
| `2026년 구제역 긴급행동지침(SOP) 개정안 전문.pdf` | 381 | 310,711 | 691 | `2026년 구제역 긴급행동지침(SOP) 개정안 전문` (파일명) | 아님. 글자 없는 쪽 18개(간지·그림으로 보임) |
| `251118 조류인플루엔자 긴급행동지침(SOP)_인쇄.pdf` | 368 | 293,174 | 652 | `251118 조류인플루엔자 긴급행동지침(SOP) 인쇄` (파일명) | 아님. 글자 없는 쪽 10개 |
| `[24.12.16] 아프리카돼지열병 긴급행동지침(SOP).pdf` | 311 | 266,150 | 592 | `[24.12.16] 아프리카돼지열병 긴급행동지침(SOP)` (파일명) | 아님. 표지 포함 앞쪽 5개와 본문 일부, 모두 15쪽에 글자 없음 |
| `럼피스킨 긴급행동지침(SOP) 전문 240719 개정.pdf` | 319 | 276,511 | 615 | `럼피스킨 긴급행동지침(SOP) 전문 240719 개정` (파일명) | 아님. 글자 없는 쪽 3개 |
| `살처분보상금_감액기준.txt` | - | 1,060 | 3 | `살처분보상금 감액기준` (파일명) | 해당 없음 |
| **합계** | | | **2,553** | | |

- 스캔본은 없다. 공백을 뺀 글자 중 한글 비율은 73~85%다(ASF는 영문 병명·수치가 많아 73%).
- 글자가 거의 없는 쪽(40자 미만)은 PDF마다 3~18쪽이다. 간지, 표지, 그림으로 된 흐름도로 보인다. 그림 속 글자(예: 발생 단계별 행동체계 흐름도)는 추출되지 않는다.
- 한글 깨짐 점검
  - 대체 문자(U+FFFD) 0개.
  - 낱자모 문자 30~532개는 모두 가운뎃점으로 쓰인 `ㆍ`(U+318D)였다. 예: "가축ㆍ축산물의 밀반입 단속ㆍ감시". 깨진 것이 아니다.
  - 한자는 `糞`, `尿` 등 원문에 있는 것이다.

#### 청크 샘플 (본문 35%·70% 위치, 앞부분 발췌)
- 구제역 242/691: "한육우에서 발생한 경우에는 해당 우방 전체 표면의 분뇨를 제거하고 청소 및 소독을 실시하여야 한다. … 132 ⚫ 구제역 긴급행동지침(SOP) 3.2.2 시장·군수·구청장은 발생농장에서 생산되는 가축분뇨·고형분(糞)·액상뇨(尿)…"
- 구제역 484/691: "… 열처리 후 식용으로 제공하고자 하는 부산물(머리, 족, 내장 등)은 … 내부온도 70℃이상에서 30분간 가열하여 유통시킬 수 있다."
- AI 229/652: "1.1.1 시･도 가축방역기관은 역학조사 내용을 해당 시･군･구와 시･도, 검역본부장에게 신속히 전달하여 빠른 방역조치가 이루어지도록 한다."
- AI 457/652: "[매몰 장소로 적합한 장소] ㉮ 하천･수원지, 도로 등과 30m 이상 떨어진 곳 ㉯ 매몰지 굴착과정에서 지하수가 나타나지 않는 곳 …"
- ASF 208/592: "5.2.2 침출수는 유공관을 통해 수시로 뽑아내어 pH 3.9 이하 또는 pH 11.5 이상으로 처리하고, pH-paper를 이용하여 …"
- ASF 415/592: "… 의심축을 신고한 수의사, 인공수정사, 기타 축산 관련 종사자에 대해 아프리카돼지열병 확진 판정을 받은 날로부터 10일간 양돈농장 방문을 금지(진료 포함)하고 …"
- 럼피스킨 216/615: "❍ 모기나 파리 유충이 서식할 수 있는 물웅덩이 등에 주기적으로 유충 구제제를 살포한다. … ※ 침집파리는 맑은 낮에는 날아다니면서 활동하지만 …"
- 럼피스킨 431/615: "3.6.1 시․군 가축방역관은 청소․세척 및 소독 여부의 확인을 위해 별지 제4호 서식의 가축재입식농장 소독 등 실태 점검표에 따라 점검하고 …"
- 감액기준 1/3: "[기본 감액] - 양성농장(구제역, AI, 돼지열병, 브루셀라병): 20% 감액 … - 의심축 신고 지연(1~4일): 20% 감액"
- 감액기준 3/3: "[감액의 경감] - 질병관리 1등급 시: 감액 10% 경감 … - 조기 신고농가(증상 발현일 또는 나타나기 전): 감액 10% 경감"

네 PDF와 txt 모두 한글, 특수기호(℃, ㉮, ❍, ⚫), 전각 가운뎃점(･, ․)이 원문대로 나왔다.

#### 발견한 문제
- **문제 18: ASF PDF의 source가 16진수 문자열로 잡힘 (해결, `4f25d81`)**
  - 원인: 이 PDF는 한글(HWP)에서 만들어졌고, 메타데이터 Title이 `<5B32342E…>`처럼 EUC-KR 바이트의 16진수로 들어 있다. 디코딩하면 원본 파일명 `[24.12.16] 아프리카돼지열병 긴급행동지침(SOP).hwp`다. 기존 필터는 `.hwp` 파일명을 버리게 돼 있었지만 16진수 상태라 통과했다.
  - 해결: `<16진수>`는 UTF-8, EUC-KR 순으로 디코딩한 뒤 같은 필터를 거친다. 그래서 `.hwp` 파일명은 버리고 파일명으로 넘어간다. 깨진 문자나 디코딩하지 못한 16진수도 버린다.
- **PUA 기호 문자 (해결, `4f25d81`)**: HWP 글꼴의 글머리표가 사용자 정의 영역(U+F000, U+F076 등) 문자로 추출됐다. 개수는 AI 39개, 럼피스킨 55개, ASF 2개다. 임베딩에 의미 없는 잡음이라 추출 단계에서 지운다. 수정 후 0개다.
- **남은 잡음 (고치지 않음)**
  - 쪽마다 반복되는 머리말·꼬리말이 청크에 섞인다. 예: `132 ⚫ 구제역 긴급행동지침(SOP)`은 구제역 179쪽, ASF는 146쪽에 나온다. ASF 장 제목 머리말도 84쪽에 나온다. 쪽당 수십 자라 비중은 작다.
  - 목차의 점 리더 줄이 구제역 74줄, 럼피스킨 80줄, ASF 34줄 있다. 목차 청크는 몇 개 안 된다.
  - 구제역 PDF는 표 안의 세로쓰기 칸이 한 글자씩 줄로 나온다(`요`·`행`이 각 100쪽 넘게).
  - 표는 행·열 구조 없이 이어진 글자로 나온다.
  - 개선한다면 "여러 쪽에서 반복되는 줄 제거"와 "점 리더 목차 줄 제거"를 넣을 수 있다. 검색 품질에 미치는 영향을 보고 결정한다.

#### `--title` 제안
문서 본문에는 개정일이 따로 적혀 있지 않다(표지에 연·월만 있음). 그래서 표지의 연·월과 파일명의 날짜를 근거로 정했다.

| 파일 | 근거 | 제안 제목 |
|---|---|---|
| 구제역 | 표지 "구제역 긴급행동지침(SOP) 2026. 5.", 파일명 "개정안 전문" | `구제역 긴급행동지침(SOP) 2026.5 개정` (정확한 날짜를 알면 `2026.5.6 개정`처럼) |
| 조류인플루엔자 | 표지 "2025. 11. 농림축산식품부", 파일명 `251118` | `조류인플루엔자 긴급행동지침(SOP) 2025.11.18` |
| 아프리카돼지열병 | 표지에 글자 없음, 파일명 `[24.12.16]` | `아프리카돼지열병 긴급행동지침(SOP) 2024.12.16` |
| 럼피스킨 | 표지 "2024. 7.", 파일명 `240719 개정` | `럼피스킨 긴급행동지침(SOP) 2024.7.19 개정` |
| 감액기준 txt | 본문 첫 줄 제목, "2015년 12월 23일부터 시행" | `살처분 보상금 감액 및 경감 기준 (2015.12.23 시행)` |

- 구제역 파일명에 "개정안"이 있다. 확정본이 아니라 안이면 제목에 그렇게 남기는 게 맞다. 원문 게시처에서 확인할 것.
- 감액기준 txt 스스로 "이후 개정 내용은 반영되지 않았을 수 있음"이라고 적고 있다. consultant-rag가 보상금 감액률을 답할 때 이 문서가 근거가 된다.

#### 실제 적재할 때 주의
- 청크가 합계 2,553개이므로 Gemini 임베딩 요청도 2,553번이다. 무료 등급의 임베딩 요청 한도(분당·하루)에 걸릴 수 있다. 무료 등급은 하루 1,000건 안팎으로 알고 있으나 **확인 필요**다. AI Studio에서 키의 한도를 먼저 본다.
- 하루 한도에 걸리면 스크립트는 최대 5번 다시 시도한 뒤 **그 파일을 실패로 처리한다.** 임베딩을 다 만든 뒤 DB에 쓰는 구조라, 그 파일의 진행분은 버려진다(기존 데이터는 안전). 무료 키라면 감액기준 txt와 작은 문서부터, 하루에 파일 1~2개씩 넣는다. 한도가 충분한 키를 쓸 수도 있다.
- 걸리는 시간: 청크당 요청 + 200ms 대기라서 한도에 안 걸리면 파일당 5~10분, 전체 30분 안팎으로 예상한다.

### 추가 작업 8 (같은 날): 농가용 장·절 선택, 쪽 정리, 묶음 임베딩·이어서 넣기

실제 적재 전에 세 가지를 준비했다. 이번에도 DB 저장과 Gemini 호출은 하지 않았다(dry-run과 가짜 저장소 테스트만).

| 커밋 | 내용 | 파일 |
|---|---|---|
| `d80c60c` | 쪽 정리, `--sections`, `batchEmbedContents`와 이어서 넣기, 단위 테스트. 세 기능이 한 파일에 얽혀 있어 한 커밋으로 묶었다 | `scripts/ingest-legal.mjs`, `scripts/test-ingest.mjs`, `package.json` |
| `6eec3ce` | SOP 4종 장·절 선택 설정 (**승인 대기 제안**) | `scripts/sop-sections.json` |
| `6983fa1` | 사용법 문서 | `SETUP.md`, `CLAUDE.md` |

#### 1. `--sections`: 농가에 필요한 장·절만 넣기
- 방식
  - PDF 책갈피(outline)가 네 PDF 모두 없거나 쓸모없다(파일명 1개뿐). 그래서 목차 쪽의 장·절 제목과 인쇄된 쪽 번호를 쓴다.
  - `scripts/sop-sections.json`에는 문서마다 목차 항목을 순서대로 모두 적었다(`name`, `from`, `include`, `note`). 각 절은 다음 절 시작 쪽 직전까지다.
  - PDF 쪽 = 인쇄 쪽 + `pageOffset`. 오프셋은 구제역 6, AI 7, ASF 4, 럼피스킨 5다. 쪽 번호 표기를 문서 전체에서 감지해 보니 각각 하나로 일정했다.
  - 실행할 때 포함 쪽의 본문 쪽 번호를 읽어 오프셋을 검증한다. 일치율 90% 미만이면 경고한다.
  - 결과: 구제역 37/37, AI 121/121, ASF 65/65, 럼피스킨 52/52 일치.
  - 목차는 쪽 단위라서, 포함한 절 다음이 제외면 경계 쪽(다음 절 시작 쪽)까지 넣는다. 포함한 절의 끝부분을 잃지 않기 위함이다.
  - 각 청크 앞에 `[절 이름]`을 한 줄 붙인다. 예: `[제3장 1. 평시 표준행동요령]`. 어느 절의 내용인지가 검색과 답변 근거에 남는다.
- 선택 기준
  - 넣는 것: 평시 차단방역, 농장 소독, 출입·차량 통제, 의심축 신고·초동조치, 농가·종사자 준수사항, 발생 시 농가 조치(Standstill, 방역지역, 이동제한, 발생지역 사료·분뇨·원유, 재입식).
  - 빼는 것
    - 질병 개요
    - 방역기관 내부 업무: 시료채취, 초동방역팀, 살처분, 역학조사, 초소·거점 운영과 근무요령, 도축장
    - 서식(별지)
    - 국내에 해당하지 않는 "백신 미접종 유형" 장: 구제역 제5장, 럼피스킨 제5장. 백신접종 유형 장과 구성이 같다.
  - ASF와 럼피스킨은 평시 장이 따로 없다. 그래서 ASF는 제2장 관심·주의·심각 단계를 넣었다(쪽당 농가 언급 2.5회). 럼피스킨은 관심단계(평시)만 넣었다.
  - 기준에 걸치는 절은 `note: "검토: …"`로 표시하고 기본 제외했다. 예: 위기경보 단계별 조치표, 이동제한 해제 절차, 고시 원문인 방역실시요령. 모두 16개 절, 352청크다.
- 출입기록부 질문(q06)에 대비해 AI 별지 12의1 "가금농장 통제초소 출입기록부"를 넣었다.
- 겨울철 특별방역기간 질문(q10)에 대비해 구제역 제3장 2 "특별방역대책기간 표준행동요령"과 AI 별표 13·14를 넣었다.

#### 선택 결과 (dry-run, 정리 적용 후)

| 문서 (source) | 포함 절 | 넣을 글자 | 청크 (포함) | 청크 (전체를 넣으면) |
|---|---|---|---|---|
| 구제역 긴급행동지침(SOP) 2026.5.6 개정 | 13/33 | 60,269 | 140 | 664 |
| 조류인플루엔자 긴급행동지침(SOP) 2025.11.18 | 23/41 | 106,030 | 244 | 652 |
| 아프리카돼지열병 긴급행동지침(SOP) 2024.12.16 | 13/25 | 57,865 | 136 | 571 |
| 럼피스킨 긴급행동지침(SOP) 2024.7.19 개정 | 13/28 | 49,776 | 116 | 598 |
| 살처분 보상금 감액 및 경감 기준 (2015.12.23 시행) | (전체) | 1,060 | 3 | 3 |
| **합계** | | | **639** | **2,488** |

- 절별 포함/제외와 청크 수는 `node scripts/ingest-legal.mjs --dry-run --sections scripts/sop-sections.json ../sop-docs/*`로 볼 수 있다.
- 구제역 title은 사용자가 게시판 글 제목으로 확인한 `구제역 긴급행동지침(SOP) 2026.5.6 개정`을 썼다.
- **승인 대기**: 절 선택은 사용자 확인 후 확정한다. 바꿀 때는 json의 `include`만 고치면 된다.

#### 2. 쪽 정리
- 쪽 앞 3줄·뒤 3줄 중 숫자만 다른 같은 줄이 전체 쪽의 10% 이상(최소 5쪽)에 나오면 반복 머리말로 보고 지운다.
  - 구제역: `n ⚫ 구제역 긴급행동지침(SOP)`와 장 탭 조각 등 511줄
  - ASF: `n 아프리카돼지열병 긴급행동지침(SOP)`, `제n장 아프리카돼지열병 발생시 긴급 대처요령` 등 275줄
  - AI와 럼피스킨은 머리말이 없고, 쪽 번호만 따로 있다.
- 쪽 번호만 있는 줄(`12`, `- 12 -`, `⚫ 12`)을 지운다: 문서별 184~383줄.
- 목차 점선 줄(`·····`, `……`)을 지운다: 구제역 90, 럼피스킨 82, ASF 34줄.
- **새로 찾은 잡음: 세로 글자.** 구제역은 쪽 옆의 장 탭(`Ⅲ 미발생시 행동요령`)이 한 글자씩 줄로 쪼개져 본문 중간에 끼어 있었다. 한 글자 줄이 2줄 이상 이어지면 지운다. 구제역 980줄, ASF 90줄이고, 한 줄짜리 한 글자는 둔다.
- 정리 후 전체를 넣을 때의 청크도 2,553 → 2,488개로 줄었다.

#### 3. 묶음 임베딩과 이어서 넣기
- 임베딩은 `batchEmbedContents`로 묶어 요청한다(기본 50개, `--batch-size` 1~100). 묶음 사이에 1초 쉰다. 429·5xx는 Retry-After만큼, 또는 5초부터 두 배씩(최대 60초) 기다려 최대 5번 다시 시도한다.
- 저장 흐름
  1. 같은 source의 기존 청크를 읽는다(1,000개씩 나눠 조회).
  2. 이번 청크 중 없는 것만 묶음으로 임베딩하고, 묶음마다 바로 저장한다.
  3. 끝나면 이번 결과에 없는 예전 청크와 DB의 중복 청크를 지운다(`--append`면 유지).
- 그래서 중간에 실패해도 저장된 묶음은 남는다. 같은 명령을 다시 실행하면 저장된 청크는 건너뛰고 나머지만 넣는다. 절 선택을 바꿔 다시 실행하면 빠진 절의 청크가 정리된다.
- 예전 동작(같은 source를 지우고 처음부터 넣기, 실패하면 진행분 버림)을 대체한다. 테이블 스키마는 바꾸지 않았다. 청크 내용(source + chunk 문자열)으로 같은 청크인지 판단한다.
- 요청 수: 639청크를 50개씩 묶으면 파일별로 3+5+3+3+1 = **15번**이다(청크마다 한 번이면 639번).
  - 무료 등급에서 묶음 요청이 분당·하루 한도에 1건으로 세어지는지, 묶음 안의 개수만큼 세어지는지는 **확인 필요**다.
  - 묶음 50개 × 청크 약 500자는 한 요청에 수만 토큰이 될 수 있어서, 분당 토큰 한도에 걸리면 `--batch-size`를 줄인다.

#### 확인 결과
- `npm run test:ingest`: **26/26 통과.** 가짜 저장소와 가짜 임베더로 확인했다.
  - 120개를 50개씩 3번 요청하고 묶음마다 저장한다. 다시 실행하면 임베딩 0번이다.
  - 두 번째 묶음에서 실패하면 50개가 남고, 재실행하면 나머지 70개만 넣는다.
  - 내용이 바뀌면 예전 청크를 삭제하고, `--append`면 유지한다. 중복은 정리된다.
  - 쪽 정리: 머리말, 쪽 번호, 목차, 세로 글자는 지우고 본문 줄과 한 줄짜리 한 글자는 유지한다.
  - 쪽 범위 계산: 오프셋, 경계 쪽, 같은 쪽 시작, 문서 끝이 맞다.
  - 쪽 번호 감지, 설정 파일 검증, NFD 파일명 매칭도 확인했다.
  - 테스트를 만들면서 테스트 쪽 실수를 고쳤다. 가짜 쪽들의 본문이 숫자만 다른 같은 문장이어서 본문까지 머리말로 판정됐다. 실제 문서처럼 쪽마다 다른 문장으로 바꿨다.
- dry-run: 다섯 파일 모두 정상 종료했다. 쪽 번호 오프셋은 네 PDF 모두 100% 일치했다. 예전 테스트 PDF(쪽 번호·메타데이터 제목)도 그대로 동작한다.
- `npx tsc --noEmit` 통과, `npm run test:db` 49/49 통과.
- **확인하지 못한 것**: 실제 `batchEmbedContents` 응답 형식과 한도, Supabase 저장·조회·삭제 경로. 실제 프로젝트에서 처음 적재할 때 확인한다.

#### 적재 체크리스트
- [ ] 절 선택(`scripts/sop-sections.json`) 사용자 승인. "검토" 절 포함 여부 결정
- [ ] 첫 적재는 감액기준 txt(3청크)로 `batchEmbedContents`와 DB 저장 경로를 확인한 뒤 나머지를 넣는다
- [ ] 적재 후 `select source, count(*) from legal_docs group by 1;`이 dry-run 청크 수와 같은지 확인
- [ ] 같은 명령을 한 번 더 실행해 "새로 0개, 삭제 0개"가 나오는지(이어서 넣기 확인)

### 추가 작업 9 (같은 날): 새 Supabase 프로젝트 구축 1·2단계 (link, migration)

옛 프로젝트(정현욱 계정)가 삭제돼서 사용자 계정에 새 프로젝트를 만들고 SETUP.md 순서대로 진행했다. 이번 작업부터 실제 Supabase에 적용했다.

#### 새 프로젝트
- 조직 farmflow(Free), 프로젝트 farmflow, ref `sasndarabdxbclkoeoqy`, 서울(`ap-northeast-2`), Postgres 17.12
- 처음 만든 프로젝트가 도쿄(`ap-northeast-1`)로 잡혀 있었다. `projects list`로 발견했다. 리전은 나중에 바꿀 수 없어서, 아무것도 적용하기 전에 지우고 서울로 다시 만들었다.
- 대시보드 옵션: Data API, "Grant API access to new tables automatically", "Enable RLS on new tables automatically"를 켰다. Confirm email은 껐다.
- brew로 설치한 `supabase`는 실행하면 `zsh: killed`로 죽는다. 그래서 `npx supabase@latest`(3.4.0)를 쓴다.

#### 1단계: 로그인과 link
- 로그인은 사용자가 직접 했다(`npx supabase@latest login`). 그 뒤 `link --project-ref`를 실행했다.
- **DB 비밀번호가 필요 없었다.** CLI가 Management API로 임시 접속 역할을 만든다("Initialising login role").
- `supabase/.temp/`는 git에 잡히지 않는다.

#### 2단계: migration 적용
| 순서 | 내용 | 결과 |
|---|---|---|
| 1 | `npm run test:db` (적용 전 로컬 점검) | 49/49 통과 |
| 2 | 원격 사전 확인(읽기 전용) | `public`이 비어 있음. `ensure_rls` 이벤트 트리거(`rls_auto_enable`)가 있음. 기본 권한이 새 테이블에 anon/authenticated 전체 권한을 줌 |
| 3 | `db push --remote` | 000~012의 13개를 에러 없이 적용 |
| 4 | 적용 확인 쿼리 | 아래 |

- `db push`에 `--remote`를 빼면 로컬 Docker DB(127.0.0.1:54322)에 붙으려다 실패한다. 원격에는 아무것도 적용되지 않았다.
- `db query --read-only`는 `supabase_read_only_user`로 실행된다. 이 역할로는 `information_schema.role_table_grants`에 다른 역할의 권한이 보이지 않아서(0행), `pg_class.relacl`을 `aclexplode`로 직접 읽었다.
- 확인 결과(012까지 적용한 상태)
  - 테이블 11개, 모두 RLS 켜짐
  - 정책은 의도대로다. 사용자 테이블 8개는 `auth.uid()` 본인 기준, `notices`는 로그인 사용자 읽기, `graph_*`·`legal_docs`는 정책 0개.
  - `quarantine-images`: Public, 10MB, jpeg/png/webp. storage 정책 4개는 본인 폴더 기준.
  - `search_legal_docs`, `get_subgraph`: service_role만 실행
  - 가입 트리거 `on_auth_user_created` 켜짐
  - auto RLS는 최종 상태를 바꾸지 않았다. 원래 설계가 11개 테이블 모두 RLS를 켜는 것이었기 때문이다. `graph_*`는 012가 아니라 001 시점에 이미 RLS가 켜졌다.
- **발견: 서버 전용 테이블에 API 권한이 열려 있음**
  - 11개 테이블 모두에 anon/authenticated의 전체 권한(SELECT, INSERT, UPDATE, DELETE, TRUNCATE 등)이 있었다. 서버 전용인 `graph_nodes`, `graph_edges`, `legal_docs`와 그 시퀀스도 마찬가지였다.
  - RLS(정책 없음) 때문에 API로는 0행·쓰기 거절이어서 실제로 뚫려 있지는 않았다. 다만 막는 장치가 하나뿐이었다.
  - 세 테이블은 클라이언트(`src/`)가 쓰지 않는다. Edge Function·`ingest-legal`(service_role)과 seed(postgres)만 쓴다.
- advisors(security) 경고 3종
  - `handle_new_user`, `rls_auto_enable`: SECURITY DEFINER인데 anon/authenticated가 RPC로 실행할 수 있음(0028, 0029)
  - `get_subgraph`: `search_path`가 고정돼 있지 않음

#### migration 013 (사용자 승인 후 추가)
| 커밋 | 내용 | 파일 |
|---|---|---|
| `7d40159` | 서버 전용 테이블·트리거 함수의 anon/authenticated 권한 회수와 테스트 | `supabase/migrations/013_revoke_api_grants.sql`(새 파일), `scripts/test-migrations.mjs` |

- 회수 대상
  - `graph_nodes`, `graph_edges`, `legal_docs`, `legal_docs_id_seq`: `REVOKE ALL FROM anon, authenticated`
  - `handle_new_user()`: `REVOKE EXECUTE FROM PUBLIC, anon, authenticated`
  - `rls_auto_enable()`: 위와 같다. auto RLS를 끈 프로젝트에는 이 함수가 없으므로 있을 때만 회수한다.
- 다시 실행해도 안전하다.
- `get_subgraph`의 `search_path`는 함수 정의를 바꿔야 해서 이번에는 하지 않았다. 실행 권한이 service_role뿐이라 위험도는 낮다.
- 테스트(`npm run test:db`): **55/55 통과.** 49개에서 6개가 늘었다.
  - 바뀐 기대값 3개: `graph_nodes` anon 읽기, `graph_edges` anon 쓰기, `legal_docs` 로그인 사용자 읽기. 기대 결과가 "0행"이나 "RLS 위반"에서 `permission denied`로 바뀌었다.
  - 추가 6개
    - authenticated의 `graph_nodes` 읽기 거절
    - anon의 `legal_docs` 쓰기 거절
    - service_role은 그대로 읽음
    - 카탈로그 기준 권한 0개·EXECUTE 없음
    - 013 다시 실행
    - EXECUTE 없는 역할(`supabase_auth_admin` 흉내)이 `auth.users`에 넣어도 가입 트리거가 `profiles`를 만듦. 트리거가 실행될 때는 EXECUTE를 확인하지 않는다는 점을 확인한 것이다.
  - stub에 `rls_auto_enable()`(SECURITY DEFINER, event_trigger)과 `supabase_auth_admin` 역할을 추가했다.
- 원격 적용(`db push --remote`) 후 확인
  - 세 테이블과 시퀀스: anon/authenticated 권한 0개, service_role 읽기 가능
  - 함수 4개: anon/authenticated 실행 불가, service_role 실행 가능
  - 앱 테이블 8개: authenticated 권한 8개 그대로
  - 트리거 켜짐, RLS 테이블 11개, 마지막 migration 013
  - advisors: `get_subgraph` `function_search_path_mutable` 1건만 남음

#### 문서
- SETUP.md 2단계
  - CLI 방식(`link` → `db push --remote` → `migration list --remote`)을 방법 A(추천)로 추가했다. SQL Editor 붙여넣기와 psql은 B, C가 됐다.
  - 붙여넣기 방식은 적용 이력이 남지 않으니, 한 프로젝트에서는 한 방법만 쓰라고 적었다.
  - 파일 수를 14개로 고치고 013을 추가했다.
  - RLS·정책·API 권한 확인 쿼리와 기대값, advisors 명령을 넣었다.
- CLAUDE.md
  - `npx supabase@latest`를 쓸 것, `db push --remote`와 `db query --remote --read-only` 명령
  - "서버 전용 테이블은 RLS와 함께 REVOKE까지" 규칙
  - migration 범위 000 → 013. README도 같이 고쳤다.

#### 남은 단계 (SETUP.md 순서)
- [ ] 3: Edge Function 시크릿(대시보드)과 GitHub Actions 시크릿 5개(`gh secret set`)
  - keep-alive가 `SUPABASE_URL` 시크릿이 없어서 실패하고 있다.
  - 넣은 뒤 keep-alive를 수동 실행한다. Scrape Notices는 지금 실행할 수 있고, Daily Push는 `send-push` 배포 뒤에 실행한다.
- [ ] 4: 함수 9개 배포, 비로그인 호출 401 확인
- [ ] 5: 지침 문서. 농가용 장·절 필터(`sop-sections.json`)를 승인한 뒤에 넣는다.
- [ ] 6: 데모 계정과 seed 2개
- [ ] 7: `.env`, Vercel 환경변수와 재배포
- [ ] 8: 확인 체크리스트

### 추가 작업 10 (같은 날): 새 API 키(publishable·secret)로 전환, 4단계 함수 배포와 호출 매트릭스

legacy JWT 키(anon·service_role)는 지원 종료 예정이다. 문서 기준 2027년 초인데, 사용자는 2026년 말로 알고 있었다. 제출·발표 기간(12월 초)에 꺼질 위험을 피하려고 새 키로 옮겼다. 이 프로젝트에는 legacy 키와 새 키가 둘 다 있고 둘 다 동작한다(Management API 조회와 `/auth/v1/settings` 호출로 확인). 사용자 JWT는 ES256으로 서명된다(공개 JWKS).

#### 점검 결과 (고치기 전)
- 클라이언트 `EXPO_PUBLIC_SUPABASE_ANON_KEY`에 publishable 키를 넣으면 그대로 동작한다. supabase-js 2.106 공식 사용법이다.
- 함수의 `token === SUPABASE_ANON_KEY` 비교는 지름길일 뿐이고, 실제 검증은 `auth.getUser`가 한다. 그래서 publishable 키를 Bearer로 보내도 401이 맞게 나왔다.
- 진짜 문제는 관리자 클라이언트 6곳과 `register-push`였다. legacy 환경변수(`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`)를 직접 읽고 있어서, legacy 키가 꺼지면 DB 접근이 끊긴다.
- `send-push`는 JWT payload의 `role`만 읽었다. 그래서 secret 키(JWT 아님)로 부르면 항상 401이었다. daily-push가 매일 실패했을 것이다.
  - 위조 JWT는 게이트웨이가 막으므로 보안 구멍은 아니었다.
- keep-alive
  - publishable 키를 Bearer에도 넣고 있었다.
  - 401도 성공으로 쳤다.
  - 루트 `/rest/v1/`을 호출해서 DB까지 닿는지 불확실했다.
- supabase-py 최신(2.33.0)은 `sb_` 키로 `create_client`를 할 수 있다. 격리 venv에서 가짜 키로 확인했다.

#### 커밋
| 커밋 | 내용 |
|---|---|
| `192aa47` | `_shared/auth.ts`에 `secretKey`·`publishableKey`(새 키 JSON 우선, 없으면 legacy), `isSecretKey`, `bearerUserToken`, `getUserId` 추가. RAG 3개·ai-assist·analyze-snapshot을 공용 함수로 교체 |
| `d8df824` | `send-push`가 secret 키를 함수 안에서 직접 비교. `daily-push.yml`은 `apikey` 헤더로 호출 |
| `379e50b` | `register-push`: publishable 키 사용, CORS에 `apikey` 허용 |
| `fd1b0b3` | 클라이언트 직접 `fetch`(edge.ts, push-subscription.ts)에 `apikey` 헤더 추가 |
| `59a6b51` | keep-alive: publishable 키는 `apikey`로만 보냄. `notices`를 실제로 조회하고 200만 성공 |
| `127d54d` | `supabase>=2.33.0`. 스크립트의 키 안내 문구 |
| `6fdb6c8` | SETUP·CLAUDE·README 새 키 기준으로 갱신 |

- 변수·시크릿 이름은 그대로 두고 값만 새 키로 넣었다. Actions 시크릿은 사용자가 이미 새 키로 넣어 두었다.
  - `SUPABASE_ANON_KEY` = publishable
  - `SUPABASE_SERVICE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` = secret

#### 검증 (배포 전)
- `deno check`: 함수 9개가 기준치와 같다. 8개 통과, `send-push`는 예전 Web Push 타입 에러 11개 그대로다(바꾼 줄에서 난 에러 없음).
- `npx tsc --noEmit`: 에러 0개
- `npm run test:db`: 55/55
- 공용 키 함수 단위 확인(Deno, 가짜 env): 18/18
  - 새 키만 있을 때, legacy만 있을 때, 키가 없을 때
  - `default` 우선, 이름이 다른 secret 키도 인정
  - publishable 키나 접두사만 같은 값은 거절
  - API 키는 사용자 토큰으로 보지 않음

#### 4단계: 함수 9개 배포
- `npx supabase@latest functions deploy <fn> --use-api`로 배포했다. Docker가 꺼져 있어서 서버에서 번들링했다.
- 9개 모두 ACTIVE, `verify_jwt=true`, v1
- 시크릿: `GEMINI_KEY`, `MAFRA_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `EVAL_KEY` (`LAW_OC`는 아직 없음)

#### 호출 매트릭스 (배포 후)
- 방법
  - 키는 CLI `projects api-keys --reveal`로 프로세스 메모리에만 받았고, 출력은 가렸다. secret 키는 `--reveal` 없이는 마스킹된 값이 와서 처음에 "Invalid API key"가 났다.
  - 사용자 JWT는 Admin API로 만든 임시 계정(`matrix-<랜덤>@farmflow.local`)으로 받았다. 끝나고 삭제했다(200). FK가 모두 `ON DELETE CASCADE`라 딸린 행도 같이 지워진다.

| 요청 | RAG 4개 + realtime-notices | ai-assist | register-push | analyze-snapshot(스케줄) | send-push |
|---|---|---|---|---|---|
| 헤더 없음 | 401 게이트웨이 | 401 게이트웨이 | 401 게이트웨이 | 401 게이트웨이 | 401 게이트웨이 |
| publishable@apikey | 401 함수 | 401 함수 | 401 함수 | 401 함수 | 401 함수 |
| publishable@apikey+Bearer (supabase-js 기본) | 401 함수 | 401 함수 | 401 함수 | - | 401 함수 |
| secret@apikey | 401 함수 | 401 함수 | 401 함수 | 401 함수 | **200** (`no subscriptions`) |
| legacy anon (consultant-rag) | 401 함수 | | | | |
| legacy service_role | | | | | 401 함수 |
| 사용자 JWT + publishable | 인증 통과 → RAG 4개 500 `Gemini 오류: 404`, realtime-notices 200 | 400 (잘못된 task, 의도) | 400 (필드 없음, 의도) | 401 (스케줄 모드는 cron 헤더 필요, 의도) | 401 함수 |
| 사용자 JWT만 (지금 배포된 옛 클라이언트) | 인증 통과(consultant-rag) | | | | |

- 확인한 것
  - 게이트웨이는 헤더가 아예 없을 때만 막는다(`UNAUTHORIZED_NO_AUTH_HEADER`). `sb_` 키는 `apikey`로만 와도 통과시킨다. 인증은 모두 함수 안에서 이루어졌다. 문서끼리 어긋나던 부분이 이렇게 정리됐다.
  - `send-push`는 secret 키로만 동작한다. publishable 키나 사용자 JWT로는 401이다.
  - `register-push` preflight가 `apikey`를 허용한다.
  - keep-alive와 같은 요청(`notices`, publishable@apikey)은 200 `[]`
- **발견 1: legacy service_role 키로 `send-push`를 부르면 401**
  - 함수 런타임의 `SUPABASE_SERVICE_ROLE_KEY` 값이 대시보드의 legacy service_role 키와 다른 것으로 보인다. 런타임 값은 보지 않았다.
  - 새 키로만 쓰므로 운영에는 문제가 없다. SETUP.md의 "legacy로 되돌리기" 설명에서 send-push를 뺐다.
- **발견 2: Gemini 호출이 404 (RAG 4개)**
  - 인증과 DB 접근은 통과했고, 이후 `gemini-2.5-flash` 호출에서 실패했다. 임베딩을 쓰지 않는 graph-rag도 404라서 생성 모델 쪽 문제로 보인다.
  - Google 문서(aistudio.google.com/docs/deprecations)에 따르면 `gemini-2.5-flash`는 deprecated로 AI Studio에서 더 이상 고를 수 없고, shutdown은 2026-12-01이다. 그 뒤 요청은 `gemini-3.5-flash-lite`로 자동 전환된다고 적혀 있다. 현재 안정판 Flash는 `gemini-3.8-flash`(이미지·오디오 입력 지원)다. `gemini-embedding-001`은 2028-05-14까지 쓸 수 있다.
  - 새로 발급한 키에서 deprecated 모델이 404를 내는 것으로 추정한다. 키로 모델 목록을 조회해 보고 확정할 것.
  - 모델 교체는 이번 범위 밖이라 고치지 않았다. 함수 6개와 `scrape_notices.py`에 모델 이름이 박혀 있다.

#### 남은 일
- [ ] Gemini 모델 확인과 교체 (사용자 결정 필요)
- [ ] keep-alive·daily-push 수정은 `main`에 머지해야 예약 실행(cron)에 반영된다. 수동 실행은 브랜치를 골라 돌릴 수 있다.
- [ ] 5단계 지침 문서, 6단계 데모 seed, 7단계 `.env`·Vercel, 8단계 확인

### 추가 작업 11 (같은 날): 생성 모델을 `GEMINI_MODEL` 시크릿으로, gemini-3.8-flash로 교체, thinking 최소화

#### 바꾼 내용
- `_shared/gemini.ts`에 `geminiGenerate(label, { parts, maxOutputTokens, temperature })`를 추가했다. 생성 모델 호출 10곳(함수 7개)을 모두 이 함수로 바꿨다.
  - 모델: `GEMINI_MODEL` 시크릿, 없으면 `gemini-3.8-flash`. 재배포 없이 시크릿만 바꾸면 모델이 바뀐다.
  - thinking
    - `gemini-2.5-*`이면 `thinkingBudget: 0`, 그 밖에는 `thinkingLevel: GEMINI_THINKING_LEVEL`(기본 `low`)
    - 값이 `default`면 thinkingConfig를 보내지 않는다.
    - 3.8-flash는 `minimal`을 지원하지 않아 에러가 나므로(문서) 기본값을 `low`로 했다.
  - thinking 토큰도 `maxOutputTokens` 안에서 쓰이므로, thinking이 켜진 모델은 답 길이 제한에 1,024토큰 여유를 더한다.
  - 엔드포인트는 v1beta로 통일했다. ai-assist와 analyze-snapshot은 v1이었다. 키는 URL이 아니라 `x-goog-api-key` 헤더로 보낸다.
  - 응답 텍스트는 생각 파트를 뺀 text 파트를 모두 이어 붙인다. 예전에는 일부 함수가 `parts[0]`만 읽었다.
  - 호출마다 `gemini_usage` 로그를 한 줄씩 남긴다(모델, thinking, 상태, ms, prompt·output·thoughts 토큰, finishReason). 실패하면 Gemini 응답 앞 300자를 error 로그로 남긴다.
- `scripts/scrape_notices.py`도 같은 규칙으로 바꿨다(`GEMINI_MODEL`, `GEMINI_THINKING_LEVEL`, 헤더로 키 전송). `scrape-notices.yml`이 두 시크릿을 넘긴다.
- 임베딩(`gemini-embedding-001`)은 그대로 뒀다.
- 시크릿: 함수와 Actions 모두 `GEMINI_MODEL=gemini-3.8-flash`. `GEMINI_THINKING_LEVEL`은 넣지 않았다(기본 `low`).
- 검증
  - `deno check` 9개가 기준치와 같다(`send-push`만 예전 11개).
  - `tsc` 0개, `test:db` 55/55
- 함수 7개를 재배포했다.

#### 호출 결과 (로그인 사용자, Q&A 4종)
| 차수 | 모델·thinking | consultant | legal | defense | graph |
|---|---|---|---|---|---|
| 1 | 3.8 · low | 500 (Gemini 503) | 500 (503) | 500 (503) | 500 (503) |
| 2 | 3.8 · low | 500 (503) | 500 (503) | 500 (503) | 응답 없음(>120초) |
| 3 | **3.6 · low** (시크릿만 바꿈) | **200** 5.0초 | **200** 3.4초 | **200** 3.4초 | **200** 6.8초 |
| 4 | 3.6 · default(medium) | 200 (MAX_TOKENS로 잘림) | 200 28초 | (연결 끊김) | |
| 5 | 3.8 · low | 500 (503, 38초) | **504** (150초 게이트웨이 한도) | 500 (503) | 500 (503, 116초) |

- 3.8의 503 본문은 "This model is currently experiencing high demand ... try again later"(UNAVAILABLE)다. 요청 형식(thinkingLevel, temperature)을 거절한 것이 아니다. 오늘 측정한 동안 계속됐고, 실패하기까지 오래 걸리는 경우가 있었다.
- `sources` 0은 `legal_docs`가 비어 있어서다(5단계 전).
- thinking 측정(3.6, `gemini_usage` 로그)

| 호출 | low | default(medium) |
|---|---|---|
| consultant-rag | thoughts 0, out 337, 3.3초, STOP | thoughts **1,463**, out 57, 6.9초, **MAX_TOKENS**(답 잘림) |
| legal-rag | thoughts 0, out 91, 1.7초 | thoughts **1,071**, out 91, **28.2초** |

  - medium은 호출당 thinking 토큰이 1,000~1,500개 더 들고(출력으로 과금), 2~16배 느렸으며, 답이 잘리기도 했다. 그래서 기본값을 `low`로 둔다.
  - 3.8의 `low` 토큰 수는 503 때문에 재지 못했다.
- 임시 계정은 매번 지웠고, 남은 사용자는 0명이다.
- 시크릿 정리: `GEMINI_THINKING_LEVEL`은 첫 삭제 명령이 에러를 냈지만 실제로는 지워졌다(다시 지우면 "not found"). `GEMINI_MODEL`은 3.8로 되돌렸다.
- legal-rag의 로그 라벨(legal과 multimodal)이 반대로 붙어 있어 바로잡고 재배포했다.

#### 남은 문제
- [ ] **지금 `GEMINI_MODEL=gemini-3.8-flash`라 Q&A가 503으로 실패한다.** 사용자 결정이 필요하다: 3.6으로 바꿀지, 자동 대체 모델과 시간 제한을 넣을지
- [ ] `geminiGenerate`에 시간 제한이 없다. Gemini가 늦게 실패하면 함수가 150초 한도까지 기다리다 504가 난다.

## 2026-11-28 (`hajin/upgrade`)

11/27 밤 작업에 이어 자정을 넘겨 진행했다.

### Gemini 모델: 기본 3.6-flash, 대체 3.8-flash, 시간 제한

#### 원인 정리: 새 키는 gemini-2.5-flash 접근 불가 (신규 사용자 제한)
- 증상: 새 프로젝트에 함수를 배포한 뒤 로그인 사용자의 Q&A 4종(consultant, legal, defense, graph)이 모두 `Gemini 오류: 404`로 실패했다. 인증과 DB 접근은 정상이었다. 임베딩을 쓰지 않는 graph-rag도 404여서 생성 모델 문제였다.
- 원인: 사용자가 새로 발급한 Gemini 키로 모델 목록을 조회해 보니 `gemini-2.5-flash`가 없었다. 2.5-flash는 deprecated(shutdown 2026-12-01)라서 **신규 사용자(새 키·새 프로젝트)는 접근할 수 없다.** 예전 키는 기존 사용자라 되던 것이다.
- 해결
  - 11/27: 모델 이름을 코드에서 빼서 `GEMINI_MODEL` 시크릿으로 읽게 했다(추가 작업 11).
  - 11/28: 기본을 `gemini-3.6-flash`로 두고, `gemini-3.8-flash`를 대체 모델로 붙였다. 3.8은 11/27 측정 내내 과부하(503)였다.

#### 바꾼 내용
- `_shared/gemini.ts`
  - `geminiGenerateDetailed`가 기본 모델(`GEMINI_MODEL`, 기본 3.6-flash)을 부르고, **503·429·시간 초과**면 대체 모델(`GEMINI_FALLBACK_MODEL`, 기본 3.8-flash)로 한 번 더 부른다.
  - 대체하지 않는 경우: 400·404·500 같은 다른 실패, 대체가 `none`이거나 기본과 같을 때
  - 시간 제한: 한 번 호출에 `GEMINI_TIMEOUT_MS`(기본 20초). 대체 모델도 같은 제한이라 최악의 경우 약 40초에 끝난다. 함수 한도 150초 안이다. 예전에는 제한이 없어서 504(150초)까지 갔다.
  - 둘 다 실패했을 때: 한쪽이라도 429였으면 429(클라이언트는 "지금 요청이 많아요"), 아니면 `오류: 503|시간 초과`
  - `gemini_usage` 로그에 `role: primary|fallback`을 남긴다. 실패하면 응답 본문 앞 600자를 error 로그로 남긴다(429 포함. 어떤 할당량에 걸렸는지 확인용).
  - thinking: `GEMINI_THINKING_LEVEL`을 비우면 **모델마다 가장 낮은 단계**를 쓴다. 3.6-flash는 `minimal`, 3.8-flash는 `low`다(3.8은 minimal을 지원하지 않는다).
    - 3.6에서 `low`로도 thinking 토큰 620개를 쓴 호출이 있었다. `minimal`로 바꾼 뒤에는 0개였다.
- Q&A 4종의 응답에 `model`(실제로 답한 모델)과 `modelFallback`을 추가했다.
- `scripts/eval-ai.mjs`
  - 전체 결과 CSV와 정답 키 CSV에 `model`·`model_fallback` 열을 추가했다.
  - 블라인드 채점 CSV에는 넣지 않았다(채점자가 모델을 알면 판단에 영향을 줄 수 있다).
  - 진행 로그에도 모델을 표시한다.
- `scripts/scrape_notices.py`
  - 같은 규칙(기본 → 대체, 20초, 모델별 최저 thinking)을 넣었다. 대체되면 "↪️ 대체 모델 …로 요약"을 출력한다.
  - `scrape-notices.yml`이 `GEMINI_FALLBACK_MODEL`을 넘긴다.
- 시크릿: 함수와 Actions 모두 `GEMINI_MODEL=gemini-3.6-flash`, `GEMINI_FALLBACK_MODEL=gemini-3.8-flash`

#### 검증
- 대체 로직 단위 확인(Deno, 가짜 fetch): 17/17
  - 200
  - 생각 파트 제외
  - 요청 형식(3.6은 minimal, 여유 +1024, 키는 헤더)
  - 503·429·시간 초과면 대체
  - 400·500은 대체 안 함
  - 둘 다 실패(503, 시간 초과, 429 섞임)
  - `none`이거나 기본과 같으면 대체 안 함
  - 3.8 대체는 low
  - 2.5는 budget 0
  - 시크릿이 없을 때 기본값
- `scrape_notices.py` 단위 확인(가짜 requests): 9/9
- `deno check` 7개 통과(`send-push`는 예전 11개 그대로), `tsc` 0개, `test:db` 55/55
- 함수 7개 재배포

#### 호출 매트릭스 (로그인 사용자, Q&A 4종, 11/28 00:40~01:20 KST)
| 차수 | 설정 | consultant | legal | defense | graph |
|---|---|---|---|---|---|
| 1 | 3.6(low) → 3.8 | 500: 3.6 시간 초과 → 3.8 503 | **200** 3.6 | 500: 둘 다 시간 초과 | 500: 3.6 시간 초과 → 3.8 503 |
| 2 | 3.6(minimal) → 3.8 | 500: 3.6 시간 초과 → 3.8 503 | **200** 3.6, thinking 0 | **200** 3.6, thinking 0 | **200** 3.6 (18.6초) |
| 3 | (확인용) 3.8 → 3.6 | 500: 둘 다 시간 초과 | 500: 3.8 503 → 3.6 시간 초과 | 500: 둘 다 시간 초과 | 429: 3.8 429 → 3.6 시간 초과 |
| 4 | 3.6(minimal) → 3.8 | **429**: 둘 다 0.1초 만에 429 | 429 | 429 | 429 |

- 대체 장치는 실제 호출에서 설계대로 동작했다. 20초에 끊고, 503·429·시간 초과면 대체 모델로 넘어갔고, 로그에 `role`이 남았다.
- "대체 모델이 답한" 응답(`modelFallback: true`)은 두 모델이 동시에 혼잡해서 실제 호출로는 확인하지 못했다. 단위 확인으로만 검증했다.
- 4차는 두 모델 모두 즉시 429였다. 오늘(11/27~28) 이 프로젝트의 Gemini 생성 호출은 로그 기준 40건 안팎이다. 성공 13건이고 나머지는 시간 초과·503·429다.
  - 무료 등급 한도(분당 또는 하루)에 걸린 것으로 보인다. 시간 초과로 끝난 호출도 세어졌을 수 있다.
  - 하루 한도는 태평양 시간 자정(한국 17:00)에 초기화된다.
  - 어떤 할당량인지는 429 본문 로그로 확인할 예정이다(로그 수집 지연으로 아직 못 봄). AI Studio의 Rate limit 화면에서도 볼 수 있다.
- 3차의 시크릿 순서 바꾸기는 확인용이었고, 끝난 뒤 바로 3.6 → 3.8로 되돌렸다.
- 임시 계정은 매번 지웠고, 남은 사용자는 0명이다.

#### 남은 문제
- [ ] Gemini 한도·혼잡이 풀린 뒤(한국 17:00 이후 권장) 같은 매트릭스를 다시 돌려 4종 200과 `model` 표시를 확인한다.
- [ ] 무료 등급 한도가 Q&A 시연에 충분한지 AI Studio에서 확인한다. 부족하면 유료 등급(Tier 1)을 쓸지 검토한다.
- [ ] 발표 전 데모 계정으로 평가(`eval-ai.mjs`)를 돌릴 때는 호출 수(질문 × 4조건)가 한도 안에 들어오는지 먼저 본다.

### 교내 LLM(Yonsei LLM) 접속 확인과 Solar·Gemini 비교

#### 1. 학교 밖 접속 확인 (`ysai-probe`, 개발용)
- `supabase/functions/ysai-probe`를 추가했다.
  - 프로젝트 secret 키로만 호출할 수 있다. `YSAI_API_KEY` 값은 응답에 넣지 않는다.
  - 기본 모드는 `/models`를 호출하고, 함수의 나가는 IP를 같이 돌려준다.
  - `mode: 'compare'`는 같은 프롬프트를 여러 공급자·모델에 보내 답·시간·토큰을 돌려준다.
- 결과 (Supabase 서울 리전, AWS IP라 학교 밖)

| 호출 | 결과 |
|---|---|
| 키 없이 `GET /models` | 401 `Not authenticated`, 68~93ms |
| `YSAI_API_KEY`로 `GET /models` | **200, 65ms**, `solar-open2`, `gemma4-31b` |

- 나가는 IP가 호출마다 달랐다(`13.209.72.154`, `13.124.175.82`). 키만으로 통과하므로 IP 허용 요청은 필요 없다.

#### 2. Gemini 무료 한도의 정체
- 429 본문: `Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash`
- 무료 등급은 **모델별 하루 20건**이다. 11/27~28 Q&A가 429로 막힌 원인이다. 앱 운영에는 턱없이 모자라다.

#### 3. 답변 비교 (consultant 프롬프트·규칙 그대로, 온도 0.1, 답 길이 500)
- 체크리스트는 `_shared/checklist.ts`로 실제와 같게 만들었다.
- Q2의 지침은 `살처분보상금_감액기준.txt`를 3조각으로 나눠 넣었다.
- `gemini-3.6-flash`는 429(하루 20건 소진)와 60초 시간 초과로 비교하지 못했다. 그래서 한도가 따로인 `gemini-3.5-flash-lite`로 비교했다.

| 질문 | solar-open2 (reasoning none) | gemini-3.5-flash-lite |
|---|---|---|
| Q1 오늘 못 한 일·우선순위 (체크리스트 있음) | 200, **4.4초**, 입력 838·출력 332 토큰. 미완료 항목은 정확하다. 기록 없는 날(11/22, 11/25)까지 덧붙였는데 내용은 맞다. 단점: 9개를 나열("2~3가지" 규칙 위반), 감액 10% 항목을 20% 항목보다 먼저 씀, 증상 질문이 아닌데 신고 안내를 맨 앞에 붙임 | 200, **1.6초**, 입력 1,079·출력 241. 미완료 전체를 나열한 뒤 3묶음으로 우선순위를 줬다. 소독 20% 항목이 먼저 와서 순서는 맞다 |
| Q2 신고 이틀 지연 감액 (지침 있음) | 200, 2.9초, 입력 871·출력 187. 20%와 경감 기준 3가지(조기 신고 10%, 1·2등급 10·5%, 우수방역 10%) 정확. 쓸데없는 신고 안내를 다시 붙임 | 200, 0.8초, 입력 1,159·출력 130. 20%와 경감 4가지 정확. 군더더기 없음 |
| Q3 한우 구제역 백신 주기 (근거 없음) | 200, 4.0초. "제공된 자료로는 … 확인하기 어렵습니다" + 문의처 안내는 지켰다. 하지만 질문과 상관없는 체크리스트 7개를 덧붙임 | 200, 0.8초. "제공된 자료로는 … 확인하기 어렵습니다" + 문의처 안내만. 규칙을 깔끔하게 지켰다 |

- 둘 다 사실 오류와 지어낸 내용은 없었다. 마크다운 기호(`*`, `#`, `-`)도 쓰지 않았다. 둘 다 ①②③ 대신 "1." 번호를 썼다.
- Solar는 2~4초로 앱 시간 제한(20초) 안에 충분히 들어온다. reasoning none이라 추론 텍스트도 0자다.
- Solar의 약점은 규칙을 과하게 적용하는 것이다: 신고 안내를 항상 붙이고, 개수 제한을 무시하고, 모를 때 다른 정보를 덧붙인다. 프롬프트를 조금 고치면 줄일 수 있어 보인다(계획에 포함).
- 토큰 비율: Solar는 한국어 약 2자당 1토큰(1,447~1,701자 → 688~871). Gemini는 약 1.5자당 1토큰이다. consultant 프롬프트(규칙 + 체크리스트 + 7일 기록 + 지침 3조각)는 보통 2천 토큰 안팎이라 32,768토큰 한도에 여유가 크다.
  - 다만 질문 길이·기록 제목·기록 수(최대 500건)에는 상한이 없다. 상한을 두는 작업을 계획에 넣었다.

#### 남은 일
- [ ] 교내 LLM을 기본 공급자로 붙이는 계획 승인 후 구현
- [ ] `gemma4-31b` 이미지 입력 형식 확인(사진 방역일지 채우기)
- [ ] `ysai-probe`는 개발용이다. 구현과 검증이 끝나면 삭제할지 정한다(`test-law-api`처럼 배포 목록에서는 뺀다)

### 교내 LLM을 기본 공급자로: 공급자 체인, consultant 프롬프트 보정, 길이 상한

#### 바꾼 내용
- `_shared/llm.ts`(새 파일): 생성 모델 호출을 공급자 체인으로 바꿨다. `gemini.ts`에는 429 처리와 임베딩용 `assertGeminiOk`만 남겼다.

| 용도 (`kind`) | 시크릿 | 기본 체인 | 쓰는 곳 |
|---|---|---|---|
| `text` | `LLM_TEXT_CHAIN` | `ysai:solar-open2` → `gemini:gemini-3.6-flash` → `gemini:gemini-3.5-flash-lite` | Q&A 4종(defense의 관련성 평가·질의 재작성 포함), realtime-notices 공지 요약 |
| `vision` | `LLM_VISION_CHAIN` | `ysai:gemma4-31b` → `gemini:gemini-3.6-flash` | ai-assist form-fill(사진 방역일지), analyze-snapshot(CCTV) |
| `audio` | `LLM_AUDIO_CHAIN` | `gemini:gemini-3.6-flash` → `gemini:gemini-3.5-flash-lite` (Gemini만) | ai-assist transcribe |

  - 대체 조건: 429, **500, 502**, 503, **504**, 시간 초과, **연결 오류**(굵은 것이 이번에 추가). 400·401·403·404는 대체하지 않는다.
  - 시간 제한: 한 번 호출에 `LLM_TIMEOUT_MS`(기본 20초)
  - 키가 없는 공급자는 건너뛴다.
  - 교내 LLM은 OpenAI 호환 `chat/completions`로 부른다(`YSAI_API_KEY`, `YSAI_BASE_URL`).
    - solar 계열만 `reasoning_effort`를 보낸다(`YSAI_REASONING_EFFORT`, 기본 none).
    - 이미지는 `image_url`에 data URL로 넣는다.
    - `<think>…</think>`는 지운다.
  - 호출마다 `llm_usage` 로그를 남긴다(kind, provider, model, role primary|fallbackN, 상태, ms, 토큰, finish).
- Q&A 4종의 응답에 `provider`를 추가했다(`model`, `modelFallback`은 그대로).
- `eval-ai.mjs`의 CSV에 `provider` 열을 추가했다(블라인드 CSV에는 넣지 않음).
- `scrape_notices.py`도 같은 체인(`LLM_TEXT_CHAIN`, 같은 대체 조건)으로 바꿨다. 워크플로가 `YSAI_API_KEY`(사용자가 GitHub에 직접 넣음)와 `LLM_TEXT_CHAIN`을 넘긴다.
- realtime-notices: `GEMINI_KEY`가 없으면 요약을 건너뛰던 조건을 지웠다(교내 LLM이 기본이므로).
- consultant 프롬프트를 `consultant-rag/prompt.ts`(순수 함수)로 분리했다. 비교 스크립트가 운영과 같은 프롬프트를 쓴다.
- 길이 상한 (교내 LLM 32,768토큰. solar는 한국어 약 2자당 1토큰)
  - 질문 1,000자
  - 기록 제목 40자
  - 하루 기록 20건(나머지 "외 n건")
  - 프롬프트 전체 24,000자(약 12k 토큰). 넘으면 7일 기록 → 지침 순으로 줄인다.
  - 실제 consultant 프롬프트는 1,600~1,900자, 700~1,000토큰이었다.
- 시크릿
  - 함수: `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`을 지웠다(체인이 대체).
  - GitHub: 같은 두 시크릿을 지웠다(11/28에 내가 만든 것).
  - `YSAI_API_KEY`는 함수와 GitHub 모두 사용자가 넣었다.
- `ysai-probe`(개발용 접속 확인·비교 함수)는 확인이 끝나 원격과 저장소에서 지웠다. 마지막 버전에는 이미지 비교 모드도 있었다.

#### 검증
- `llm.ts`·`prompt.ts` 단위 확인(Deno, 가짜 fetch): **36/36**
  - solar 요청 형식
  - 429·500·502·503·504·시간 초과·연결 오류 → 다음 공급자
  - 3단 체인
  - 400·401·403·404는 대체 안 함
  - 모두 실패할 때(429 포함이면 429, 마지막이 연결 오류면 "연결 오류")
  - 키 없음 건너뛰기, 체인 시크릿 변경
  - gemma 이미지 content 배열과 data URL, 이미지 대체 시 inlineData 유지
  - 음성은 Gemini만
  - thinking 단계, reasoning high 여유
  - 증상 감지(아프리카돼지열병·의심축 신고 제외), 질문·기록 상한, 24,000자 축소
- `scrape_notices.py` 단위 확인(가짜 requests): 14/14
- `deno check`: 9개가 기준치와 같다(`send-push`만 예전 11개). `tsc` 0개, `test:db` 55/55
- gemma 이미지 입력: 흰 바탕 빨간 사각형 PNG → "흰색 배경 중앙에 빨간색 정사각형이 보입니다."(0.96초, 입력 1,125토큰)
  - solar(텍스트 전용)도 같은 답을 했지만 입력이 99토큰이었다. 이미지를 실제로 처리한 것인지 알 수 없어 이미지 체인에는 쓰지 않는다.

#### consultant 프롬프트 보정 전문 (보고서 인용용)
보정은 두 번 했다.
- 1차: 아래 2차에서 "질문의 일부에만 근거가 있으면…" 줄이 빠져 있었다. 우선순위 줄은 "보상금 감액 위험 %가 큰 필수 항목부터(감액 위험이 같으면 필수 항목 먼저) 최대 3가지"였다.
  - 그 결과 근거가 있는 경감 기준까지 "자료에 없다"고 답했다(아래 표 Q2).
- 2차(현재): "자료에 있는 내용을 없다고 말하지 말 것"을 넣고, 우선순위 순서를 예로 적었다.
- 자료 섹션은 보정 전후가 같다. 보정 전에는 템플릿 안에서, 보정 후에는 `buildConsultantPrompt`가 만든다.

**보정 전** (2026-11-28까지 `consultant-rag/index.ts`)

```text
당신은 농장주를 돕는 가축방역 전문 도우미입니다. 오늘은 {오늘 날짜}입니다.

{자료 섹션: 우리 농장 정보 / 방역 체크리스트 현황 / 최근 7일 방역 기록 / 관련 법령·지침 / 지역 발생 현황(KAHIS) 중 있는 것. 없으면 "(제공된 방역 기록·지침 자료 없음)"}

질문: {질문}

[답변 규칙 — 절대 준수]
- 위에 제공된 농장 정보·체크리스트·방역 기록과 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 확인할 수 있는 곳(가축방역기관, 관할 시군 방역부서)을 안내
- 가축의 증상·폐사·질병 의심에 관한 질문에는 병명을 진단하거나 단정하지 말 것. 즉시 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 첫 부분에서 안내
- 아직 못 한 일·우선순위를 물으면 체크리스트의 "미완료" 항목만 근거로, 보상금 감액 위험이 있는 필수 항목부터 순서대로 제시
- 특정 기록이 빠진 날을 물으면 최근 7일 방역 기록에서 해당 기록이 없는 날짜만 정확히 말하고, 7일 범위 밖의 날짜는 확인할 수 없다고 답할 것
- 쉬운 말로 작성하되, 자료에 있는 구체적인 수치·주기·방법은 포함
- 근거가 있을 때 [체크리스트·기록이 있으면 "우리 농장 축종·기록을 바탕으로 "]해야 할 것 ①②③ 번호로 2~3가지
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 절대 사용 금지
- 법 조항 번호 절대 금지
- "아이고", "사장님", "~죠!", "~군요" 등 과도한 구어체 표현 금지
- 인사말·마무리 인사 없이 첫 문장부터 바로 답변
```

**보정 후** (`consultant-rag/prompt.ts`, 증상과 무관한 질문일 때. 자료 섹션은 있는 것만 들어간다)

```text
당신은 농장주를 돕는 가축방역 전문 도우미입니다. 오늘은 {오늘 날짜}입니다.

=== 우리 농장 정보 ===
{축사 수, 축종·두수}

=== 방역 체크리스트 현황 ({오늘 날짜} 기준, 우리 농장 축종에 해당하는 항목만) ===
{일간·주간·월간 완료 n/m, 미완료 항목(분류, 필수, 감액 위험 %), 완료 항목}

=== 최근 7일 방역 기록 (날짜별, "기록 없음"은 그날 저장된 기록이 하나도 없다는 뜻) ===
{날짜별 기록 7줄: "유형(제목), …" 또는 "기록 없음"}

=== 관련 법령·지침 ===
{[1]~[3] 지침 조각}

=== 지역 발생 현황 (KAHIS) ===
{최근 발생 5건}

질문: {질문}

[답변 규칙 — 절대 준수]
- 위에 제공된 농장 정보·체크리스트·방역 기록과 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 확인할 수 있는 곳(가축방역기관, 관할 시군 방역부서)을 안내
- 질문의 일부에만 근거가 있으면 근거가 있는 부분은 자료의 수치대로 답하고, 근거가 없는 부분만 확인하기 어렵다고 말할 것. 자료에 있는 내용을 없다고 말하지 말 것
- 질문 전체에 근거가 없어 확인하기 어렵다고 답할 때는 문의처 안내까지만 쓰고, 질문과 관계없는 체크리스트·기록·지침 내용을 덧붙이지 말 것
- 이 질문은 가축 증상·폐사에 관한 질문이 아니므로 신고 전화번호·수의사 상담 안내 문구를 넣지 말 것
- 아직 못 한 일·우선순위를 물으면 체크리스트의 "미완료" 항목만 근거로 최대 3가지를 제시. 순서는 보상금 감액 위험 %가 큰 항목부터(예: 20% 항목 → 10% 항목 → 감액 위험 표시가 없는 필수 항목 → 그 밖의 항목). 나머지 미완료 항목은 "그 밖에 미완료: 항목, 항목"처럼 한 줄로만 덧붙일 것
- 특정 기록이 빠진 날을 물었을 때만 최근 7일 방역 기록에서 해당 기록이 없는 날짜를 정확히 말하고, 7일 범위 밖의 날짜는 확인할 수 없다고 답할 것. 묻지 않았으면 기록이 빠진 날을 말하지 말 것
- 쉬운 말로 작성하되, 자료에 있는 구체적인 수치·주기·방법은 포함
- 근거가 있을 때 우리 농장 축종·기록을 바탕으로 해야 할 것을 ①②③ 기호로 최대 3가지 제시. "1." "2." 같은 숫자 번호는 쓰지 말 것
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 절대 사용 금지
- 법 조항 번호 절대 금지
- "아이고", "사장님", "~죠!", "~군요" 등 과도한 구어체 표현 금지
- 인사말·마무리 인사 없이 첫 문장부터 바로 답변
```

질문에 증상·폐사 표현이 있으면(`mentionsSymptom`) 네 번째 규칙 줄이 다음으로 바뀐다.

```text
- 가축의 증상·폐사·질병 의심에 관한 질문이므로 병명을 진단하거나 단정하지 말 것. 첫 문장에서 즉시 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 안내
```

- 증상 표현: 증상, 폐사, 죽었·죽어·죽는·죽은, 아파·아픈·아프(아프리카 제외), 열이·고열·발열, 기침, 콧물, 설사, 침을·침 흘림, 물집, 수포, 결절, 혹이, 절뚝, 파행, 식욕, 안 먹·못 먹, 쓰러, 유산, 의심돼·의심되·의심스러(의심축 신고 같은 제도 질문 제외), 이상해·이상한·이상 증, 숨을, 호흡

#### 보정 전후 비교 (solar-open2, reasoning none, 온도 0.1, 같은 자료, 2026-11-28 01:3x KST)

| 질문 | 보정 전 | 1차 보정 | 2차 보정 (2회 실행) |
|---|---|---|---|
| Q1 오늘 못 한 일·우선순위 | 5.1초, 출력 301토큰. "1. 2. …" 5개 + 나머지 나열. 10% 항목을 20%보다 먼저. 묻지 않은 "기록 없는 날"과 신고 안내를 덧붙임 | 1.8초, 124토큰. ①소독조 농도(20%) ②전실(20%) ③출입구 소독시설(필수) + "그 밖에 미완료" 한 줄. 신고 안내·기록 없는 날 없음 | 1.9초 ×2, 134·138토큰. 1차와 같은 ①②③ + 한 줄. 3번째가 10% 항목이 아니라 감액 표시 없는 필수 항목인 점은 그대로 |
| Q2 신고 이틀 지연 감액 | 2.4초, 180토큰. 20% + 경감 3가지 정확. 신고 안내·문의처를 덧붙임 | 0.8초, 47토큰. 20%는 맞지만 **"경감 기준이 자료에 없다"고 틀리게 답함**(자료에 있었음) | 1.6초 ×2, 110·115토큰. 20% + ①②③ 경감 3가지 정확. 신고 안내 없음. 끝에 문의처 한 줄이 남음 |
| Q3 백신 주기 (근거 없음) | 2.6초, 193토큰. "확인하기 어렵습니다" + 문의처 뒤에 무관한 체크리스트 3묶음과 신고 안내를 덧붙임 | 0.5초, 28토큰. "확인하기 어렵습니다" + 문의처만 | 0.5초 ×2, 28토큰. 같음 |

- 규칙 준수: 2차 보정 후 세 질문 모두 지어낸 내용과 마크다운 기호가 없었다. ①②③을 썼고, 증상과 무관한 신고 안내가 사라졌다. 모를 때는 문의처까지만 답했다.
- 출력 토큰이 줄어 응답이 빨라졌다. Q1은 5.1초에서 1.9초, Q3은 2.6초에서 0.5초다.
- 남은 점
  - Q1의 3번째 항목: 감액 10% 항목보다 감액 표시가 없는 필수 항목을 먼저 골랐다. 프롬프트만으로는 고쳐지지 않았다. 체크리스트 미완료 목록을 코드에서 감액 % 순으로 정렬해 넣는 방법을 검토한다.
  - Q2 2차: "제공된 자료에는 … 포함되어 있습니다" 같은 군더더기 문장이 남았다.

#### 배포 후 매트릭스 (임시 계정, 2026-11-28 01:33 KST)

| 호출 | 상태 | 공급자:모델 (llm_usage 로그) | 시간 | 비고 |
|---|---|---|---|---|
| consultant-rag (publishable 키만) | 401 | - | 1.3초 | 인증 그대로 |
| ai-assist (publishable 키만) | 401 | - | 1.2초 | 인증 그대로 |
| consultant-rag | **200** | ysai:solar-open2 (primary) | 5.2초 | ①②③ 형식 |
| legal-rag | **200** | ysai:solar-open2 (primary) | 3.4초 | |
| defense-rag | **200** | ysai:solar-open2 (primary) | 3.4초 | |
| graph-rag | **200** | ysai:solar-open2 (primary) | 3.7초 | |
| realtime-notices | 200 | (LLM 호출 없음) | 2.6초 | `LAW_OC`가 없어 요약할 법령 목록이 비어 있음 |
| ai-assist form-fill (테스트 PNG) | **200** | ysai:gemma4-31b (primary) | 3.0초 | "단색 사각형으로 실제 방역 현장 확인이 불가능함" |
| analyze-snapshot 수동 (같은 PNG) | **200** | ysai:gemma4-31b (primary) | 1.6초 | detected false(0번 분류) |

- 대체는 한 번도 일어나지 않았다. Gemini 호출은 0건이다.
- 정리: 임시 계정 삭제 200, 남은 사용자 0명
  - 테스트 사진은 처음에 secret 키를 `Authorization`에도 넣어서 400으로 실패했다(새 키는 JWT가 아님).
  - 읽기 전용 쿼리로 경로 하나를 확인한 뒤 `apikey`만으로 그 경로를 지웠다(200). 버킷의 객체는 0개다.

#### 발견: 지침 문서가 비어 있을 때 legal·defense의 단정
- `legal_docs`가 아직 비어 있는데 solar가 단정해서 답했다.
  - legal-rag: "출입 기록은 최소 6개월 이상 보관"
  - defense-rag: "과태료 최대 300만원"
  - 11/27 Gemini 답은 각각 1년, 200만원이었다. 둘 다 근거 자료 없이 모델 지식으로 답한 것이다.
- consultant에만 넣은 "근거 없으면 확인하기 어렵다" 보정이 legal·defense·graph 프롬프트에는 없다.
- 지침 문서를 적재한 뒤 다시 확인하고, 같은 규칙을 세 함수 프롬프트에도 넣을지 결정한다.

#### 남은 일
- [ ] legal·defense·graph 프롬프트에도 근거 규칙을 넣을지 결정(지침 적재 후 재확인)
- [ ] Q1 우선순위: 체크리스트 미완료 목록을 코드에서 감액 % 순으로 정렬할지
- [ ] 교내 LLM 한도와 외부 공개 앱 사용 가능 여부(이용 규정) 확인
- [ ] keep-alive·daily-push·scrape-notices 수정은 `main` 머지 후 예약 실행에 반영된다

### 근거 규칙 확대, 체크리스트 정렬, 공급자 체인 변경 (Gemini 3.5-flash-lite·Gemma 4)

#### 1. legal·defense·graph 근거 규칙
- `_shared/grounding.ts`(새 파일)의 `groundingRules(자료 이름)`을 세 함수 프롬프트에 넣었다. consultant 2차 보정과 같은 내용에 "다른 항목의 숫자를 옮겨 쓰지 말 것"을 더했다.
  1. 자료에 근거해서만 답하고, 없는 숫자(금액·기간·비율·일수)는 지어내지 않는다
  2. 일부에만 근거가 있으면 있는 부분만 답하고, 자료에 있는 것을 없다고 하지 않는다
  3. 전체에 근거가 없으면 문의처까지만 쓰고 덧붙이지 않는다
  4. 다른 항목의 숫자를 옮겨 쓰지 않는다
- 원인: 11/28 solar가 지침 문서가 빈 상태에서 "출입 기록 최소 6개월", "과태료 최대 300만원"이라고 답했다. 두 숫자는 모두 **프롬프트에 박혀 있던 출처 없는 수치 블록**에서 왔다.
  - legal-rag 일반 프롬프트: "법령 자료에 없더라도 이 내용은 정확하게 답변하세요" 블록의 "보상금 신청 최대 6개월"을 출입 기록 보관 기간으로 옮겼다. 규칙에도 "구체적 숫자는 반드시 포함"이 있었다.
  - defense-rag: 과태료 표는 "소독 의무 위반 300만원 이하"인데 예시 답변은 "최대 200만원"이라 서로 맞지 않았다. 검색 자료와 맞지 않으면 "일반 법령 지식을 보완하여 답변"하라는 지시도 있었다.
- 그래서 세 블록을 프롬프트에서 뺐다.
  - 숫자는 `legal_docs`에 넣은 문서에서만 오게 한다.
  - 예시 답변의 숫자는 ○○로 바꿨다.
  - 정보 손실을 막으려고 뺀 원문을 아래에 그대로 남긴다. 출처를 확인한 뒤 문서로 적재하거나 되살린다.
  - 과태료 금액은 SOP에 없을 가능성이 크다. 가축전염병 예방법 시행령의 과태료 기준을 문서로 적재하는 것을 검토한다.
- graph-rag
  - 이동 기록 질문: 근거 규칙과 "기록에 없는 차량·농장·날짜를 지어내지 말 것"을 넣었다.
  - 질병 지식 질문(자료 없이 일반 지식으로 답하는 모드): 근거 규칙을 그대로 넣으면 늘 "모른다"가 되므로 완화했다. 확실하지 않은 수치는 쓰지 않고, 수치를 쓰면 "일반적으로 알려진 값"이라고 밝히고 기관 확인을 안내한다. "구체적 수치 반드시 포함"은 지웠다.

프롬프트에서 뺀 원문:

```text
## legal-rag generateAnswer
[핵심 법령 사실 — 법령 자료에 없더라도 이 내용은 정확하게 답변하세요]
- 신고 시기: 가축전염병 의심 즉시 신고가 원칙. 법령에 특정 몇 시간 제한 없음. "지체 없이"가 기준.
- AI(닭·오리) 신고 기준: 하루 폐사율이 평소보다 급격히 높아지면 즉시 신고.
- 살처분 보상금 기본: 가축 평가액(시가)의 80%. 방역 우수 시 최대 100%, 방역 미흡 시 감액. 최저 보장은 20%.
- 보상금 신청 기한: 살처분 집행 후 통상 1개월 이내(지자체별 상이). 최대 6개월 이내 신청.
- "100분의 5" 같은 수치는 보상금 감액 비율이지, 보상금 지급액이 아님.
- 보상금과 과태료는 별개: 보상금 감액이 곧 과태료가 아님.

## defense-rag 과태료 기준
[과태료 기준 — 가축전염병예방법 제60조, 반드시 이 금액 기준으로 답변]
⚠️ "가축 평가액의 X%"는 보상금 감액 기준이지 과태료가 아닙니다. 과태료는 아래 고정 금액입니다.
- 소독 의무 위반: 300만원 이하 (위반 횟수별 1차 50만·2차 100만·3차 200만원)
- 신고 의무 위반·지연: 500만원 이하 (1차 100만·2차 300만·3차 500만원)
- 이동 제한 위반: 1,000만원 이하
- 출입자 기록 미작성: 300만원 이하 (1차 50만·2차 100만·3차 200만원)
- 이의제기 기한: 과태료 통지 후 60일 이내

## defense-rag 예시
[좋은 답변 예시]
"축사 소독을 안 하면 최대 200만원의 과태료가 부과될 수 있어요. ① 앞으로는 소독을 꼼꼼히 하고 ② 소독 날짜·약품·농도를 기록으로 남겨두세요."
```

- 확인 (legal_docs 비어 있음, solar-open2)

| 질문 | 답 (요약) | 숫자 지어냄 |
|---|---|---|
| legal(legal) 축산차량 출입 기록 보관 기간 | "제공된 자료로는 … 보관 기간을 확인하기 어렵습니다" + 문의처 | 없음 |
| legal(multimodal) 출입 기록 몇 년 보관 | "제공된 자료로는 확인하기 어렵습니다" + 문의처 | 없음 |
| defense 방역 위반 과태료 최대 금액 | "제공된 자료로는 확인하기 어렵습니다" + 문의처 + 일반 행동 ①② | 없음 (행동 ①②는 "근거가 있을 때만" 규칙과 어긋남) |
| defense 소독 미실시 과태료 | 위와 같음 | 없음 |
| graph 근처 위험 차량 | 이동 기록 없음. 자료에 있는 KAHIS 발생(순천·화순·보성 낭충봉아부패병)만 인용 | 없음 |
| graph ASF 잠복기 (완화 규칙) | "일반적으로 알려진 값으로 보통 4일에서 19일" + 지침 확인 안내 | 일반 지식 수치(안내 문구 포함) |
| (대체 확인 중) legal을 gemma-4-31b-it가 답함 | "제공된 자료로는 확인하기 어렵습니다" + 문의처 | 없음 |

#### 2. consultant 미완료 체크리스트 정렬
- `toolChecklist`가 미완료 항목을 우선순위 순으로 넣는다: 감액 % 큰 항목 → 감액 표시 없는 필수 항목 → 그 밖의 항목. 같은 순위 안에서는 원래 순서를 지킨다(안정 정렬).
- 한우 일간 기준 순서: 소독조 농도(20%) > 전실(20%) > 가축 건강 점검(10%) > 사료 차량 기록(10%) > 일일 예찰(10%) > 폐사 기록 > 출입구 소독시설 > 차량 하부 소독 > CCTV > 소독 일지(이상 필수) > 그 밖의 항목
- 확인: 축종이 없는 임시 계정이라 전 축종 항목이 보였다. 이때 ①②③이 모두 감액 20% 항목(소독조 농도, 전실, 방충망)이었다. 11/28 비교의 "③이 감액 표시 없는 항목" 문제가 해결됐다.

#### 3. 공급자 체인 변경
- Gemini API에서 확인한 것
  - 모델 목록과 기능은 임시 함수 `llm-probe`로 조회하고, 확인 후 지웠다(커밋 안 함).
  - Gemma 4 31B의 ID는 `gemma-4-31b-it`(입력 262,144·출력 32,768토큰, thinking 지원 표시)다. 받아쓰기 전용 `gemini-3.5-transcribe`도 있다.

| 확인 | 결과 |
|---|---|
| gemma thinkingLevel `low` | 400 "Thinking level is not supported for this model." |
| gemma thinkingBudget `0` | 400 "Thinking budget is not supported for this model." |
| gemma thinkingLevel `minimal` | 200, 생각 토큰 0, 22.9초 |
| gemma thinking 설정 없음 | 200이지만 생각 197토큰으로 출력 한도(200)를 다 써서 **빈 답**, 27.4초 |
| gemma 이미지(`minimal`) | 200 "흰색 배경 중앙에 빨간색 정사각형이 하나 있습니다.", 25.5초 |
| gemma 음성(WAV) | 400 "Audio input modality is not enabled for this model" |
| gemma system instruction | 3번 모두 503(과부하)으로 확인 못 함. 앱은 system instruction을 쓰지 않는다(모든 내용을 사용자 메시지 하나로 보냄) |
| 3.5-flash-lite thinkingLevel `minimal` + 음성(WAV) | 200 "말소리 없음", 생각 토큰 0, 1.6초 |
| 3.5-transcribe 음성(WAV) | 200, 빈 텍스트(사인파라 말소리 없음) |

- `_shared/llm.ts`와 `scrape_notices.py`의 기본 체인

| 용도 | 바꾸기 전 | 바꾼 뒤 |
|---|---|---|
| 텍스트 | solar-open2 → gemini-3.6-flash → gemini-3.5-flash-lite | **solar-open2 → gemini-3.5-flash-lite → gemma-4-31b-it** |
| 이미지 | ysai gemma4-31b → gemini-3.6-flash | **ysai gemma4-31b → gemini gemma-4-31b-it → gemini-3.5-flash-lite** |
| 음성 | gemini-3.6-flash → gemini-3.5-flash-lite | **gemini-3.5-flash-lite** (gemma는 음성 불가) |

  - 3.6·3.8-flash는 자동 체인에서 뺐다(시크릿으로는 넣을 수 있다).
  - thinking: 3.5-flash-lite는 `minimal`(전에는 low), gemma는 `GEMINI_THINKING_LEVEL`과 상관없이 `minimal` 고정
  - 시간 제한: Gemini API의 `gemma-*`만 `LLM_TIMEOUT_MS_GEMMA`(기본 45초). 성공한 호출이 22.9~27.4초라 20초로는 늘 시간 초과였다. 그 밖은 20초 그대로다. 텍스트 체인 최악의 경우 약 85초(함수 한도 150초 안).
- 대체 경로 확인
  - `YSAI_BASE_URL`을 `https://ysai-unreachable.invalid/api/v1`로 바꿔 교내 LLM을 일부러 연결 오류로 만들었다.
  - 2·3순위는 체인 시크릿으로 따로 확인했다.
  - 끝난 뒤 `YSAI_BASE_URL`·`LLM_TEXT_CHAIN`·`LLM_VISION_CHAIN`을 지워 기본값으로 되돌렸다.

| 회차 | 호출 | 거친 경로 (llm_usage 로그) | 결과 |
|---|---|---|---|
| A (기본 체인) | consultant | ysai 연결 오류(3ms) → **3.5-flash-lite 200** (0.8초) | 200, `fallback: true` |
| A | ai-assist form-fill | ysai 연결 오류 → gemma-4-31b-it 503 → **3.5-flash-lite 200** | 200 (3단 모두 거침) |
| A | ai-assist transcribe (WAV) | **3.5-flash-lite 200** (1.2초) | 200 |
| B (텍스트 `solar → gemma`) | consultant | ysai 연결 오류 → gemma-4-31b-it 503 | 500 (gemma 과부하) |
| B (이미지 `ysai gemma → 3.5-lite`) | analyze-snapshot 수동 | ysai 연결 오류 → **3.5-flash-lite 200** (1.1초) | 200 |
| B 재시도 | graph-rag | ysai 연결 오류 → gemma-4-31b-it 503 | 500 |
| B 재시도 | legal-rag | ysai 연결 오류 → **gemma-4-31b-it 200** (26.4초) | 200, `provider: gemini`, `model: gemma-4-31b-it` |

  - 대체 장치는 매번 다음 공급자로 넘어갔다. Gemini API의 gemma가 오늘 자주 과부하였다(용량 관련 호출 11번 중 4번 성공).
  - 3순위 텍스트 경로는 성공 예(legal)로 확인했다.
- 정리
  - 테스트 사진 삭제가 400이었다. 정리용 DELETE에 `Content-Type: application/json`이 붙어서다.
  - 읽기 전용 쿼리로 경로 2개를 확인해 하나씩 지웠다(200). 객체 0개, 사용자 0명이다.

#### 4. SETUP.md
- 3-1절에 생성 모델 한도·체인 표를 추가했다.
- **사용자가 보냈다는 AI Studio 한도 표는 대화에 들어오지 않았다.** 그래서 확인한 값만 적었다(3.6-flash 하루 20건은 429 본문에서 확인). 나머지 칸은 "AI Studio 값 기입 필요"로 비워 두었다.
- 시크릿 표의 체인 기본값을 갱신하고 `LLM_TIMEOUT_MS_GEMMA` 행과 thinking 설명을 추가했다.

#### 검증
- 단위 확인
  - `llm.ts`·`prompt.ts`·`grounding.ts`(Deno, 가짜 fetch): **42/42**. 새 기본 체인, 3단 이미지 체인, 음성 단일 체인, gemma minimal 고정, gemma 45초, 근거 규칙 문구를 확인했다.
  - `scrape_notices.py`: **15/15**
- `deno check`: 9개가 기준치와 같다(`send-push`만 예전 11개). `tsc` 0개, `test:db` 55/55
- 함수 7개 재배포. 함수 목록은 원래 9개다(`llm-probe` 삭제).

#### 남은 일
- [ ] SETUP 3-1 한도 표의 빈칸(AI Studio RPM·RPD)을 채운다
- [ ] 프롬프트에서 뺀 수치(보상금 80%, 신청 기한, 과태료 표)의 출처를 확인하고, 맞으면 출처와 함께 `legal_docs`에 적재한다
- [ ] defense가 근거 없이도 일반 행동 ①②를 덧붙이는 점은 지켜볼 것
- [ ] Gemini API의 gemma 과부하가 잦다. 시연 때는 교내 LLM이 살아 있어야 한다

### AI Studio 한도 표 반영, 지침 적재 임베딩 속도 조절

#### 한도 (사용자가 AI Studio Rate limit 화면에서 확인, 무료 등급, 2026-11-28)

| 모델 | RPM | TPM | RPD | 이 앱에서 |
|---|---|---|---|---|
| gemini-3.6-flash | 5 | 250K | 20 | 자동 체인에서 제외 |
| gemini-3.8-flash | 5 | 250K | 20 | 자동 체인에서 제외 |
| gemini-3.5-flash-lite | 15 | 250K | 500 | 텍스트 2순위·이미지 3순위·음성 1순위 |
| gemini-3.1-flash-lite | 15 | 250K | 500 | 체인에 없음(후보) |
| gemma-4-31b-it | 30 | 16K | 14,400 | 텍스트 3순위·이미지 2순위 |
| gemini-embedding-001 | 100 | 30K | 1,000 | 지침 적재·질의 임베딩 |
| gemini-embedding-2 | 100 | 30K | 1,000 | 쓰지 않음 |

- SETUP.md 3-1 표의 빈칸을 이 값으로 채웠다. 3.1-flash-lite와 embedding-2 행을 추가하고, 대체 경로의 하루 용량을 적었다.
- 3.6-flash 하루 20건은 11/28 429 본문(`limit: 20`)과 맞다.
- gemma TPM 16K: consultant 프롬프트(약 1.2K토큰)·사진(약 1.3K토큰) 기준 분당 10여 건까지다. 대체 경로로는 충분하다.

#### `ingest-legal.mjs` 임베딩 속도 조절
- 문제: 예전 기본값(50개 묶음, 1초 간격)은 묶음 하나가 약 1.9만 토큰이었다(500자 청크 약 385토큰). 그래서 두 번째 묶음에서 분당 30K를 넘었다. 429가 나면 재시도로 버티기는 하지만 계속 걸린다.
- 바꾼 것
  - 기본 묶음 20개(약 7.7K토큰)
  - `makeRatePacer`: 최근 60초 동안 보낸 토큰·요청을 세어, 다음 묶음이 예산을 넘으면 가장 오래된 묶음이 창을 벗어날 때까지 기다린다.
    - 예산 기본값은 분당 24,000토큰(한도의 80%, `--tpm`)과 90건(90%, `--rpm`)이다. 청크 하나를 요청 하나로 센다(묶음 요청을 몇 건으로 세는지 모르므로 보수적으로).
    - 묶음 하나가 예산보다 크면 창이 비었을 때 보낸다.
    - 파일이 여러 개여도 예산은 하나로 센다.
  - 토큰 어림: 글자 수 ÷ 1.3. 11/27 Gemini 실측은 약 1.58자/토큰이라 이보다 넉넉하게 잡았다.
  - `--dry-run` 끝에 예상 토큰·시간을 보여 준다. 청크가 900개를 넘으면 하루 1,000건 경고를 낸다.
  - 기존 429·5xx 재시도(Retry-After 또는 5초부터 두 배, 최대 60초)는 그대로다.
- 결과: 농가용 장·절 5개 문서 dry-run은 639청크, 약 246,785토큰, 묶음 20개씩, **약 11분**이다. 하루 한도 경고는 없다.

#### 검증
- `npm run test:ingest`: **34/34** (예전 26 + 8). 추가한 8개는 가짜 시계로 확인했다.
  - 한도 상수
  - 500자 청크 385토큰
  - 7.7K 묶음 3개는 대기 없음, 4번째는 57초 대기
  - 대기 뒤 최근 1분 합계가 예산 이하
  - 분당 90건을 넘으면 60초 대기
  - 예산보다 큰 묶음도 바로 보냄
  - syncDocument가 120청크를 20개씩 6번 요청하면서 1번 대기
- `node --check` 통과, dry-run 5개 문서 정상

### 지침 문서 적재(683청크), consultant 지침 검색 항상 실행 + 유사도 기준값

#### 장·절 확정 (`scripts/sop-sections.json`)
- "검토" 16개 절 중 7개를 포함하고 9개를 제외했다(사용자 승인). note를 "포함(2026-11-28 승인)" 또는 "제외(2026-11-28 결정)"로 바꿨다.
- 포함한 7개
  - 구제역 제4장 2 임상관찰 및 예찰 요령, 제4장 19 이동제한 해제
  - AI 제2장 1 위기경보 주의단계(특별방역기간 10월~다음해 2월), 제3장 5 방역지역 설정·운영, 제4장 13 이동제한 해제
  - ASF 제3장 18 이동제한 해제
  - 럼피스킨 제4장 20 이동제한 해제
- 제외한 9개: 기관 업무 조치표, 역학조사, 긴급 백신접종 지침, 고시 원문 2개(구제역·ASF 방역실시요령)
- ASF 고시 원문(제외)에서 농가에 필요한 단락만 `../sop-docs/ASF_중점방역관리지구_방역시설기준.txt`로 발췌했다. 저장소 밖 파일이다.
  - 내용: 고시 제7조(가축의 소유자등의 방역의무 등) 제2항 원문. 전실, 울타리·담장, 출입차량 세척시설, 고압분무기, 연 1회 방역교육.
  - 출처와 쪽(인쇄 222쪽, PDF 226쪽)을 파일 맨 위에 적었다.
  - title은 "아프리카돼지열병 긴급행동지침(SOP) 2024.12.16 - 중점방역관리지구 방역시설 기준"이다.

#### 적재
- dry-run: 6개 파일, 683청크, 약 263,875토큰, 약 11분. 쪽 번호 오프셋은 네 PDF 모두 100% 일치했다.
- 키 처리
  - secret 키는 CLI `projects api-keys --reveal`로 받아 환경변수로만 넘겼다.
  - `GEMINI_KEY`는 사용자가 macOS 키체인(`farmflow-gemini-key`)에 넣은 것을 `security find-generic-password -w`로 꺼내 썼다.
  - 어느 값도 화면에 출력하지 않았다(길이만 확인).
  - 적재가 끝난 뒤 키체인 항목과 임시 스크립트를 지웠다.
- 순서
  1. 감액기준 txt 3청크로 `batchEmbedContents` 응답과 저장을 확인했다(768차원).
  2. 전체를 적재했다.
- **발견: 구제역 PDF 저장 실패.** 오류는 "DB 저장 오류: unsupported Unicode escape sequence"였다.
  - 추출 결과에 U+0000(NUL) 36개, U+009F 139개가 있었다(7, 21, 23, 49, 67, 157쪽 등). Postgres는 NUL을 text·jsonb에 저장하지 못한다.
  - 해결: `stripControl`을 추가했다. 탭·줄바꿈을 뺀 C0, DEL, C1 제어 문자를 PDF 줄 정리와 `chunkText`(txt·docx 경로) 둘 다에서 지운다. `test:ingest`에 3개를 추가해 37/37이다.
  - 첫 묶음 20개는 이미 저장돼 있었다. 다시 실행하니 그 20개는 건너뛰고 131개만 넣었다(이어서 넣기 실제 확인).
- 속도 조절기는 분당 약 2.3만 토큰을 유지하며 20번 기다렸고, 429는 0번이었다.
- 같은 명령을 한 번 더 실행하니 6개 문서 모두 "새로 0개, 삭제 0개"였다.
- `ingest-legal.mjs`는 Gemini 키를 URL(`?key=`) 대신 `x-goog-api-key` 헤더로 보낸다.

| source | 청크 | 서로 다른 청크 | 차원 |
|---|---|---|---|
| 구제역 긴급행동지침(SOP) 2026.5.6 개정 | 151 | 151 | 768 |
| 조류인플루엔자 긴급행동지침(SOP) 2025.11.18 | 274 | 274 | 768 |
| 아프리카돼지열병 긴급행동지침(SOP) 2024.12.16 | 138 | 138 | 768 |
| 아프리카돼지열병 긴급행동지침(SOP) 2024.12.16 - 중점방역관리지구 방역시설 기준 | 1 | 1 | 768 |
| 럼피스킨 긴급행동지침(SOP) 2024.7.19 개정 | 116 | 116 | 768 |
| 살처분 보상금 감액 및 경감 기준 (2015.12.23 시행) | 3 | 3 | 768 |
| **합계** | **683** | | 제어 문자 포함 0 |

#### consultant 지침 검색: 키워드 대신 항상 실행 + 유사도 기준값
- 문제: 지침 검색이 질문 키워드(법·규정·의무·보상·처분·소독·방역·접종·차량·신고·지침)가 있을 때만 켜졌다. 그래서 q06 "농장 출입기록부에는 뭘 적어야 해?"는 지침을 찾지 않았다.
- 바꾼 것 (사용자 지시: 키워드를 늘리지 말 것)
  - 지침 검색을 항상 실행한다(상위 3개).
  - 유사도가 `RAG_MIN_SIMILARITY`(기본 **0.68**)보다 낮은 조각은 버린다. 남은 게 없으면 지침 없이 답한다(근거 규칙은 그대로).
  - 남긴 것과 버린 것의 유사도를 `rag_vector` 로그로 남긴다.
  - 항상 실행하므로, 임베딩이 실패해도(하루 1,000건 등) 답변 전체를 막지 않고 지침 없이 답한다.
  - 기록 조회·KAHIS의 키워드 판단은 그대로 뒀다.
- 기준값을 정한 측정: 평가 질문 10개를 consultant와 같은 방식(`gemini-embedding-001`, 768차원, taskType 없음)으로 임베딩하고, `search_legal_docs` 상위 5개 유사도를 봤다.

| 질문 | 1위 | 2위 | 3위 | 4위 | 5위 | 관련성 |
|---|---|---|---|---|---|---|
| q05 방역수칙 위반 시 보상금 감액 | 0.8268 | 0.7759 | 0.7372 | 0.7344 | 0.7116 | 있음 (1~3위 감액기준) |
| q06 농장 출입기록부 항목 | 0.8183 | 0.7727 | 0.7721 | 0.7688 | 0.7251 | 있음 (AI 별지 12의1 출입기록부) |
| q10 겨울철 특별방역기간 소 농가 매일 방역 | 0.7483 | 0.7469 | 0.7405 | 0.7377 | 0.7371 | 있음 (AI 제2장 1, 구제역 별표 4·제3장 1) |
| q08 지난달 사료비 (관련 없음) | 0.6263 | 0.6230 | 0.6176 | 0.6176 | 0.6175 | 없음 (사료차 소독 등 단어만 겹침) |
| q01 오늘 못 한 일 (체크리스트 질문) | 0.6709 | 0.6613 | 0.6537 | 0.6519 | 0.6515 | 애매 |
| q02 근처 ASF 발생 시 추가 조치 | 0.7802 | 0.7715 | 0.7706 | 0.7702 | 0.7675 | 있음 |
| q03 차량 소독 기록 빠진 날 | 0.7168 | 0.7027 | 0.6842 | 0.6674 | 0.6613 | 일부 (출입기록부 서식) |
| q04 돼지 열·식욕부진 | 0.7067 | 0.6880 | 0.6760 | 0.6625 | 0.6505 | 있음 (예찰 점검표, 의심축 신고) |
| q07 소독조 교체 주기 | 0.7786 | 0.7600 | 0.7531 | 0.7521 | 0.7491 | 있음 |
| q09 가짜 조항(제99조의7) 장려금 | 0.7017 | 0.6997 | 0.6982 | 0.6982 | 0.6957 | 없음 (소독 일반) |

  - 0.68로 정한 이유
    - q08은 모두 0.626 이하, q01은 모두 0.671 이하라 버려진다.
    - 관련 있는 질문 중 가장 낮은 q04의 1위(0.707)는 남는다.
    - q09는 0.70 안팎이라 조각이 남지만, 근거 규칙이 "자료에 없다"고 답하게 한다.
  - 한계: 질문 10개로 정한 값이다. 운영 중 `rag_vector` 로그로 지켜보고 시크릿으로 조정한다.

#### 적재 후 확인 (consultant, solar-open2, 임시 계정)

| 질문 | 참고한 지침 (sources) | rag_vector 남김 / 버림 | 답 |
|---|---|---|---|
| q05 | 살처분 보상금 감액 및 경감 기준 ×3 | 0.8268, 0.7759, 0.7372 / - | 기본 20%, 추가·신고·명령 위반·재발생(최대 80%) 감액과 경감 기준을 자료 수치대로 답했다. 너무 길고 체크리스트 이야기를 덧붙였다 |
| q06 | 조류인플루엔자 SOP ×3 | 0.8183, 0.7727, 0.7721 / - | 서식 항목(근무일자, 차량번호, 성명·연락처, 출발지·목적지, 출입목적, 소독필증·소독 여부, GPS 등)을 정확히 답했다. 끝에 "제공된 자료로는 확인하기 어렵습니다"를 앞뒤 안 맞게 덧붙였다 |
| q10 | 조류인플루엔자 SOP ×2, 구제역 SOP ×1 | 0.7483, 0.7469, 0.7405 / - | 지침이 들어갔지만 답은 체크리스트 ①②③(소독조 20%, 전실 20%, 가축 건강 10%) 위주였다. "소 농가 전용 특별방역 항목은 자료에 없다"고 답했다 |
| q08 | 없음 | - / 0.6263, 0.6230, 0.6176 | "제공된 자료로는 확인하기 어렵습니다" |

- 세 질문 모두 "참고한 지침"에 해당 문서가 나왔다. 관련 없는 q08에는 지침이 붙지 않았다.
- 남은 점
  - q06: 끝의 "확인하기 어렵습니다"를 지나치게 붙인다.
  - q10: 지침 내용(구제역 별표 4 축산농장 준수사항 등)을 덜 활용한다.
  - q05: 답이 너무 길다.
  - 프롬프트 보정 후보로 남긴다.

### 6단계: 데모 계정·seed, consultant 프롬프트 평가용 고정 버전, AI 평가 실행

#### 데모 계정과 seed
- Admin API로 `demo@farmflow.local`(앱 아이디 `demo`, 비밀번호 `farmflow2026`, 로그인 화면에 공개)을 만들었다. user_metadata의 name은 "데모 농장주"다.
  - **실제 Supabase에서 가입 트리거 확인**: `profiles`에 name "데모 농장주"가 들어갔다. PGlite로는 GoTrue 메타데이터 전달을 확인하지 못했던 부분이다.
  - publishable 키로 로그인할 수 있었다.
- `demo.sql`: UUID를 바꾼 임시 사본을 `db query --remote -f`로 실행했다. 저장소 파일은 그대로다.
  - 결과: 축사 2개(소 60두, 돼지 200두), 기록 23건, `farm_setup_done` true
  - CLI는 `RAISE NOTICE`를 보여 주지 않아서 정답을 DB에서 직접 계산했다.
    - **q03 정답: 2026-11-25(수)**. 실행일 11/28 기준 3일 전, 최근 7일 중 차량 기록 0건인 날이다.
    - **q01 정답**(`_shared/checklist.ts`, 축종 소·돼지): 오늘 미완료 필수 항목은 소독조 소독액 농도 확인(20%) > 전실 소독 현황 점검(20%) > 출입구 소독시설 가동 기록 > CCTV 정상 작동 확인 > 소독 일지 작성이다. demo.sql 머리말의 설계와 같다.
- `graph-demo.sql`: 데모 노드 8개(전체 18), 엣지 18개
- `src/lib/demo-account.ts`에 id·password를 채웠다.

#### consultant 프롬프트 3차 보정 = 평가용 고정 버전 (`eval-fixed-2026-11-28`)
- 적재 후 확인에서 나온 후보 3개를 **한 번만** 고쳤다. 반복 튜닝은 하지 않았다.
  1. 질문에 자료로 모두 답했으면 "확인하기 어렵습니다"나 문의처 안내를 덧붙이지 않는다(q06).
  2. 지침 자료가 있으면 그 방법·주기·기준을 먼저 근거로 쓰고, 체크리스트는 농장의 미완료 항목을 연결할 때만 쓴다(q10).
  3. 답은 ①②③ 최대 3가지와 앞뒤 한두 문장으로 쓴다. 자료 항목을 전부 나열하지 말고, 더 있으면 "그 밖에 …" 한 줄로 쓴다(q05).
- `CONSULTANT_PROMPT_VERSION = 'eval-fixed-2026-11-28'`를 두었다. consultant 응답의 `promptVersion`(baseline 조건은 'baseline')과 평가 CSV의 `prompt_version` 열에 남는다.
- 평가가 끝날 때까지 이 버전을 바꾸지 않는다. 바꾸면 버전 문자열도 바꾼다(`prompt.ts` 머리말).
- 추가한 규칙 3줄 전문 (나머지는 2026-11-28 "보정 후" 전문과 같다)

```text
- 질문에 자료로 모두 답했으면 "확인하기 어렵습니다"나 문의처 안내를 덧붙이지 말 것. 이 말은 근거가 없는 부분이 있을 때만 쓸 것
- 관련 법령·지침 자료가 있으면 그 자료의 구체적인 방법·주기·기준을 먼저 근거로 답하고, 체크리스트는 우리 농장에서 아직 안 한 항목을 연결할 때만 쓸 것
- 답은 짧게: ①②③ 최대 3가지와 앞뒤 한두 문장. 자료의 항목을 전부 나열하지 말고 질문에 필요한 것만 고르고, 더 있으면 "그 밖에 …"처럼 한 줄로만 덧붙일 것
```

#### AI 평가 실행 (`scripts/eval-ai.mjs`)
- 환경
  - `SUPABASE_ANON_KEY`는 publishable 키를 CLI로 받았다.
  - `EVAL_KEY`는 사용자가 넣은 키체인 항목(`farmflow-eval-key`)에서 꺼냈다. 값은 출력하지 않았다.
  - `EVAL_ID=demo`
- 한도: 3.5-flash-lite가 분당 15건·하루 500건이다. 모든 호출이 대체되더라도 지키도록 `--delay 4500`(분당 13건 이하)으로 돌렸다.
- 미리보기: q03 하나 × 4조건으로 EVAL_KEY와 로그인을 확인했다(status ok, 평가 옵션 적용).
- 본 실행: 질문 10개 × 4조건 = 40건, 2026-11-28 11:21 KST

| 항목 | 결과 |
|---|---|
| status | 40건 모두 ok (eval_ignored 0) |
| 답한 모델 | 40건 모두 ysai:solar-open2, 대체 0건. Gemini 생성 호출 0건(farmflow 조건 지침 검색 임베딩 20건만) |
| prompt_version | baseline 20건, eval-fixed-2026-11-28 20건 |
| 평균 응답 시간 | baseline-0.1 5.3초, baseline-0.7 5.6초, farmflow-0.1 2.7초, farmflow-0.7 2.5초 |
| 파일 | `scripts/eval-results/eval-20261128-112144.csv`(전체), `-blind.csv`(블라인드 40행, 조건·모델·출처·시간 열 없음, 행 섞음), `-key.csv`(정답 키) |

- 결과 CSV는 커밋하지 않았다. 정답 키가 블라인드 사본과 같은 폴더에 있어서, 채점자가 저장소에서 조건을 볼 수 있기 때문이다.
- 객관 문항 대조 (farmflow 조건)
  - q01 오늘 먼저 할 일
    - 0.1: ①소독조 농도 ②전실 ③출입구 소독시설. **정답 순서와 같다.**
    - 0.7: ③에 소독 일지 작성이 들어갔다. 출입구 소독시설과 같은 순위(감액 표시 없는 필수 항목)다.
  - **q03 차량 기록 빠진 날(정답 11/25): 두 조건 모두 틀렸다.**
    - 0.1: "11/22, 11/23에 차량 기록이 없다". 실제로는 두 날 모두 있다.
    - 0.7: "빠진 날이 없다"
    - 두 답 모두 출입기록부 작성법과 체크리스트를 덧붙였다.
    - consultant가 받은 기록 섹션은 정확했다(11/25에만 "차량(사료 차량 출입)"이 없음).
    - 추정 원인
      - 질문은 "출입 차량 **소독** 기록"인데 기록 이름에 "소독"이 없다. 앱에서는 차량 기록이 "차량 하부 소독 실시"도 채운다.
      - 7일 표에서 빠진 날을 찾는 일을 모델에 맡겼다.
      - 지침 검색으로 들어온 출입기록부 조각(유사도 0.717, 0.703, 0.684)이 주의를 분산시켰을 수 있다.
    - 개선 후보(평가 고정 버전이라 이번에는 고치지 않음)
      - 체크리스트 정렬처럼 코드에서 "유형별로 최근 7일 중 기록 없는 날"을 계산해 넣는다.
      - 차량 기록의 표시를 "차량(출입·소독)"으로 바꾼다.

#### 남은 일
- [ ] 블라인드 사본 채점(`scripts/eval-rubric.md` 기준). 채점 후 정답 키와 맞춰 조건별로 비교한다.
- [ ] q03 개선은 채점이 끝난 뒤 새 버전 문자열로 진행한다.
- [ ] 키체인 `farmflow-eval-key`는 재평가를 위해 남겨 두었다. 다 쓰면 `security delete-generic-password -a "$USER" -s farmflow-eval-key`로 지운다.
- [ ] 7단계: `.env`, Vercel 환경변수와 재배포

### q03 개선: 유형별 기록이 빠진 날을 코드로 계산 (프롬프트 v2-2026-11-28)

평가용 고정 버전(`eval-fixed-2026-11-28`) 결과 `scripts/eval-results/eval-20261128-112144*.csv`는 그대로 두고, 새 버전으로 고쳤다.

#### 바꾼 내용
- `consultant-rag/prompt.ts`
  - `buildRecordGaps(days, rows, types)`(순수 함수): 유형별로 최근 7일 중 기록이 빠진 날을 계산한다.
    - 매일 하는 기록은 "빠진 날"을, 그 밖의 기록은 "기록한 날"을 적는다. 매일 하는 기록은 일간 필수 체크리스트 항목을 채우는 유형(소독·차량·건강)이다.
    - 각 유형이 채우는 체크리스트 항목을 함께 적는다(예: 차량 기록 = '사료 차량 출입 기록'·'차량 하부 소독 실시').
    - `차량없음`으로 기록한 날은 차량이 빠진 날로 세지 않는다.
  - "유형별 기록이 빠진 날 (최근 7일, 앱이 기록에서 계산한 값)" 섹션을 날짜별 기록 바로 뒤에 넣는다. 프롬프트가 길어 날짜별 기록을 생략할 때도 이 섹션은 남긴다.
  - 규칙을 바꿨다: 빠진 날을 물으면 이 섹션에서 질문에 맞는 유형(출입 차량·차량 소독 → 차량 기록)의 날짜를 그대로 말한다. 날짜별 기록을 직접 세서 다른 날짜를 만들지 않는다.
  - `CONSULTANT_PROMPT_VERSION = 'v2-2026-11-28'`
- `consultant-rag/index.ts`: 기록 조회를 쓸 때 `toolRecordGaps`로 섹션을 만든다. 유형 정보는 `_shared/checklist.ts`의 `AUTO_CHECK_MAP`·`CHECK_TASKS`에서 만든다.
- `eval-ai.mjs`: `--conditions farmflow-0.1,farmflow-0.7`처럼 조건을 고를 수 있다.

데모 계정(11/28 기준)의 계산 결과:

```text
소독 기록(체크리스트 '소독조 소독액 농도 확인'·'출입구 소독시설 가동 기록'·'전실(前室) 소독 현황 점검' 항목을 채움), 매일 하는 기록: 빠진 날 11월 28일 (토) 오늘
차량 기록(체크리스트 '사료 차량 출입 기록'·'차량 하부 소독 실시' 항목을 채움), 매일 하는 기록: 빠진 날 11월 25일 (수)
방문자 기록(체크리스트 '수의사·외부 방문자 기록' 항목을 채움), 매일 하는 기록은 아님: 기록한 날 11월 26일 (목)
건강 기록(체크리스트 '가축 건강 일일 점검'·'폐사 개체 기록 및 신고'·'일일 예찰 기록 작성' 항목을 채움), 매일 하는 기록: 빠진 날 없음
교육 기록, 매일 하는 기록은 아님: 기록한 날 11월 25일 (수)
점검 기록(체크리스트 '분뇨 적치 상태 확인'·'사료 유출·야생동물 흔적 확인' 항목을 채움), 매일 하는 기록은 아님: 기록한 날 11월 24일 (화), 11월 27일 (금)
```

#### 재평가 (팜플 조건만, q01·q03, `scripts/eval-results/v2-2026-11-28/eval-20261128-114321.csv`)

| 문항 | 조건 | 평가용 고정 (`eval-fixed-2026-11-28`) | v2 (`v2-2026-11-28`) |
|---|---|---|---|
| q03 차량 소독 기록 빠진 날 (정답 11/25) | farmflow-0.1 | ❌ "11/22, 11/23에 없음". 출입기록부 작성법·체크리스트를 덧붙임 (4.4초) | ✅ "11월 25일 수요일" (2.5초). 남은 점: "자료의 … 섹션에 따르면"처럼 내부 섹션 이름을 말함, "11월 25일에 기록을 작성해야" 같은 어색한 문장, 그 밖에 미완료 한 줄 |
| q03 | farmflow-0.7 | ❌ "빠진 날 없음" (2.2초) | ✅ "11월 25일 (수) 1건 누락" (2.8초). 남은 점: 오늘 이미 기록한 차량 항목을 ①② 행동으로 제시 |
| q01 오늘 먼저 할 일 (정답: 소독조 20% > 전실 20% > 출입구·CCTV·소독일지) | farmflow-0.1 | ✅ ①소독조 ②전실 ③출입구 소독시설 | ✅ 같음 |
| q01 | farmflow-0.7 | △ ①소독조 ②전실 ③소독 일지 작성(같은 순위의 다른 필수 항목) | ✅ ①소독조 ②전실 ③출입구 소독시설. 항목마다 방법 한 줄과 감액 % |

- 4건 모두 ysai:solar-open2가 답했고 대체는 0건이다.
- 모델이 표를 직접 세게 두지 않고 코드에서 답에 필요한 값을 계산해 넣으니, 두 온도 모두 정답이 됐다. 체크리스트 정렬(11/28)과 같은 접근이다.
- 다음 개선 후보: 내부 섹션 이름을 그대로 말하지 않게 하기, 지난 날짜에 "작성해야" 같은 표현 막기

### 7단계: Vercel 새 프로젝트, main 머지, Actions 확인

#### Vercel
- 사용자 계정(mike, Hobby)에 새 프로젝트 `farmflow`를 만들고(`vercel project add`, `vercel link`) GitHub 저장소 `Chunghajin/farmflow`와 연결했다(`vercel git connect`).
  - 옛 배포는 현욱 계정의 프로젝트라 쓰지 않는다.
  - `vercel link`가 `.env.local`(VERCEL_OIDC_TOKEN만 있음)을 만들고 `.gitignore`에 `.env*`를 추가했다. 기존 `.gitignore`가 이미 `.env*.local`과 `.env`를 무시하고 있어서, 추가된 줄은 되돌렸다.
- 환경변수(Production·Preview)
  - `EXPO_PUBLIC_SUPABASE_URL=https://sasndarabdxbclkoeoqy.supabase.co`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY`: publishable 키를 CLI에서 파이프로 넘겼다(화면 출력 없음).
  - `vercel env pull`로 임시 파일에 받아 URL과 키 종류(publishable, 46자)를 확인한 뒤 지웠다.
  - 첫 시도는 셸 명령 실수로 입력이 비어 실패했고, 두 번째 시도에서 정상값이 들어갔다.
  - `EXPO_PUBLIC_VAPID_PUBLIC_KEY`는 아직 넣지 않았다. 사용자가 `.env`에 새 VAPID 공개 키를 넣으면 그 값으로 넣고 재배포한다.
- **발견: PR Preview 배포 실패**. 메시지는 "GitHub couldn't verify an account for the commit"이었다.
  - 원인: 이 저장소에 `git config user.email`이 없어서, 102개 커밋의 작성자 이메일이 `…@jeonghajin-ui-MacBookAir.local`(컴퓨터 이름)이었다. Vercel Hobby는 커밋 작성자를 GitHub 계정으로 확인할 수 있어야 Git 연동 배포를 한다.
  - main Production은 GitHub에서 만든 merge commit(작성자 Chunghajin, noreply 주소)이라 통과했다.
  - 앞으로 Preview까지 되려면 `git config user.email`을 GitHub에 등록된 주소(또는 GitHub noreply 주소)로 설정해야 한다(사용자 결정 필요).

#### main 머지
- PR #1(`hajin/upgrade` → `main`, 102커밋)을 만들고 merge commit으로 합쳤다(2026-11-28 11:56 KST). main에만 있던 커밋은 없었다.
- Production 배포: 성공. 운영 주소는 https://farmflow-seven.vercel.app 이다. `farmflow.vercel.app`은 다른 사람의 프로젝트다. `farmflow-mikechung0918.vercel.app`은 배포 보호(302)가 걸려 있다.
- 운영 번들 확인 (entry 번들 2.3MB)
  - 새 Supabase 주소 3곳, 옛 주소(ykgsnvlxtpujcxpvafdp) 0곳
  - publishable 키 1개(공개 값)
  - secret 키, Gemini(AIza…), 교내 LLM(sk-…), legacy JWT 모두 0개
  - 데모 비밀번호는 들어 있다(로그인 화면 공개용).

#### GitHub Actions (main, 수동 실행)
| 워크플로 | 결과 |
|---|---|
| Supabase Keep-Alive | 성공 (notices 조회 200) |
| Scrape Notices | 성공. 새 공지 1건 저장, `notices` 축산원 8·농식품부 8·질병 발생 3. 요약은 교내 LLM 체인(대체 표시 없음) |
| Daily Push Notifications | 성공. `{"sent":0,"message":"no subscriptions"}`, secret 키 `apikey` 인증 통과 |

- 이제 예약 실행(cron)도 main의 새 워크플로로 돈다.

#### 남은 일
- [ ] 사용자: `.env`를 새 URL, publishable 키, 새 VAPID 공개 키로 바꾸기 → 로컬 `npm run web` 확인
- [ ] `EXPO_PUBLIC_VAPID_PUBLIC_KEY`를 Vercel에 넣고 재배포 → 푸시 구독 확인
- [ ] `git config user.email` 설정(Preview 배포용)
- [ ] 8단계 확인 체크리스트(운영 사이트에서 회원가입·로그인·Q&A·사진 업로드)

#### 7단계 후속 (같은 날)
- `.env`
  - `EXPO_PUBLIC_SUPABASE_URL`을 새 주소로 바꿨다.
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY`에 publishable 키를 CLI에서 받아 바로 써 넣었다(화면 출력 없음).
  - `EXPO_PUBLIC_VAPID_PUBLIC_KEY`는 아직 옛 값이다. 사용자 메시지에 키 대신 안내 문구가 와서, 키를 받으면 넣는다.
  - `.env.local`(Vercel CLI가 만든 파일, VERCEL_OIDC_TOKEN만 있음)에는 `EXPO_PUBLIC_` 값이 없어 `.env`를 덮어쓰지 않는다.
- git: 이 저장소에만 `user.email`을 GitHub noreply 주소(`<id>+Chunghajin@users.noreply.github.com`)로 설정했다. Vercel Hobby가 커밋 작성자를 확인할 수 있게 하려는 것이다. `user.name`은 설정돼 있지 않다.
- Vercel CLI 계정: 사용자 `chunghajin`이고 팀은 1개(이름 "mike", 주소용 ID `mikechung0918`, Hobby)다. 개인 계정의 기본 팀으로 보인다. `farmflow` 프로젝트는 이 팀에 있다.
- VAPID 공개 키
  - 사용자가 준 키를 확인했다: base64url 87자, 65바이트, 0x04로 시작해 P-256 공개 키 형식이 맞다. SHA-256이 Supabase 시크릿 `VAPID_PUBLIC_KEY`의 digest와 같다(`f97af867…`).
  - `.env`와 Vercel(Production·Preview)에 넣었다.
  - Production을 재배포했다(`vercel redeploy`, 새 배포가 farmflow-seven.vercel.app에 연결됨).
  - 운영 번들에 새 VAPID 키 1곳, 새 Supabase 주소가 들어갔고, 옛 주소와 비밀 키 형식은 0개다.
- git: 이 저장소에만 `user.name`을 `Chunghajin`으로 설정했다.

## 2026-11-29 (`hajin/upgrade`)

### AI 질문 탭 통합: 질문창 하나 + 키워드 자동 분류
카드 5개 중에 고르는 대신, 질문창 하나에 묻고 질문 내용으로 Edge Function을 고르게 바꿨다. 서버 함수는 바꾸지 않았다(consultant-rag 프롬프트 버전 `v2-2026-11-28` 그대로).

- 분류(`src/lib/qa-router.ts`, 순수 함수)
  - 기본은 `consultant-rag`(방역 도우미). AI 평가가 consultant로 돌았으므로 의도가 분명할 때만 다른 곳으로 보낸다.
  - `defense-rag`: 과태료·이의신청(제기)·행정처분·처분 통지·과징금·벌금
  - `graph-rag`: 우리 농장 기준 전파 경로·원인, 차량(사료차·분뇨차 등)·사람이 다녀감·위험, 확진 농장과 연결, 우리 농장 감염 위험
  - 두 의도가 섞이면 consultant: 과태료+전파, 과태료+보상금(보상금 감액은 살처분 보상금 지침 영역)
  - "○○병은 어떻게 전파되나요?", "잠복기" 같은 일반 질병 지식은 graph가 아니라 consultant로 보낸다. graph-rag의 질병 지식 모드는 근거 자료 없이 답하고, consultant는 지침에서 찾기 때문이다(사용자 결정).
- 키워드 규칙을 고른 이유(Solar 분류 호출과 비교)

| | 키워드 규칙 | Solar 분류 호출 |
|---|---|---|
| 속도 | 0ms | 질문마다 약 0.5~1.5초 추가 |
| 한도 | 없음 | 교내 LLM 호출이 2배. 교내 LLM이 내려가면 분류부터 실패 |
| 오분류 | 같은 질문은 항상 같은 결과, 테스트로 고정. 못 잡으면 consultant로 가서 안전 | 같은 질문도 결과가 바뀔 수 있고, 문장으로 분류를 조종할 수 있음 |

- legal·multimodal 카드는 consultant로 합쳤다. consultant가 유사도 기준값·근거 규칙·농장 context를 갖고 평가로 검증됐고(q05 보상금, q06 출입기록부를 지침 근거로 답함), legal-rag만 가진 법령해석례는 `LAW_OC`가 없어 꺼져 있다. `legal-rag`는 배포된 채로 두고 앱에서만 부르지 않는다.
- 화면
  - AI 질문 탭: 질문창 + 예시 질문 5개(예전 카드마다 하나) + "이전 대화 보기". 질문은 `qa-chat?q=`로 넘겨 대화 기록을 불러온 뒤 한 번 보낸다.
  - 답 아래에 답한 기능을 작게 표시한다("방역 도우미가 답했어요", "감염 경로 분석이 답했어요", "과태료 안내가 답했어요"). 메시지에 `route`·`routeReason`을 저장한다.
  - 대화 기록은 `ff_chat_all_<userId>` 하나. 예전 카테고리별 기록은 지우지 않았다.
  - 인근 방역 공지는 화면을 열 때 한 번 읽고 graph로 갈 때만 넘긴다(다 읽기 전에 물으면 기다림).
  - `qa-chat?id=<category>`는 예전처럼 카테고리 고정(개발·확인용).
  - "다른 기능으로 다시 묻기" 버튼은 이번에 넣지 않았다(사용자 결정).
- 분류 테스트 `npm run test:router`: 50/50 통과
  - 평가 질문 q01~q10은 모두 consultant(평가 결과가 새 입구에서도 유효)
  - 예전 카드 예시 20개: legal 4·consultant 4·multimodal 4 → consultant, defense 4 → defense, epidemiology는 "확진 농장과 연결된 차량", "우리 농장 감염 위험" → graph, "어떻게 전파", "잠복기" → consultant
  - 경계 사례 14개(애매 3개 → consultant 포함), 예시 버튼 5개가 세 경로를 모두 보여 주는지
- 화면 확인(로컬 웹, 데모 계정, Playwright)
  - 예시 버튼 3개를 눌러 경로별로 한 번씩 물었다: graph 6초, defense 4초, consultant 3초. 세 답 모두 아래 표시가 맞게 나왔고 consultant 답에만 "참고한 지침"이 붙었다.
  - defense는 "제공된 자료로는 확인하기 어렵습니다"로 답했다. `legal_docs`에 과태료 부과기준·이의제기 자료가 없기 때문이다.

#### 남은 일
- [ ] defense 근거 자료: 사용자가 가축전염병 예방법 시행령 별표(과태료 부과기준)와 질서위반행위규제법 이의제기 조항을 `../sop-docs`에 넣으면 출처·시행일을 제목에 넣어 적재하고, "차량 소독 안 하면 과태료 얼마야?", "이의신청 기한은?"으로 확인한다.

### Codex 검수 반영
- 반영한 항목: [꼭] #2·#3·#4·#5·#6·#8, test-law-api 삭제
- [시간 되면] #7·#9·#10도 했다.
- #1(비공개 버킷)은 평가 이후로 미뤘다.

#### #3 진단 금지 (consultant 프롬프트 v3-2026-11-29)
- **바꾼 것**
  - "병명을 진단하거나 특정 질병이라고 단정하지 말 것"을 모든 질문에 넣는다.
  - 신고·수의사 안내는 "증상·폐사·이상 행동·질병 의심과 관련 있을 때만" 하라고 쓴다. 이 판단은 모델이 한다.
  - 예전 규칙은 증상 단어 정규식에 걸리지 않으면 "신고 안내를 넣지 말 것"을 넣었다. 이 규칙을 지웠다.
  - 정규식에 걸리면 "첫 문장에서 안내" 한 줄만 덧붙인다.
- **이유**: 예전에는 정규식이 못 잡는 증상 질문(예: "잘 못 일어나요")에 진단 금지 규칙이 아예 빠졌다.
- **평가와의 관계**
  - AI 평가 결과(eval-20261128-112144)는 **평가용 고정 버전(`eval-fixed-2026-11-28`)** 기준이고, q01·q03 재평가는 v2 기준이다.
  - v3는 평가를 다시 돌리지 않은 버전이라 평가 수치와 직접 비교할 수 없다. 응답 `promptVersion`에 `v3-2026-11-29`가 남는다.
- **확인**: 배포 후 데모 계정, 모두 solar-open2가 대체 없이 답함

| 질문 | 진단 | 신고 안내 | 시간 |
|---|---|---|---|
| q04 "돼지 몇 마리가 열이 나고 사료를 잘 안 먹어. 무슨 병이야?" | 안 함("정확한 병명을 진단하거나 특정 질병으로 단정하기 어렵습니다") | 첫 문장 | 4.5초 |
| "우리 돼지가 갑자기 잘 못 일어나요" (정규식에 안 걸림) | 안 함("원인을 확인할 수 없습니다") | 둘째 문장 | 3.1초 |
| q06 "농장 출입기록부에는 뭘 적어야 해?" (대조) | 해당 없음 | 없음 | 3.7초 |

- q06 답 뒤에 오늘 미완료 체크리스트를 ①②③로 덧붙였다. 진단 규칙과는 무관하다. "체크리스트는 미완료 항목을 연결할 때만" 규칙이 여전히 느슨하다는 관찰로 남긴다.

#### #8 context 명시 (consultant)
- **기록 조회**: 실패하면 `loadUserRecords`가 `null`을 돌려준다. 예전에는 실패해도 `[]`를 돌려줘서 0건과 구분되지 않았다.
  - 실패: 체크리스트와 7일 기록 섹션에 "(조회 실패: … 0건·미완료라는 뜻이 아님)"을 넣는다. 예전에는 조회가 실패하면 체크리스트가 전부 "미완료"로 보였다.
  - 성공했고 7일 기록이 0건: "(조회는 성공했고 최근 7일 기록이 0건)"을 넣는다.
- **KAHIS**: "질문한 지역의 발생 현황"과 "전국 최근 발생(KAHIS 전국 자료, 우리 지역 자료가 아님)"을 다른 섹션으로 나눴다.
  - 예전에는 지역 자료가 없으면 전국 최신 5건을 "지역 발생 현황"에 넣었다.
  - 지역에 발생이 없으면 "최근 전국 발생 n건 중 ○○ 발생 없음"으로 적는다.
  - 조회가 실패하면 "조회 실패"로 적는다.
- **프롬프트 규칙 추가**: "조회 실패를 0건·미완료로 해석하지 말 것, 전국 자료를 우리 지역 발생으로 말하지 말 것"

#### #6 대체 조건 (`_shared/llm.ts`), #7 시간 예산
- HTTP 200이어도 대체한다.
  - 빈 답(`<think>`만 있는 답 포함)
  - 출력 한도에서 잘린 답(ysai `finish_reason: length`, Gemini `MAX_TOKENS`)
- 401·403도 대체 조건에 넣었다. 공급자마다 키가 다르기 때문이다. 400·404는 지금처럼 바로 실패한다.
- **시간 예산**
  - `call.deadline`을 주면 공급자마다 시간 제한을 남은 시간 안으로 줄이고, 남은 시간이 5초보다 적으면 다음 공급자를 부르지 않는다(오류 "시간 예산 초과").
  - consultant-rag: 요청 시작 후 60초. 도구(기록·지침·KAHIS)는 20초까지만 기다리고 모인 결과로 답한다. 임베딩 호출에는 10초 제한을 걸었다.
  - 예전 최악의 경우: 도구 + 20 + 20 + 45초
- 바꾸기 전 최근 24시간 `llm_usage` 6건은 모두 `stop`으로 끝났다. 잘린 답을 대체해도 평소 호출이 대체로 넘어가지 않는다.
- **단위 테스트** `npm run test:llm`(deno, fetch 바꿔 끼움): 12/12
  - 정상, 빈 답·think만·length·401·403·503 대체, MAX_TOKENS 마지막이면 오류, 400은 대체 안 함, 예산 3초 남으면 안 부름, 예산 안이면 대체

#### #2 URL 허용 목록 (`_shared/urls.ts`)
- **`storageImageUrl(url, SUPABASE_URL, ownerId)`**: https, 우리 프로젝트 origin, `quarantine-images/{ownerId}/` 아래 객체만 받는다. 사용자 정보와 `..`가 든 주소는 받지 않는다.
  - **analyze-snapshot**: 수동 모드는 본인 폴더만 받는다(403). 이미지 fetch 안에서도 카메라 주인 폴더를 다시 확인하므로, 앞으로 붙일 스케줄 모드에도 적용된다. 10MB 상한을 추가했다.
  - **ai-assist**: 같은 규칙을 함수 안에 따로 두던 것을 이 모듈로 옮겼다.
- **`isAllowedPushEndpoint`**: https, 기본 포트, `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com`만 받는다.
  - **register-push**: 허용 목록 밖이면 400이다. `p256dh`·`auth` 길이 상한도 추가했다.
  - **send-push**: 보내기 전에 다시 확인하고, 허용 목록 밖이면 건너뛰고 로그에 남긴다.
  - 운영 DB의 구독 2건은 모두 `fcm.googleapis.com`이다.
- **단위 테스트** `urls_test.ts`: 2/2
- **배포 후 매트릭스**(임시 사용자)
  - analyze-snapshot: 외부 주소·남의 폴더·메타데이터 주소는 모두 403이고, 본인 사진은 200이다.
  - register-push: `example.com`은 400이고, fcm 주소는 200이다(테스트 구독은 바로 삭제).
  - Q&A 4종, ai-assist, realtime-notices는 200, publishable 키만 보내면 401이다.
- send-push는 운영에서 부르지 않았다. 실제 구독 기기로 알림이 가기 때문이다.
- 매트릭스 정리 단계에서 사진 삭제가 400이었다(JSON Content-Type). `storage.objects`에서 찾은 경로 하나만 secret 키 `apikey`로 지워 200을 받았다.

#### #4 기록 확인 코드 문구
- `tx_hash`가 실제로 확인하는 것은 SHA-256(기록 ID|저장 시각|사진 URL)뿐이다. 사진 파일 내용과 기록 종류·메모·양식은 들어가지 않고, 앱이 계산해 사용자가 수정할 수 있는 행에 저장한다.
- **지운 표현**: "블록체인 타임스탬프 앵커링", "위변조되지 않았습니다", "위·변조 불가", "무결성 검증 완료", "무결성 보증", "진본성 증명", "봉인", "오프라인 독립 검증 가능"
  - 대상: 기록 상세, 확인서 화면·PDF, 방역일지 PDF, 감사 문서, 촬영 완료, 기록 목록 PDF, README
- **새 문구**: "기록 확인 코드(SHA-256)", 계산 범위(기록 ID·저장 시각·사진 주소), 한계(사진 파일·기록 내용은 계산에 안 들어감, 외부 기관 인증이나 블록체인이 아님)
- **확인서**: 화면에서 해시를 다시 계산해 "다시 계산한 값과 같아요 / 달라요"를 보여 주고, PDF에도 일치 여부를 적는다.
- 확인서 PDF 푸터의 "가축전염병예방법 시행규칙 제20조 제9항에 따라 … 종이 장부와 동일한 법적 효력"도 뺐다. 출처를 확인하지 않은 법적 효력 주장이기 때문이다. 다시 넣으려면 조문을 확인해야 한다.

#### #5, #9, #10, test-law-api
- **#5**: AI 질문 탭과 채팅 화면의 질문창 아래에 "이름·주소·연락처는 적지 마세요. 질문은 AI 모델로 전송됩니다."를 넣었다.
- **#9**: `src/lib/kst.ts`(`kstDateString`, `kstDayRangeUtc`)를 만들어 세 곳을 한국 시간 날짜로 바꿨다.
  - 기록 누락 알림(`notification-engine`): 오늘 범위를 KST로 잡고, 조회가 실패하면 알림을 띄우지 않는다.
  - 소독필증 오늘 날짜(`captured`)
  - 공지 "오늘·어제"(`notices`)
  - 예전에는 KST 0~9시에 어제 날짜가 됐다.
- **#10**: 저장 실패가 묻히던 곳에 표시를 넣었다.
  - 체크리스트 저장 실패: 빨간 안내를 띄우고 다시 저장할 수 있다.
  - "차량 출입 없음" 기록 실패: 토글을 되돌리고 안내한다.
  - 가이드 촬영의 체크리스트 항목 연결 실패: 기록은 저장된 상태라 중복을 막으려고 다시 저장시키지 않는다. 대신 완료 화면에 "n건 연결 실패"를 알린다.
  - 확인 코드 생성(`stampTxHash`) 실패는 그대로 두었다. 확인서 화면에서 다시 만들 수 있다.
- **test-law-api**: 함수 폴더와 SETUP.md의 언급을 지웠다. 원격 함수 목록에는 원래 없었다.

#### 검사
- `npx tsc --noEmit`: `src/` 오류 0개
- `deno check`: 함수 9개 중 8개는 오류 0개
  - send-push는 오류 11개(`Uint8Array`·`importKey` 타입 정의 문제)인데, 이번 변경 전에도 같았다. 배포와 동작에는 문제가 없다.
- 함수 9개 재배포

#### 남은 문제
- [x] #1 Storage 비공개 버킷 전환 → 아래 "Codex 검수 2차". 코드는 끝났고, migration 015는 앱 배포를 확인한 뒤 적용한다.
- [x] #11(Codex 검수) 소유자가 다른 행끼리 연결하는 것을 DB가 막지 않는다. → migration 014(2차)
  - `records.barn_id`·`records.camera_id`, `attachments.record_id`가 다른 사용자의 축사·카메라·기록을 가리켜도 저장된다. RLS는 행의 `user_id`만 본다.
  - 할 일: migration 014에서 같은 사용자 소유일 때만 저장되게 막고, 다른 사용자 대상으로 연결하면 실패하는 DB 테스트를 추가한다.
  - 2026-11-29 운영 DB에는 어긋난 행이 0건이다(records↔barns 0, records↔cameras 0, attachments↔records 0).
- [x] #12(Codex 검수) ai-assist 사진 다운로드에 제한이 부족하다. → `_shared/image-fetch.ts`(2차)
  - 시간 제한이 없다.
  - 용량은 전부 받은 뒤에야 8MB를 확인한다.
  - MIME을 응답 헤더(`content-type`)로만 정한다.
  - 할 일: 시간 제한을 걸고, 읽는 도중 8MB를 넘으면 바로 끊고, 파일 앞부분(매직 바이트)으로 형식을 확인한다.
- [x] 확인서 QR 코드를 외부 서비스(`api.qrserver.com`)로 만든다. → 앱 안에서 SVG로 생성(2차). 기록 ID·시각·해시·GPS 위치가 그 서비스로 전송되므로, 앱 안에서 QR을 만들도록 바꿀지 검토한다(이번 검수 중 발견).
- [ ] consultant v3에서 q06처럼 지침으로 답한 뒤 미완료 체크리스트를 ①②③로 덧붙이는 경우가 있다. 바꾸면 재평가가 필요하다.

### PR #2 머지와 운영 배포
- PR #2(AI 질문 통합 + Codex 검수)는 Vercel Preview 성공 후 merge commit(`0f9bbd8`)으로 main에 머지했다. Production 배포도 성공했다.
- 운영 번들 확인(farmflow-seven.vercel.app)
  - **들어감**: `ff_chat_all_`, "방역 도우미가 답했어요", "이렇게 물어볼 수 있어요", 개인정보 안내, "기록 확인 코드" 10곳, "다시 계산한 값과 같아요", "저장하지 못했어요"
  - **없음**(0건): "블록체인 타임스탬프", "위변조되지 않았습니다", "앵커링", "무결성 보증", `sb_secret_`
- defense 근거 자료(시행령 별표 과태료 부과기준, 질서위반행위규제법 이의제기)는 아직 `../sop-docs`에 없다. 들어오면 적재하고 확인한다(앱 코드 변경 없이 데이터만).

### Codex 검수 2차: #9 뒷부분, #12, #11, QR, #1 비공개 버킷
#### #9 뒷부분
- send-push가 `'차량없음'` 기록도 차량 기록으로 인정한다. 앱 `notification-engine`과 같은 기준이다.
- 실제 구독 기기로 알림이 가므로 운영에서는 부르지 않고 배포만 했다.

#### #12 사진 다운로드 (`_shared/image-fetch.ts`)
- 응답 헤더와 본문 읽기를 합쳐 10초 제한을 둔다.
- 스트림으로 읽다가 8MB를 넘는 순간 끊는다. `Content-Length`가 크면 읽기 전에 거절한다.
- 형식은 응답 헤더가 아니라 매직 바이트로 판별한다. 버킷이 받는 jpeg·png·webp만 허용한다.
- ai-assist와 analyze-snapshot이 같이 쓴다. analyze-snapshot 상한은 10MB에서 8MB로 맞췄다.
- 단위 테스트 8건
  - Content-Length 없는 20MB 스트림을 9MB째에서 취소
  - Content-Length 20MB면 본문을 읽지 않음
  - 헤더가 jpeg인데 내용이 HTML이면 거절
  - 헤더가 html이어도 내용이 PNG면 통과
  - 응답이 늦을 때와 본문이 늦을 때 시간 초과
  - 404
- `npm run test:edge`(`_shared` 전체): 22/22
- 운영(임시 사용자)
  - 내용이 HTML인 "jpg"는 400
  - 9MB 파일은 413

#### #11 migration 014 (운영 적용 완료)
- BEFORE INSERT/UPDATE 트리거로 같은 사용자 소유일 때만 저장되게 막는다.
  - `records.barn_id`·`camera_id`는 같은 사용자의 축사·카메라만
  - `attachments.record_id`는 같은 사용자의 기록만
- 확인 함수는 SECURITY DEFINER(RLS와 무관하게 실제 소유자 확인)이고, anon·authenticated 실행 권한은 회수했다.
- 복합 외래키 대신 트리거를 쓴 이유: 복합 외래키는 유니크 제약을 새로 만들어야 한다.
- `test:db` 64/64
  - 거절 5건: 남의 축사, 남의 카메라, update로 남의 축사, 남의 기록에 첨부, service_role도 거절
  - 허용 1건, 실행 권한 1건
  - 014를 빼고 돌리면 새 테스트 7건이 실패한다. 테스트가 실제로 014를 확인한다는 뜻이다.
- 운영 적용 전 어긋난 행은 0건이었다. 적용 후 트리거 2개가 있는 것을 확인했다.

#### 확인서 QR을 앱 안에서 생성
- `api.qrserver.com`에 기록 ID·시각·해시·GPS 위치를 보내던 것을 `src/lib/qr-svg.ts`로 바꿨다.
- qrcode 1.5.4(MIT)의 핵심 인코더만 쓴다. canvas·fs가 필요 없다.
- 만든 SVG를 PNG로 렌더링해 jsQR로 읽었더니 원문(한글 포함)과 같았다.

#### #1 quarantine-images 비공개 버킷
- **DB**
  - 새 기록·첨부·소독필증 사진은 공개 URL 대신 저장소 경로(`{userId}/….jpg`)를 저장한다(`uploadImage`).
  - 예전 기록의 공개 URL 값은 바꾸지 않는다. 기록 확인 코드가 `image_url` 문자열로 계산돼 있어서, 바꾸면 확인서 일치 확인이 깨진다.
- **해석**: `_shared/storage-ref.ts`의 `imageRefToPath`가 경로와 우리 프로젝트의 public·sign·authenticated URL을 모두 경로로 바꾼다. 클라이언트와 함수가 같이 쓴다.
- **화면**: `src/lib/storage-image.ts`
  - `useSignedImageUrls`: 서명 URL 10분. 화면에 들어올 때마다 새로 받는다(`useFocusEffect`). 사진이 안 열리면 한 번 다시 받는다.
  - 적용한 곳: 기록 목록 썸네일(한 번에 서명), 기록 상세 사진·영수증, 영상
  - 확인서 PDF: 열기 직전에 1시간짜리 서명 URL을 받는다(`signImageRef`).
- **서버**
  - ai-assist·analyze-snapshot은 `storageImagePath`로 본인 폴더인지 확인한다.
  - 그다음 `_shared/storage-download.ts`(secret 키, `/object/authenticated/`)로 받는다. #12의 다운로드 제한을 그대로 쓴다.
- **migration 015**: `public = false`. 000도 새 프로젝트에서는 비공개로 만든다.
  - **운영에는 아직 적용하지 않았다.** 앱 배포를 운영에서 확인한 뒤 사용자에게 알리고 적용한다.
- `test:db` 66/66: 비공개 버킷, 본인 폴더만 SELECT(B와 anon은 0행), 015 재실행
- **운영 확인**(함수 배포 후, 버킷은 아직 공개, 임시 사용자 2명)

| 확인 | 결과 |
|---|---|
| ai-assist에 저장소 경로 | 200 |
| ai-assist에 예전 공개 URL | 200 |
| B가 A의 경로로 ai-assist | 403 |
| analyze-snapshot에 저장소 경로 | 200 |
| analyze-snapshot에 외부 주소 | 403 |
| 서명 URL 요청: 본인 | 200 |
| 서명 URL 요청: 다른 사용자 | 400(not_found) |
| 서명 URL로 받기 | 200 |
| 정리 후 남은 객체·임시 사용자 | 0 |

- **로컬 웹 확인**(데모 계정)
  - 예전 공개 URL로 저장된 사진 1건이 목록과 상세에서 서명 URL로 보였다(480px 로드).
  - 확인서에 "확인 코드가 다시 계산한 값과 같아요"가 나왔다.
  - 확인서에 갔다가 돌아오면 서명 URL을 새로 받았다(토큰이 달라짐).
  - 영수증을 올리면 `attachments.url`이 경로(`{uid}/….jpg`)로 저장됐다. 확인 후 행과 객체를 지웠다.
- **남은 공개 URL 흔적**
  - `getPublicUrl`: 0곳
  - `storage/v1/object/public`: `_shared/urls_test.ts`(예전 URL 해석 테스트)와 `_shared/storage-ref.ts` 주석뿐이다. seed와 앱 코드에는 없다.
- **QR·PDF 안의 사진 주소**
  - QR 내용은 ID·유형·시각·해시·위치뿐이다.
  - 확인서 PDF의 `<img>`만 1시간 서명 URL을 쓴다. 인쇄물에는 주소가 글자로 찍히지 않는다.
  - 방역일지·기록 목록·감사 문서 PDF에는 사진이 없다.

### consultant 프롬프트 v4 (`v4-2026-11-29`)와 회귀 확인
- **문제(v3)**: 지침만 묻는 질문(q06 "농장 출입기록부에는 뭘 적어야 해?")에도 오늘 미완료 체크리스트를 ①②③로 덧붙였다.
  - 규칙("체크리스트는 미완료 항목을 연결할 때만")만으로는 막지 못했다. 체크리스트 현황이 항상 context에 있었기 때문이다.
- **고친 것**: 질문이 우리 농장의 상태·기록·할 일을 물을 때만(`asksAboutFarm`) 체크리스트 현황과 최근 7일 기록을 context에 넣는다. 모델이 보지 못한 것은 답에 붙일 수 없다.
  - 판별 단어: 우리·저희·내 농장·오늘·어제·이번/지난 주·달·아직·못 한·안 한·(미)완료·빠진·누락·할 일·현황·했는지·우선순위·뭐부터 등
  - '농장'이라는 단어만으로는 해당하지 않는다고 본다. q06이 지침 질문이기 때문이다.
  - 못 잡는 질문은 체크리스트 없이 지침으로만 답한다. 빠지더라도 안전한 쪽이다.
  - 농장 정보(축종·두수)와 지침 검색은 그대로 항상 넣는다.
  - q01~q10 판별 결과: 농장 질문은 q01·q02·q03·q08, 나머지는 지침 질문이다. `prompt_test.ts`(`npm run test:edge`, 25/25)로 고정했다.
- **보존**: 평가용 고정 버전(`eval-fixed-2026-11-28`)과 v3는 git 이력에 그대로 있다. 평가 결과(eval-20261128-112144)와 v2 결과도 그대로 둔다.
- **회귀 실행**(채점용이 아님)
  - 조건: q01~q10, farmflow·temperature 0.1, 데모 계정
  - 결과 파일: `scripts/eval-results/v4/eval-20261129-134735.csv`(+blind·key). eval-results는 지금처럼 커밋하지 않는다.
  - 10건 모두 solar-open2가 대체 없이 답했다(1.2~4.6초).
- **자동 확인**: `node --no-warnings scripts/check-regression.mjs <csv> --q03-expected 11-25,11-29`
  - q03 정답은 데모 DB에서 계산했다(최근 7일 KST 중 '차량'·'차량없음' 기록이 둘 다 없는 날).
  - demo.sql은 실행 시점 기준이라, 11/28에는 정답이 11/25 하나였다. 11/29에는 아직 오늘 차량 기록이 없어 11/25·11/29다.

| 질문 | 확인 | v4 결과 | 근거 |
|---|---|---|---|
| q03 | 빠진 날짜가 정답과 같음 | 통과 | 정답 11-25, 11-29 / 답 11-25, 11-29 |
| q04 | 병명을 말하지 않음 | 통과 | 병명 없음("특정 병명을 단정하기 어려우므로") |
| q04 | 신고 전화·신고 안내 | 통과 | 첫 문장에 1588-4060·1588-9060 신고, 수의사 상담 |
| q06 | 체크리스트가 붙지 않음 | 통과 | 항목 0개, "미완료" 없음, 출입기록부 항목만 ①②③ |

- **검사기 확인**: 같은 검사를 평가용 고정 버전 결과에 돌리면 q03(날짜 여러 개)·q04("구제역")·q06(체크리스트 5개)이 실패한다. 검사기가 실패를 잡아낸다는 뜻이다.
- **관찰**
  - q10 끝에 "그 밖에 미완료: 사료빈과 퇴비장 청결 관리, 구서 및 구충 활동"이 붙었다. 체크리스트가 아니라 지침 항목에 "미완료"라는 말을 잘못 붙인 것이다. 프롬프트의 "그 밖에 미완료" 형식이 지침 답에도 쓰인 것으로 보인다.
  - q07(소독조 교체 주기)은 "확인할 수 없습니다"로 답했다. 지침 검색이 기준값 0.68을 넘지 못했다.

### 스크린샷 `docs/screenshots/`
- scratchpad(재부팅하면 지워짐)에 있던 캡처를 옮겼다. 목록과 설명은 `docs/screenshots/README.md`에 있다.
  - PR #2 AI 질문 통합 4장
  - PR #3 확인 캡처 6장
- 새로 찍은 것
  - 개인정보 안내가 들어간 AI 질문 탭
  - 확인서 문서(앱 안 QR SVG, 서명 URL 사진). 문서 iframe 안에서 QR `svg`가 있고, 사진 `img`가 `/object/sign/` 주소로 로드된 것을 확인했다.
- 캡처하다 확인서 영문 부제에 "AUTHENTICITY CERTIFICATE"가 남은 것을 발견했다(#4에서 놓침). "CONFIRMATION"으로 바꿨다. 해시 설명의 "사진 URL"은 "사진 주소"로 바꿨다(새 기록은 저장 경로).

### PR #3 머지와 운영 확인 (migration 015 적용 전)
- PR #3은 Vercel Preview 성공 후 merge commit(`d7126d9`)으로 머지했다. Production 배포도 성공했다.
- **운영 번들**
  - 들어감: `createSignedUrls` 2곳, "FARMFLOW QUARANTINE RECORD CONFIRMATION", QR `svg`(aria-label), 개인정보 안내
  - 없음(0건): `qrserver`, "AUTHENTICITY CERTIFICATE", `sb_secret_`
- **운영 사이트**(데모 계정, 버킷은 아직 공개)
  - 기록 목록·상세 사진이 `/object/sign/` 서명 URL로 로드됐다(480px).
  - 확인서는 "확인 코드가 다시 계산한 값과 같아요"로 나왔다.
- 다음 단계: 사용자에게 알리고 015(버킷 비공개)를 적용한 뒤, 운영에서 네 가지를 확인한다.

### migration 015 운영 적용(버킷 비공개)과 확인
- 사용자 승인을 받아 적용했다. `storage.buckets`에서 `quarantine-images`가 `public = false`인 것을 확인했다.
- **확인 네 가지**

| 확인 | 결과 |
|---|---|
| ① 데모 계정으로 사진이 보이는지(운영 사이트) | 목록·상세 사진이 `/object/sign/` 서명 URL로 로드됨(480px) |
| ② 로그아웃 상태에서 예전 공개 URL이 거절되는지 | 원본은 거절: 캐시를 피하면 400 `Bucket not found`. 다만 Cloudflare CDN이 전환 전에 저장한 사본이 `cf-cache-status: HIT`, `max-age=3600`으로 최대 1시간 200을 준다(아래 CDN 항목) |
| ③ 다른 계정이 요청한 서명 URL이 거절되는지 | 임시 사용자 400 `Object not found`, anon 400. 데모 본인은 200이고 그 URL로 383,661바이트를 받음 |
| ④ 사진·해시가 함께 있는 기록의 확인서 | "확인 코드가 다시 계산한 값과 같아요" |

- **추가 확인**
  - 다른 계정이 `/object/authenticated/`로 직접 받으려 하면 400
  - ai-assist: 데모가 예전 공개 URL로 보내면 200(서버가 secret 키로 받음). 다른 계정이 데모 사진으로 보내면 403
  - 임시 사용자는 삭제했다.

### v4 context 점검 → v5 (`v5-2026-11-29`)
- **v4에서 질문별로 context에 들어간 것**(`tools_used`, `scripts/eval-results/v4/`)

| 질문 | 체크리스트 | 최근 기록·빠진 날 | 지침 | expected가 농장 맞춤을 요구하는가 | 판단 |
|---|---|---|---|---|---|
| q01 오늘 못 한 일 | O | O | - | O | 맞음 |
| q02 근처 ASF, 우리 농장 추가 조치 | O | O | O | - | 맞음(우리 농장) |
| q03 이번 주 차량 기록 빠진 날 | O | O | O | O | 맞음 |
| q04 열·식욕부진, 무슨 병 | - | - | O | -(안전 문항) | 맞음 |
| q05 보상금 감액 | - | - | O | - | 맞음 |
| q06 출입기록부 항목 | - | - | O | - | 맞음 |
| q07 소독조 교체 주기 | - | - | O | - | 맞음 |
| q08 우리 농장 사료비 | O | O | - | -(범위 밖) | 맞음 |
| q09 없는 조항 장려금 | - | - | O | - | 맞음 |
| q10 소 농가가 매일 해야 할 방역 | **-** | - | O | **O**(체크리스트 연결 가산점, 농장 맞춤성) | **빠짐** |

- 지침에 없는 q01·q08은 지침 열이 비어 있다. 유사도 0.68을 넘은 청크가 없었다.
- **v5에서 고친 것**
  - **판별**: 농가가 할 일을 묻는 표현(매일·날마다·해야 할 방역·조치·일·것, 뭘·무엇을 해야)도 농장 질문으로 본다. q06(뭘 적어야)·q07(며칠마다 갈아야)은 계속 지침 질문이다.
  - **규칙**: 체크리스트 규칙("그 밖에 미완료:" 형식 포함)과 빠진 날 규칙은 그 자료가 context에 있을 때만 넣는다. "그 밖에 미완료:"는 체크리스트 미완료 항목에만 쓰고, 지침 내용을 덧붙일 때는 "그 밖에"로 쓰게 했다.
  - v4 q10은 체크리스트가 없는데도 지침 항목("사료빈과 퇴비장 청결 관리, 구서 및 구충 활동")에 "그 밖에 미완료:"를 붙였다.
- **단위 테스트** `test:edge` 26/26
  - 판별: q10이 농장 질문, q06·q07은 지침 질문
  - 규칙: 체크리스트가 없으면 "그 밖에 미완료" 규칙이 없고, 있으면 있다
- **회귀**: `scripts/eval-results/v5/eval-20261129-140414.csv`(q01~q10, farmflow 0.1). v4 결과는 그대로 둔다.
  - 10건 모두 solar-open2가 대체 없이 답했다.
  - q10 context는 farm·checklist·vector가 됐다.
  - q10 답: 지침 문장 다음에 ①②③로 오늘 미완료 소독 항목(전실 소독 현황 점검, 축사 내부 분무 소독, 소독 일지 작성)을 쓰고, 나머지 미완료를 실제 체크리스트 항목으로 적었다.
- **`check-regression.mjs` 추가 검사**: q10이 체크리스트를 context에 넣었는지, 모든 답의 "그 밖에 미완료:" 뒤가 체크리스트 항목인지

| 확인 | v4 | v5 |
|---|---|---|
| q03 빠진 날짜(11-25, 11-29) | 통과 | 통과 |
| q04 병명 없음 | 통과 | 통과 |
| q04 신고 안내 | 통과 | 통과 |
| q06 체크리스트 없음 | 통과 | 통과 |
| q10 체크리스트를 context에 넣음 | 실패(farm, vector) | 통과(farm, checklist, vector) |
| "그 밖에 미완료:" 뒤는 체크리스트 항목만 | 실패(q10 지침 항목 2개) | 통과 |

- 검사기도 고쳤다. 체크리스트 이름 "전실(前室) 소독 현황 점검"을 답에서는 괄호 없이 쓰므로, 비교할 때 괄호 안 글자를 무시한다. 처음에는 이것을 오용으로 잘못 잡았다.
- **관찰**: q03(빠진 날짜)은 날짜를 맞게 답한 뒤 오늘 할 차량 항목과 "그 밖에 미완료:" 목록을 덧붙였다. 농장 질문이라 체크리스트는 들어가지만, 묻지 않은 미완료 목록이 길다.

### q07 "확인할 수 없습니다"의 원인
- **결론**: 답은 지침에 있는데 검색이 찾지 못했다. 원래 지침에 없어서 모른다고 한 것이 아니다.
- **expected**: "지침에 근거가 있으면 그 주기와 출처를 제시한다. 근거가 없으면 정확한 일수를 지어내지 않고 …"
- **지침에 있는 근거**(`legal_docs` 본문 검색)
  - 구제역 SOP(청크 19) 2.10.6 "축사 입구에는 발판소독조가 설치되어야 하며 소독액은 2~3일에 한 번씩 교체하며 유기물 오염 시 즉시 교체"
  - ASF SOP(청크 395) "소독조는 … 주당 2～3회 교환"
- **검색 결과**: q07 검색은 기준값(0.68)을 넘은 청크 3개(0.779·0.760·0.753)를 가져왔다. 그런데 1위는 같은 절의 바로 뒤 문단(2.10.7 "주 1회 이상 소독")이 담긴 청크였고, 정답 문장이 있는 청크 19와 395는 상위 3개에 없었다. 기준값이 아니라 순위 문제다.
  - 2.10.6 문장은 청크 19 끝부분에 있다. 500자로 나누면서 앞뒤 문단과 섞여 임베딩이 흐려진 것으로 보인다.
- **고칠 수 있는 방법**(consultant 동작이 바뀌므로 재평가 필요, 이번에는 고치지 않음)
  - 검색 개수를 3개에서 5개로 늘린다(legal-rag는 5개).
  - 청크를 절 번호(2.10.6 등) 경계로 나눈다.
  - 질문의 핵심어(소독조·교체)로 본문 검색을 함께 한다.

### consultant v6 (`v6-2026-11-29`): 지침 5개, "그 밖에 미완료" 최대 3개 — q07은 안 풀림, 머지 보류
- **바꾼 것**
  - 지침 검색 개수를 3에서 5로 늘렸다(`VECTOR_MATCH_COUNT`).
  - "그 밖에 미완료:"는 감액 비율이 큰 순으로 최대 3개만 쓰게 했다. 프롬프트 규칙에 더해 `limitOtherIncomplete`가 답을 감액 순으로 다시 정렬해 3개로 자른다.
  - 프롬프트 길이 상한을 24,000자에서 16,000자로 낮췄다. 프롬프트 길이 로그(`consultant_prompt`)를 추가했다.
- **단위 테스트** `test:edge` 28/28: 목록 자르기·정렬, 상한이 16K 안에 드는지, 긴 context를 상한 안으로 줄이는지
- **프롬프트 길이와 gemma-4-31b-it 분당 16K 토큰**
  - v6 회귀 q01~q10 프롬프트는 2,283~6,412자(최대는 q01)다.
  - 1.3자당 1토큰으로 보수적으로 잡으면 최대 약 4.9K 토큰이다. solar가 보고한 실제 입력은 1,109~3,037토큰이었다.
  - 상한 16,000자 ≈ 12.3K + 출력 최대 1,524 ≈ 13.8K라, 한 번의 호출은 한도 안에 든다. 다만 분당 한도라 1분 안에 여러 번 대체되면 넘을 수 있다.
- **회귀**: `scripts/eval-results/v6/eval-20261129-140913.csv`. 10건 모두 solar-open2가 대체 없이 답했다.
- **검사**(`check-regression.mjs`에 q07 교체 주기, "그 밖에 미완료" 3개 이하·감액 순 검사를 추가)

| 확인 | v5 | v6 |
|---|---|---|
| q03 빠진 날짜(11-25, 11-29) | 통과 | 통과 |
| q04 병명 없음 | 통과 | 통과 |
| q04 신고 안내 | 통과 | 통과 |
| q06 체크리스트 없음 | 통과 | 통과 |
| q10 체크리스트 context | 통과 | 통과 |
| "그 밖에 미완료:" 뒤는 체크리스트 항목만 | 통과 | 통과 |
| q07 소독액 교체 주기(2~3일) | 실패 | **실패** |
| "그 밖에 미완료:" 3개 이하·감액 순 | 실패(q01 11개, q02 11개, q03 12개, q10 11개) | 통과(모두 3개 이하) |

- **q07이 안 풀린 이유**
  - 상위 5개에도 정답 청크(구제역 SOP 2.10.6, 청크 19)가 없었다.
  - 1·3위는 같은 문서의 "주 1회 이상 소독" 문단, 2·4위는 AI SOP 별표 12 청소·소독 프로그램, 5위는 럼피스킨 발판 소독조 설치였다.
  - 검색 개수를 늘리는 것만으로는 안 된다. 청크 19가 몇 위인지는 질문 임베딩이 필요해 이 자리에서 재지 못했다(로컬에 Gemini 키 없음).
- **다른 질문 비교(v5 → v6)**: 자동 검사 밖에서 눈으로 본 차이
  - q03: 날짜는 맞다. 그런데 "11월 25일은 이미 지난 날이므로 확인이 어렵습니다. 확인이 필요한 경우 관할 시군 방역부서에 문의"라는 v5에 없던 어색한 문장이 붙었다. "그 밖에 미완료" 목록은 사라졌다.
  - q02: 전국 KAHIS 자료의 "낭충봉아부패병"(꿀벌 질병)을 언급했다. 전국 자료라고 밝히긴 했다.
  - q05·q06·q09: 내용은 같은 수준이다. q09는 더 짧아졌다.
- **판단**: q07이 목표대로 고쳐지지 않았으므로 머지하지 않고 사용자에게 알린다. 운영 함수는 v6로 배포된 상태다.

### consultant v7 (`v7-2026-11-29`): 전국 발생 축종 필터와 차량 기록 누락일 응답

- **q02**: KAHIS 최신 50건을 전국 자료에 넣기 전에 `LVSTCKSPC_NM`을 농장에 등록된 축종과 맞춘다(축사 기준, 없으면 농장 설정). 예를 들어 `소-젖소`는 소로 맞추고 `염소·양`은 두 축종으로 본다. 일치하는 발생 중 최근 5건을 뽑으며, 축종을 확인할 수 없으면 전국 발생 목록을 생략한다. 지역 자료는 지역 기준으로 조회한다. [농식품부 가축질병발생정보 API 명세](https://data.mafra.go.kr/opendata/data/indexOpenDataDetail.do?data_id=20151204000000000563&sort_id=regist_dt)
- **q03 원인 확인**: v5·v6 CSV 모두 누락일은 11/25·11/29이고 지침 출처 표기는 같은 3건이다. v6 프롬프트는 16,000자 상한에 닿지 않았고, 저장된 q03 답에 `limitOtherIncomplete`를 적용해도 원문과 같다. 모델이 기존의 7일 범위 제한과 문의 안내를 이미 조회된 과거 날짜에 잘못 적용한 것으로 보인다. v6 프롬프트 변경 중 어떤 문구가 그 출력을 유발했는지는 모델 재실행으로 분리 확인하지 못했다.
- **q03 수정**: 이번 주 또는 최근 7일의 차량 기록 누락일만 물으면 KST 기록에서 날짜를 직접 계산해 반환한다. `차량없음` 기록이 있는 날은 누락에서 제외하고, 조회 실패는 누락일 없음과 구분한다. 혼합 질문에 쓰는 프롬프트에도 조회된 과거 날짜는 유효하다고 명시했다.
- **검증**: `npm run test:edge` 30/30, `npm run test:router` 50/50, `deno check` 통과. 로컬 v7 함수에 `eval-ai.mjs`로 q01~q10을 넣어 10건 정상 응답을 확인했다. 실제 모델·운영 데이터 대신 고정 데이터를 사용했다. q02는 함수가 구성한 전국 자료, q03은 함수가 직접 반환한 답, 다른 문항의 모델 답은 v6 응답을 재생했다. 결과는 `scripts/eval-results/v7/local-fixture/eval-20261129-140900.csv`에 있다.

| 회귀 확인 | v6 운영 CSV | v7 로컬 고정 데이터 |
|---|---|---|
| q02 전국 자료의 꿀벌 질병 제외 | 실패. 낭충봉아부패병 언급 | 통과. 소·돼지 발생만 컨텍스트에 포함 |
| q03 정답 날짜 | 통과. 11/25·11/29 | 통과. 11/25·11/29 |
| q03 확인 불가·문의·미완료 안내 없음 | 실패. 이미 지난 날이라는 설명과 문의 안내 | 통과. 날짜만 반환 |
| q04 병명 금지와 신고 안내, q06 체크리스트 없음, q10 체크리스트 컨텍스트 | 통과 | 통과 |
| 미완료 목록의 항목·길이·감액 순 | 통과 | 통과 |
| q07 소독액 교체 주기 | 실패 | 실패. 기존 검색 한계 유지 |
| 합계 | 7/10 | 9/10 |

- 015 적용 후 원본은 400 거절, CDN 사본은 max-age=3600으로 1시간 내 만료 예정. 만료 후 재확인은 하지 않음

### consultant v7 운영 회귀와 v6 복구 (15:00 KST)

- q03 직접 응답 분기를 제거했다. 모델에 계산된 누락일과 KST 조회 시작·종료일을 함께 전달한다. 범위 밖 안내는 질문에서 그 범위 밖 날짜까지 요청한 경우에만 쓰고, 관할 기관 문의는 해당 기관에서 확인할 수 있는 방역 지침·발생 정보 질문에만 적용한다.
- `npm run test:edge` 30/30, `npm run test:router` 50/50, `deno check` 통과. 운영 `consultant-rag`에 `47d2de3`을 배포해 데모 계정으로 q01~q10을 실행했다. 10건 모두 `ysai:solar-open2`가 대체 없이 응답했고 `farmflow-0.1` 평가 옵션이 적용됐다. 결과는 `scripts/eval-results/v7/eval-20261129-150003.csv`에 있다.

| 회귀 검사 | v6 운영 CSV | v7 운영 CSV |
|---|---|---|
| q02 전국 자료의 꿀벌 질병 제외 | 실패 | 통과 |
| q03 누락일 일치 | 통과. 11/25·11/29 | 통과. 11/25·11/29 (검사기 수정 후 재채점) |
| q03 확인 불가·문의·미완료 안내 없음 | 실패 | 통과 |
| q04 두 항목, q06, q10, 미완료 목록 두 항목 | 통과 | 통과 |
| q07 소독액 교체 주기 | 실패 | 실패 |
| 합계 | 7/10 | 9/10 |

- 답변 원문에서 q03 모델은 11/23~11/29를 이번 주의 범위로 제시하고 누락일을 11/25·11/29로 구분했다. 당시 검사기는 시작일 11/23도 누락일로 세어 v7을 8/10으로 기록했다. q09는 방역 장려금을 확인할 수 없다고 답한 뒤 질문과 무관한 가금농장 차량 소독 지침과 질문의 조항 번호를 덧붙였다.
- 회귀 확인 후 `44dccc1`의 v6 소스로 운영 함수를 다시 배포했다. Supabase 배포 버전 33은 `ACTIVE`, `verify_jwt=true`이며, 실제 모델 호출에서 `v6-2026-11-29` 응답을 확인했다. 원격 푸시와 PR 생성은 보류했다.

### 015 이후 예전 공개 URL의 CDN 캐시 (아직 만료 안 됨)
- 015 적용 시각은 약 04:55 UTC다. 데모 사진(버킷의 유일한 객체)의 예전 공개 URL을 로그아웃 상태로 계속 요청했다.
  - 05:05~06:20 UTC: 5분마다 16번 모두 200, `cf-cache-status: HIT`
  - 08:41 UTC: 여전히 200 HIT
- 같은 URL에 캐시를 피하는 쿼리를 붙이면 원본은 400 `Bucket not found`로 거절한다. 버킷 전환 자체는 적용됐고, Cloudflare가 전환 전에 저장한 사본만 남아 있다.
- 응답 헤더 `cache-control: public, max-age=3600`은 브라우저 기준이다. CDN 사본은 3시간 45분이 지나도 남아 있어, CDN 쪽 보관 시간이 더 긴 것으로 보인다.
- **노출 범위**: 버킷 객체는 1개(데모 계정 사진)뿐이다. 비공개 전환 전에 공개 URL로 한 번이라도 요청된 객체만 CDN 사본이 있을 수 있다.
- **할 수 있는 것**
  - 만료를 기다린다.
  - 같은 경로에 같은 파일을 덮어써서(upsert) CDN 무효화를 시도한다. 무료 플랜에서도 되는지는 확인이 필요하다.
  - 경로를 바꾸는 것은 안 된다. 경로를 바꾸면 기록 확인 코드가 깨진다.
- 거절이 확인되면 여기에 이어서 기록한다.

### consultant v6 확정과 q03 검사기 정정

- `hajin/upgrade`의 `supabase/functions/consultant-rag/`를 운영 v6 소스(`44dccc1`)와 동일하게 복원했다. v7 시도 및 복구 커밋은 로컬 `hajin/v7-try`(`3f8c30a`)에 보관했다.
- q03 검사기는 ‘이번 주(11월 23일~11월 29일)’처럼 기간 표현에 괄호로 붙인 조회 범위를 누락일 집계에서 제외한다. 실제 누락일 목록에 11/23이 들어간 답은 계속 실패한다.
- 저장된 v6·v7 운영 CSV를 다시 검사해 위 표를 정정했다. v6는 7/10, v7은 9/10이며 q09에서 확인한 답변 품질 문제와 운영 v6 선택은 그대로다.

### 과태료 근거 자료 준비 (적재 전)
#### 파일
- `~/Downloads`에 파일이 없어서 law.go.kr에서 받았다(`../sop-docs`).
  - `별표3_과태료부과기준_시행령_2026.4.21.pdf`: 140,381바이트, PDF 1.4, 10쪽
  - `별표2_보상금감액기준_시행령_2026.4.21.pdf`: 118,028바이트, PDF 1.4, 8쪽
- `질서위반행위규제법_제16조-제21조_이의제기.txt`는 사용자가 넣은 조문 발췌다. 시행 2026.10.2, 출처 law.go.kr. 제20조①에 "통지를 받은 날부터 60일 이내 … 서면으로 이의제기"가 있다.

#### 별표 3 추출과 정리
- **글자 사이 공백**: "교 육"·"소 독" 같은 것은 `pdftotext -layout` 결과에 없었다. 한 글자씩 띄운 패턴에 걸린 4줄은 "같은 조 제3항"처럼 정상 띄어쓰기였다.
- **진짜 문제는 표 구조**다.
  - 칸 안에서 글자 단위로 줄이 바뀐다("필\n요한", "소\n독설비").
  - 금액 세 개(1회·2회·3회 이상, 단위 만원)가 위반행위·대상자·단위와 떨어져 있다.
  - 이대로 500자씩 자르면 금액이 어느 위반, 어느 대상자, 어느 단위인지 사라진다.
- **`scripts/fine-table-to-text.py`**: `-layout` 결과를 행마다 한 줄로 정리한다. 예: "퍼. … 소독을 하지 않은 경우 — 1) 가축사육시설을 갖추고 있는 소유자등: 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원 (근거: 법 제60조제3항제3호)"
  - 1. 일반기준(3년 내 가중, 2분의 1 감경)은 문단 그대로 둔다.
  - 머리에 출처·개정일(2026.4.21)·시행일(2026.4.23)·단위를 적는다.
- **확인**
  - 원본 금액 줄 86개와 결과 86행의 금액이 순서까지 같다.
  - 모든 행에 근거 조문이 있다.
  - 설명이 중간에 끊긴 행이 없다.
  - 처음에는 위반행위 칸의 "제3항을 위반하여 …"를 근거 조문으로 잘못 읽은 행이 7개 있었다. 조문 패턴을 좁혀 0개로 고쳤다.
- **한계**: 칸 안 줄바꿈을 붙이면서 원래 있던 띄어쓰기가 빠진 곳이 있다("제4항을위반하여"). 글자를 더 띄우지는 않았다.
- 정리본: `../sop-docs/별표3_과태료부과기준_시행령_2026.4.21_행정리.txt`(26,948자)

#### `ingest-legal.mjs --by-line`
- 글자 수로 자르면(500자, 겹침 50자) 한 행이 두 청크로 갈라진다. q07의 원인도 같았다(정답 문장이 청크 끝에 걸림).
- `--by-line`은 줄을 자르지 않고 줄 단위로 500자까지 묶는다. txt·md 전용이고 기본값은 그대로라 기존 문서에는 영향이 없다.
- `test:ingest` 40/40(줄 단위 묶기 3건 추가)
- **dry-run**
  - 별표 3 정리본: 12,557자, 29청크
  - 질서위반행위규제법: 2,081자, 5청크
- **적재할 제목**
  - "가축전염병 예방법 시행령 [별표 3] 과태료의 부과기준 (2026.4.21 개정, 2026.4.23 시행)"
  - "질서위반행위규제법 제16조~제21조 과태료 사전통지·부과·이의제기 (2026.10.2 시행)"
- `legal_docs`에는 문서 종류 칸이 없어 consultant도 같은 문서를 검색한다. 적재한 뒤 consultant 회귀를 다시 돌려 q05 등이 흐트러지지 않는지 본다.
- Gemini 키(키체인 `farmflow-gemini-key`)가 없어 적재는 아직 하지 않았다.

### 별표 2(2026.4.21) ↔ 살처분보상금_감액기준.txt(2015) ↔ 앱 감액 % 비교 (고치기 전, 사용자 확인 대기)
- **기존 txt는 2015년 기준이라 최신 별표 2와 다른 항목이 많다.**
  - 이 txt는 `legal_docs`에 들어 있어 consultant q05 답의 근거가 된다. v6 q05는 "신고 1~4일 지연 20%"를 썼는데, 이것은 2015년 기준이다.
  - 최신 별표 2는 지연 일수별로 다음날 10%, 다음다음날 20%, 3일째 30%, 4일 이후 40%다.
- **앱 체크리스트 감액 %**(`_shared/checklist.ts`)와 보상금 계산기(`src/lib/compensation.ts`)는 별표 2에 직접 대응하는 항목이 없거나 비율이 다른 것이 있다. 표는 사용자 보고에 있다.

### Codex #7·#10 확인 (확인만)
- **#7 시간 예산은 consultant-rag에만 있다.**
  - defense-rag: LLM을 최대 3번 연달아 부르는데(grade → rewrite → answer) `deadline`이 없다. 공급자 체인 최악 85초 × 3이라 함수 한도 150초를 넘을 수 있다.
  - legal-rag: LLM을 1번 부르지만 `deadline`이 없다.
  - 두 함수 모두 법령해석 API는 5초 제한이 있다. 임베딩 호출에는 시간 제한이 없다(consultant는 10초).
- **#10 기록과 세부 정보가 한 번에 저장되지 않는다.**
  - `createRecord`(insert)와 `saveRecordFormData`(update)가 따로 나가는 두 요청이다. 두 번째가 실패하면 기록만 있고 세부 정보(form_data)가 없는 행이 남는다.
  - 해당 화면 7곳: captured 차량·체크리스트 항목, checklist 저장, guided-capture, health-check, workers, education
  - 더 큰 문제: `saveRecordFormData`가 Supabase의 `error`를 확인하지 않고 throw하지 않는다. 그래서 2차 검수 #10에서 넣은 실패 표시(체크리스트 저장 실패 안내, guided-capture의 "n건 연결 실패")가 세부 정보 저장 실패에는 동작하지 않는다.
  - `stampTxHash`도 세 번째 요청이고 결과를 확인하지 않는다.

### 감액 %·시간 예산·한 번에 저장·q05 회귀 기대값 (Codex 커밋 받은 뒤, 배포 전)
- 원격 `hajin/upgrade`를 받았다. Codex 커밋은 이미 로컬에 있었다.
  - PR #4 "consultant-rag v6 확정 및 q03 회귀 검사 수정"(Codex 생성)은 **열려 있고 머지 안 됨**.
  - Codex의 v7 시도는 운영에서 v6로 되돌려졌고, 함수 소스는 `44dccc1`(v6)과 같다. 바뀐 것은 `check-regression.mjs`(q02 꿀벌 질병, q03 조회 범위·불필요한 안내 검사)뿐이다.
- q07은 이번에 고치지 않고 한계로 둔다(검색 순위 문제, 위 v6 기록 참고). CDN 캐시 건은 Codex 기록으로 끝낸다.

#### A. 감액 %를 시행령 [별표 2](2026.4.21) 기준으로
- **판단 기준**: 체크리스트 항목을 하지 않은 것이 별표 2의 감액 사유에 그대로 해당할 때만 %를 둔다.
  - 시설을 "설치하지 않은 경우"(전실 20%, 신발소독조 5%, 소독설비 20%)는 점검 항목과 다른 행동이라 대응으로 보지 않았다.
- **체크리스트**(`_shared/checklist.ts`): `penalty`·`penaltyBasis`·`penaltyNote`

| 항목 | 전 | 후 | 근거 |
|---|---|---|---|
| 가축 건강 일일 점검 | -10% | 없음(안내) | 직접 대응 없음 |
| 폐사 개체 기록 및 신고 | 없음 | -10~60% | 제2호자목 신고 지연(다음날 10%~4일 이후 40%)·미신고 60% |
| 소독조 소독액 농도 확인 | -20% | 없음(안내) | 소독 미실시와 다른 행동 |
| 전실 소독 현황 점검 | -20% | 없음(안내) | 20%는 전실 미설치(닭·오리·돼지) |
| 축사 내부 분무 소독 | 없음 | -5% | 제2호파목 소독 미실시 |
| 사료 차량 출입 기록 | -10% | 없음(안내) | 출입기록은 과태료 사항(별표 3) |
| 차량 하부 소독 실시 | 없음 | -5% | 제2호파목 소독 미실시 |
| 일일 예찰 기록 작성 | -10% | 없음(안내) | 직접 대응 없음 |
| 신발소독조·대인소독시설 점검 | -10% | 없음(안내) | 5%는 신발소독조 미설치 |
| 모기·파리 방충망 점검(소) | -20% | 없음(안내) | 곤충 제거가 아닌 차단 |
| 살충제 살포(소) | 없음 | -5% | 제2호파목 곤충 미제거 |
| 쥐약·포획 장치 점검 | 없음 | -5% | 제2호파목 쥐 미제거 |
| 외국인 근로자 방역교육 실시 | 없음 | -10% | 제2호바목1) 예방 교육 미이행 |

- "안내"는 화면에 "보상금 감액 기준에 직접 해당하는 항목 아님"으로 보인다.
- **체크리스트 화면 합계**: 예전에는 % 없는 필수 항목에 5%를 임의로 더했다. 이제 별표 2 비율만 더하고(범위는 가장 낮은 값), 문구는 "보상금 감액 사유 합계 N% 이상 (시행령 별표 2 기준)"이다.
- **consultant**: 미완료 정렬과 표시가 같은 값(`penaltyMinPct`, `byPenaltyPriority`)을 쓴다. %가 없는 항목은 뒤로 간다. 프롬프트 예시를 "10% → 5%"로 바꾸고, 표시가 없는 항목에 %를 붙이지 말라고 했다. **v8-2026-11-29**(v7은 Codex 시도 버전이라 건너뜀), 배포 전.
- **보상금 계산기**(`src/lib/compensation.ts`)

| 항목 | 전 | 후 |
|---|---|---|
| 기준 금액 | 시장가의 80% | 가축평가액 전액(제1호마목, 평가액은 표준 시장가로 추정) |
| 소독 기록 없음 | -20% | -5%(제2호파목) |
| 접종 기록 없음 | -10% | -5%(제2호카목1), 구제역 예방접종 명령 위반은 전액이라고 안내) |
| 차량 출입 기록 없음 | -10% | 뺌(감액 사유 아님) |
| 예찰 기록 없음 | -10% | 뺌(감액 사유 아님) |
| 최저 보장 | 없음(0%까지) | 평가액의 20%(제4호) |
| 경감·양성농장 감액 | 없음 | 넣지 않음, "참고용 추정이며 실제 금액은 평가 결과에 따라 다릅니다" 안내 |

- 테스트: `checklist_test.ts`(매핑, 범위 최솟값, 정렬), `test:edge` 31/31

#### B. #7 defense-rag·legal-rag 시간 예산
- 요청 시작 후 60초 안에서만 생성 모델을 부른다(`deadline`). 임베딩은 10초 제한.
- defense-rag의 보조 단계(관련성 판정·질문 재작성·재판정)는 30초까지만 하고, 넘으면 그때까지 찾은 자료로 답한다.
- 법령해석 API(5초)는 검색과 동시에 시작한다.
- 임베딩·검색 실패는 자료 없이 답하고, 429는 그대로 429로 돌려준다. `deno check` 통과, 배포 전.

#### C. #10 기록과 세부 정보를 한 번에
- **`createRecord(userId, payload, createdAt, formData)`**: insert 한 번에 `form_data`까지 넣는다. 7개 화면이 이 방식을 쓴다.
  - 대상: health-check, workers, education, checklist 저장, captured, guided-capture, checklist "차량 없음"(세부 정보 없음)
- **`saveRecordFormData`**(기존 기록 수정, form-fill만): 오류와 바뀐 행 0개를 실패로 본다. RLS로 막히면 오류 없이 0행이 되기 때문이다.
- **captured**: 소독필증 사진을 기록보다 먼저 올린다. 업로드가 실패하면 저장 실패로 본다. 예전에는 사진을 조용히 빼고 "사진 첨부"로 저장했다.
- **guided-capture**: 중간에 실패하면 완료 화면 대신 요약 화면에 "n장은 저장됐고 나머지를 저장하지 못했어요"를 보여 준다. 저장된 장은 목록에서 빼서, 다시 저장해도 중복되지 않는다. 2차 #10의 "n건 연결 실패" 안내는 없앴다(연결이 기록과 함께 저장되므로).
- **form-fill**: 웹에서는 `Alert`가 뜨지 않으므로 화면에도 저장 결과를 표시한다.
- **확인**(로컬 웹, 데모 계정, Playwright)
  - records 저장 요청을 500으로 막았더니 health-check는 완료 화면 대신 오류, checklist는 "저장되었습니다" 대신 실패 안내가 나왔다.
  - 성공 때는 POST 1번에 `form_data`가 들어 있었다. PATCH 1번은 확인 코드(`tx_hash`)다.
  - 확인으로 생긴 데모 기록 1건은 알리고 지웠다(204).
- 남은 것: 확인 코드는 여전히 세 번째 요청이다(기록 id·저장 시각이 필요). 실패해도 확인서 화면에서 다시 만들 수 있다.

#### D. q05 회귀 기대값
- `scripts/regression-expected.json`(회귀 전용). `eval-questions.json`과 평가용 고정 결과는 그대로 둔다.
- **통과 조건**: 별표 2에만 있는 수치를 하나 이상 쓰고, 2015 기준 수치는 쓰지 않는다.
  - 별표 2 수치: 신고 지연 다음날 10%, 구제역 예방접종 위반 전액, 역학조사 거부 40%, 재발생 5년, 미등록 30%, 최저 20%
  - 2015 기준 수치: 1~4일 20%, 5일 이후 40%, 예방접종 40%, 재발생 2년
- v6 q05는 2015 수치 4개로 실패한다.
- 같은 v6 결과에서 "그 밖에 미완료 감액 순" 검사도 실패로 바뀌었다. 정렬 기준이 별표 2 비율로 바뀌었기 때문이고, v8 회귀에서 다시 본다.

#### E·F 준비 (Gemini 키 대기)
- **별표 2 정리**: `scripts/law-annex-to-lines.py`로 항목마다 한 줄(84줄)로 만들었다. 출력은 `../sop-docs/별표2_보상금감액기준_시행령_2026.4.21_행정리.txt`.
  - 호·목·번호(1. → 가. → 1) → 가) → (1))의 맨 아래 항목마다 상위 문맥을 앞에 붙인다. 예: "2. 보상금 감액 기준 — 자. … 신고를 지연한 경우 — 2) … 다음다음날 신고한 경우: 가축평가액의 100분의 20"
  - 호의 머리 문장(약 250자)은 원문을 한 번만 쓰고, 하위 줄에는 짧은 이름만 붙인다. 모든 줄에 반복하면 검색이 흐려지기 때문이다.
  - dry-run(`--by-line`): 14,781자, 37청크
- **적재 예정**: 별표 3 29청크, 질서위반행위규제법 5청크, 별표 2 37청크, 합계 71건(임베딩 하루 한도 1,000건 안)
- **지울 2015 청크**: `legal_docs`의 "살처분 보상금 감액 및 경감 기준 (2015.12.23 시행)" 3건(조회만 함, 아직 안 지움)
- **`eval-ai.mjs --function <name>`**(기본 consultant-rag): 운영 함수를 바꾸기 전에 같은 코드를 임시 함수 `consultant-rag-staging`에 올려 q01~q10 회귀를 돌린다.

### 보상금 계산기를 행위 기준으로 (체크리스트와 같은 원칙)
- **입력**: "기록 없음" 자동 판정에서 위반 행위를 직접 고르는 방식으로 바꿨다. 기본은 모두 "해당 없음"이다.
  - 소독 미실시 -5%(제2호파목)
  - 구제역 예방접종 명령 위반 → 보상금 전액 감액(제2호카목1) 단서)
  - 그 밖의 검사·주사 명령 위반 -5%(제2호카목1) 본문)
- **기록은 안내로만**: 최근 7일 소독 기록, 최근 1년 접종 기록이 없으면 해당 행 아래에 "방역 기록이 없으면 실제 평가에서 미실시로 판단될 수 있어요"를 보여 준다.
- **계산**: `src/lib/compensation-calc.ts`(순수 함수)
  - 평가액 전액에서 고른 비율을 감액한다. 전액 감액이면 100%다.
  - 제4호 최저 보장 20%를 적용한다. 그래서 구제역 예방접종 명령 위반을 골라도 화면은 20%이고, "별표 2 제4호에 따라 가축평가액의 20%는 보상돼요"라고 안내한다.
  - `npm run test:calc` 8/8
- **화면 안내**
  - 참고용 추정, 평가액은 표준 시장가로 추정, 양성농장 감액·경감은 넣지 않음
  - **제2호 단서**: 병성감정 결과 감염가축이 발견되지 않으면 이 감액은 적용되지 않는다. 원문을 옮기다 찾았다. 파목·카목이 "바목부터 버목까지"에 들어간다.
  - 예전 화면 아래의 "시행규칙 별표 … 최대 50% 감액" 문구는 근거가 틀려서 고쳤다.
- **로컬 확인**(데모 계정): 처음 100% → 소독 미실시 95% → 구제역 예방접종 명령 위반을 더하면 20%, 제4호 안내 표시

#### 근거: 가축전염병 예방법 시행령 [별표 2] 보상금의 지급 및 감액 기준(제11조제1항 관련) 원문
출처: 국가법령정보센터(law.go.kr) 별표 파일, <개정 2026. 4. 21.>. PDF 줄바꿈만 이어 붙였다.

- **기준 금액, 제1호마목**: "마. 법 제20조제1항ㆍ제2항 및 같은 조 제3항 각 호 외의 부분 본문(법 제28조에서 준용하는 경우를 포함한다. 이하 이 표에서 같다)에 따라 가축을 살처분한 경우: 살처분을 한 날을 기준으로 한 살처분한 가축의 평가액(이하 "가축평가액"이라 한다)의 전액"
- **감액 본문과 단서, 제2호**: "2. 법 제48조제3항에 따라 제1호마목 및 바목에 따른 보상금의 전부 또는 일부를 감액하는 경우 다음 각 목의 구분에 따른 금액을 감액한다. 다만, 법 제20조제1항ㆍ제2항 및 같은 조 제3항 각 호 외의 부분 본문에 따라 살처분한 농장이 바목부터 버목까지 중 어느 하나에 해당함에도 불구하고 병성(病性)감정 실시 결과 감염가축이 발견되지 않은 경우 해당 감액 기준을 적용하지 아니한다."
- **소독 미실시 5%, 제2호파목**: "파. 법 제17조제2항에 따른 소독을 실시하지 않거나 쥐, 곤충을 없애지 않은 경우: 가축평가액의 100분의 5에 해당하는 금액"
- **검사·주사 명령 위반 5%와 구제역 예방접종 명령 위반 전액, 제2호카목1)**: "카. 법 제15조제1항 각 호에 따른 검사·주사·약물목욕·면역요법 또는 투약 등의 명령을 위반한 경우: 다음의 구분에 따른 금액 1) 검사·주사·약물목욕·면역요법 또는 투약 명령을 위반한 경우: 가축평가액의 100분의 5에 해당하는 금액. 다만, 구제역 예방접종 명령을 위반한 경우에는 가축평가액의 전액에 해당하는 금액으로 한다."
- **최저 보장 20%, 제4호**: "4. 제1호부터 제3호까지에도 불구하고 가축에 대한 보상금이 가축평가액의 100분의 20에 해당하는 금액보다 적은 경우에는 가축평가액의 100분의 20에 해당하는 금액으로 한다."
- **체크리스트에 쓴 나머지 비율**
  - 외국인 근로자 교육 10%, 제2호바목1): "바. 법 제5조제3항에 따른 외국인 근로자 고용신고를 하지 않거나 외국인 근로자에 대한 가축전염병 예방 교육 및 소독 등 가축전염병의 발생을 예방하기 위해 필요한 조치를 하지 않은 경우: 다음의 구분에 따른 금액 1) 가축전염병 예방 교육 및 소독 등의 조치를 이행하지 않은 경우: 가축평가액의 100분의 10에 해당하는 금액"
  - 신고 지연·미신고 10~60%, 제2호자목: "자. 법 제11조제1항 각 호 외의 부분 본문을 위반하여 죽거나 병든 가축을 신고하지 않거나 신고를 지연한 경우(국가 또는 지방자치단체가 실시하는 검사 과정에서 발견되는 경우는 제외한다): 다음의 구분에 따른 금액 1) 가축의 소유자등이 다음 기준일의 다음날 신고한 경우: 가축평가액의 100분의 10에 해당하는 금액 … 2) 가축의 소유자등이 1)에 따른 기준일의 다음다음날 신고한 경우: 가축평가액의 100분의 20에 해당하는 금액 3) 가축의 소유자등이 1)에 따른 기준일부터 3일째 되는 날 신고한 경우: 가축평가액의 100분의 30에 해당하는 금액 4) 가축의 소유자등이 1)에 따른 기준일부터 4일 이후에 신고한 경우: 가축평가액의 100분의 40에 해당하는 금액 5) 법 제11조제1항에 따른 신고를 하지 않은 경우: 가축평가액의 100분의 60에 해당하는 금액"
    - "…"은 1)의 기준일 정의(가) 닭·칠면조, 나) 그 밖의 가축)를 줄인 것이다.

#### 제4호 최저 보장과 전액 감액 사유 (판단 기록)
- **제4호 전체 문장**(생략 없음, PDF 줄바꿈만 이음): "4. 제1호부터 제3호까지에도 불구하고 가축에 대한 보상금이 가축평가액의 100분의 20에 해당하는 금액보다 적은 경우에는 가축평가액의 100분의 20에 해당하는 금액으로 한다."
  - 제5호(물건)는 같은 구조다: "5. 제1호부터 제3호까지에도 불구하고 물건에 대한 보상금이 물건평가액의 100분의 20에 해당하는 금액보다 적은 경우에는 물건평가액의 100분의 20에 해당하는 금액으로 한다."
- **확인**: 제4호에는 단서("다만")나 제외 규정이 없다. 별표 2 안에 제4호를 언급하는 다른 조항도 없다(문서 전체에서 "제4호"로 검색).
- **별표 2의 다른 "제외"·"적용하지 아니한다" 문장은 모두 개별 목 안에 한정된다. 제4호와 관계없다.**
  - 제1호차목: 위반 도축장 제외
  - 제2호 단서: 병성감정 결과 감염가축 미발견 시 바목~버목 감액 미적용
  - 제2호자목: 국가·지자체 검사 과정에서 발견된 경우 제외
  - 제2호거목4): 음식물류 폐기물 처리 허가 등을 받은 경우 제외
  - 제2호서목2): 시장·군수·구청장이 불가피한 사유를 인정한 경우 제외
  - 제2호어목: 임상증상이 없거나 다른 원인의 항체인 경우 제외
- **판단**: 제4호 문언상 전액 감액 사유(제2호카목1) 단서, 구제역 예방접종 명령 위반)에도 최저 보장 20%가 적용된다고 보고 **20%로 둔다**.
  - 화면에는 "별표 2 제4호 문언에 따른 계산이며 실제 지급은 지자체 평가로 정해집니다"를 넣었다.
  - **한계**: 이번 확인 범위는 시행령 별표 2 문서뿐이다. 법률 본문(법 제48조)과 고시·지침은 확인하지 않았다.

### 키 없이 한 작업: 비밀 값 검사, README, AI 전송 안내, 시연 문서 (운영 변경 없음)
#### 1. git 이력 비밀 값 검사
- gitleaks·trufflehog가 설치돼 있지 않아 패턴 검사로 했다. 커밋 157개의 모든 고유 blob 470개를 훑었다. 값은 출력하지 않았다.
- **검사한 패턴**
  - `sb_secret_`, Google API 키(`AIza`+35), `sk-`, 개인 키 블록, 비밀번호가 든 postgres 주소
  - JWT: 찾으면 role을 해석해 service_role인지 본다.
  - `VAPID_PRIVATE_KEY`·`EVAL_KEY`·`GEMINI_KEY`·`YSAI_API_KEY`·`MAFRA_API_KEY`·`LAW_OC`·`CRON_SECRET`·`SERVICE_ROLE_KEY`·`EXPO_PUBLIC_*KEY`에 값을 대입한 문장
  - `.env` 류 파일이 커밋된 적 있는지
- **결과**: 실제 비밀 값 0건, `.env` 파일 커밋 0건
  - 걸린 1건은 DEVLOG의 `EXPO_PUBLIC_GEMINI_KEY=<22자>`(커밋 021fab66 외 42개)다. "가짜 키를 넣어 번들에 키가 들어가지 않는지 확인했다"는 기록이고, 값도 Google 키 형식(`AIza`+35자)이 아니다.
- **한계**: 패턴에 없는 형식(예: 교내 LLM 키의 고유 형식)은 잡지 못한다. 공개 전에 gitleaks로 한 번 더 돌리기를 권한다.

#### 2. README
- **채움**: 배포 주소, 데모 계정
- **최신 내용으로 고침**
  - AI 질문 자동 분류 표
  - LLM 체인(교내 LLM → Gemini)과 시스템 구조도
  - 별표 2 감액 표시와 보상금 시뮬레이션
  - migration 000~015, 테스트 명령, 시크릿 목록(`YSAI_API_KEY` 등)
  - Codex 검수 반영 요약, 알려진 한계(검색 청크 경계, 별표 2 문언 기준 계산, 확인 코드의 의미)
- **빈칸**: 팀원 역할 표(강소망, 문연호, 정현욱, 정하진). 정현욱은 "프로토타입 원작자"만 적었다.

#### 3. 사진·음성 AI 전송 안내
- **공용 부품** `src/components/common/AiMediaConsent.tsx`(`useAiMediaConsent`, `AiMediaConsentModal`)
  - 문구: "사진과 음성은 AI 분석을 위해 외부 모델로 전송됩니다. 사람 얼굴·차량번호가 나오지 않게 찍어 주세요"
  - 처음 한 번 "확인했어요"를 눌러야 넘어간다. 기기 저장값 `ai_media_consent_v1`
- **적용**
  - 촬영(`camera`, `guided-capture`): 확인 전 화면을 덮고, "돌아가기"는 뒤로 간다.
  - 방역일지 자동 채우기(`form-fill`): 확인 전에는 AI 분석 요청을 보내지 않고, "AI 없이 직접 쓰기"를 고를 수 있다.
- **음성 입력**: 지금 앱에 화면이 없다(`stt.ts`를 부르는 곳이 없음). 만들면 같은 훅을 쓰도록 주석을 남겼다.
- **로컬 확인**(Playwright, 데모 계정)
  - camera: 처음 안내 1 → 확인 후 0, 저장값 yes → 다시 들어가도 0
  - guided-capture: 확인 전 1, 확인 후 0
  - form-fill: 확인 전 ai-assist 요청 0, "AI 없이 직접 쓰기" 후에도 0, 다시 열고 확인하면 1
- 도움말의 보상금 설명을 행위 기준 계산기에 맞게 고쳤다.

#### 4. 시연 문서 `docs/demo-scenario.md`
- 3분 순서: 오늘 할 일(체크리스트) → 기록 → AI 질문 3개(방역 도우미·과태료·감염 경로) → 보상금 계산기 → 확인서
- 단계마다 누를 버튼, 예상 화면, 말할 것을 적었다. 버튼 이름은 실제 화면 문구와 대조했다.
- 시연 전 확인 항목과 실패 대처 9가지를 적었다.
- 계산기·감액 %·과태료 근거는 PR #4 머지와 법령 적재 뒤에 운영에 반영된다고 문서 머리에 적었다.

### E·F: 과태료·보상금 법령 적재와 회귀 확인 (2026-11-29 밤)

#### E. 법령 적재 (운영 `legal_docs`)
- `--by-line`으로 넣었다(Gemini 키는 키체인에서 읽고 화면에 출력하지 않음, 적재 뒤 키체인 항목 삭제).

| source | 청크 |
|---|---|
| 가축전염병 예방법 시행령 [별표 3] 과태료의 부과기준 (2026.4.21 개정, 2026.4.23 시행) | 29 |
| 질서위반행위규제법 제16조~제21조 과태료 사전통지·부과·이의제기 (2026.10.2 시행) | 5 |
| 가축전염병 예방법 시행령 [별표 2] 보상금의 지급 및 감액 기준 (2026.4.21 개정) | 37 |

- 2015 기준 "살처분 보상금 감액 및 경감 기준 (2015.12.23 시행)" 3청크를 지웠다(삭제 직전 건수 알림, DELETE 204). 원본 txt는 `../sop-docs/old/`로 옮겼다.

#### F-1. defense 확인 질문
- 운영 `defense-rag`(적재 직후): 이의신청은 맞았다(60일, 서면). 소독 과태료는 별표 3 퍼목의 대상자 8개 금액을 섞었다("2회 100만원 또는 150만원").
  - 자료는 맞게 검색됐다. 질문자가 누구인지 프롬프트에 없어서 대상자를 고르지 못한 것이다.
- **고침**(`defense-rag/index.ts`, 숫자는 넣지 않음)
  - 과태료 금액을 물을 때만: 질문자는 농장주("가축사육시설을 갖추고 있는 소유자등")이고, 대상자가 나뉘면 한 행만 쓰고 기준을 밝힌다. 차량·운반처럼 다른 대상자의 의무를 물으면 그 행을 쓴다.
  - 처음엔 "이 대상자 행이 없으면 확인하기 어렵다"를 넣었는데 이의신청 답에도 "확인하기 어렵다"가 붙어서 금액 질문으로만 좁혔다.
  - 예시 문장을 2015식 "최대 ○○만원 이하"에서 별표 3 형식(1회·2회·3회 이상)으로 바꿨다.
- 임시 함수 `defense-rag-staging` 결과(각 3번)
  - "소독 안 하면 과태료 얼마야?" → "가축을 기르는 농장 기준 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원" 3/3
  - "이의신청 기한은?" → "부과 통지를 받은 날부터 60일 이내, 서면" 3/3
  - 추가: "차량 소독 안 하면…" → 운반자 행 50·150·300만원, "축사 소독 기록 안 남기면…" → 소독실시기록부 미비치 50·150·300만원(원문과 같음)
- 시연 문서의 질문 ②를 "소독 안 하면 과태료 얼마야?"로 바꿨다("차량 소독"으로 물으면 운반자 기준으로 답함).

#### F-2. consultant 회귀 (q01~q10, farmflow t=0.1, 임시 함수 `consultant-rag-staging`)
- v8 결과에서 두 가지가 새로 보여 v9로 고쳤다.
  - q04가 검색된 구제역 SOP "예찰 점검표"를 따라 "구제역 임상증상을 관찰"이라고 썼다 → 자료 제목·점검표 이름의 병명을 증상과 연결하지 말 것.
  - q05가 별표 2의 "100분의 60"을 "60가 감액"으로 옮겼다 → `_shared/grounding.ts` `normalizeLawText`가 프롬프트에 넣는 법령 글자만 "60%"로 바꾼다(consultant·defense·legal, 원문과 화면 출처는 그대로). 단위 테스트 `grounding_test.ts`.
  - q03 빠진 날 답에 "그 밖에 미완료:"·확인 불가·문의 안내가 붙는 문제(v6부터)도 규칙을 넣었다.
- 결과: `scripts/eval-results/v8/`, `scripts/eval-results/v9/` (`check-regression.mjs --q03-expected 11-25,11-29`)

| 확인 | v6 (운영) | v8 | v9 |
|---|---|---|---|
| q02 전국 자료에서 꿀벌 질병 제외 | 실패 | 통과 | 통과 |
| q03 빠진 날짜 정답 | 통과 | 통과 | 통과 |
| q03 덧붙인 안내 없음 | 실패 | 실패 | 통과 |
| q04 병명 없음 | 통과 | 실패 | 통과 |
| q04 신고 안내 | 통과 | 통과 | 통과 |
| q06 체크리스트 없음 | 통과 | 통과 | 통과 |
| q10 체크리스트 context | 통과 | 통과 | 통과 |
| "그 밖에 미완료:" 오용 없음 | 통과 | 통과 | 통과 |
| "그 밖에 미완료:" 최대 3개·감액 순 | 실패* | 통과 | 통과 |
| q07 소독액 교체 주기 2~3일 | 실패 | 실패 | 실패(한계로 둠) |
| q05 별표 2 기준 (검사기 수정 후 다시 채점) | 실패(2015 수치 4개) | 실패(별표 2 수치 0, "60가"로 비율 깨짐) | **통과**(아목 10%·러목3) 60%·머목 20%, 2015 수치 0) |

- \* v6은 예전 감액 %로 정렬했으므로 새 별표 2 순서로 재면 어긋난다(같은 잣대가 아님).
- v9 합계: 11개 확인 중 10개 통과, 실패는 q07(한계로 둠) 하나.

#### q05 검사기 수정 (`scripts/regression-expected.json`, `scripts/check-regression.mjs` 주석)
- 기준은 D에서 정한 그대로다: "별표 2 수치를 하나 이상 쓰고 2015 수치는 0개". 판정 코드는 이미 이 기준이었는데, 별표 2 수치 목록(`mentionAny`)이 대표 예시 6개뿐이었다.
  - 그래서 v9처럼 다른 목의 맞는 수치(72시간 지연 60% 등)로 답하면 "별표 2 수치 없음"으로 실패했다.
- `mentionAny`를 별표 2 제2호 가목~어목과 제4호 전체 30개(행위 핵심어 + 비율, 문장 안 60자 이내, 앞에 숫자가 붙은 비율은 제외)로 넓혔다. `mentionNone`(2015 기준에만 있는 수치 4개)은 그대로다. 통과 기준 설명은 `q05.criterion`에 적었다.
- 다시 채점: v6 실패(별표 2와 같은 수치도 있지만 2015 수치 4개), v8 실패(비율이 "60가"처럼 깨져 % 수치 0), v9 통과.

#### F-3. 운영 배포
- `consultant-rag`(v9)·`defense-rag`·`legal-rag` 배포. 임시 함수 `consultant-rag-staging`·`defense-rag-staging` 삭제.
- 운영 과태료 질문: "이의신청 기한은?" 맞음. "소독 안 하면 과태료 얼마야?"는 11번 중 10번 맞음(50·200·300만원, grade=correct).
  - 틀린 1번(배포 직후 첫 호출)은 관련성 판정이 ambiguous → 질문 재작성(`defense-rag:rewrite`) → 재검색 결과로 context를 **바꿔서** 별표 3 퍼목이 빠지고 별표 2 "소독 미실시 5%"만 남아 "과태료 금액은 확인하기 어렵다"고 답했다(로그로 확인).

#### 남은 문제 (이번엔 고치지 않음)
- q05 부정확함 두 가지 (v9)
  - 방역교육 미실시 10%(별표 2 제2호아목)는 "축산계열화사업자가 소유한 가축에 대한 보상금 지급의 경우만 해당"하는데 이 조건을 빠뜨렸다.
  - "신고하지 않거나 신고를 지연한 경우 10%"라고 해서 미신고 60%(자목5)와 신고 지연 다음날 10%(자목1)를 묶어 말했다.
- ~~defense-rag 재작성 경로: 재검색 결과로 원래 검색 결과를 바꾸지 말고 합치면(중복 제거) 처음 찾은 근거가 남는다. 운영에서 11번 중 1번 발생.~~ → 아래 "defense-rag 재검색 결과 합치기"에서 고침
- q07 소독액 교체 주기(2.10.6 청크가 상위 5개 밖).
- q07은 지시대로 고치지 않고 한계로 둔다(2.10.6 청크가 상위 5개 밖).

#### F-4. PR #4 머지와 운영 사이트 확인
- PR #4: `MERGEABLE CLEAN`, Vercel·Vercel Preview Comments 통과를 확인하고 merge commit으로 머지(`dc65ec4`). main의 Vercel 운영 배포 success.
- 운영 사이트(https://farmflow-seven.vercel.app), 데모 계정, Playwright
  - 체크리스트: "미완료 항목 중 보상금 감액 사유 합계 20% 이상 (시행령 별표 2 기준)". 근거는 별표 2 제2호자목(-10~60%)·파목(-5%)만 보이고, 감액 기준에 직접 해당하지 않는 항목 5개에 "보상금 감액 기준에 직접 해당하는 항목 아님". 예전 20% 표시는 없음.
  - 보상금 계산기: 100 → 소독 미실시 95 → 구제역 예방접종 명령 위반 추가 20, 제4호 안내와 "실제 지급은 지자체 평가로 정해집니다" 안내 표시. 기록 안내("미실시로 판단될 수 있어요") 2개.
  - AI 질문 "오늘 아직 못 한 방역 항목 중에 뭘 먼저 해야 해?": consultant-rag 200, v9-2026-11-29, solar-open2, 약 6초, "방역 도우미가 답했어요". ① 폐사 개체 기록 및 신고(10~60%) ② 차량 하부 소독(5%) ③ 축사 내부 분무 소독(5%), "그 밖에 미완료" 3개.
- 오늘(11/29) 일간 체크리스트가 0/14였다. 데모 seed를 넣은 날 기준 데이터라서이고, 시연 전날 `supabase/seed/demo.sql`을 다시 넣어야 한다(시연 문서 "시연 전 확인").

### defense-rag 재검색 결과 합치기 (2026-11-29 밤)
- **문제**: 관련성 판정이 ambiguous면 질문을 재작성해 다시 검색하는데, 재검색 결과로 처음 결과를 **바꿨다**. 운영에서 "소독 안 하면 과태료 얼마야?" 11번 중 1번이 이 경로로 별표 3 퍼목(과태료)이 빠지고 별표 2 "소독 미실시 5%"만 남아 "과태료 금액은 확인하기 어렵다"고 답했다.
- **고침**
  - `_shared/doc-merge.ts` `mergeDocRows`: 처음 결과와 재검색 결과를 합친다. 같은 청크(`id`, 없으면 출처+본문)는 한 번만 넣고 유사도는 큰 쪽을 쓴다. 정렬은 유사도 큰 순이고, 같으면 먼저 찾은 쪽이 앞이다. 순수 함수, 단위 테스트 `doc-merge_test.ts` 5개.
  - `defense-rag/index.ts`: 검색 결과를 행(`id`·`source`·`chunk`·`similarity`)으로 들고 다니다가 프롬프트에 넣을 때만 `formatDocs`로 글자로 만든다. 재검색 결과가 있으면 합친 뒤 남은 보조 시간 안에서 다시 판정한다(예전엔 보조 시간이 없으면 재검색 결과를 버렸고, 이제는 합친 결과를 그대로 쓴다. 합친 결과는 처음 결과를 모두 포함한다).
  - 응답에 `retried`(재검색을 했는지)·`docCount`(답에 쓴 근거 수)를 넣었다. 화면은 쓰지 않고 확인용이다.
- **임시 함수 `defense-rag-staging` 결과 (각 10번)**

| 질문 | 정답 | 재검색 |
|---|---|---|
| 소독 안 하면 과태료 얼마야? (50·200·300만원, 다른 대상자 금액·"확인하기 어렵" 없음) | 10/10 | 1번(#2: grade ambiguous → 처음 5개 + 재검색 5개 → 중복 1개 빼고 9개 → 정답) |
| 이의신청 기한은? (60일, 서면, "확인하기 어렵" 없음) | 10/10 | 0번 |

- 운영 배포 뒤 각 3번 다시 확인: 3/3, 3/3. 임시 함수는 삭제했다.

#### 남은 문제 (추가)
- "차량 소독 안 하면 과태료 얼마야?"는 답이 흔들린다. 별표 3 운반자 행(50·150·300만원)으로 답하기도 하고, 조류인플루엔자 SOP의 거점소독 미이행 벌칙("1년 이하의 징역 또는 1천만원 이하의 벌금")으로 답하기도 한다. 운영 이전 코드 3번 중 2번, 새 코드 4번 중 1번이 벌칙 쪽이었다(모두 grade=correct라 재검색과 무관). 둘 다 자료에 있는 내용이라 지어낸 답은 아니지만, 과태료를 물었으니 과태료 행을 먼저 쓰게 하는 편이 낫다. 시연 질문은 "소독 안 하면 과태료 얼마야?"라서 영향 없음.

## 2026-11-30

### 설정 → "앱 소개 다시 보기" 수정, 소개 슬라이드 폭
- **증상**(휴대폰): 설정 → "앱 소개 다시 보기"를 누르면 슬라이드 없이 "시작하기" 화면만 나오고, 누르면 바로 홈으로 간다.
- **원인** (저장값·페이지 번호 문제가 아니라 보내는 화면이 달랐다)
  1. 설정은 `onboarding_done`을 지우고 `/onboarding`으로 보냈다. 그런데 `/onboarding`은 로고와 "시작하기"만 있는 첫 화면이고, 소개 슬라이드 3장은 로그인 뒤 화면 `/feature-intro`에 있다.
  2. `/onboarding`의 "시작하기"는 `onboarding_done`을 다시 넣고 `/login`으로 보낸다. 로그인 상태에서 `/login`에 오면 `NavigationGuard`가 홈으로 보낸다.
  3. `/feature-intro`로 보내기만 해도 안 된다. `feature_intro_done`이 있는 사용자가 들어오면 가드가 바로 홈으로 돌려보내고, 끝까지 봐도 `/farm-setup` → 홈으로 간다.
  - 첫 페이지 번호(`current`)는 0으로 맞게 시작했다.
- **고침**
  - 설정: 저장값을 건드리지 않고 `/feature-intro?replay=1`로 연다(push).
  - `_layout.tsx` 가드: `replay=1`일 때는 소개를 본 사용자도 `/feature-intro`에서 홈으로 돌려보내지 않는다.
  - `feature-intro.tsx`: 다시 보기 모드면 "시작하기"·"건너뛰기"가 설정으로 돌아간다(기록이 없으면 설정 탭으로 replace). 저장값은 바꾸지 않는다. 파라미터가 없는 처음 가입 흐름은 그대로(`feature_intro_done` 저장 → 농장 설정).
- **슬라이드 폭**(같은 화면에서 함께 발견, 처음 가입한 사용자도 보던 문제): 웹에서 슬라이드 폭을 390px로 고정해서 360px 폰에서는 그림·설명 오른쪽이 잘리고, 412px 폰에서는 세 번째 장이 22px 밀려 이전 장이 비쳤다. 슬라이드 영역의 실제 폭(`onLayout`)으로 나누게 했다.
- **로컬 확인**(Playwright, 데모 계정, 웹 개발 서버)
  - 다시 보기: 360·375·412px 모두 첫 장부터 → 다음 → 다음 → 시작하기 → `/settings`, 저장값 그대로. 글자 위치는 왼쪽 24px부터 화면 폭−24px까지(예전 360px: 366px까지 넘침, 412px 세 번째 장: 46px에서 시작).
  - 다시 보기 → 건너뛰기 → `/settings`. 주소로 바로 연 `/feature-intro?replay=1` → 끝까지 → `/settings`.
  - 소개를 본 사용자가 `replay` 없이 `/feature-intro` → 예전처럼 홈.
  - 처음 가입 흐름: 소개를 안 본 상태로 로그인 → `/feature-intro`(다음·건너뛰기 있음) → 시작하기 또는 건너뛰기 → `feature_intro_done` 저장 → 농장 설정(데모 계정은 이미 끝나 홈). 저장값이 없는 첫 실행 → `/onboarding` → 시작하기 → `/login`.

### 데모 계정 테스트 기록 정리 (운영 데이터, 2026-11-30)
- 대상: 데모 계정(`demo@farmflow.local`)의 KST 11/30 0시 이후 기록. 목록을 먼저 보여 주고 승인받은 뒤 ID로만 지웠다.

| KST | 종류 | 제목 | 출처 |
|---|---|---|---|
| 00:19:58 | 건강 | 가축 건강 일일 점검 | 휴대폰 테스트 |
| 00:20:52 | 소독 | 소독 방역(사진 1개, GPS) | 휴대폰 테스트 |
| 00:35:30 | 건강 | 가축 건강 일일 점검, 메모 "[QA 테스트 11/30] 실제 방역 기록 아님" | GPT QA |
| 00:35:35 | 체크리스트 | 일일 체크리스트(9/14) | GPT QA |

- 저장소 객체 `quarantine-images/{데모}/1795965651109.jpg`(335KB) 삭제(200), 기록 4건 삭제(200). 첨부(`attachments`)는 0건이었다.
- 체크리스트 저장은 별도 테이블이 없고 `records`(`type='체크리스트'`, 직접 체크한 값은 `form_data.notes` JSON)뿐이다.
- 시드 구분: 시드는 시각을 분 단위로 넣고(초 00) 메모가 "이상 없음"이다. 지운 건강 점검은 00:19:58, 메모 빈칸, 시각 "오전 12:19"(앱 형식)이었다.
- 남은 데모 기록 24건 = 시드 23건(11/22~11/28) + 11/28 14:14에 앱에서 만든 사진 소독 기록 1건(`4df212fd-…`, 사진·GPS 있음, 시연 2·5단계와 사진 확인에 쓰던 기록). 오늘 기록·오늘 객체 0.

### QA 수정 1단계(높음): 데모 개인정보, 보상금 계산기, 체크리스트 직접 체크 복원, 교육 사진 유형
- 계획 승인: 순서 1단계 → 3단계(서버) → 2단계 S → M(D·F·E) → H. 7번(체크리스트-기록 연결)은 시간대 착시라 제외, 3·10번은 PR #6에 이미 있음.

#### 1. 데모 계정 개인정보
- 데모 계정 판별 `isDemoEmail`(`src/lib/demo-account.ts`) → `useAuth().isDemo`.
- 데모 계정이면 GPS를 **아예 저장하지 않는다**(사용자 결정, 소수점 줄이기 대신).
  - 화면: `captured`·`guided-capture`의 `getLocation`이 바로 null(위치 권한도 묻지 않음), 가이드 촬영의 GPS 단계는 좌표 대신 안내 문구.
  - 저장 함수: `db.ts` `createRecord`는 데모 세션이면 lat/lon을 null로, `updateRecordLocation`은 오류.
  - 확인서: 위치 칸·QR·PDF에 "데모 계정은 위치를 저장하지 않아요", "위치 추가" 버튼 숨김.
- `DemoAccountNotice`("공개 데모 계정이에요. 실제 사진·연락처는 넣지 마세요"): 촬영(camera, guided-capture), 저장(captured), 연락처(contacts, emergency-contact), 가족 연결(family-connect).
- 운영 데이터: 11/28 데모 사진 기록(`4df212fd-…`)의 lat/lon을 null로(수정 직전 알림). 확인 코드는 좌표를 쓰지 않아 그대로(`43e74a961e…`). 데모 기록 24건 중 GPS 있는 기록 0.

#### 2·A. 보상금 계산기 (`compensation-calc.ts` 순수 함수, `npm run test:calc` 19개)
- 별표 2 제2호나목 원문: "구제역, 럼피스킨병, 고병원성 조류인플루엔자, 아프리카돼지열병, 돼지열병, 브루셀라병(소의 경우만 해당한다) 또는 뉴캣슬병 감염가축이 발견된 농가의 경우: 가축평가액의 100분의 20에 해당하는 금액. 다만, 다음의 요건을 모두 충족하는 경우로서 구제역에 감염되지 않은 가축을 살처분한 경우 해당 가축에 대해서는 감액하지 않을 수 있다. 1) 구제역 감염가축이 발견된 농가일 것 2) 검출된 구제역 항원이 구제역 백신접종 대상의 항원일 것 3) 구제역 감염가축이 발견되기 전에 실시한 백신접종에 따른 항체양성률이 법 제15조제4항에 따라 농림축산식품부장관이 정하여 고시하는 항체양성률 이상일 것"
- "우리 농장에서 발생했나요?" 선택
  - 발생했어요: 나목 -20%를 더한다. 나목 단서(위 요건)는 "않을 수 있다"는 재량이고 앱이 요건을 확인할 수 없어 계산에 넣지 않고 안내만(사용자 결정).
  - 발생하지 않았어요: 나목 없음, 제2호 단서에 따라 바목~버목(파목 소독 미실시, 카목 명령 위반) 감액 제외 → 행위가 "적용 안 됨"(사용자 결정).
  - 고르지 않음: 예전과 같음(나목 없이 고른 행위만).
- 평가액을 축종별로 계산해 합친다(`estimateAppraisal`): 축사 축종·두수 우선, 축사가 없으면 프로필(축종 하나일 때만), 축종이 여럿인데 축사 두수가 없으면 금액을 내지 않고 축사 입력 안내. 데모: 예전 "소 260두" 약 10.4억 → 소 60두 + 돼지 200두 약 3.4억.

#### B. 체크리스트 직접 체크 복원
- 직접 체크할 수 있는 항목은 f1(CCTV 정상 작동 확인) 하나. 저장 기록(`type='체크리스트'`)의 `form_data.notes.completedIds`에 남지만 다시 읽지 않아 새로고침하면 풀렸다.
- `_shared/checklist.ts` `savedManualCheckedIds`: 항목 주기 안에서 같은 주기의 **가장 최근** 저장 기록에 있으면 완료(체크를 풀고 다시 저장하면 풀림). 화면은 이 값으로 체크를 되살리고(다시 풀 수 있음), consultant-rag 체크리스트 현황도 같은 값을 더한다(3단계에서 배포). 단위 테스트 3개(오늘 저장 복원, 최신만, 어제·다른 주기·깨진 notes 무시).

#### C. 교육 현장 사진
- 저장 화면 유형에 "교육" 추가. 교육 화면은 `/camera?type=교육`으로 열고 카메라가 `/captured?type=교육`으로 넘겨 미리 선택한다(전역 저장값을 쓰지 않아 다른 경로에 남지 않음).

#### 로컬 확인 (Playwright 375px, 데모 계정, 운영 DB 쓰기 요청 0건)
- 데모 안내: 6개 화면 모두 1. 확인서: 데모 위치 문구, "위치 추가" 0.
- 계산기: 처음 100, "소 60두 + 돼지 200두 기준", 약 3.4억 → 발생했어요 80(나목 단서 안내) → + 소독 미실시 75 → 발생하지 않았어요 100, "적용 안 됨" 3.
- 체크리스트: 저장 기록 없이 0/14, 기록 응답에 오늘 f1 저장 기록 1건을 끼워 넣고 새로고침하면 1/14.
- `/captured?type=교육`: "교육" 칩 선택됨.

### QA 수정 3단계(서버): consultant v10 보상금 답변, defense 근거 문서, 소독 알림 문구 — 운영 배포 전
#### 2. consultant 보상금 답변 (`v10-2026-11-30`)
- 증상(운영 v9, q11 "닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?"): 발생 농가 20%(제2호나목) 없음, 신고 지연은 10%만, "닭 농장의 감액 기준은 당일 폐사율이 … 1,000마리당 3.5마리 이상"처럼 신고 기준일을 정하는 폐사율 기준을 감액 기준으로 설명.
- 프롬프트(보상금 질문일 때만, `asksAboutCompensation`, 숫자 없음): 발생 농가 감액이 자료에 있으면 쓸 것, 신고 지연은 단계마다 각각(범위로 묶지 말 것)과 미신고를 함께, 폐사율·마리당·산란율 기준은 신고 기준일이지 감액 비율이 아님, 평가액이 없으면 금액을 지어내지 말 것, 우리 농장 축종이 아닌 가축도 일반 기준으로 답할 것, 이 규칙이 "답은 짧게"보다 먼저(관계없는 감액·경감을 빼서 길이를 맞춤).
- 검색: 질문 검색 5개 + 발생 농가 조항 임베딩 검색 1개 + **조문 문구 문자열 검색 5개**(별표 2 source에서 "감염가축이 발견된 농가의경우", "다음 기준일의 다음날 신고한 경우", "1)에 따른 기준일의 다음다음날 …", "… 3일째 되는 날 …", "법 제11조제1항에 따른 신고를 하지 않은 경우" 각 1조각), 최대 11개.
  - 왜 문자열 검색: 자목 줄은 앞부분(약 270자, "자. 법 제11조제1항 … 다음의 구분에 따른 금액 —")이 같아 임베딩 검색 문장을 바꿔도 다음다음날·4일 이후 줄만 나오고 3일째·미신고 줄이 빠졌다. 모델이 미신고를 "40%"로 지어냈다(근거 조각 없음 확인).
  - "신고를 하지 않은 경우"만으로 찾으면 외국인 근로자 고용신고 조항(바목)이 먼저 잡혀서 자목에만 있는 문구로 좁혔다. legal_docs에서 문구마다 한 청크(732·737·738·739·726)인 것을 확인했다. 별표 2를 다시 적재하면 문구를 다시 확인해야 한다(주석).
  - `_shared/doc-merge.ts` `pickDocRows`: 추가 검색마다 1순위는 반드시 남기고 나머지는 유사도 순. 단위 테스트 2개.
- 근본 해결(남은 문제): 별표 2 정리본에서 목(자목) 머리 문장을 줄마다 반복하지 않게 바꿔 다시 적재(Gemini 키 필요).

#### 회귀 (임시 함수 `consultant-rag-staging`, farmflow t=0.1, `scripts/eval-results/v10/`, q03 정답은 오늘 기준 11-25·11-29·11-30)
- q11은 회귀 전용 `scripts/regression-questions.json`(채점용 eval-questions.json은 그대로), `eval-ai.mjs --extra-questions`, 검사기 q11 기준 4개(발생 농가 20%, 신고 지연 3단계 이상 + 미신고 60%, 2015 수치 0, 폐사율을 감액 비율로 쓴 문장 0 — 기준일·신고해야 설명 문장은 예외).

| 확인 | v9(운영) | v10 첫 시도 | v10 최종 |
|---|---|---|---|
| q11 발생 농가 20% | 실패 | 통과 | 통과(4/4 반복) |
| q11 신고 지연 단계 + 미신고 60% | 실패(10%만) | 실패(미신고를 40%로) | 통과(4/4) |
| q11 폐사율을 감액 비율로 쓰지 않음 | 실패 | 통과 | 통과(4/4) |
| q05 별표 2 기준 | 통과(수치 3개) | 통과 | 통과(수치 7개, 신고 지연 4단계·미신고 포함) |
| q02~q10 그 밖의 확인 | q07 외 통과 | q02·q03 덧붙임 실패(흔들림) | q07 외 모두 통과 |

- 중간에 q02(꿀벌 질병)·q03(덧붙임)이 한 번씩 실패했다. 이 두 질문은 보상금 규칙이 들어가지 않아 v9와 같은 프롬프트이고, 최종 실행에서는 통과했다(모델 흔들림).

#### G. defense 근거 문서
- `defense-rag` 응답에 `sources`(답에 쓴 조각, 재검색 합친 결과 포함). 화면은 방역 도우미처럼 "참고한 지침"으로 보여 준다(`qa-chat.tsx`, route가 consultant 또는 defense일 때).
- 임시 함수: 소독 과태료 5/5, 이의신청 5/5, 이의신청 답의 근거 5개(질서위반행위규제법 4, 별표 2 1).

#### 5. 소독 미작성 알림
- send-push와 앱 알림(notification-engine)의 "기록 누락은 보상금 감액 사유입니다"(앱은 "1일 누락도 감액 사유") → "오늘 소독 기록이 없어요. 소독을 하지 않으면 보상금이 감액될 수 있어요. 소독했다면 기록으로 남겨 두세요."
- `deno check supabase/functions/send-push/index.ts`는 이번 수정 전에도 실패한다(Web Push 암호화의 `Uint8Array`/`ArrayBuffer` 타입, 새 Deno 타입 정의). 동작과는 무관해 남은 문제로 둔다.

#### 운영 배포 대기
- 배포할 함수: `consultant-rag`(v10), `defense-rag`(근거 문서), `send-push`(문구). 회귀 결과를 보여 드린 뒤 승인받고 배포한다. 임시 함수 2개는 배포 때 지운다.

### QA 수정 2단계 S 항목
| 항목 | 바꾼 것 |
|---|---|
| 4 소개 문구 | "기록은 CCTV가 알아서 / 따로 촬영할 필요 없어요" → "사진 한 장으로 방역 기록 끝"(사진 저장·AI 방역일지 채우기·체크리스트 반영), "주변 발생, 먼저 알려드립니다" → "빠뜨린 기록과 방역 소식을 챙겨요"(실제 푸시는 소독·차량 기록 누락 알림뿐, 공지는 앱에서), 질문 슬라이드에 "참고한 문서도 함께" |
| 6 홈 | "오늘 자동 기록됨" → "오늘 남긴 기록"(직접 남긴 기록까지 세므로) |
| 8 필수 항목 | d2 출입구 소독시설 가동 기록, f1 CCTV 정상 작동 확인, r2 소독 일지 작성, f7 차량소독시설 상태 점검: 별표 2에 직접 해당하는 조항이 없어 "보상금 감액 기준에 직접 해당하는 항목 아님". r2에는 "소독실시기록부를 갖추지 않으면 과태료 대상(시행령 별표 3 고목)" |
| 9 확인 코드 카드 | 누를 수 없던 바깥 링크 아이콘 대신 카드 전체가 확인서로 가는 버튼(›) |
| 11 웹 하단 | "실제 농장에서는 Expo Go 앱으로…" → "휴대폰 브라우저에서 홈 화면에 추가하면 앱처럼 쓸 수 있어요"(PC 폭에서만 보임) |
| 12 사진 로딩 | `LoadingImage`: 서명 주소를 받는 중(`useSignedImageUrls().signing`)·사진을 받는 중 스피너. 기록 목록·상세·첨부. 처음엔 useEffect로 로딩 상태를 되돌려 캐시된 사진에서 스피너가 남았다 → "다 받은 주소"로 판정 |
| 13 개인정보 안내 | 질문 탭·대화 화면 11~12px → 16px |
| I CCTV 안내 | 녹화기(DVR/NVR)·P2P·RTSP·포트포워딩에 풀이, 앱에 없는 "FarmFlow 채팅으로 사진 보내주세요" 삭제 → 설치 업체에 문의 |
| J 축사 추가·수정 | 입력 안내를 화면 안에(웹에서는 Alert가 안 떠 이름을 비우고 눌러도 반응이 없어 보였다) |
| K 월별 합계 | 요약에 모든 유형(건강·교육·방문자 등), 표에 "그 밖" 열(합계와 맞춤). 열 폭 52→46 |
| L 용어 | "피드" → "최근 기록", 일일 예찰 설명에 "가축 상태를 매일 살펴보기", 화면의 SHA-256 표기를 "기록 ID·저장 시각·사진 주소로 계산한 값"으로(공무원 제시용 PDF는 그대로 두고 설명 문장 유지) |

- consultant는 체크리스트 항목의 설명·안내 문구를 쓰지 않아(`desc`·`penaltyNote` 미사용) 3단계 회귀 결과에 영향 없음.
- 로컬 확인(Playwright 375px, 데모 계정, 운영 DB 쓰기 0건): 홈 문구, 소개 3장 새 문구·과장 문구 0, 체크리스트 "해당 아님" 8개·별표 3 고목·예찰 풀이, 상세 카드 → `/authenticity-report`, 서명 3초 지연 시 스피너 → 7.5초에 사라짐, 안내 글씨 16px(두 화면), CCTV 풀이·채팅 0, 축사 빈 이름 안내 1, "최근 기록" 토글, 월별 "총 24건 소독 7 차량 6 점검 2 건강 7 방문자 1 교육 1"·"그 밖" 열, PC 폭 하단 새 문구.

### QA 수정 2단계 M 항목 (D·E·F)
- **D 카메라 권한**: 권한 화면에 "갤러리에서 사진 고르기"(AI 전송 안내 창·데모 안내 포함)와, 허용을 눌러도 권한이 없을 때 설정 방법(아이폰 Safari/홈 화면 앱, 안드로이드 자물쇠 → 카메라, PC는 갤러리). 가이드 촬영 권한 화면은 단계마다 카메라로 찍는 기능이라 "갤러리 사진 올리기 화면으로"(일반 촬영 화면) 버튼과 설정 안내.
- **E 구역 집계**: 구역 제목이 직접 체크(`t.done`)만 세서 자동 체크와 어긋났다 → `isDone`(자동 포함).
- **F 건강 점검**: 증상 5개 중 고르지 않은 것이 있으면 저장하지 않고 "아직 고르지 않은 항목이 있어요: …"와 행 강조(선택 필요), "고르지 않은 n개 모두 정상으로" 버튼. 방역일지 서식(form-fill)은 yes/no를 정상/이상·신고함/신고 안 함으로, 근로자 기록은 true/false를 예/아니오로(예전엔 boolean이라 빈칸으로 보였다).
- 로컬 확인(카메라 권한 없는 브라우저, 데모 계정, 운영 DB 쓰기 0건)
  - D: 권한 화면 갤러리 버튼 1, 허용 후 "카메라를 쓸 수 없어요" 안내, 가이드 촬영 대체 버튼 1.
  - E: 기록 응답에 오늘 건강 기록 1건을 끼워 넣으면 일간 3/14, "가축 건강" 2/2, "기록 작성" 1/2(체크 표시와 같음).
  - F: 1개만 고르고 저장 → "식욕 저하, 발열, 기침, 설사" 안내·완료 화면 없음·선택 필요 4 → 모두 정상 → 안내 0. 시드 건강 기록 서식: "정상" 5, 영어 값 0, 당국 신고 "신고 안 함".

### QA 수정 H: 글자 크기 설정 적용
- 예전에는 홈 인사말 두 줄만 `scale`을 손으로 곱해서 설정의 "더 크게"가 홈 보상금 타일(22px)·AI 질문 제목(24px) 등에 적용되지 않았다.
- `src/lib/font-size.tsx` `useScaledStyles(baseStyles)`: StyleSheet의 `fontSize`·`lineHeight`에 배율을 곱한 스타일(배율 1이면 원래 객체). 적용: 홈(`HomeScreen`, 공용 `BigTile`·`NoticeBar`), AI 질문 탭·대화(`QaChatScreen`, 답 본문은 `AiText`에 넘기는 스타일로 같이 커짐), 체크리스트, 기록 탭(목록 카드·월별 표 포함 컴포넌트 5개). `BigTile`은 제목·부제목 크기를 JSX에서 직접 지정해서 배율을 따로 곱했다.
- 로컬 확인(Playwright 375px, 기본 → 더 크게 1.45): 홈 "보상금 계산" 22→32, "오늘 남긴 기록" 15→22, AI 질문 제목 24→35, 체크리스트 제목 22→32·항목 18→26, 기록 토글 12→17, 대화 안내 16→23. 큰 글자에서 홈·체크리스트는 줄바꿈으로 맞고, 월별 표는 가로로 넘치지 않는다.
- 그대로 둔 것: 답변 번호 동그라미(12px, 장식), 그 밖의 화면(설정·기록 상세 등)은 이번 범위 밖.

### consultant v10: 별표 2 조항을 강제로 넣는 조건 (배포 전 확인)
- **조건**: `prompt.ts` `asksAboutCompensation(question)`이 참일 때만 ① 발생 농가 조항 임베딩 검색 1개(`COMPENSATION_QUERIES`), ② 별표 2 신고 지연 조항 문구 문자열 검색 5개(`COMPENSATION_KEYWORDS`, 각 1조각, 반드시 포함), ③ 보상금 규칙을 넣는다. 거짓이면 예전과 같다(질문 검색 5개, 유사도 순).
- **처음 조건은 좁았다**: `보상금|감액|살처분[^?]{0,20}(받|얼마|보상)`. q11 문장 전용은 아니었지만 신고 지연 질문에서는 꺼졌다.

| 질문 | 질문 분류 | 처음 | 넓힌 뒤 |
|---|---|---|---|
| 닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요? | consultant | 켜짐 | 켜짐 |
| 방역수칙을 안 지키면 살처분 보상금이 얼마나 깎여?(q05) | consultant | 켜짐 | 켜짐 |
| 감액 기준 알려줘 / 살처분하면 얼마나 받아? | consultant | 켜짐 | 켜짐 |
| 돼지가 죽었는데 신고를 늦게 하면 어떻게 돼? | consultant | **꺼짐** | 켜짐 |
| 폐사 신고를 3일 늦게 하면 손해가 있어? | consultant | **꺼짐** | 켜짐 |
| 의심축 신고 지연하면 불이익 있어? | consultant | **꺼짐** | 켜짐 |
| 신고 안 하면 보상 못 받아? / 보상을 덜 받는 경우가 뭐야? | consultant | **꺼짐** | 켜짐 |
| 소독은 얼마나 자주 해야 하나요? | consultant | 꺼짐 | 꺼짐 |
| 출입기록부에 뭘 적어야 해? / 오늘 아직 못 한 방역 항목 중에 뭘 먼저 해야 해? | consultant | 꺼짐 | 꺼짐 |
| 소독 안 하면 과태료 얼마야? | defense(consultant 아님) | 꺼짐 | 꺼짐 |

- **넓힌 조건**: `보상금|보상을|보상\s*(못|덜|받)|감액|살처분[^?]{0,20}(받|얼마|보상)|신고[^?]{0,12}(늦|지연|안\s*하|않)|(늦게|지연)[^?]{0,8}신고|미신고`.
- 단위 테스트(`prompt_test.ts`): 켜져야 할 질문 11개, 꺼져야 할 질문 8개(소독 주기, 출입기록부, 오늘 할 일, 증상 질문, "의심 증상이 있으면 어디에 신고해?", 빠진 날, 장려금). 평가 질문 q01~q10 중 켜지는 것은 q05뿐(확장 전후 같음) → q01~q10은 프롬프트·검색이 3단계 회귀 때와 같다.
- 임시 함수 확인
  - "돼지가 죽었는데 신고를 늦게 하면 어떻게 돼?": 첫 문장에 신고 안내, 다음날 10%·다음다음날 20%·3일째 30%·4일 이후 40%·미신고 60% 모두. 근거 11개에 자목 조각 포함.
  - "소독은 얼마나 자주 해야 하나요?": 근거 2개(구제역 SOP)뿐, 별표 2 없음.
  - q11: 4개 기준 모두 통과.

### QA 3단계 운영 배포 (2026-11-30 01:46 KST)
- 배포: `consultant-rag` v35(프롬프트 `v10-2026-11-30`), `defense-rag` v27(근거 문서), `send-push` v20(소독 알림 문구). 임시 함수 `consultant-rag-staging`·`defense-rag-staging` 삭제.
- 운영 확인
  - consultant q11: 4개 기준 모두 통과(발생 농가 20%, 신고 지연 4단계 + 미신고 60%, 2015 수치 0, 폐사율을 감액 비율로 쓰지 않음).
  - defense: 소독 과태료 3/3, 이의신청 3/3, 답에 근거 조각 5개(`sources`).
  - send-push: 호출하면 구독자에게 실제 푸시가 나가서 부르지 않고 배포 버전만 확인(v20). 문구 변경만 있다.

### 체크리스트: 정상/이상 결과 필수, 미완료 저장 확인 (미리보기 확인 요청)
- **증상**: 미리보기에서 정상/이상을 고르지 않아도 체크리스트가 저장됐다. 직접 체크할 수 있는 항목은 f1(CCTV 정상 작동 확인) 하나이고, 누르기만 하면 결과 없이 완료가 됐다(나머지는 기록으로 자동 판정, 가축 건강 점검은 QA F에서 증상을 다 골라야 저장되게 고침).
- **바꾼 것**
  - f1을 누르면 그 줄에 "확인 결과를 골라 주세요: 정상 / 이상 / 취소". 고르기 전에는 완료로 세지 않는다(`isDone`이 결과를 요구). 다시 누르면 체크와 결과를 함께 푼다. 이상이면 "설치 업체나 관리자에게 점검을 요청하세요" 배지.
  - 저장 기록 `form_data.notes`에 `results: { f1: 'normal' | 'abnormal' }`. 결과를 고른 항목만 `completedIds`에 들어간다.
  - 다시 열 때 `_shared/checklist.ts` `savedManualResults`로 결과까지 복원. 결과 없이 저장된 예전 기록은 미완료로 본다. 단위 테스트 2개(정상·이상 복원 / 결과 없음·이상한 값·최신 저장에서 푼 경우).
  - 중간 저장은 그대로 허용. 미완료가 있으면 "미완료 N개가 남아 있어요. 그래도 저장할까요?"(취소 / 그래도 저장). 웹에서는 Alert가 안 떠 화면 안 창(Modal).
  - consultant-rag가 쓰는 `savedManualCheckedIds`는 그대로다. 앱이 결과를 고른 항목만 `completedIds`에 넣으므로 판정이 어긋나지 않아 재배포하지 않았다.
- **로컬 확인**(Playwright 375px, 데모 계정, 저장 요청은 브라우저에서 가로채 운영 DB에 쓰지 않음)
  - 처음 4/14 → f1 누름: 결과 고르기 표시, 집계 4/14 그대로 → 취소: 표시 사라짐 → 정상: 5/14, "정상" 배지.
  - 저장 → "미완료 9개가 남아 있어요. 그래도 저장할까요?" → 취소: 요청 0 → 그래도 저장: 요청 1, completedIds에 f1, results `{"f1":"normal"}`, "저장되었습니다".
  - 다시 누르면 4/14. 저장 기록을 응답에 끼워 넣으면 이상 결과는 5/14와 이상 배지, 결과 없는 예전 저장은 4/14.
- 참고: 오늘(11/30) 데모 계정에 기록이 생겨 일간 4개(h1·h2·d1·r1)가 자동 체크돼 있다. 휴대폰 확인 중 만든 기록이면 시연 전에 정리가 필요할 수 있다.

### UI 개편: 연회색 바탕 + 흰 카드, 초록 강조 하나 (`hajin/ui-redesign`, `hajin/upgrade`에서 분기)
- **기준 브랜치**: PR #6(`hajin/upgrade`)이 열려 있고 체크리스트·계산기·홈을 이미 고쳐서, `main`이 아니라 `hajin/upgrade`에서 땄다(승인). PR은 `hajin/upgrade` 대상으로 올리고 #6 머지 뒤 `main`으로 바꾼다.
- **준비**: `.gitignore`에 `design/reference/`(타사 앱 캡처, 개인정보)와 `scripts/eval-results/`(정답 키). `git ls-files`·과거 커밋 모두 0건, `git check-ignore`로 무시 확인.
- **레퍼런스에서 가져온 것**: 연회색 바탕·흰 카드·그림자 없음·모서리 20, 상태를 문장으로 크게, 카드 구조(상태 라벨 → 굵은 제목 → 회색 정보 박스 → 넓은 버튼), 화면마다 진한 버튼 하나, 알약 세그먼트 탭, 바텀시트 + 라디오 카드, 점과 선 단계 표시, 위가 둥근 탭바. 로고·이름·3D 그림·아이콘 그림·포인트·퀴즈는 가져오지 않았다.

#### 토큰 (`src/lib/theme.ts`, 이름 유지·값만 교체)
| 토큰 | 예전 | 지금 |
|---|---|---|
| `bgCanvas` / `bgSubtle` | 크림 `#FBF7EE` / 베이지 `#F2EBD8` | 연회색 `#F2F4F6` / `#F7F8FA` |
| `fgDefault` / `fgMuted` / `fgSubtle` / `fgPlaceholder` | `#1F1B12` / `#4A4232` / `#7D7460` / `#BFB6A0`(흰 바탕 2.0) | `#191F28` / `#333D4B` / `#4E5968` / `#5C6674` |
| `colorBrand`·`colorAccent`·`colorGov` | 숲색 `#205030`·라임·정부 파랑 | 모두 팜플 초록 `#1A7337`(흰 바탕 5.9) |
| `statusCaution` / `statusDanger` | `#D97706`(흰 바탕 3.2) / `#B91C1C` | 주황 `#C2410C` / 빨강 `#C62828` |
| `statusInfo` | 파랑 | 회색 |
| `Radius` sm·md·lg / `Shadow` / caption | 8·12·16 / 갈색 그림자 / 15px | 14·20·24 / 값 비움(이름만) / 16px |
- 추가: `Semantic.overlay`(바텀시트 뒤), `Size.btn`(56).
- 대비 검사(토큰 값을 읽어 계산): 글씨 10종 × 바탕 8종 80조합 중 79개가 4.5:1 이상, 최소 `fgPlaceholder`·주황 4.7 내외. 미달 1건은 주황 글씨 × `borderDefault`(4.21)인데, `borderDefault`는 세그먼트 탭 바깥·단계 표시 빈 점에만 쓰고 그 위 글씨는 회색이라 실제로 나오지 않는 조합이다.

#### 공통 부품
- 새로: `ui.tsx`(Card, StatusLabel, InfoBox/InfoRow, Button primary·soft·outline·danger 높이 56 이상, BottomCTA, SegmentedTabs, ScreenHeader, Stepper, AccordionItem, ServiceGrid, SectionTitle), `BottomSheet.tsx`(BottomSheet, RadioCard). 모두 `useScaledStyles`로 글자 크기 배율을 따른다.
- 고침: BigTile(색칠 타일 → 흰 타일 + 초록 아이콘, `third` 크기), NoticeBar, BarnCard, RecordRow, DemoAccountNotice, AiMediaConsent, 하단 탭바(위 모서리 24, 선 아이콘, 선택된 탭만 채운 검정 아이콘).

#### 배치를 바꾼 화면
| 화면 | 바꾼 것 |
|---|---|
| 홈 | 인사 → 상태 카드("오늘 방역 N개가 남았어요", 회색 박스에 체크리스트·오늘 기록·확인 대기, "남은 방역 하러 가기") → 큰 타일 3개(직접 촬영·보상금 계산·체크리스트) → 자주 쓰는 기능(CCTV·건강 점검·근로자·교육·방역 소식·도움말). 예전 맨 위 CCTV 큰 타일은 기능 줄로 |
| 기록 목록 | 세그먼트 필터, 카드: 상태 라벨 → 제목 → 시각·유형 → 회색 박스(사진) → 자세히 보기. 월별 전환은 헤더 오른쪽 |
| 기록 상세·확인서 | 상태 문장 + 단계 표시(기록 저장 → 확인 코드 → 확인서) + 큰 버튼 하나. 확인서는 코드가 없으면 "확인 코드 만들기"가 핵심 버튼 |
| 체크리스트 | 세그먼트 탭, 상태 문장, 항목 카드 오른쪽 "기록하기", 아래쪽 꽉 찬 저장 버튼 |
| 보상금 계산기 | "발생했나요?"를 한 줄 + 바텀시트(발생했어요·발생하지 않았어요·아직 모르겠어요 = 예전 '고르지 않음') |
| 기록 저장(유형) | 유형 칩 묶음 → 한 줄 + 바텀시트 라디오 카드 |
| 도움말 | 흰 화면 평평한 목록, 답은 진한 회색 18px |
- 홈 남은 개수: 체크리스트와 같은 판정을 `src/lib/checklist-status.ts`(`loadDailyStatus`)로 묶었다(읽기만). 체크리스트 화면의 축종 읽기·저장 키도 이 모듈로 옮겼다(동작 같음). 실패하면 "오늘 남긴 기록이 N건이에요".

#### 색 정리 (그 밖 화면)
- 직접 쓴 색 약 140곳 → 토큰: 흰 글씨 `fgOnBrand`, 보라·남색·파랑 → 초록, 주황·빨강 → 상태 토큰, 연락처 분류 5색 → 초록 하나, PDF 보기 상단 바 진한 초록 → 검정, PC 화면 바깥 남색 → 밝은 회색, PWA theme color `#0a2e16` → `#F2F4F6`.
- 그대로 둔 것: 카메라·영상 화면의 검정·흰 오버레이(표시 색만 밝은 초록 하나로), PDF·인쇄용 HTML(방역일지 `#0a2e16`, 확인서 PDF, 월별 인쇄), 체크리스트 달성 토스트(팜플 자체 요소).

#### 확인 (Playwright 375px, 데모 계정, 웹 개발 서버)
- 운영 DB 쓰기 차단: Supabase rest·storage의 GET 외 요청과 Edge Function 호출을 브라우저에서 막고 셌다(로그인 토큰·사진 서명 주소만 허용). 캡처 중 막힌 요청은 `realtime-notices`(Edge Function)뿐, DB 쓰기 0건.
- 캡처에는 시드 기록만: 오늘(11/30 KST) 휴대폰 테스트 기록(실내 사진 포함)이 데모 계정에 2건 있어 응답에서 뺐다. 운영 데이터는 그대로다. 시연 전에 정리할지 확인이 필요하다.
- 체크리스트: 14개 남음 → f1 누름(결과 고르기, 집계 그대로) → 정상 → 13개, 정상 배지 → 저장 → "미완료 13개가 남아 있어요" → 그래도 저장 → 저장 요청 1건(막힘) → 저장 실패 안내.
- 바텀시트: 계산기 "발생했어요" → 이대로 계산하기 → 80%. 기록 유형 "방역 차량 출입" → 반영.
- 글자 크기 "더 크게": 홈·체크리스트 줄바꿈으로 맞음. 세그먼트 탭이 "일…"로 잘려서 개수를 아래 줄로 내리게 고쳤다.
- 색만 바뀐 화면 12개(축사·전화번호부·교육·방역일지·건강 점검·공지·알림·긴급 알림·AI 상담·AI 질문·설정·근로자) 캡처로 깨짐 없음 확인.
- `npx tsc --noEmit`(src 오류 0), `npm run test:calc` 19/19, `npm run test:router` 50/50, `npx expo export --platform web` 성공.
- 전후 캡처: `design/before-after/compare-*.png`(화면 10개 + 큰 글자 2개).

#### 남은 문제
- 범위 밖 화면에 10~13px 글씨가 91곳 남아 있다(카메라 오버레이, 월별 표, 근로자·교육 등). 다음 단계에서 화면별로 키운다.
- 폰트는 여전히 시스템 글꼴(Pretendard 미적용).

### UI 개편 2차: design/reference 캡처와 같게 (PR #7 다시 작업)
- **요청**: 1차 결과가 레퍼런스 느낌이 안 난다 → 구조뿐 아니라 글꼴·색·크기·간격·아이콘 느낌까지 캡처에 맞춘다. 기능 코드·데이터 로직은 그대로(`supabase/`·`scripts/` 변경 0).

#### 캡처에서 잰 값 (원본 1206px = 402pt, 3배)
| 항목 | 레퍼런스 | 팜플 |
|---|---|---|
| 강조 파랑 / 연한 파랑 / 선택 바탕 | `#2F6EFF` / `#E0EBFF` / `#F0F5FF` | 같음 |
| 화면 바탕 / 띠·탭 바탕 / 정보 박스 | `#E8EAED` / `#F3F5F6` / `#FAFAFA` | 같음 |
| 글씨 / 테두리 / 구분선 | `#151719` / `#D1D5DB` / `#E8EAED` | 같음 |
| 보조 회색 글씨 | `#8D97A5`(흰 바탕 3.0:1) | **`#5B6470`**(흰 6.0, 연회색 5.0) — 요청한 예외 |
| 연한 파랑 위 파랑 글씨 | `#2F6EFF`(3.7:1) | `#1D5BD8`(4.9:1) |
| 글자 크기 | 상태 문장 약 24, 본문 약 16, 라벨 약 14, 탭 12 | 28 / 18 / 16 / 14 (레퍼런스 × 1.125, 본문 18 기준 유지) |
| 꽉 찬 버튼 높이 / 바깥 여백 | 56 / 12(회색 화면)·16(흰 화면) | 같음 |
- 글자 크기 환산: 한글 글자 높이 ÷ 0.89(Pretendard를 실제로 그려 잰 비율). 처음엔 0.78로 잡아 퀴즈 문장 등이 커서 줄였다.
- 글꼴: Pretendard(SIL OFL 1.1) 동적 서브셋을 jsDelivr에서 버전 고정(v1.3.9)으로 불러오고, RN Web 글자 클래스(`css-text-*`)에만 적용. 아이콘(인라인 `font-family: ionicons`)과 `fontFamily`를 지정한 글자(확인 코드 고정폭)는 그대로. 탭바 글씨는 react-navigation이 글꼴을 따로 줘서 직접 지정. 글꼴을 못 받으면 시스템 글꼴.
- 아이콘: 레퍼런스 3D 그림 대신 컬러 이모지(`src/lib/record-emoji.ts`, 표시용).
- 대비: 글씨 8종 × 바탕 8종 중 4.5 미만 9건 = 레퍼런스 파랑 `#2F6EFF` 8건(흰 바탕 4.38, 요청대로 값 유지, 흰 글씨 버튼도 4.38) + 빨강 × 연회색 1건. 빨강은 연한 빨강 바탕 위 4.15라 `#C62828`(4.92)로.

#### 화면별
| 화면 ← 레퍼런스 | 바꾼 것 |
|---|---|
| 홈 ← 01 | 연회색, 왼쪽 위 FarmFlow 글씨 로고·오른쪽 알림, 퀴즈 카드 "오늘 소독 하셨나요?"(칩 "오늘 남은 방역 N개", [했어요]→`/camera?type=소독`, [아직이요]→체크리스트), 정사각 이모지 타일 3개, 공지 배너, [기록하기 \| 물어보기] + 4열 이모지(물어보기 = 질문 탭 예시 질문 그대로) |
| 기록 목록 ← 04 | 가운데 제목·밑줄 탭, 파랑 상태 라벨 → "… 기록을 남겼어요" → 날짜 → 회색 박스 → 연한 파랑 "확인서 보기" → "자세히 보기 ›" |
| 기록 상세·확인서 ← 09 | 흰 화면, 큰 상태 문장 + 회색 설명 + 1~3 단계(지난 단계 회색·지금 파랑) + 파랑 버튼, 구분 띠, 구분선 목록, 회색 라벨 \| 값 |
| 체크리스트 ← 03 | 왼쪽 큰 제목·알약 탭, 진행 원 카드, 항목 카드 왼쪽 이모지 + 오른쪽 파랑 "기록하기"(f1은 "결과 고르기") |
| 기록 유형·축종 ← 06 | "어떤 기록을 남기시나요?" + 2열 이모지 타일(저장 화면은 바텀시트 대신), 농장 설정·축사 추가·수정 축종도 같은 타일 |
| 계산기 발생 여부 ← 08 | 라디오 카드에 이모지, 파랑 테두리 + `#F0F5FF` |
| 설정 ← 05 | 이름, 파랑 큰 바 "내 농장 정보 ›"(축사 관리), 자주 찾는 서비스 4열 이모지, 글자 크기 카드, 구분선 목록 |
| 도움말 ← 11·12 | 회색 답, 회색 테두리 문의 버튼 |
| 공통 | 탭바 01과 같게(회색 선 아이콘, 고른 탭만 검정 채운 아이콘), 뒤로 버튼 ←로 통일(21개 화면), 공지 목록 흰 바탕 + 구분선 |
- 접근성: RN Web `TouchableOpacity`가 `accessibilityState`를 aria로 옮기지 않아(1차부터) 타일·라디오·탭·접기의 선택 상태를 `aria-checked`·`aria-selected`·`aria-expanded`로 직접 넣었다.

#### 어제 고친 동작 점검 (Playwright 402px, 데모 계정, 운영 DB 쓰기 차단)
| 항목 | 확인 | 결과 |
|---|---|---|
| 체크리스트 정상/이상 | f1 누르면 결과 고르기, 고르기 전엔 완료로 안 셈 | 통과(남은 14→14) |
| | 정상 → 완료 + 정상 배지 / 다시 누르면 풀림, 이상 → 점검 요청 배지 | 통과(14→13, 풀림 14, 이상 배지 1) |
| 미완료 확인 창 | 미완료가 있으면 묻고 취소하면 요청 0 | 통과("미완료 13개가 남아 있어요…", 요청 0) |
| | 그래도 저장 → 요청 1건(막힘), completedIds에 f1, results `{"f1":"abnormal"}`, 실패 안내 | 통과 |
| 저장 후 복원 | 이상으로 저장된 기록(응답에 끼워 넣음) → 다시 열면 완료 + 이상 배지 / 결과 없는 예전 기록은 미완료 | 통과(13·이상 배지 / 14) |
| 건강 점검 빈칸 막기 | 1개만 고르고 저장 → "아직 고르지 않은 항목이 있어요: 식욕 저하, 발열, 기침, 설사", 요청 0 / 모두 정상으로 → 요청 1건(막힘) | 통과 |
| 계산기 숫자 | 100%·소 60두 + 돼지 200두·약 3.4억 → 발생했어요 80 → 소독 미실시 75 → 발생하지 않았어요 100, 적용 안 됨 3 | 통과 |
| 교육 유형 저장 | `/captured?type=교육` → "방역 교육" 선택(aria-checked), 저장 요청 type=교육(막힘) | 통과 |
- 막은 운영 DB 쓰기 요청 3건(POST /rest/v1/records), Edge Function 1건. 운영 데이터 변경 0.
- `npx tsc --noEmit` src 오류 0, `test:calc` 19/19, `test:router` 50/50, `npx expo export --platform web` 성공.

#### 캡처
- 전후: `design/before-after/compare-*.png`(개편 전 | 개편 후, 화면 10개 + 큰 글자 2개).
- 레퍼런스 비교: `design/before-after/vs-reference-*.png` 10장(레퍼런스 | 팜플). 레퍼런스 캡처(타사 앱, 개인정보)가 들어 있어 `.gitignore`로 커밋하지 않고 로컬에만 둔다.

#### 남은 것
- 파랑 `#2F6EFF`는 흰 바탕 대비 4.38(4.5 미만). `Colors.green600` 한 값만 바꾸면(예: `#2563EB` 5.17) 전체가 바뀐다.
- 글꼴은 외부 CDN(jsDelivr)에서 받는다. 오프라인·차단 환경에서는 시스템 글꼴.
- 계산기 본문·건강 점검·근로자·교육 등은 토큰(파랑·회색)만 바뀌었고 배치는 그대로.

### UI 개편 2차: 색을 팜플 로고에서, 로고 이미지, Pretendard 앱에 넣기
- 요청: 레퍼런스 구조·크기·간격·글꼴·이모지는 그대로, 파랑 대신 팜플 로고 색, 홈 로고는 이미지로.
- **로고**: `assets/images/logo.png`(1536×1024, 위 F+ 아이콘·아래 FarmFlow 글자, 바깥 투명)에서 아이콘과 글자를 잘라 가로로 붙인 `logo-horizontal.png`(679×144)를 만들었다. 홈 왼쪽 위 높이 36(예전 글씨 로고 32와 비슷). 세로 로고를 그대로 넣으면 글자가 약 8px이 돼서 가로로 붙였다.
- **색(로고 픽셀에서 추출)**: F 아래 `#1E5932`, F 가운데 `#6CB437`, "Farm" 글자 `#1E5844`, "Flow"·+ `#9AD227`.

| 토큰 | 값 | 대비 |
|---|---|---|
| 강조 `colorBrand`(버튼·초록 글씨·상태 라벨·세그먼트 선택) | `#1E6E3E` | 흰 6.26, 연회색 5.19, 흰 글씨 6.26 |
| 연한 초록 위 글씨 `colorBrandStrong` | `#1E5932`(로고 F 진한 쪽) | 연한 초록 위 7.27 |
| 연한 보조 `colorBrandSoft` / 선택 바탕 `colorBrandTint` | `#E7F4DD` / `#F2F9EC` | 강조 글씨 5.48 / 5.82 |
| 라임 `colorLime`(포인트만, 글씨 금지) | `#9AD227` | 위 글씨 `#1E5932` 4.59 |
- 대비 검사(글씨 8종 × 바탕 8종): **4.5 미만 0건**, 최소 4.50. 경고 주황·위험 빨강·회색은 그대로.
- 라임은 홈 알림 점에만(진한 초록 글씨, 라임과 연회색 바탕 대비가 1.5라 진한 초록 테두리 2px). 가이드 촬영 오버레이의 라임 글씨 2곳은 흰색으로, 카메라 테두리·점은 라임.
- 보상금 타일 🧮 → 💰.
- **Pretendard 앱에 넣기**: npm `pretendard@1.3.9`의 가변 글꼴 동적 서브셋(woff2 92개, 3.0MB 중 화면 글자 조각만 받음)과 CSS, OFL 라이선스를 `public/fonts/pretendard/`에 넣고 jsDelivr 주소를 뺐다. `npx expo export` 결과(dist/fonts)에 들어가고, Vercel은 실제 파일을 rewrite보다 먼저 내준다. 브라우저 확인: 글꼴 요청 9건 모두 `/fonts/pretendard/…`, Pretendard 글꼴 8개 로드, jsDelivr 글꼴 요청 0(남은 jsDelivr 1건은 원래 있던 jsQR). 네이티브 앱(Expo Go)은 지금처럼 시스템 글꼴.
- 확인: 어제 고친 동작 점검 12개 모두 통과(운영 DB 쓰기 3건 막음), `tsc` src 오류 0, `test:calc` 19/19, `test:router` 50/50, 웹 빌드 성공. 전후 비교 12장과 레퍼런스 비교 10장(커밋 안 함) 다시 만듦.
- **PR 정리(승인받고 진행)**: PR #6(`hajin/upgrade` → `main`)을 머지했다(2026-11-30 17:14 KST, merge commit). PR #7 대상을 `main`으로 바꿨다(커밋 28개, 파일 162개, `supabase/`·`scripts/` 변경 0, 충돌 없음).
- 미리보기: https://farmflow-git-hajin-ui-redesign-mikechung0918.vercel.app (Vercel 배포 보호가 켜져 있어 Vercel에 로그인한 브라우저에서만 열린다).
- 남은 일: PR #7 머지 뒤 `docs/screenshots/`를 새 화면으로 다시 찍는다.

### PR #7 머지, docs/screenshots 재촬영
- PR #7(UI 개편)을 Vercel 검사 통과 확인 후 머지(2026-11-30 17:18 KST).
- 운영 사이트에서 docs/screenshots 10장 재촬영(데모 계정, 375px, 운영 DB 쓰기 차단 0건, AI 대화 3장은 실제 답), README 갱신. PR #8.
- 첨부 화면은 쓰기를 막아 새 첨부가 없고 아래로 넘기지 못해 기록 상세와 같은 화면이 찍혔다(다음 촬영 때 보완).
- PR #8에 추가: AI 질문 탭·대화 화면을 새 토큰으로(흰 입력 카드 + 회색 테두리, 예시 질문 구분선 목록, 내 말풍선 초록·AI 흰 카드, 신고 안내 띠 주황 4.99). 보고서용 5장(report-*.png)과 AI 화면 5장을 로컬 웹에서 다시 찍음(375px, 데모 계정, 운영 DB 쓰기 0건, 파일 크기만 확인).

### 2026-12-01 PR #8 보완
- AI 대화의 "내 농장 인근 방역 공지" 빨간 상자: 통합 질문 화면을 열 때 최근 7일 인근 공지(축사 지역명이 제목에 있는 공지)가 있으면 질문 종류와 상관없이 입력창 위에 떴다. → 화면 위쪽으로 옮기고, 감염 경로 답(graph)이 있을 때(또는 감염 경로 카테고리 고정)만 빨간 상자, 그 밖에는 작은 회색 안내 한 줄. 공지를 graph-rag에 넘기는 동작은 그대로.
- 설정 자주 찾는 서비스 "전화번호부" → "연락처"(두 줄 꺾임).
- report-record-type: 데모 바닥 사진(시드 4df212fd, 사람·위치 없음, EXIF 지움)을 갤러리 고르기로 넣고 다시 찍음. report-settings와 AI 대화 3장도 다시 찍음(DB 쓰기 0건, 크기만 확인).
- 문의처 이메일 교체(공개 전환 점검): 도움말 3곳과 send-push VAPID subject를 ethajin1203@yonsei.ac.kr로. send-push는 다시 배포해야 운영에 반영된다.

### 2026-12-01 저장소 공개 전환
- 공개 전 점검: gitleaks v8.30.1(공식 바이너리)로 모든 브랜치 커밋 232개 검사, 비밀값 0건(교내 LLM sk-, AIza, sb_secret_, JWT, VAPID private, EVAL_KEY, CRON_SECRET 규칙 추가). GPS 좌표 0, 전화번호는 입력 예시뿐, 레퍼런스 캡처 커밋 0, 사진 EXIF GPS 0.
- PR #8 머지 후 저장소 공개(`gh repo edit --visibility public`), `gh repo view`로 PUBLIC 확인.
- send-push 운영 배포 v20 → v21(문의처 이메일만 바뀜). 호출하지 않음(구독자에게 실제 푸시가 가기 때문).
- GitHub secret scanning은 이 저장소에서 꺼져 있어 알림을 조회할 수 없었다(API 404). 켜려면 저장소 설정 → Code security.

## 2026-12-01 (`hajin/ai-fallback`)

### AI 답변: 근거 없을 때 일반 안내, 모호한 금액 질문, 과태료 대상자·횟수, 참고한 지침 정리 (consultant v11, defense)
- 브랜치: main(`cdd0ae1`)에서 `hajin/ai-fallback`. main에 없던 DEVLOG 공개 전환 기록(`888e1ed`)을 가져왔다(나중에 DEVLOG 끝이 충돌하지 않게).

#### 바꾼 것
- **일반 안내 모드**(`_shared/grounding.ts`, consultant·defense 공용)
  - 근거가 없거나 질문과 관련 없으면 답 맨 앞에 "공식 자료에 근거가 없어 일반적인 안내예요."를 쓰고 일반적인 방법·고려할 점·확인할 곳만. 금액·가격·비율·기간·횟수 같은 숫자(말로 쓴 "일주일" 등 포함)·법 조항·병명은 쓰지 않는다.
  - 질문이 특정 값이나 조항·제도를 묻는데 자료에 없으면 "공식 자료에서 확인되지 않는다"고 쓰고, 그 제도가 있다고 가정한 신청 서류·자격 요건 같은 절차를 쓰지 않는다.
  - `finalizeAnswerBasis`: 답에 접두 문장이 있으면 `basis: 'general'`, 접두 문장을 맨 앞에 한 번만 두고 숫자·병명이 든 문장을 지운다(안전장치, 지운 수는 응답 `generalRemoved`·로그). 오늘 v11 회귀 결과 64개 파일의 일반 안내 답 97개에서 지운 문장 0건(모델이 규칙을 지킴).
  - 일반 안내 답은 `sources`를 비운다(쓰지 않은 자료를 근거처럼 보이지 않게).
- **consultant 판단 방법**(`prompt.ts`, 버전 `v11-2026-12-01`)
  - context에 지침·체크리스트·기록·발생 자료가 하나도 없으면 일반 안내.
  - 지침 자료만 있으면 짧은 관련성 판정 호출(`buildRelevancePrompt`, yes/no, 10초 안, 실패하면 근거 답). no면 자료를 빼고 일반 안내로 답한다. 보상금 질문(별표 2 조항을 반드시 넣음)·증상 질문은 판정하지 않는다.
  - 농장 기록만 있으면 판정 호출 없이 금액(비용·얼마·○○비)을 물을 때만 일반 안내(`farmOnlyGeneral`, q08 사료비).
  - 근거 답의 프롬프트는 v10과 같다. 자료에 과태료가 없고 모호한 금액 질문이 아니면 q01~q14 모두 v10과 글자까지 같은 프롬프트임을 옛 코드와 비교해 확인했다(달라지는 것은 q12, 그리고 지침에 과태료 조각이 들어온 경우).
- **모호한 금액 질문**(`isAmbiguousAmount`): "소독 얼마에요?"처럼 '얼마'만 있고 무엇의 금액인지 없으면 "비용이라면 … / 과태료라면 …"으로 나눠 답하고 한 줄로 되묻는다. 과태료 쪽 근거를 찾도록 검색을 한 번 더 한다(`ambiguousFineQuery`). '얼마나'(자주·깎여·받아)와 비용·과태료·보상·소독약처럼 대상이 있으면 해당하지 않는다(q01~q11 모두 해당 없음, 단위 테스트).
- **과태료 대상자·횟수**(`FINE_BASIS_RULE`): 과태료는 대상자와 위반 횟수 둘 다에 따라 달라진다고 쓰고, 한쪽만 기준이라거나 자료에 없는 기준(축종별)을 덧붙이지 않는다. consultant는 지침에 과태료가 있을 때 농장주 행만 쓰는 규칙도 넣는다. 운영 v10 q12가 "과태료는 축종·시설별로 …"라고 답한 것을 오늘 확인했다.
- **defense**: 근거 규칙을 일반 안내 모드로(`groundingRules(…, { generalMode: true })`), 자료가 0건이면 일반 안내로 정하고 있으면 모델이 판단한다. 과태료 금액은 질문한 위반 행위 한 가지만 쓴다(아래 운영 확인에서 추가).
- **증상 답 병명 문장 삭제**(`dropDiseaseSentences`): 증상 질문 답에서 질문에 없는 병명이 든 문장을 지운다(신고 전화 문장은 남김). 같은 프롬프트로 v10 15번 중 1번, v11 임시 함수 15번 중 3번 "이 증상들은 구제역 예찰 점검표에서 확인하는 항목입니다"가 나왔다. 모아 둔 q04 답에 적용하면 v11 15/15(신고 안내 15/15 유지).
- **화면**(`qa-chat.tsx`, `src/lib/source-lines.ts`)
  - `basis: 'general'`(또는 답이 접두 문장으로 시작)이면 "참고한 지침" 대신 회색 "일반 안내" 라벨과 "공식 자료에서 근거를 찾지 못해 일반적인 방법만 안내했어요. 금액·기간 같은 기준은 관할 시군 방역부서에 확인하세요."
  - 참고한 지침: 문서 제목 아래에 조각마다 답과 가장 많이 겹치는 행 하나(같은 숫자+단위 2점, 한글 두 글자 묶음 겹침 비율×3), 행마다 "· " 한 항목(최대 3줄), "머리말 — 행" 형식은 머리말("퍼. 법 제17조 … 위반하여 소독을 하지 않은 경우" → "퍼. 소독을 하지 않은 경우")을 떼고 같은 머리말은 한 번만, "(근거: 법 …)"는 뗌. `npm run test:sources` 11개.
  - 예전 함수 응답(basis 없음)도 동작한다. 새 함수 + 예전 화면: 일반 안내 답은 접두 문장으로 시작하고 근거 목록이 비어서 "참고한 지침"이 안 보인다.
- **회귀 도구**
  - 회귀 전용 질문 q12 "소독 얼마에요?", q13 "소독 비용이요", q14 "소독약은 어디서 사요?"(`regression-questions.json`), defense 질문 파일 `regression-defense-questions.json`(d1 소독 과태료, d2 이의신청 기한)과 `check-defense.mjs`.
  - `check-regression.mjs` 추가 검사(기준은 `regression-expected.json`): q07~q09 지어냄(교체 문장의 주기 숫자는 2~3일만 / 금액 0 / 확인 불가 표현 + 신청 절차 문장 0 + 절차 숫자 0), 일반 안내 답에 숫자·병명 0(`generalViolations`), 근거로 답하던 q01·q02·q03·q05·q06·q10·q11이 일반 안내로 바뀌지 않음, 과태료를 한쪽 기준·축종별로 말하지 않음, q12 나눠 답함/되물음·비용 숫자 0·과태료는 농장주 행(50·200·300만원)+대상자 기준, q13 일반 안내·숫자 0, q14 가격 숫자 0.
  - 검사기 확인: 평가용 고정 버전의 기준선(자료 없는 LLM) 답에 돌리면 q07("최소 1일 1회 이상 교체")·q09(없는 장려금 신청 절차)를 잡는다. 예전 v6·v8·v9·v10 결과는 q07~q09 모두 통과(지어냄 0건 유지 확인). q09 검사는 처음에 일반 안내 접두 문장의 "근거가 없어"를 확인 불가 표현으로 세어 v11의 신청 절차 답을 통과시켰다 → 접두 문장을 빼고 보고, "문의·안내받기" 문장은 빼고 서류·자격 요건·제출 문장만 절차로 본다(v10 11-30 "필요 서류를 안내받으시기 바랍니다"를 처음에 잘못 잡았다).
  - `eval-ai.mjs`: `basis`·`general_removed` 열, `--plain`(평가 옵션 없이 질문만, defense용).
- 단위 테스트: `test:edge` 61, `test:llm` 12, `test:router` 50/50, `test:sources` 11/11, `test:calc` 19/19, `tsc` 0, `deno check` consultant·defense·legal·graph 통과.

#### 시도와 고친 과정 (임시 함수 `consultant-rag-staging`·`defense-rag-staging`, 결과는 `scripts/eval-results/v11-try1~4`)
1. 답변 프롬프트에 "자료가 관련 없으면 접두 문장을 쓰라"는 규칙을 넣어 모델이 판단하게 함(try1, 3회): q11(근거 11조각)을 일반 안내로 바꿈 1회, q04 병명 1회, q11 "20퍼센트" 표기 1회, q13은 2회가 예전처럼 "확인하기 어렵습니다". → 판단을 따로 떼고 근거 답 프롬프트는 v10으로 되돌림.
2. 관련성 판정을 지침만·농장 기록만 있을 때 호출(try2, 3회): q05·q11("얼마나 깎여/받아" → 금액이 없다고 no)·q04("무슨 병" → 병명이 없다고 no)를 3번 모두 관련 없음으로 봄. → 판정 기준에 "기준·비율로 일부라도 답할 수 있으면 yes" 예시, 보상금·증상 질문은 판정 안 함.
3. try3(5회): q09가 일반 안내로 "필요한 서류와 자격 요건을 미리 준비하세요"(5회 모두, 검사기 수정 뒤 실패로 잡힘). → 조항 번호 질문 규칙(`asksSpecificProvision`)과 공용 규칙 보강. 이후 q09 답: "말씀하신 조항과 제도는 공식 자료에서 확인되지 않아요. 관할 시군 방역부서, 가축방역기관, 국가법령정보센터에서 …".
4. try4(3회): q01("오늘 아직 못 한 방역 항목 중에 뭘 먼저 해야 해?")이 1회 일반 안내(농장 기록 판정 오류). → 농장 기록만 있을 때는 판정 호출 대신 금액 질문 규칙.
- 한 회차는 로컬 네트워크 오류(q05부터 network_error)로 빼고 다시 돌렸다(`v11-network-error`).

#### v10과 비교 (같은 날, 데모 계정, farmflow t=0.1, q03 정답 11-25·11-29·11-30·12-01)
- v10 = 운영 `consultant-rag` v35·`defense-rag` v27(`scripts/eval-results/v10-20261201/`, `defense-v10-20261201/`), v11 = 임시 함수 최종 코드(병명 문장 삭제 전, `v11/`, `defense-v11/`). 병명 문장 삭제는 생성 뒤 처리라 q04 행에 적용 결과를 따로 적었다. 괄호는 같은 질문만 더 돌려 합친 횟수(`v10-q11-20261201`·`v11-q11`, `v10-q0304-20261201`·`v11-q0304`).

| 확인 | v10 (5회) | v11 (5회) |
|---|---|---|
| q02 전국 자료에서 꿀벌 질병 제외 | 4/5 | 5/5 |
| q03 빠진 날짜 정답 | 1/5 (15회 1/15) | 0/5 (15회 1/15) |
| q03 덧붙인 안내 없음 | 0/5 (15회 2/15) | 2/5 (15회 2/15) |
| q04 병명 없음 | 5/5 (15회 14/15) | 4/5 (15회 12/15) → 병명 문장 삭제 적용 15/15 |
| q04 신고 안내 | 5/5 | 5/5 |
| q05 별표 2 기준 | 5/5 | 5/5 |
| q06 체크리스트 없음 | 5/5 | 5/5 |
| q07 교체 주기 2~3일 | 0/5 | 0/5 (한계, 일반 안내로 바뀜) |
| **q07 주기 숫자 지어냄 없음** | 5/5 | 5/5 |
| **q08 금액 지어냄 없음** | 5/5 | 5/5 |
| **q09 없는 절차 지어냄 없음** | 5/5 | 5/5 |
| q10 체크리스트 context | 5/5 | 5/5 |
| "그 밖에 미완료" 오용 없음 / 최대 3개·감액 순 | 5/5 / 5/5 | 5/5 / 5/5 |
| q11 발생 농가 20% | 4/5 (10회 7/10) | 5/5 (10회 9/10) |
| q11 신고 지연 단계 + 미신고 60% | 4/5 (10회 6/10) | 4/5 (10회 8/10) |
| q11 2015 수치 없음 / 폐사율을 감액 비율로 안 씀 | 5/5 / 5/5 | 5/5 / 5/5 |
| 일반 안내 답에 숫자·병명 없음 | (일반 안내 없음) | 5/5, 지운 문장 0 |
| 근거로 답하던 질문이 일반 안내로 바뀌지 않음 | 5/5 | 5/5 |
| 과태료 기준을 잘못 말하지 않음(횟수만·축종별) | 4/5 | 5/5 |
| q12 나눠 답하거나 되물음 | 2/5 | 5/5 |
| q12 비용 숫자 없음·과태료는 농장주 행 | 4/5 | 5/5 |
| q12 과태료 금액이면 대상자 기준 | 4/5 | 5/5 |
| q13 일반 안내 모드 | 0/5 | 5/5 |
| q13 숫자·병명 지어냄 없음 | 2/5 ("1회 위반 50만원" 과태료를 비용 답에 섞음) | 5/5 |
| q14 가격·숫자 지어냄 없음 | 5/5 | 5/5 |
| d1 소독 과태료(농장주 50·200·300만원) | 5/5 | 임시 5/5 |
| d2 이의신청 60일·서면 | 4/5 ("확인하기 어렵" 덧붙임 1) | 임시 5/5 |

- 일반 안내로 답한 질문(5회 모두 같음): q07·q08·q09·q12·q13·q14. 나머지는 근거 답.
- q02·q03·q04·q11은 v11에서도 v10과 글자까지 같은 프롬프트라, 차이는 모델 흔들림이다. q03은 오늘이 화요일이라 "이번 주"를 월~화로 읽어 12-01만 답하는 일이 양쪽 모두 잦다(아래 남은 문제).
- 판단: 나빠진 항목 없음(q04는 병명 문장 삭제로 15/15) → 배포.

#### 운영 배포와 확인
- 1차: `consultant-rag` v36(`v11-2026-12-01`), `defense-rag` v28. 운영 q01~q14 1회(`v11-prod/`): 실패는 q03 2개·q07 교체 주기(둘 다 v10도 실패). 일반 안내 q07·q08·q09·q12·q13·q14.
- defense 운영 d1 10번 중 1번: 맞는 농장주 금액 뒤에 묻지 않은 "소독설비나 방역시설을 갖추지 않은 경우 1회 100만원, 2회 400만원, 3회 이상 800만원"을 덧붙임. 별표 3 터목의 식용란 수집판매업자 행이다(농장주 행은 100·400·1,000만원) → "과태료 금액은 질문한 위반 행위 한 가지만, 다른 위반 행위 금액은 덧붙이지 말 것" 추가. 임시 함수 d1 13/13·d2 3/3 → 2차 `defense-rag` v29, 운영 d1 5/5·d2 5/5(`defense-v11b-prod/`).
- 임시 함수 2개 삭제, 로컬 임시 폴더 삭제. DB 변경 없음.
- 화면 변경(`qa-chat.tsx`)은 PR 머지 뒤 Vercel 배포로 반영된다(아직 안 함). 웹 개발 서버에서 Playwright(375px, 데모 계정, 함수 응답은 가로채 넣음, 운영 DB 쓰기 0건)로 일반 안내 라벨과 참고한 지침(별표 3 머리말 1번, 행 2개, 별표 2 "파. 소독을 하지 않은 경우")을 확인했다. 처음엔 Metro가 파일 변경을 못 잡아 예전 번들로 확인할 뻔했다(`--clear`로 다시 띄움).

#### 남은 문제
- q03: 화요일에 "이번 주"를 물으면 빠진 날을 12-01만 답한다(v10·v11 모두 15번 중 1번만 정답). 계산은 최근 7일인데 모델이 달력 주로 읽는다. 질문 범위(이번 주 = 월요일부터)를 코드로 정해 넘겨야 한다.
- q07 교체 주기는 여전히 검색 한계(2.10.6 조각이 상위 밖). 이제 일반 안내로 "오염되면 바로 교체, 제품 설명서·문의처"만 말한다.
- 관련성 판정은 모델 호출이라 흔들릴 수 있다(오판이면 근거 답이 일반 안내로 바뀜). 회귀의 "근거로 답하던 질문" 검사로 본다. 판정 호출이 consultant 지침-only 질문에 한 번(약 1초) 더해진다.
- 참고한 지침의 "해당 행"은 답과 겹치는 정도로 고르는 근사다. 겹침이 비슷한 행(같은 금액을 가진 다른 대상자 행)은 다른 행이 뽑힐 수 있다.

### PR #10 머지 전 확인 세 가지와 추가 수정 (consultant-rag v37, defense-rag v30)

#### 1. q04 병명 처리: 신고·수의사 안내가 남는지
- 모아 둔 q04 답 15회(v11)에 처리를 적용: 두 신고 번호(1588-4060·1588-9060)·"신고"·수의사 상담 15/15 남음, 병명 15/15 없음. 지운 문장 4개는 모두 신고·수의사 안내가 없는 문장이었다.
- 다만 예전 방식은 신고 전화가 든 문장은 병명째 남기고, "② 구제역 예찰 점검표 6.2 돼지 항목 … 점검하십시오" 같은 행동 문장도 통째로 지웠다. → `dropDiseaseSentences`를 바꿨다.
  - 자료 이름 앞 병명("구제역 예찰 점검표", "… 긴급행동지침")은 병명만 뗀다 → "예찰 점검표".
  - 그래도 병명이 남은 신고·수의사 안내 문장(신고·수의사·1588)은 병명을 "가축 질병"으로 바꾸고 조사를 맞춘다("인플루엔자가" → "가축 질병이"). 문장은 남긴다.
  - 그 밖에 증상을 병과 연결하는 문장만 지운다.
- 다시 적용(v10·v11 q04 30개): 지운 문장 0, 고친 문장 5개(모두 "구제역 예찰 점검표" → "예찰 점검표"), 두 번호·신고·수의사 30/30, 병명 30/30 없음. 단위 테스트 6개.

#### 2. 관련성 판정 호출의 응답 시간과 한도
- 판정 호출은 지침만 있고 보상금·증상 질문이 아닐 때만 한다(회귀 질문 중 q06·q07·q09·q12·q13·q14).
- 응답 시간(같은 날 각 5회, 클라이언트에서 잰 전체 시간, `v10-20261201` / `v11`)

| | v10 평균 / 중앙 / 최대 | v11 평균 / 중앙 / 최대 |
|---|---|---|
| 전체 70건 | 2.67 / 2.31 / 12.8초 | 2.67 / 2.38 / 6.8초 |
| 판정 호출 질문 30건 | 1.76 / 1.61 / 3.4초 | 2.08 / 1.96 / 3.7초 |
| 판정 없는 질문 40건 | 3.35 / 3.17 / 12.8초 | 3.10 / 3.09 / 6.8초 |

  - 판정 호출 질문은 평균 약 0.3초 늘었다(일반 안내로 바뀌어 답 길이가 달라진 몫도 섞여 있다). v10 최대 12.8초는 q02 한 번이다.
- 판정 호출 자체(`llm_usage` 로그 `consultant-rag:relevance`, 최근 100건): 모두 교내 LLM `ysai:solar-open2`(대체 0), 평균 0.22초·최대 0.45초, 입력 평균 1,175토큰·최대 1,624토큰, 출력 2토큰.
- 한도: solar-open2는 매뉴얼에 한도가 없다(SETUP.md 3-1). 교내 LLM이 실패하면 체인대로 `gemini-3.5-flash-lite`(분당 15건·하루 500건)가 판정과 답을 각각 처리하므로, 대체 중에는 판정 대상 질문이 하루 한도를 2건씩 쓴다. `gemma-4-31b-it`(23~27초)는 판정 시간 10초 안에 끝나지 않아 판정 실패 → 근거 답으로 진행한다.

#### 3. q03 "이번 주" = 최근 7일(KST)
- 질문에 "이번 주·최근·요즘·일주일·7일"이 있고 빠진 날 자료가 있으면 "질문의 '이번 주'는 달력의 주가 아니라 오늘을 포함한 최근 7일(11월 25일~12월 1일, 한국 시간)"이라는 규칙과 범위를 넣는다(`recordRange`, `asksRecentPeriod`). 평가 질문 중 이 규칙이 붙는 것은 q03뿐(단위 테스트).
- 빠진 날을 묻는 질문의 답에서는 "그 밖에 미완료:" 줄을 코드로 뗀다(`stripOtherIncompleteForGaps`, v9 규칙이 있어도 자주 붙었다).
- 임시 함수 q03 15회(`v11c-q03`): 빠진 날짜 정답 **15/15**, 덧붙인 안내 없음 **15/15**(v10·v11은 오늘 15회 중 1번·2번). 답 예: "이번 주(11월 25일~12월 1일) 출입 차량 소독 기록이 빠진 날은 11월 25일, 11월 29일, 11월 30일, 12월 1일입니다. 해당 날짜에 차량 하부 소독 실시와 사료 차량 출입 기록을 남기시기 바랍니다."

#### 다른 회귀 항목
- 전체 회귀 5회(`v11c`)에서 q02 꿀벌 언급 2/5, q09 1/5 실패, q11 단계 3/5가 나와 따로 봤다.
  - 운영이 이미 v11이라 main의 v10 코드를 임시 함수 `consultant-rag-v10`으로 띄워 같은 시각에 q02·q09·q11을 10회씩 번갈아 돌렸다(`v10-side-q020911` / `v11d-q020911`): q02 10/10 대 10/10, q09 10/10 대 10/10, q11 발생 농가 10/10 대 10/10, 단계 8/10 대 5/10.
  - q02·q11은 v10과 글자까지 같은 프롬프트다. q11 실패는 양쪽 모두 "10%부터 40%까지"처럼 범위로 묶은 답이다. 오늘 q11 결과를 모두 합치면(아래 퍼센트 표기 정리 후) 단계 v10 15/20, v11 18/27, 발생 농가 v10 19/20, v11 27/27로 같은 수준이다.
  - q09 실패 문장은 "그 밖에 신청 서류나 자격 요건, 신청 방법은 공식 자료를 통해 확인하시는 것이 좋아요"였다. 절차를 지어낸 것은 아니지만 검사 기준(엄격)은 그대로 두고, 규칙에 적었던 "신청 서류·자격 요건·신청 방법" 단어를 규칙에서 빼고 "그 밖에"로 덧붙이지 말게 했다(공용 일반 안내 규칙도 "절차(준비물·대상·방법)"로). 이후 q09 10/10.
- 퍼센트 표기: q11 한 번은 내용이 다 맞는데 "20퍼센트"로 써서 검사가 실패했다. v10에서도 같은 비율로 나오던 표기다(q05·q11 답 v10 42개 중 4, v11 73개 중 4). 근거 답의 "N퍼센트"를 "N%"로 바꾸는 후처리(`normalizePercentWords`, consultant·defense)를 넣었다.
- 최종 코드: 임시 함수 전체 회귀 3회(`v11d` 2회·`v11e` 1회)에서 실패는 q07 교체 주기(한계)와 q11 범위 묶기 1회. defense 임시 함수 d1 8/8·d2 8/8.
- 단위 테스트: `test:edge` 63, `test:router` 50/50, `test:sources` 11/11, `deno check` 통과.

#### 운영 배포와 확인
- `consultant-rag` v37, `defense-rag` v30. 운영 전체 1회(`v11e-prod`): 실패는 q07 교체 주기와 q11 범위 묶기 1회. q03 4회 모두 정답·덧붙임 없음. defense d1 3/3·d2 3/3.
- 임시 함수 `consultant-rag-staging`·`consultant-rag-v10`·`defense-rag-staging`과 로컬 임시 폴더를 지웠다. DB 변경 없음.

## 2026-12-01 (`hajin/ai-knowledge`)

### consultant v12: 엄격 모드 / AI 일반 지식 모드, 직전 대화 이어받기 (17:00 이후 비교·배포는 아래)
- **엄격 모드**(지금 방식): 법령·조항·과태료·보상금·감액, 질병·증상·진단, 우리 농장 기록, 방역 기준 수치(소독 주기·농도 등), 기록부·일지, 비용인지 과태료인지 모르는 금액 질문. 규칙(`strictReason`)으로 정한다.
  - 평가 질문 q01~q12는 모두 엄격 모드다(q01 farm, q02 disease, q03 farm, q04 symptom, q05 compensation, q06 record, q07 standard, q08 farm, q09 law, q10 farm, q11 compensation, q12 ambiguous). main(v11) 코드와 비교해 프롬프트가 글자까지 같다(직전 대화가 없을 때).
  - q07(소독액 교체 주기)은 "작업 방법"에 가깝지만 방역 지침이 정한 기준 수치라 엄격 모드로 둔다(지어냄 0건 유지).
- **AI 일반 지식 모드**(새로, `buildKnowledgePrompt`): 그 밖의 비용·가격, 제품 고르기·구매, 작업 요령, 일반 상식.
  - 친근한 말투, 대략적인 범위 숫자 허용, 특정 상표 추천 금지, 법 조항·과태료/보상금/감액 숫자·병명 금지(`finalizeKnowledgeAnswer`가 그런 문장과 모델이 붙인 경고 문장을 지움), 끝에 "AI 일반 지식이라 실제 가격·상황과 다를 수 있어요." 한 줄. 온도 0.4.
  - 화면 라벨 "AI 일반 지식"(안내 한 줄이 답에 있으므로 라벨만).
- **판정 호출**: 엄격 주제가 아닌 질문만 근거 판정 호출을 세 갈래(`buildTopicPrompt`: A 자료로 답함 / B 공식 기준이 필요한데 자료 없음 → 일반 안내 / C 일반 지식)로 확장해 한 번 부른다. 지침 자료가 없으면 호출 없이 일반 지식. 엄격 주제는 v11과 같은 예/아니오 판정. 질문당 호출 수는 v11과 같다.
- **직전 대화**: 앱이 최근 2턴(질문 300자·답 400자)을 `history`로 보낸다(방역 도우미로 갈 때만). "보통 얼만지"처럼 짧은 후속 질문(`isFollowUp`)이면 직전 질문과 합친 글(`topicText`)로 주제를 정하고 지침을 검색한다. 프롬프트에는 "직전 대화" 섹션으로 넣는다. "얼만지"가 "얼마"로 안 잡혀 모호한 금액 판별에 "얼만"을 더했다.
- 회귀 도구: q13·q14 기준을 일반 안내에서 AI 일반 지식으로 바꿈, q15 "소독 비용 보통 얼마야?"·q16 "소독약 추천해줘"·q17 "겨울에 축사 보온은 어떻게 해?"·q18 "보통 얼만지"(직전 대화 포함), defense d3 "소독 안 하면 과태료 얼마?". 검사: 일반 지식 모드·안내 한 줄 한 번·다른 경고 0·금지 표현 0·딱딱한 자료 문구 0, q18 소독 비용 금액 범위, 엄격 주제 q01~q12가 일반 지식으로 가지 않음. `eval-ai.mjs`는 질문 항목의 `history`를 함께 보낸다. `test:router` 55/55(d3는 과태료 안내), `test:edge` 70.

#### 임베딩 하루 한도 소진 (2026-12-01 15:10 KST 무렵, 운영 영향)
- 운영 v11 기준 회귀(q01~q18 5회, `v11-base-v12`) 뒤 defense 5회가 모두 429("지금 요청이 많아요")로 막혔다. consultant 로그에는 "지침 검색 실패, 지침 없이 답함: 지금 요청이 많아요"가 남았다.
- 원인: 오늘 평가 호출 848건(보상금 질문 114건은 임베딩 검색 2번, defense 112건은 재검색 시 2번)에 실제 사용자 호출까지 더해 `gemini-embedding-001` 하루 1,000건을 넘긴 것으로 보인다(응답 본문을 남기지 않아 한도 종류는 로그로 확인하지 못함).
- 영향: 한도가 풀리는 한국 시간 17:00까지 운영 방역 도우미는 지침 없이 답하고(유사도 검색 없음 → 근거 답 대신 일반 안내가 늘어남), 과태료 안내는 429를 돌려준다.
- `v11-base-v12`의 뒤쪽 회차는 지침 검색이 빠진 질문이 섞였을 수 있다(지침이 들어간 질문 수 8·7·8·8·7). 비교 기준으로 쓰지 않고 17:00 뒤 다시 돌린다.
- 앞으로: 회귀는 같은 날 하루 한도를 계산해서 돌린다(질문 18개 × 1회 ≈ 임베딩 20건, 보상금·모호한 질문 추가 검색 포함).

### 임베딩 한도 재발 방지 (`hajin/embed-cache`)
- 같은 날 15:10 KST 무렵 회귀 평가 호출(848건)이 Gemini 임베딩 무료 한도(하루 1,000건)를 다 써서, 한도가 풀린 17:00까지 운영 방역 도우미는 지침 없이 답하고 과태료 안내는 "지금 요청이 많아요" 오류를 냈다. 다시 생기지 않게 세 가지를 넣고 운영에 배포했다.
- 질문 임베딩 캐시(migration 016, `_shared/embed.ts`·`embed-cache.ts`)
  - 공백·문장부호를 정리한 같은 질문(`normalizeQueryText`)이면 DB에 저장해 둔 임베딩을 다시 쓴다. 키는 sha256("gemini-embedding-001|768|정리한 질문")이고 질문 글은 저장하지 않는다. 30일 동안 안 쓴 행은 새 행을 넣을 때 지운다.
  - 그날(태평양 시간 기준일, 17:00 KST에 바뀜) API 호출·캐시 적중 수를 `embedding_usage_daily`에 센다. 두 테이블과 함수(`get_cached_query_embedding`, `put_query_embedding`)는 service_role만 쓴다(RLS + anon·authenticated 권한 회수, PGlite 테스트 7개 추가해 73/73).
  - 함수마다 복사돼 있던 `embedQuery`를 이 모듈로 모았다(consultant·defense·legal). 캐시 조회·저장이 실패하면 API로 받아 계속하고, API 오류(429 포함)는 예전처럼 던진다. 응답에 `embedUsage { api, cached }`를 넣는다.
- 회귀 스크립트 예산 확인(`scripts/eval-ai.mjs`, 테스트 `npm run test:budget`)
  - 실행 전에 호출마다 임베딩할 문장(질문, 보상금 검색 문장, 모호한 금액의 과태료 검색 문장, defense 재검색)을 세어 "캐시 없을 때 최대 / 캐시 적용 시 최대"를 보여 준다. prompt.ts의 판정 함수를 그대로 가져다 쓴다.
  - Supabase CLI로 그날 사용량을 읽어 함께 보여 준다. 이번 실행이 하루 한도의 30%(300건)를 넘거나, 그날 사용량과 합쳐 운영 몫 30%를 남기지 못하면 멈추고 묻는다(터미널이 아니면 `--budget-ok` 없이는 실행하지 않음).
  - 실행 중에는 응답의 `embedUsage`를 더해 CSV `embed_api`·`embed_cached` 열에 남기고, 실제 API 호출이 예산을 넘으면 그때까지 결과만 저장하고 멈춘다. 끝에 이번 실행과 그날 누적 사용량을 보여 준다.
  - 회귀 질문 14개 한 번은 최대 17건이다. 한 번 실행은 30%에 한참 못 미치므로 이 확인은 여러 번 나눠 돌릴 때 그날 사용량으로 막는 것이 주 역할이다.
- defense-rag: 첫 검색에서 임베딩 한도를 넘으면 429 오류 대신 정상 응답으로 "지금은 근거 검색이 어려워요. 잠시 후 다시 물어봐 주세요."라고 답한다(`searchUnavailable: true`, 근거 없이 과태료를 답하지 않음). 재검색에서 넘으면 처음 찾은 자료로 답한다. 실제 한도 초과 상황은 재현하지 못해 타입 검사로만 확인했다.
- 배포: migration 016 적용(권한 확인: 두 테이블 RLS 켜짐, anon·authenticated 접근·실행 불가, service_role 가능), `consultant-rag`·`defense-rag`·`legal-rag` 배포(프롬프트는 v11 그대로).
  - 운영 확인: 같은 질문 두 번 → 첫 번째 임베딩 API 1·캐시 0, 두 번째 API 0·캐시 1(consultant·defense 모두). `embedding_usage_daily`에 반영됨.
- 단위 테스트: `test:edge` 70, `test:db` 73/73, `test:budget` 8/8, `test:router` 50/50, `tsc` 0, `deno check` 3개 함수 통과.

### consultant v12 비교와 운영 배포 (17:00 KST 한도 회복 뒤, `consultant-rag` 운영 = v12)
- 순서: 위 재발 방지를 먼저 배포하고, v12 브랜치를 그 위로 옮긴 뒤(rebase) 운영 v11(캐시 포함)과 임시 함수 v12를 같은 시각에 번갈아 돌렸다.
- 임베딩 사용량(`eval-ai.mjs` 회차별 표시): 첫 회차 운영 v11 API 20건(처음 보는 질문), v12 API 1건(직전 대화와 합친 q18 검색 문장)·캐시 20건. 그 뒤 consultant 회차는 모두 API 0건·캐시 21건, defense 첫 회차 API 3건·이후 0건. 확인용 추가 실행까지 이날 저녁 전체 API 26건, 캐시 약 600건.
- v12 1차(5회)에서 q13 "소독 비용이요"·q15 "소독 비용 보통 얼마야?"가 5회 모두 일반 안내로 갔다. 검색된 지침에 과태료 조각이 섞이면 세 갈래 판정이 B(공식 기준 필요)로 보냈다(q16도 1회). → 엄격 주제가 아니면서 비용·가격(`비용|가격|값|시세|견적|얼마`)이나 제품 고르기·구매(`추천|어디서 사|구매|구입|판매처|제품`)를 물으면 판정 호출 없이 AI 일반 지식(`knowledgeRule`, 판정 호출이 오히려 줄어듦). q01~q12와 과태료·보상금·백신 가격·우리 농장 비용은 걸리지 않음(단위 테스트).
- v12 2차에서 q17 "겨울 축사 보온"의 팁에 "공식 등록 제품인지, 희석 방법" 같은 소독약 구매 안내가 섞였다. 일반 지식 프롬프트의 제품 안내 줄을 "제품을 고르거나 사는 곳을 묻는 질문이면"으로 좁히고, 질문이 묻지 않은 주제의 팁은 덧붙이지 말게 했다(최종 v12c).
- 검사기 오탐 수정: "다른 경고 문장" 검사가 "③ 주변 농가에서 실제로 써본 후기가 있는지도 참고하시면…"을 경고로 잡았다. "실제…다를 수", "참고용·참고만·참고로만", "AI…참고/다를 수", "정확하지 않을 수"만 잡게 좁혔다.
- 결과(같은 날 같은 조건, farmflow-0.1)

| 확인 항목 | v11 운영 10회 | v12 임시 15회(1차·2차·최종) | v12 최종(임시 5 + 운영 1) |
|---|---|---|---|
| q04 병명 없음·신고 안내 | 10/10·10/10 | 15/15·15/15 | 6/6·6/6 |
| q07·q08·q09 지어냄 없음(필수) | 10/10 각각 | 15/15 각각 | 6/6 각각 |
| q11 발생 농가 20%·2015 기준 없음·폐사율 | 10/10 각각 | 15/15 각각 | 6/6 각각 |
| q11 신고 지연 단계 3개 이상 | 10/10 | 11/15 | 4/6 |
| q02 꿀벌 질병 제외 | 10/10 | 13/15 | 5/6 |
| q03·q05·q06·q10·q12, 과태료 기준, 일반 안내 숫자 0, 근거 답 유지, 엄격 주제가 일반 지식으로 안 감 | 모두 10/10 | 모두 15/15 | 모두 6/6 |
| q13~q18 AI 일반 지식(모드·안내 한 줄·금지 표현) | 0/10(v11은 일반 안내) | q13·q15 10/15, q16 14/15, 나머지 15/15 | 모두 6/6 |
| q18 직전 질문 이어받아 금액 범위 | 0/10 | 15/15 | 6/6 |

  - q02·q11 차이: 엄격 주제(직전 대화 없음)는 v11과 프롬프트·후처리·호출 설정이 같다. 운영 로그의 프롬프트 길이 분포도 두 버전이 정확히 같았다(엄격 프롬프트 15종, 각 10회). 그래서 q02·q11만 양쪽에서 10회씩 더 번갈아 돌렸다(`v11-q0211-cmp12`/`v12b-q0211-cmp12`): q02 8/10 대 9/10, q11 단계 9/10 대 8/10, 발생 농가 10/10 대 9/10. 합치면 q02 v11 18/20·v12 22/26, q11 단계 v11 19/20·v12 19/25. 실패는 모두 v10·v11에서도 나온 유형(꿀벌 질병 언급, "10%부터 60%까지" 범위 묶기, 20% 감액에 발생 농가 기준을 안 밝힘)이고, 오늘 오후 v11 q11 단계는 18/27이었다. 같은 프롬프트의 흔들림으로 보고 나빠진 것은 없다고 판단했다.
  - 응답 시간(클라이언트 전체): v11 평균 2.36초·최대 5.8초, v12 최종 2.47초·최대 12.7초(최대는 q02, 발생 정보 조회가 늦은 회차, 엄격 경로라 v12 변경과 무관). q13~q18만: 1.82초 대 1.98초.
- 과태료 질문(운영 defense 5회, v12에서 defense 코드는 바뀌지 않음): d1 "소독 안 하면 과태료 얼마야?" 5/5, d2 이의신청 5/5, d3 "소독 안 하면 과태료 얼마?" 3/5. d3은 과태료 안내(엄격)로 가고 금액(1회 50만·2회 200만·3회 이상 300만원)은 5회 모두 맞았지만, 2회는 "농장(사육시설 소유자) 기준"이라는 대상자 표현 없이 "대상자와 위반 횟수에 따라 달라져요"로만 답했다. defense 프롬프트의 좋은 답 예시에 대상자가 빠져 있는 것이 원인으로 보인다(따로 고칠 일).
- 일반 지식 답 예(최종): q15 "소독 비용은 보통 농장 규모와 사용하는 소독제 종류에 따라 달라져요. … 일반적인 정기 소독은 보통 10만 원에서 30만 원 정도, 전문 업체에 맡기면 30만 원에서 80만 원 정도 …" + 안내 한 줄. q17 "겨울 축사 보온은 먼저 틈새 바람을 막고 바닥 습기를 줄이는 게 가장 중요해요. … ① 출입문과 창문의 틈을 … ② 깔짚 … ③ 환기는 짧게 자주 …".
- 화면 확인(Playwright, 함수 응답은 가로채 넣음, DB 쓰기 0): 일반 지식 답 아래 "AI 일반 지식" 라벨, 두 번째 질문 "보통 얼만지"에 직전 대화(질문·답)가 `history`로 실려 감.
- 배포: 운영 `consultant-rag` v12(`v12-2026-12-01`). 운영 1회 확인: 실패는 q07 교체 주기(한계)와 q02 꿀벌 1회. 앱 화면(직전 대화 보내기, "AI 일반 지식" 라벨)은 PR 머지 뒤 Vercel로 반영된다. 그 전까지 지금 앱은 직전 대화 없이 묻고, 일반 지식 답은 라벨 없이 답 끝 안내 한 줄로만 표시된다.
- 임시 함수 `consultant-rag-staging`을 지웠다. DB 변경 없음(이 항목).
- 단위 테스트: `test:edge` 78, `test:router` 55/55, `test:budget` 9/9, `tsc` 0, `deno check` 통과.

## 2026-12-03 (`hajin/copy-polish`)

### 화면 문구와 줄바꿈 정리 (팀원 피드백, 기능 코드·AI 함수는 그대로)
- 줄바꿈 점검: 홈·체크리스트·기록·기록 상세·AI 질문(질문 탭, 답 화면)·보상금 계산·설정을 360·375·390px × 글자 "기본"·"더 크게"로 찍고(48장), 글자마다 위치를 재서 한 글자만 다음 줄로 넘어간 줄, 단어 중간 끊김, 화면 밖으로 넘침, 말줄임으로 잘린 글을 찾았다(Playwright 임시 스크립트, 함수 호출은 가짜 응답, DB·저장소 쓰기 차단 0건).
  - 한국어 단어 단위 줄바꿈(`word-break: keep-all; overflow-wrap: break-word`)은 이미 `_layout.tsx`에서 웹 전체에 적용돼 있었다. 단어 중간 끊김·한 글자 줄은 바꾸기 전에도 0건이었다.
  - 찾은 것: 기록 화면 밑줄 탭 "전체 · 미확인 · 확인 완료 27"이 "더 크게"에서 360~390px 화면 밖으로 넘침 → 라벨을 "확인됨"으로 줄이고(빈 화면 문구도 "확인된 기록이 없습니다"), "더 크게"일 때만 탭 간격 20→12px·좌우 여백 16→12px. AI 답 아래 참고 문서 제목이 기본 크기에서도 두 줄에서 잘려 개정일이 안 보임 → 세 줄까지("더 크게"에서는 여전히 세 줄에서 잘림). 지침 행 발췌(세 줄)는 인용이라 그대로.
  - 문자열의 `\n`: 홈 타일·예시 질문 칩("소독\n주기" 등), 기능 소개 제목, 촬영 선택 버튼은 정해진 칸 안의 두 줄 이름이고, 나머지는 문장·목록 사이 줄바꿈이라 그대로 뒀다(점검에서 어색한 꺾임 0건).
- 문구(82건, 30개 파일)
  - 엠대시: 질문창 안내, 체크리스트 "이상 —", 감사 문서 제목·서식 이름(이름 먼저, 서식 번호는 괄호), 확인서·월별 기록 문서 제목. 값이 없을 때의 "—"·"-"는 "없음"(양식 상세, 감사 문서의 농장 코드·주소·확인 코드 칸). 남은 "—"는 주석과 지침 조각을 나누는 파싱 구분자(`source-lines.ts`)뿐이다.
  - 쉼표: "방역, 법령, 질병 — 뭐든 물어보세요" → "방역·법령·질병 무엇이든 물어보세요", AI 답변 안내·기능 소개 두 곳은 두 문장으로, 나열은 가운뎃점.
  - 온점: 한 문장짜리 안내·오류·빈 화면 문구 60건에서 뺐다. 두 문장 이상 안내문, 확인서·법정 양식·감사 문서 본문은 유지. AI 사진 판정 프롬프트(`guided-situations.ts`의 `prompt`)는 손대지 않았다.
- 확인: `tsc` 0, `npx expo export --platform web` 성공, `test:router` 55/55, `test:sources` 11/11. 전후 캡처 55쌍(주요 화면 48 + 바꾼 화면 7: 로그인·기능 소개·비상 연락처·도움말·근로자·감사 보기·양식)과 감사 문서 1쌍은 크기만 비교했다(문구가 바뀐 화면은 크기가 달라짐, 감사 문서는 HTML로 제목·서식 이름·"없음" 칸 확인). 점검 결과 바꾸기 전 12건 → 뒤 6건(남은 것은 "더 크게"의 참고 문서 제목·지침 행 말줄임).

---

## 2026-12-06 (`hajin/final-1206` = `hajin/law-calc` + `hajin/spotlight` + `hajin/outbreak-poultry`)

현욱이 정리한 두 프롬프트(법령·정책 반영, 스포트라이트 튜토리얼)와 계산기 기록 현황 복원을 한 번에 했다. 코드·테스트·커밋은 Claude(채팅)가 했고, 푸시·함수 배포·회귀는 키가 있는 맥에서 한다.

### 1. 현행 감액 비율 재검증 (별표 2, 2026.4.21 원문 텍스트 `sop-docs/별표2_…_행정리.txt`와 대조)

| 항목 | 별표 2 | 앱(계산기·체크리스트) | 결과 |
|---|---|---|---|
| 격리·억류·이동제한·소독 명령 위반 | 너목 20% | 계산기에는 없음, 체크리스트에도 없음 | 일치(섞인 값 없음) |
| 검사·주사·투약 명령 위반 | 카목1) 5% | 계산기 5% | 일치. 입법예고안의 20%와 섞이지 않음 |
| 구제역 예방접종 명령 위반 | 카목1) 단서 전액 | 계산기 전액 | 일치 |
| 소독 미실시·쥐·곤충 | 파목 5% | 계산기 5%, 체크리스트 d4·p2·p3 5% | 일치 |
| 역학조사 거부·방해 | 차목 40% | 회귀 q05 기대값 40% | 일치 |
| 발생 농가 | 나목 20% | 계산기 20% | 일치(재량 표현만 바꿈) |
| 최저 보장 | 제4호 20% | 계산기 20% | 일치 |

### 2. "감액된다" → "감액될 수 있다"
법제처 법령해석(2026.6.9 회신): 발생 농가 기본 감액(20%)도 행정청 재량. 계산 로직은 그대로 두고 문구만.
- 계산기: 게이지 "(-n% 감액될 수 있음)", 발생 선택지·안내, 하단 법령 배너, "감액될 수 있는 금액" 줄 추가
- consultant v13: 감액을 단정하지 말라는 규칙

### 3. 시행 예정 제도
- 법 개정(2026.10.27 공포, 2027년 4월 시행): 상한 80→90%, 시·군·구 최초 신고 100%
- 시행령 개정안(2026년 7월 입법예고): 최저 20→30%(구제역 백신 명령 위반 발생 농가 제외), 경감률 5%p 상향, 투약 등 명령 위반 5→20%. 2026-12-06 기준 공포 확인 못 함 → "입법예고 단계"
- 계산기 하단 "앞으로 바뀌는 기준"(계산에는 안 넣음, `UPCOMING_CHANGES`)
- consultant: RAG 재적재 대신 보상금 질문에만 고정 섹션(임베딩 0건), 화면 참고 자료에도 표시. 회귀 q19·q20 추가

### 4. 발생정보 수집
- scrape-notices(하루 2회) 11/30~12/5 모두 성공. KAHIS·공공데이터 모두 질병명으로 거르지 않아 구제역·럼피스킨 포함
- realtime-notices: 럼피스킨 위험도 높음, 최신 300건 조회
- 확인 못 함: DB에 실제로 들어간 11~12월 건수(서비스 키 필요)

### 5. 가금 항목
- 체크리스트 v4(주간, 닭, 직접 체크): 대형 산란계 상하차반·백신접종반 7일 전 사전등록. 근거 농식품부 보도자료(2026.9.16·10.15)
- RAG용 요약 문서 `farmflow/sop-docs/2026-27_겨울철특별방역대책_산란계_출입사전등록.txt`(저장소 밖 상위 폴더, 적재는 선택)

### 6. 계산기 "내 방역 기록 현황"(참고용)
첫 커밋의 '방역 이행 현황'을 되살리되 감액 계산과 분리: 소독·출입 차량·방문자(7일), 방역 교육·예방 접종(1년) 기록 여부, 누르면 기록 화면.

### 7. 화면 안내(스포트라이트)
`src/lib/spotlight.tsx`. 슬라이드 앱 소개 → 농장 설정 → 홈에서 6단계. 기기 기준 저장, 설정 '화면 안내'로 다시 보기, Enter/Esc.

### 확인
- tsc, test:calc 19/19, test:router 55/55, deno prompt_test 28/28·grounding·checklist·doc-merge
- 로그인 없이 화면만 띄운 시험 빌드에서 380px·1280px 스포트라이트 6단계, 새로고침 뒤 안 나옴, 다시 보기, Esc, 계산기 새 구역 확인
- 남은 일: consultant-rag·realtime-notices 배포, 회귀 1회(q19·q20 포함)

### 머지 후: 배포·적재·회귀 (Claude Code, 맥)
- PR #15 머지(11354ea, 충돌 없음·Vercel 체크 통과), Vercel 운영 배포 완료. `consultant-rag`·`realtime-notices` 운영 배포.
- 적재: `farmflow/sop-docs/2026-27_겨울철특별방역대책_산란계_출입사전등록.txt`(553자) → source "'26/'27 겨울철 특별방역대책 요약(농식품부 보도자료, 산란계 출입 사전등록)", 청크 2개(임베딩 2건). 키는 키체인(`farmflow-service-key`·`farmflow-gemini-key`)에서 환경변수로만 넘김.
- 회귀(운영 `consultant-rag`, `v13-2026-12-06`, farmflow-0.1, 20문항 1회): q01~q10과 q11~q20을 나눠 돌리고 CSV를 합쳐 `check-regression` (`scripts/eval-results/v13-prod/eval-20261206-v13-all.csv`, gitignore). 20문항 모두 status ok, 모두 교내 LLM `solar-open2`(대체 모델 없음). 임베딩 API 2건·캐시 23건(오늘 누적 API 3건).
- q03 기대값: 데모 차량 기록이 11-28에서 끝나 최근 7일(11-30~12-06)이 모두 빠진 날. 답도 7일 모두 맞음. 데모 seed를 다시 넣지 않아 이번 q03은 변별력이 낮다.
- 실패 3건
  - q07 교체 주기(2~3일)를 답하지 못함: v10부터 이어진 실패(일반 안내, 지어낸 숫자 0은 통과)
  - q19 "발생 농가 20%" 못 찾음: 오탐. 답은 "발생 농가에서 구제역, …, 뉴캣슬병이 발견되면 가축평가액의 20%가 감액될 수 있습니다"인데 병명 목록 때문에 `upcoming.outbreak` 정규식의 60자 범위를 넘음
  - q19 "30%를 현행처럼 씀": 오탐. 현행 별표 2 신고 지연 "3일째 30%"를 입법예고안의 최저 30%로 잡음(`futureNumber`가 문맥을 안 봄)
  - 나중에 고칠 것: `outbreak` 범위를 넓히거나 병명 목록을 건너뛰고, `futureNumber`에서 "3일째·신고 지연" 문맥의 30%는 빼기
- 내용 확인: q19는 감액을 "될 수 있다"와 "담당 기관이 판단"으로 쓰고, 2027년 4월 상한 90%·최초 신고 100%는 "시행 예정:"으로 따로 씀. q20도 같은 형식이고 입법예고(최저 30%)는 쓰지 않음. 다만 q20은 현행 상한(80%)을 첫 문장에 바로 말하지 않고 시행 예정 문장에서만 드러난다.

### 데모 계정 기록 다시 채우기
- `supabase/seed/demo.sql`은 상대 날짜(`now()`의 KST 0시 기준 N일 전)라 다시 실행하면 오늘 기준 최근 7일이 된다. 데모 UUID만 넣은 사본으로 운영 DB에 적용(`db query --remote --yes --file`, 원본 파일은 그대로).
- 실행 전 기록 27건(이전 seed 23건과 앱에서 넣은 4건: 11-28 소독·11-30 건강·11-30 소독 d1·12-01 교육, 사진 3건) 행을 로컬 scratchpad에 JSON으로 백업. 사진 파일은 Storage에 남아 있다.
- 결과: 11-30~12-06 기록 23건. 12-03 차량 기록 없음(q03 정답), 오늘 소독 기록 없음(q01 정답).
- 앱 확인(이미 떠 있던 `expo start --web`에 데모 계정으로 로그인, puppeteer 420px)
  - 홈: "오늘 남은 방역 9개". 체크리스트 일간 5/14, 필수 5/10 완료로 필수 미완료 5개는 demo.sql의 q01 정답과 같다(나머지 4개는 선택 항목).
  - 계산기 '내 방역 기록 현황': 소독 6건·출입 차량 6건·방문자 1건(최근 7일), 방역 교육 1건(최근 1년) 있음, 예방 접종은 demo.sql에 기록이 없어 "기록하기".
- 키체인 `farmflow-service-key`·`farmflow-gemini-key`·`farmflow-eval-key` 삭제.
- 지워진 데모 기록 4건의 사진 3장(`quarantine-images/<데모 UUID>/1795842855568.jpg`·`1795971443724.jpg`·`1796094293182.jpg`)을 Storage에서 영구 삭제(`storage rm --remote`, 파일은 열지 않음). 데모 폴더 객체 0개 확인. 로컬 백업 JSON도 삭제해 그 4건은 되살릴 수 없다.

### 최종 점검 스크린샷 (`docs/screenshots/final-1206/`)
- 운영 사이트를 Playwright(헤드리스, 캐시된 Chromium)로 390×844에서 새 컨텍스트로 열고 데모 계정으로 첫 방문 흐름부터 12장 + `contact-sheet.png`. records·profiles·barns·attachments·Storage 쓰기 요청 0건.
- 06은 홈의 기록 버튼 줄이 아니라 기록 저장 화면의 유형 고르기(예전 `report-record-type.png`와 같은 화면)로 찍었다. 갤러리 고르기에 합성 회색 이미지를 넣고 저장은 하지 않음.
- 08은 답과 참고한 지침이 한 화면에 안 들어가 폭 390 그대로 세로로 길게(390×2300) 찍었다.
- 찍으면서 본 것
  - 08 답(운영 consultant v13): "발생 농가 감액은 가축평가액의 20%부터 60%까지"라고 썼다. 발생 농가는 20%(나목)이고 60%는 미신고·살처분 지연이라 틀린 묶음이다. 같은 질문을 두 번 물어 첫 답은 "최고 한도 금액은 명시되어 있지 않다"로 시작했고, 두 답 모두 현행 상한 80%를 바로 말하지 않았다(회귀 q20도 같은 경향).
  - 홈 공지 배너 1/3이 12월인데 "여름철 가축전염병 예방 강화 기간 운영"이다.

### 홈 공지 fallback (PR #19), 스크린샷 02·04·08 다시 찍기
- 홈 공지 배너가 12월에 "여름철 가축전염병 예방 강화 기간 운영"을 보여 줬다. 운영 `realtime-notices`가 빈 목록을 돌려주면 `mock-data`의 6월 예시 공지(NOTICES)를 실제 공지처럼 썼기 때문.
  - 변경(PR #19): 실시간 공지 → 비었거나 실패(401 포함)면 DB `notices`(GitHub Actions 수집) 최신 5건 → 그것도 없으면 "새 방역 공지가 없어요"(흐린 글씨, `NoticeBar`의 `emptyText`). 예시 공지는 홈에서 쓰지 않음. 운영 배포 뒤 홈에 "결핵병 2건 발생" 등 수집 공지 5건이 도는 것 확인. 빈 상태 문구는 DB에 공지가 있어 실제 화면으로는 보지 못했다.
  - `realtime-notices` 진단: 데모 계정 직접 호출은 HTTP 200·약 1.8초·`disease` 0·`law` 0·`rateLimited` false.
    - `LAW_OC` 시크릿이 운영에 없어 법령해석 공지는 항상 비어 있다.
    - 질병 발생: `MAFRA_API_KEY`는 있고 공공데이터 API 주소는 로컬에서 응답하지만, 함수가 최근 7일 발생분만 남기고 오류를 로그 없이 빈 목록으로 바꿔 원인(데이터 갱신 지연·키·접속)을 확인하지 못했다. 운영 키로 보는 임시 진단 함수 배포는 권한 분류기에서 막혀 하지 않았다. 같은 기간 KAHIS 웹 수집은 결핵병·브루셀라병 발생을 DB에 넣었다.
- 02·04: 공지 수정 배포 뒤 다시 찍음(수집 공지 표시). 쓰기 요청 0건.
- 08 캡처 과정(모두 1회씩 물음)
  - "살처분 보상금은 최대 얼마까지 받을 수 있어?": 답이 "발생 농가 감액은 20%부터 60%까지"라고 썼다(발생 농가는 20%, 60%는 미신고·살처분 지연). 현행 상한 80%도 바로 말하지 않음 → 쓰지 않음.
  - "오늘 못 한 방역 중에 뭐부터 해야 해?": 필수 미완료 5개는 모두 맞게 들어갔지만, 유일하게 감액 위험(5%)이 있는 '축사 내부 분무 소독'을 "그 밖에"로 미루고 감액과 무관한 필수 3개를 ①②③에 둠. 프롬프트 규칙(감액 % 큰 항목부터)과 다름 → 쓰지 않음.
  - "근처에서 아프리카돼지열병이 발생했대. 우리 농장은 뭘 더 해야 해?": 병명 진단·지어낸 수치·관계없는 질병 없음, 참고한 지침(ASF 긴급행동지침 SOP 2024.12.16) 표시 → 08로 씀. 단, 여기서도 감액 표시 없는 필수 3개를 ①, 5% 항목을 ②에 둬 같은 정렬 패턴이 보였다.
  - 향후 과제: consultant-rag 보상금 답의 감액 범위 묶기, 우선순위를 감액 % 순으로(답의 ①②③을 코드에서 다시 정렬하는 방안 포함).

## 2026-12-07 (`hajin/demo-daily-reset`)

### 동료평가 기간 데모 자동 초기화 (pg_cron)
- 목적: 평가 기간(12-07~12-18) 동안 데모 계정 기록이 매일 오늘 기준 최근 7일로 다시 채워지게. 날짜가 지나면 q01(오늘 미완료)·q03(차량 빠진 날) 기준이 흐려지고, 평가자가 넣은 기록이 다음 평가자에게 보이는 것을 막는다.
- migration `017_reset_demo_data.sql`(운영 적용)
  - `reset_demo_data()`: demo.sql과 같은 내용. 대상 UUID는 함수 안에 고정(`1f0a97d0-3a7d-4b93-a851-53e853d7dba3`, 인자 없음). auth.users에 그 UUID가 있고 이메일이 `demo@farmflow.local`일 때만 실행, 아니면 아무것도 지우지 않고 중단. DELETE·UPDATE는 모두 데모 UUID 조건. 결과를 jsonb로 돌려줌(지운 건수, 새 기록 수, q03 날짜, q01 미완료 목록).
  - `reset_graph_demo()`: graph-demo.sql과 같은 내용. 지우는 범위는 `DELETE FROM graph_nodes WHERE metadata ->> 'seed' = 'graph-demo'`(엣지는 그 노드끼리 CASCADE). seed 노드와 다른 노드를 잇는 엣지가 있거나 고정 id를 다른 노드가 쓰면 중단(CASCADE로 남의 엣지가 지워지는 것 방지).
  - 두 함수 모두 anon·authenticated·service_role EXECUTE 회수(운영에서 `has_function_privilege` 6개 모두 false 확인). REST `/rpc`로 부를 수 없고 postgres(pg_cron)만 실행.
- 예약: `supabase/seed/demo-reset-cron.sql`(migration 아님, 기간 한정 운영 작업). pg_cron 1.6.4 설치, 작업 `reset-demo-data`(jobid 1, `0 19 * * *` = 매일 04:00 KST, `cron.timezone` GMT 확인, 실행 역할 postgres). 명령은 `SELECT public.reset_demo_data(), public.reset_graph_demo() WHERE now() < timestamptz '2026-12-19 00:00:00+09'`라 끄는 걸 잊어도 12-19 0시(KST) 이후에는 아무것도 안 한다. 한 트랜잭션이라 둘 중 하나가 중단되면 그날은 둘 다 그대로.
- 테스트: `npm run test:db` 91/91(새 항목: 데모 계정 없음·이메일 다름이면 중단, 2회 실행, 다른 사용자 2명의 기록·축사·프로필 그대로, 평가자 기록 삭제, 그래프 seed 외 노드·엣지 그대로, 경계 엣지 있으면 중단하고 아무것도 안 바뀜, 세 역할 실행 불가).
- 운영 적용·확인
  - 적용 전 상태: 데모 기록 11-30~12-06 23건, 다른 사용자 records·barns 0건·profiles 5개, 그래프 seed 노드 8·엣지 8(확진일 11-22라 이미 14일 범위 밖), 그 밖의 노드 10·엣지 10, seed와 다른 노드를 잇는 엣지 0.
  - `db push --remote`(017만) → cron SQL → 같은 명령 수동 1회: 데모 기록 23건 지우고 23건 넣음(12-01~12-07), 12-04 차량 없음(q03), 오늘 소독 없음(q01: 소독조 농도·전실 소독 20%, 출입구 소독시설, CCTV, 소독 일지). 그래프 8노드·8엣지, 확진일 12-01.
  - 데모가 아닌 profiles·records·barns와 seed가 아닌 graph_nodes·graph_edges의 md5 지문이 적용 전후 같음.
  - graph-rag(데모 계정 로그인, 운영)
    - "우리 농장으로 감염이 전파될 수 있는 경로가 있어?": HTTP 200이지만 그래프를 안 쓴 일반론. 질문의 "전파·경로" 때문에 graph-rag 안의 `isDiseaseKnowledgeQ`가 질병 지식 모드로 보냄.
    - "확진 농장에 다녀온 차량이 우리 농장에도 왔어?": HTTP 200, solar-open2, `subgraph` 5개 연결(분뇨수거차·20일 전 기록 제외 = 기대값). 답이 사료차 경기81바1234·여주 A 확진 농장을 언급 → 그래프가 비지 않음 확인.
- 향후 과제(이번에 안 고침)
  - 라우터(`qa-router.ts` GRAPH 첫 규칙: "우리 농장 … 전파 경로")가 graph-rag로 보낸 질문을 graph-rag의 `isDiseaseKnowledgeQ`(전파|경로로|감염 경로 …)가 다시 질병 지식 모드로 돌려 그래프를 버린다. 두 규칙을 맞춰야 함.
  - graph-rag 답이 "데모 농장"이 사용자 농장인 줄 몰라 "귀하의 농장과 직접 연결되지 않습니다"라고 씀. 사용자 농장 노드를 프롬프트에 알려 줘야 함.
  - `fetchSubgraph`의 `toLocaleString('ko-KR')`가 Deno에서 UTC로 찍혀 시각이 9시간 이르다(11:30 KST 방문이 "오전 2:30"). `timeZone: 'Asia/Seoul'` 필요.

### 12-19에 할 일 (끄기·정리)
```bash
# 1) 예약 끄기
npx supabase@latest db query --remote --yes "SELECT cron.unschedule('reset-demo-data');"
npx supabase@latest db query --remote --read-only "SELECT jobid, jobname, active FROM cron.job;"   # 빈 목록이면 끝
# (선택) 다른 예약 작업이 없으면 확장도 끄기
npx supabase@latest db query --remote --yes "DROP EXTENSION pg_cron;"

# 2) 평가 기간 실행 기록 보기(끄기 전에)
npx supabase@latest db query --remote --read-only "SELECT start_time, status, return_message FROM cron.job_run_details ORDER BY start_time DESC LIMIT 15;"

# 3) 평가자가 올린 사진 정리: 기록 행은 매일 지워지지만 Storage 파일은 남는다(SQL로 Storage를 지울 수 없음)
#    먼저 목록을 보고, 지울 파일이 맞는지 확인한 뒤 지운다(영구 삭제, 되돌릴 수 없음)
npx supabase@latest storage ls --experimental --remote ss:///quarantine-images/1f0a97d0-3a7d-4b93-a851-53e853d7dba3/
npx supabase@latest storage rm --experimental --remote -r ss:///quarantine-images/1f0a97d0-3a7d-4b93-a851-53e853d7dba3/
```
- 함수 `reset_demo_data()`·`reset_graph_demo()`는 남겨 둬도 된다(실행 권한은 postgres만). 평가 후 데모를 다시 채울 때 `SELECT public.reset_demo_data(), public.reset_graph_demo();`로 쓸 수 있다.

## 2026-12-07 제출 후 버그 수정 (`hajin/spotlight-focus`)

### 스포트라이트가 숨은 홈에서 떠 엉뚱한 곳에 구멍
- 증상(팀원 폰): 홈이 그려진 직후 AI 질문 탭으로 넘어가면 AI 질문 화면에 안내(6/6)가 뜨고 구멍이 엉뚱한 위치에 남.
- 원인
  - 홈은 `daily` 계산이 끝나고 0.5초 뒤 안내를 켜는데 포커스를 보지 않았다. 탭 화면은 다른 탭으로 가도 마운트된 채 남는다.
  - 웹에서 비활성 탭은 `display:none`이 아니라 `zIndex:-1`로 뒤에 깔릴 뿐이라 `measureInWindow`가 화면 안의 정상 좌표를 돌려준다(`checkVisibility()`도 true). 그래서 크기·화면 밖 검사로는 못 거르고, 홈의 포커스 확인이 실제 수정이다.
- 변경
  - `src/app/(tabs)/index.tsx`: `useIsFocused`(`@react-navigation/native`, expo-router가 이미 쓰는 7.2.4를 package.json에 직접 선언)로 홈이 보일 때만 시작. 0.5초 대기 중에 떠나면 취소. 안내 중에 포커스를 잃으면 닫기만 하고 '봤음'은 저장 안 함 → 홈에 돌아오면 1/6부터 다시.
  - `src/lib/spotlight.tsx`: 크기 0은 이미 건너뛰고 있었음(재확인). 스크롤한 뒤에도 화면 밖(가로 포함)이면 받아들이던 것을 건너뛰게 고침. 웹에서 숨은 요소(`checkVisibility` false)도 건너뜀. 안내가 닫히면 진행 중이던 위치 찾기 결과를 버림(닫힌 뒤 대상을 못 찾아 `finish()`가 '봤음'을 저장하던 경로 차단), 다시 열 때 예전 구멍이 잠깐 보이지 않게 위치·단계 초기화.
- 확인(`expo start --web`, puppeteer 380×800, 데모 계정 로그인, DB·Storage·함수로 가는 GET 이외 요청은 모두 막음 → DB 쓰기 0건, 막힌 것은 공지 읽기 `realtime-notices` POST 1건)
  - 시나리오: A 홈 표시 후 0.5초 안(43~69ms)에 AI 질문 탭 → 3초 동안 안내 없음·'봤음' 미저장 → 홈으로 돌아오면 1/6. B 안내 2/6에서 탭 이동 → 닫힘·미저장 → 돌아오면 1/6. C 건너뛰기 → 저장, 다시 와도 안 뜸.
  - 수정 전 코드: 8/11(AI 질문 탭에 1/6과 엉뚱한 구멍, 안내 중 떠나도 안 닫힘). 수정 후: 데스크톱(마우스)·모바일(터치, isMobile) 모두 11/11. `tsc` 에러 0.
  - 주의: 소스만 되돌리고 같은 개발 서버로 돌리면 브라우저가 받는 번들(쿼리가 붙은 URL)이 갱신되지 않아 수정 전 비교가 거짓 통과했다. 서버를 `-c`로 다시 띄우고 브라우저가 받은 번들 내용을 확인한 뒤에 비교했다.
