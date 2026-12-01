# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 작업 규칙

- 응답은 한국어로 합니다. 코드 식별자와 기술 용어는 원래 표기를 유지합니다.
- 작업을 마칠 때마다 저장소 루트의 `DEVLOG.md`에 날짜별로 이어서 기록하고 커밋합니다. 커밋은 항목별로 나누고 메시지는 한국어로 씁니다.

## 프로젝트 개요

FarmFlow(앱 이름 "팜플")는 축산 농가용 가축방역 관리 앱입니다. Expo(React Native, 주 타깃은 웹/PWA, Vercel 배포) 클라이언트와 Supabase(Postgres + Auth + Storage + Edge Functions), 생성 모델(교내 LLM Yonsei LLM `solar-open2`·`gemma4-31b`가 먼저, 실패하면 Gemini `gemini-3.5-flash-lite`·`gemma-4-31b-it`. 순서는 `LLM_*_CHAIN` 시크릿, 한도 표는 SETUP.md 3-1), 임베딩 `gemini-embedding-001` 768차원로 구성됩니다. UI 문자열과 코드 주석은 한국어입니다.

## 명령어

```bash
npm install                       # .npmrc에 legacy-peer-deps=true가 설정돼 있음
npm run web                       # 웹 개발 서버 (expo start --web)
npm start                         # Expo 개발 서버 (Expo Go로 모바일 접속)
npx expo export --platform web    # 프로덕션 웹 빌드 → dist/ (vercel.json의 buildCommand와 같음)
npx tsc --noEmit                  # 타입 검사
```

- 린터와 테스트 러너는 설정돼 있지 않습니다(단위 테스트는 아래 `npm run test:*` 스크립트들). 검증은 `tsc`와 앱을 직접 실행해서 확인하는 방식뿐입니다.
- `tsconfig.json`의 `include`가 `**/*.ts`라서 `supabase/functions/`(Deno 코드)도 `tsc` 대상에 들어갑니다. 그래서 `Deno` 전역이나 `esm.sh` import에서 에러가 대량으로 납니다. Edge Function은 `deno check supabase/functions/<name>/index.ts`로 따로 검사하세요.
- Edge Function 배포: `supabase functions deploy <name>`. `supabase/config.toml`이 없으므로 로컬 Supabase 스택은 구성돼 있지 않고 원격 프로젝트에 바로 배포합니다. 시크릿은 `supabase secrets set KEY=...`로 넣습니다.
- `supabase/migrations/*.sql`은 번호 순서(000 → 014)로 적용하는 수동 마이그레이션입니다. `000_base_schema.sql`이 기본 테이블(profiles, cameras, records, notices, notifications, legal_docs, barns), RLS, `search_legal_docs` RPC, `quarantine-images` 버킷, 가입 트리거를 만듭니다. 새 프로젝트를 세우는 전체 순서는 `SETUP.md`에 있습니다.
- 원격 적용은 `npx supabase@latest db push --remote`입니다(`--remote`를 빼면 로컬 Docker DB를 찾다 실패합니다). brew로 설치한 `supabase`는 죽으므로 supabase 명령은 모두 `npx supabase@latest`로 씁니다. 원격 조회는 `npx supabase@latest db query --remote --read-only "<sql>"`입니다.
- Supabase는 public 스키마의 새 테이블·시퀀스·함수에 anon/authenticated 권한을 자동으로 줍니다. 클라이언트가 쓰지 않는 서버 전용 테이블(`graph_nodes`, `graph_edges`, `legal_docs`처럼 service_role만 접근)은 RLS만 켜지 말고 migration에서 `REVOKE ALL ... FROM anon, authenticated`까지 합니다(`013_revoke_api_grants.sql` 참고). 서로 다른 테이블의 행을 잇는 외래키(`records.barn_id`·`camera_id`, `attachments.record_id`)는 `014_same_owner_links.sql` 트리거가 같은 사용자 소유일 때만 저장되게 막습니다(service_role도 적용). 새 연결 컬럼을 만들면 같은 방식으로 막으세요.
- `npm run test:llm`·`deno test supabase/functions/_shared/urls_test.ts`는 Edge Function 공유 모듈 단위 테스트(네트워크 없음)입니다. `npm run test:router`는 AI 질문 자동 분류 테스트, `npm run test:sources`는 AI 답 아래 "참고한 지침" 표시(`src/lib/source-lines.ts`) 테스트입니다.
- `npm run test:db`(`scripts/test-migrations.mjs`)는 PGlite 메모리 DB에 migration과 seed를 적용하고 RLS를 점검합니다. auth·storage·역할은 스크립트 안의 테스트 전용 stub입니다. migration을 고치면 이 테스트를 돌리세요.
- 법령/지침 문서 적재: `SUPABASE_URL=... SUPABASE_SERVICE_KEY=... GEMINI_KEY=... node scripts/ingest-legal.mjs [--title "문서 제목"] <파일.pdf|.docx|.txt|.md>`. 500자 청크로 나눠 임베딩한 뒤 `legal_docs(source, chunk, embedding)`에 넣습니다. `source`는 문서 제목(앱의 출처 표시에 그대로 보임)이고, 같은 source로 다시 넣으면 교체됩니다. `--dry-run`은 키 없이 추출 결과만 봅니다. `--by-line`은 줄을 자르지 않고 줄 단위로 500자까지 묶습니다(한 줄이 한 항목인 txt용: 과태료 부과기준 표를 `scripts/fine-table-to-text.py`로 "위반행위 — 대상자: 1회 …만원" 한 줄씩 정리한 것, 조·항이 한 줄인 법 조문). `--sections scripts/sop-sections.json`은 SOP 문서별로 넣을 장·절(목차 쪽 번호 + `pageOffset`)과 제목을 정합니다. 임베딩은 `batchEmbedContents`로 20개씩 묶어 요청하고(임베딩 무료 한도 분당 30K토큰에 맞춰 최근 1분 토큰·요청을 세어 기다림, `--tpm`·`--rpm`), 같은 source에 이미 있는 청크는 건너뛰므로 중간에 멈추면 같은 명령으로 이어서 넣습니다. 단위 테스트는 `npm run test:ingest`입니다.
- 데모 seed: `supabase/seed/demo.sql`(데모 계정 기록, UUID 지정 필요), `supabase/seed/graph-demo.sql`(감염 전파 그래프, 실행 시점 기준 최근 14일).

## 환경변수

- API 키는 새 형식(publishable `sb_publishable_...`, secret `sb_secret_...`)을 씁니다. 아래 변수·시크릿 이름은 legacy 시절 그대로(`..._ANON_KEY` = publishable, `..._SERVICE_KEY`/`..._SERVICE_ROLE_KEY` = secret)이고 값만 새 키입니다. 코드는 legacy JWT 키도 받습니다. 새 키는 JWT가 아니므로 `apikey` 헤더로 보내고, `Authorization: Bearer`에는 사용자 JWT만 넣습니다. 사용자 JWT는 ES256으로 서명됩니다.
- 클라이언트(`.env`, gitignore 대상): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`(publishable 키, `src/lib/supabase.ts`의 `SUPABASE_PUBLISHABLE_KEY`), `EXPO_PUBLIC_VAPID_PUBLIC_KEY`. `EXPO_PUBLIC_*` 값은 빌드할 때 번들에 그대로 들어가므로 공개된 값으로 취급해야 합니다. Gemini 키 같은 유료·비밀 키는 절대 `EXPO_PUBLIC_*`로 두지 말고 Edge Function 시크릿으로만 둡니다.
- Edge Function 시크릿: `YSAI_API_KEY`(교내 LLM), 선택 `LLM_TEXT_CHAIN`·`LLM_VISION_CHAIN`·`LLM_AUDIO_CHAIN`·`LLM_TIMEOUT_MS`·`LLM_TIMEOUT_MS_GEMMA`·`YSAI_REASONING_EFFORT`·`GEMINI_THINKING_LEVEL`, 자동 주입되는 `SUPABASE_URL`, `SUPABASE_SECRET_KEYS`·`SUPABASE_PUBLISHABLE_KEYS`(새 키, `{"default": ...}` JSON), `SUPABASE_SERVICE_ROLE_KEY`·`SUPABASE_ANON_KEY`(legacy)와 직접 넣는 `GEMINI_KEY`, `MAFRA_API_KEY`(검역본부 가축질병 발생정보), `LAW_OC`(law.go.kr 법령해석 API), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`(analyze-snapshot 스케줄 모드), `EVAL_KEY`(consultant-rag 평가 옵션).
- GitHub Actions 시크릿: `SUPABASE_URL`, `SUPABASE_ANON_KEY`(publishable, keep-alive), `SUPABASE_SERVICE_KEY`(secret, scrape-notices), `SUPABASE_SERVICE_ROLE_KEY`(secret, daily-push, 위와 같은 값), `GEMINI_KEY`, `YSAI_API_KEY`(scrape-notices 공지 요약).

## 아키텍처

### 클라이언트 (`src/`)
- 진입점은 `expo-router/entry`(package.json `main`)입니다. 루트의 `App.tsx`와 `index.ts`는 쓰이지 않는 Expo 템플릿 파일입니다.
- 라우팅은 `src/app/` 파일 기반입니다. `src/app/_layout.tsx`의 `NavigationGuard`가 AsyncStorage 플래그(`onboarding_done`, `feature_intro_done`)와 `profiles.farm_setup_done`을 보고 onboarding → login → feature-intro → farm-setup → `(tabs)` 순서로 보냅니다. 웹용 PWA 메타태그와 manifest도 이 파일에서 주입합니다.
- 인증은 `src/lib/auth.tsx`의 `AuthProvider`/`useAuth()`가 맡습니다(Supabase 세션을 AsyncStorage에 저장). DB 접근은 대부분 `src/lib/db.ts`가 publishable 키와 RLS로 처리합니다. 테이블 타입은 `src/lib/supabase.ts`와 `db.ts`에 손으로 작성돼 있습니다(자동 생성 타입 없음).
- 플랫폼별 파일은 `*.web.ts`로 분리합니다. 예를 들어 웹에서는 `src/lib/stt.web.ts`(음성 입력 미지원 스텁)가 `stt.ts` 대신 쓰입니다.
- `babel.config.js`에는 `import.meta`를 빌드 시점에 치환하는 커스텀 플러그인이 있습니다. 웹 번들에서 SyntaxError가 나지 않게 하려는 것이므로 지우지 마세요.
- 스타일 토큰은 `src/lib/theme.ts`(`Semantic`, `Typography`, `Spacing`, `Radius`, `Shadow`)에 있습니다.

### 핵심 데이터 흐름: `records`
- 방역 활동(소독, 차량, 접종, 점검, 체크리스트 저장 등)은 모두 `records` 행 하나로 저장됩니다. 사진은 비공개 Storage 버킷 `quarantine-images/{userId}/...`에 올라가고 `records.image_url`에는 저장소 경로(`{userId}/….jpg`)가 저장됩니다(2026-11-29 이전 기록은 공개 URL 그대로, `_shared/storage-ref.ts`의 `imageRefToPath`가 둘 다 경로로 바꿉니다). 화면은 `src/lib/storage-image.ts`의 서명 URL(`useSignedImageUrls`, 10분, 화면에 다시 들어오면 새로 받음; PDF는 `signImageRef` 1시간)로 보여 주고, 공개 URL(`getPublicUrl`)은 쓰지 마세요. 서버는 `_shared/storage-download.ts`(secret 키)로 받습니다. 기록 확인 코드는 저장된 `image_url` 문자열로 계산되므로 예전 기록의 값을 바꾸지 마세요. 기록 확인 코드 `tx_hash`(`db.ts`의 `computeTxHash`/`stampTxHash`, SHA-256(기록 ID|저장 시각|사진 URL))가 붙습니다. 사진 파일·기록 내용은 계산에 들어가지 않고 블록체인·외부 인증도 아니므로, 화면·PDF에 "위변조되지 않음"·"블록체인" 같은 표현을 쓰지 마세요. 확인서(`authenticity-report.tsx`)는 다시 계산해 저장값과 같은지만 보여 줍니다. 방역일지 양식 데이터는 `records.form_data`(JSONB)에 들어갑니다.
- 체크리스트의 항목 정의(`CHECK_TASKS`, 축종 전용 항목은 `species`), `AUTO_CHECK_MAP`, 축종 필터, 완료 판정(`computeAutoCheckedIds`)은 `supabase/functions/_shared/checklist.ts` 한 곳에 있고, `src/app/checklist.tsx`와 `consultant-rag`가 함께 씁니다(Deno·Metro 양쪽에서 import되므로 이 파일에는 외부 import나 플랫폼 전역을 쓰지 마세요). 완료 여부는 따로 저장하지 않고 `records`를 읽어 계산합니다. `form_data.checklist_item`이 있으면 그 항목만 체크하고, 없으면 `AUTO_CHECK_MAP`에 따라 `record.type`으로 매핑하며, 일간/주간/월간 기간 안의 기록만 셉니다. 축종은 `barns.kind`(없으면 `profiles.farm_types`) 기준입니다. 수동 토글은 로컬 state에만 있다가 "저장" 시 `type: '체크리스트'` 레코드의 `form_data.notes`(JSON 문자열)에 기록됩니다.

### AI / RAG
- Q&A 탭(`src/app/(tabs)/questions.tsx`)은 질문창 하나와 예시 질문 버튼이고, 질문은 `src/app/qa-chat.tsx?q=<질문>`으로 넘깁니다. `qa-chat`은 질문마다 `src/lib/qa-router.ts`의 `routeQuestion`(키워드 규칙, 순수 함수)으로 Edge Function을 고릅니다: 기본 `consultant-rag`, 과태료·이의신청·행정처분이면 `defense-rag`, 우리 농장 기준 전파 경로·차량·사람 이동 위험이면 `graph-rag`(인근 방역 공지 `nearbyAlerts`도 함께), 두 의도가 섞이면 `consultant-rag`. 일반 질병 지식(전파 방식·잠복기)은 consultant가 지침에서 찾습니다. 규칙을 고치면 `npm run test:router`(평가 질문 10개는 모두 consultant여야 함)를 돌리세요. 호출은 로그인 세션의 access_token으로 합니다(`src/lib/edge.ts`의 `callEdgeAsUser`). 응답은 `{ answer }`(consultant-rag는 `sources`도)이고, 답 아래에 답한 기능(`ROUTE_INFO.answeredBy`)을 표시합니다. 대화 기록은 AsyncStorage `ff_chat_all_<userId>`(메시지에 `route`·`routeReason` 저장)입니다. `legal-rag`는 배포돼 있지만 통합 입구에서는 부르지 않습니다(consultant로 합침). `qa-chat?id=<category>`(`src/lib/rag-categories.ts`)로 들어오면 예전처럼 카테고리 하나로 고정되고 기록도 `ff_chat_<category>_<userId>`에 따로 남습니다(개발·확인용).
- Edge Function(`supabase/functions/*`)의 공유 모듈은 `supabase/functions/_shared/`에 있습니다(`auth.ts`: 키 읽기 `secretKey`/`publishableKey`(새 키 우선, 없으면 legacy), 사용자 JWT 확인 `requireUser`/`getUserId`, secret 키 비교 `isSecretKey`, service role 클라이언트 `adminClient`, `checklist.ts`: 위 체크리스트 정의, `urls.ts`: 함수가 fetch·저장하는 외부 주소 허용 목록 — `storageImagePath`(사진 참조가 `quarantine-images/{소유자}/` 객체일 때만 경로를 돌려줌, ai-assist·analyze-snapshot), `isAllowedPushEndpoint`(알려진 Web Push 서비스만, register-push·send-push), `image-fetch.ts`: 사진 다운로드 10초 제한·8MB 스트림 상한·매직 바이트 형식 판별, `storage-ref.ts`·`storage-download.ts`: 위 사진 참조 해석과 secret 키 다운로드). 함수에서 `Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')`나 `SUPABASE_ANON_KEY`를 직접 읽지 말고 이 함수들을 쓰세요. `llm.ts`: 생성 모델 호출 `llmGenerate`/`llmGenerateDetailed(kind, label, call)`. `kind`는 `text`(Q&A·공지 요약)·`vision`(사진 방역일지·CCTV)·`audio`(받아쓰기, Gemini만). 공급자 순서는 `LLM_TEXT_CHAIN`·`LLM_VISION_CHAIN`·`LLM_AUDIO_CHAIN`(`공급자:모델` 쉼표 목록), 한 번 호출 `LLM_TIMEOUT_MS`(기본 20초, Gemini API의 gemma는 `LLM_TIMEOUT_MS_GEMMA` 기본 45초), 401·403·429·500·502·503·504·시간 초과·연결 오류, HTTP 200이어도 빈 답·출력 한도에서 잘린 답이면 다음 공급자로. `call.deadline`(epoch ms)을 주면 남은 시간 안에서만 부르고 5초 미만이면 멈춤(consultant-rag는 요청 시작 후 60초, 도구는 20초). 단위 테스트 `npm run test:llm`. 교내 LLM은 OpenAI 호환 `chat/completions`(`YSAI_API_KEY`, solar는 `reasoning_effort` 기본 none). 호출마다 `llm_usage` 로그. `gemini.ts`: 429 처리(`GeminiRateLimitError`, `rateLimitResponse`)와 임베딩용 `assertGeminiOk`. Q&A 4종은 응답에 실제로 답한 `provider`·`model`·`modelFallback`을 넣고, `scripts/eval-ai.mjs`가 CSV `provider`·`model`·`model_fallback` 열에 기록합니다. consultant 프롬프트는 `consultant-rag/prompt.ts`(순수 함수, 길이 상한 포함)에 있고, legal·defense·graph는 `_shared/grounding.ts`의 근거 규칙(자료에 없는 숫자를 지어내지 않기)을 씁니다. 프롬프트에 출처 없는 수치를 직접 박지 마세요(근거는 `legal_docs`에 문서로 넣습니다). 생성 모델 이름이나 공급자 URL을 함수에 직접 쓰지 말고 `llmGenerate`를 쓰세요. `embedQuery`(임베딩)는 아직 함수마다 복사돼 있습니다. 사용량 확인: `npx supabase@latest logs --remote --search llm_usage --since 1h` DB는 secret 키(`adminClient()`)로 접근하므로 RLS가 적용되지 않습니다. 사용자 데이터는 반드시 검증된 user.id로 필터링하세요.
- Gemini를 부르는 함수는 모두 로그인 사용자 JWT를 요구합니다(없거나 publishable·anon 키만 보내면 401): `graph-rag`, `legal-rag`, `defense-rag`, `consultant-rag`, `ai-assist`, `realtime-notices`(401이면 클라이언트는 요약 없이 DB `notices` 목록만 표시). `analyze-snapshot`은 수동 모드는 사용자 JWT와 카메라 소유자 확인, 스케줄 모드는 `x-cron-secret` 헤더(`CRON_SECRET` 시크릿)가 필요합니다. publishable 키는 번들에 공개된 값이라 인증 수단이 아닙니다. 함수 게이트웨이(`verify_jwt`)도 새 키를 통과시키므로 인증을 게이트웨이에 맡기지 말고 함수 안에서 확인합니다. `send-push`(daily-push가 호출)는 `isSecretKey`로 secret 키를 직접 비교합니다.
- `consultant-rag`는 항상 사용자 농장의 축종·두수를, 질문이 우리 농장의 상태·기록·할 일을 물을 때만(`prompt.ts`의 `asksAboutFarm`, v4·v5) 체크리스트 현황(KST 기준, 미완료는 감액 % 순 정렬)과 최근 7일 기록을, 항상 지침 검색(유사도 `RAG_MIN_SIMILARITY` 기본 0.68 이상만, 없으면 지침 없이)을, 질문 키워드에 따라 KAHIS 발생 정보를 context로 넣습니다. 프롬프트(`v11-2026-12-01`)는 진단 금지 규칙을 항상 넣고 신고·수의사 안내는 증상 관련 질문에만 하게 하며, 기록 조회 실패는 0건·미완료와 구분해 "조회 실패"로, KAHIS는 질문 지역 자료와 전국 자료를 다른 섹션으로 넣습니다. 근거 자료가 없거나 질문과 관련 없으면 일반 안내 모드로 답합니다(지침만 있으면 짧은 관련성 판정 `buildRelevancePrompt`, 농장 기록만 있으면 금액 질문 규칙 `farmOnlyGeneral`): 답 맨 앞 "공식 자료에 근거가 없어 일반적인 안내예요.", 숫자·법 조항·병명 없음(`_shared/grounding.ts`의 `generalModeRules`, `finalizeAnswerBasis`가 숫자·병명 문장을 지움). 응답 `basis: 'general'`이면 화면은 "참고한 지침" 대신 "일반 안내"를 보여 줍니다(defense-rag도 같음). 프롬프트를 고치면 임시 함수(`<함수>-staging`)에 배포해 `node scripts/eval-ai.mjs --extra-questions scripts/regression-questions.json --conditions farmflow-0.1 --function consultant-rag-staging`로 q01~q14를 여러 번 돌리고 `node --no-warnings scripts/check-regression.mjs <csv> --q03-expected MM-DD,…`로 확인합니다(q07~q09 지어냄 0건, 일반 안내 숫자 0, 근거 답이 일반 안내로 바뀌지 않음 등, 기준은 `scripts/regression-expected.json`). defense는 `--questions scripts/regression-defense-questions.json --function defense-rag-staging --plain` 결과를 `scripts/check-defense.mjs`로 봅니다. 모델이 흔들려 한 번으로는 판단할 수 없으므로 운영 버전과 같은 날 같은 횟수로 비교합니다. 에이전트 실행에서는 `supabase functions deploy/delete`에 `--yes`가 필요합니다. `x-eval-key`가 `EVAL_KEY`와 같으면 평가 옵션 `eval { useContext, temperature }`를 받습니다(`scripts/eval-ai.mjs`, 채점 기준은 `scripts/eval-rubric.md`). 데모 계정 데이터는 `supabase/seed/demo.sql`입니다.
- 법령·지침 RAG(`legal-rag`, `defense-rag`, `consultant-rag`)는 모두 `search_legal_docs(query_embedding, match_count)` RPC를 공유합니다. 반환 행에는 `chunk`와 `source`(원본 파일명)가 있습니다. `graph-rag`는 `graph_nodes`/`graph_edges`(001, 002 마이그레이션, 데모 시드 포함)로 전파 경로를 추론합니다.
- 프롬프트는 공통으로 마크다운 기호 금지, 법 조항 번호 금지, 인사말 금지를 지시하고, 응답에서 인사말을 정규식으로 한 번 더 잘라냅니다. 화면(`AiText`)은 줄 단위로 번호/불릿/라벨만 해석하는 단순 파서입니다.
- `analyze-snapshot`은 CCTV 스냅샷을 Gemini Vision으로 분류해 `records`(`source: 'cctv'`)를 만듭니다. 스케줄 모드는 모든 카메라를 순회하고, 수동 모드는 `camera_id`와 `snapshot_url`을 받습니다. 제조사별 스냅샷 API는 아직 TODO입니다.
- 클라이언트는 Gemini를 직접 호출하지 않습니다. `src/lib/ai.ts`(`analyzeImageForForm`, `form-fill.tsx`에서 사용)와 `src/lib/stt.ts`(현재 호출하는 곳 없음)는 `src/lib/edge.ts`의 `callEdgeAsUser`로 `ai-assist` Edge Function을 호출합니다. `ai-assist`는 로그인 사용자 JWT를 확인한 뒤에만 Gemini를 부르고(`task`: `form-fill`, `transcribe`), 사진은 본인 폴더(`quarantine-images/{userId}/`) URL만 받습니다.

### 백그라운드 작업 (`.github/workflows/`)
- `daily-push.yml`: 매일 cron으로 `send-push` Edge Function을 호출합니다(Web Push, VAPID).
- `scrape-notices.yml`: `scripts/scrape_notices.py`가 검역본부, 농식품부 등의 공지를 크롤링하고 Gemini로 요약해 `notices` 테이블에 저장합니다(KST 10시, 17시).
- `keep-alive.yml`: Supabase 무료 플랜이 일시정지되지 않도록 매일 ping합니다.
