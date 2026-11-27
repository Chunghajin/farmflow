# 팜플(FarmFlow): AI 가축방역 관리 웹앱

축산 농가의 방역 활동을 기록하고 빠진 일을 알려 주어, 방역 누락과 그로 인한 살처분 보상금 감액을 막도록 돕는 웹앱입니다.

| 항목 | 내용 |
|---|---|
| 배포 URL | _(작성 예정)_ |
| 평가용 데모 계정 | 아이디 _(작성 예정)_ / 비밀번호 _(작성 예정)_ |
| 데모 계정 안내 | 로그인 화면 아래 "평가용 데모 계정" 카드에도 표시됩니다. 샘플 축사 2개와 최근 1주일 방역 기록이 들어 있습니다. |

> 본 프로젝트는 팀원 정현욱이 개인적으로 개발하던 FarmFlow 프로토타입을 기반으로, 생성형AI 수업 기말 프로젝트(4조: 강소망, 문연호, 정현욱, 정하진)에서 보안·개인정보·AI 신뢰성을 개선했다.

---

## 1. 프로젝트 소개

가축전염병이 발생해 살처분을 하게 되면 농가는 보상금을 받습니다. 하지만 소독, 출입 차량 기록, 가축 건강 점검 같은 방역 기준을 지키지 않은 것이 확인되면 보상금이 감액될 수 있습니다. 실제 현장에서는 방역 자체를 하지 않았다기보다 기록이 빠지거나 해야 할 일을 놓치는 경우가 많습니다.

팜플은 이 문제를 세 가지 방식으로 다룹니다.

- **기록을 쉽게**: 사진 한 장으로 방역 기록을 남기고, AI가 사진을 보고 방역일지 양식을 미리 채웁니다.
- **빠진 일을 바로 보이게**: 기록을 바탕으로 일간·주간·월간 체크리스트가 자동으로 체크되고, 아직 하지 않은 필수 항목과 감액 위험을 보여 줍니다.
- **궁금한 것은 근거와 함께**: 방역 지침·법령 문서와 우리 농장 기록을 근거로 답하는 AI 상담을 제공합니다. 근거가 없으면 모른다고 답하고, 질병이 의심되면 진단하지 않고 신고와 수의사 상담을 안내합니다.

## 2. 주요 기능

| 기능 | 설명 |
|---|---|
| 방역 기록 | 소독·차량·방문자·접종·점검·긴급 방역 활동을 사진과 함께 기록합니다. 기록마다 위·변조 확인용 SHA-256 해시를 남깁니다. |
| 방역일지 자동 채우기 | 방역 사진을 Gemini가 분석해 소독 방법·약품·면적·비고를 미리 채웁니다. 농장 정보는 축종·두수만 보냅니다. |
| 방역 체크리스트 | 일간·주간·월간 항목이 기록에 따라 자동으로 체크됩니다. 우리 농장 축종에 맞는 항목만 보여 줍니다(예: LSD 방제는 소 농가만). 미완료 필수 항목에는 보상금 감액 위험을 표시합니다. |
| 가축 건강·근로자·교육 기록 | 일일 건강 점검(폐사·발열·기침 등), 외국인 근로자 확인, 방역교육 기록을 남깁니다. |
| AI 상담(5개 분야) | 아래 표 참고. 답변 화면에는 "AI 답변은 참고용"이라는 안내와 가축질병 신고 전화(1588-4060, 1588-9060)가 항상 표시됩니다. |
| 방역관 제시용 보기 | 방역 점검을 받을 때 기록과 인증 해시를 한 화면에 모아 보여 줍니다. |
| 보상금 시뮬레이션 | 우리 농장 조건으로 예상 보상금을 계산해 봅니다. |
| 공지·알림 | 검역본부·농식품부 공지를 모아 요약하고, 내 농장 인근 지역 공지와 일일 방역 마감 알림(웹 푸시)을 보냅니다. |
| 축사·CCTV 관리 | 축사와 CCTV를 등록합니다. CCTV 스냅샷 자동 분류는 Gemini Vision으로 구현돼 있으나, 제조사별 스냅샷 API 연동은 아직 진행 중입니다. |

**AI 상담 분야**

| 분야 | Edge Function | 근거 자료 |
|---|---|---|
| 방역 도우미 | `consultant-rag` | 우리 농장 축종·두수, 체크리스트 현황, 최근 7일 기록, 방역 지침 문서, 가축질병 발생 정보 |
| 법령·보상금 안내 | `legal-rag` | 법령·지침 문서, 농식품부 법령해석 |
| CCTV·방역일지 찾기 | `legal-rag`(전용 프롬프트) | 방역일지 작성 항목, CCTV 설치·보관 기준, 출입기록 의무 관련 문서 |
| 과태료 대응 안내 | `defense-rag` | 법령·지침 문서(관련성 평가 후 필요하면 질의를 다시 써서 재검색) |
| 감염 전파 경로 확인 | `graph-rag` | 농장·차량·작업자·발생 지점 관계 그래프(현재 데모 데이터), 검역본부 발생 정보, 내 농장 인근 공지 |

## 3. 시스템 구조

```
 ┌──────────────────────────────────────────┐
 │ 사용자 브라우저 (Expo 웹 / PWA, Vercel)   │
 └──────────────────────────────────────────┘
      │ 로그인 → 세션(JWT)
      │
      ├── 기록·축사·체크리스트 ──▶ Supabase Postgres (행 수준 보안 RLS)
      │                            Supabase Storage (방역 사진)
      │
      └── AI 기능 (JWT 포함) ───▶ Supabase Edge Functions (Deno)
                                    │ ① JWT로 로그인 사용자 확인 (없으면 401)
                                    │ ② 본인 데이터만 조회
                                    │
                                    ├─▶ Postgres: records, barns, 지침 문서 벡터 검색
                                    ├─▶ Gemini 2.5 Flash (답변 생성·사진 분석)
                                    │   gemini-embedding-001 (질문 임베딩)
                                    └─▶ 공공 API: 검역본부 가축질병 발생정보, 법령해석

 GitHub Actions(정기 작업): 공지 크롤링·요약(하루 2회) · 일일 방역 알림 푸시 · DB 일시정지 방지
```

- Gemini API 키는 Edge Function 서버에만 있고, 브라우저로 내려가는 코드에는 들어 있지 않습니다.
- Gemini를 부르는 함수는 모두 로그인 사용자 JWT가 있어야 동작합니다. 요청 한도를 넘으면(HTTP 429) 다른 오류와 구분해 "지금 요청이 많아요. 잠시 후 다시 시도해 주세요"로 안내합니다.
- 체크리스트 항목 정의와 완료 판정은 `supabase/functions/_shared/checklist.ts` 한 파일에 있습니다. 앱 화면과 AI 상담이 같은 기준을 씁니다.

## 4. 기술 스택

| 구분 | 사용 기술 |
|---|---|
| 클라이언트 | Expo 54(React Native 0.81, React 19), expo-router, TypeScript, 웹/PWA 빌드 |
| 백엔드 | Supabase: Postgres, Auth, Storage, Edge Functions(Deno) |
| AI | 교내 LLM(Yonsei LLM) `solar-open2`(텍스트)·`gemma4-31b`(이미지)가 먼저, 실패하면 Google Gemini `gemini-3.6-flash` → `gemini-3.5-flash-lite`로 자동 대체(순서는 시크릿으로 변경). 음성 인식과 임베딩(`gemini-embedding-001`, 768차원)은 Gemini |
| 배포·자동화 | Vercel(웹), GitHub Actions(크롤링·푸시·keep-alive), Web Push(VAPID) |
| 데이터 수집 | Python 크롤러(`scripts/scrape_notices.py`), 문서 적재 스크립트(`scripts/ingest-legal.mjs`) |

## 5. 로컬 실행 방법

### 준비
- Node.js 20.19.4 이상(React Native 0.81 요구 사항, 개발 환경은 Node 24)
- Supabase 프로젝트, Supabase CLI(Edge Function 배포 시)
- Deno(Edge Function 타입 검사 시)

### 클라이언트 실행
```bash
npm install                 # .npmrc에 legacy-peer-deps=true 설정됨
# 저장소 루트에 .env 파일을 만들고 아래 클라이언트 환경변수를 채운다
npm run web                 # 웹 개발 서버
npx tsc --noEmit            # 타입 검사
npx expo export --platform web   # 배포용 빌드(dist/)
```

### Edge Function
```bash
deno check supabase/functions/<함수명>/index.ts    # 타입 검사
supabase functions deploy <함수명>                 # 배포
supabase secrets set KEY=값                        # 시크릿 등록
```

### 데이터베이스
새 Supabase 프로젝트를 처음부터 세우는 전체 순서(migration, 시크릿, 함수 배포, 문서 적재, 데모 데이터, Vercel)는 [SETUP.md](SETUP.md)에 있습니다.

- `supabase/migrations/*.sql`을 번호 순서(000 → 013)대로 적용합니다. `npm run test:db`로 메모리 DB(PGlite)에 먼저 적용해 볼 수 있습니다.
- 지침 문서 적재: `node scripts/ingest-legal.mjs --title "문서 제목" <파일.pdf|.docx>`(환경변수 `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GEMINI_KEY` 필요)
- 데모 데이터: `supabase/seed/demo.sql`(데모 계정 UUID 지정 후 실행), `supabase/seed/graph-demo.sql`(감염 전파 그래프)

### 필요한 환경변수 (값은 저장소에 포함하지 않음)

| 위치 | 이름 |
|---|---|
| 클라이언트 `.env` | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`(값은 publishable 키 `sb_publishable_...`), `EXPO_PUBLIC_VAPID_PUBLIC_KEY` |
| Edge Function 시크릿 | (자동) `SUPABASE_URL`, `SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS` / (직접) `GEMINI_KEY`, `MAFRA_API_KEY`, `LAW_OC`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `EVAL_KEY` |
| GitHub Actions 시크릿 | `SUPABASE_URL`, `SUPABASE_ANON_KEY`(publishable), `SUPABASE_SERVICE_KEY`·`SUPABASE_SERVICE_ROLE_KEY`(secret), `GEMINI_KEY` |

`EXPO_PUBLIC_*` 값은 빌드할 때 브라우저 코드에 그대로 들어가므로 공개된 값으로 취급합니다. 유료·비밀 키는 이 이름으로 두지 않습니다.

## 6. 이번 기말 프로젝트에서 개선한 내용

자세한 작업 기록, 원인 분석, 커밋은 [DEVLOG.md](DEVLOG.md)에 있습니다.

### 보안
- **Gemini 키 노출 제거**: 배포된 웹 코드에 유료 Gemini 키가 그대로 들어 있던 문제를 찾았습니다. 사진 분석과 음성 인식을 서버 함수(`ai-assist`)로 옮겨 브라우저 코드에서 키를 없앴습니다.
- **AI 기능 로그인 필수**: 공개된 anon 키만으로 누구나 AI 함수를 불러 과금을 일으킬 수 있었습니다. Gemini를 부르는 함수(AI 상담 4종, 사진 분석, 공지 요약)는 모두 로그인 사용자 JWT를 확인하도록 바꿨습니다. CCTV 정기 분석은 비밀 헤더로만 실행됩니다. 세션이 만료되면 공지 화면은 요약 없이 공지 목록만 보여 줍니다.
- **다른 사람 기록 조회 차단**: 방역 도우미가 요청에 담긴 사용자 ID를 그대로 믿어서, 다른 사람의 방역 기록이 답변에 섞일 수 있었습니다. 지금은 JWT로 확인한 본인 기록만 조회합니다.
- **CCTV 분석 함수 인증**: 인증 없이 다른 사람 계정에 기록을 넣을 수 있던 CCTV 분석 함수에 사용자·카메라 소유자 확인과 정기 실행용 비밀 헤더를 추가했습니다.
- **사진 분석 범위 제한**: 본인이 올린 사진만 분석하도록 제한했습니다.

### 개인정보
- AI에 보내는 농장 정보를 **축종·두수로 한정**했습니다. 농장 주소와 축사 이름은 보내지 않습니다.

### AI 신뢰성
- **근거 기반 답변**: 제공된 기록·지침에 근거가 없으면 "제공된 자료로는 확인하기 어렵습니다"라고 답하도록 규칙을 넣었습니다. 답변 아래에는 참고한 지침 문서를 보여 줍니다.
- **진단 금지와 신고 안내**: 질병이 의심되는 질문에는 병명을 진단하지 않고 가축방역기관 신고와 수의사 상담을 안내합니다. 상담 화면에 참고용 안내와 신고 전화 링크를 항상 표시합니다.
- **우리 농장 맞춤 답변**: 방역 도우미가 우리 농장의 축종·두수, 오늘·이번 주·이번 달 체크리스트 완료 여부, 최근 7일 기록을 근거로 답합니다. 날짜는 한국 시간 기준입니다.
- **분야별 프롬프트**: "CCTV·방역일지 찾기"가 "준비 중"만 답하던 것을 고쳤습니다. 보상금이 아니라 기록 의무에 맞춘 전용 프롬프트를 쓰게 했습니다.
- **축종별 체크리스트**: 농장 축종과 관계없는 항목(예: 양계 농가의 LSD 방제)이 보이지 않게 했습니다.
- **오류 안내 구분**: AI 요청 한도 초과를 다른 오류와 구분해 안내합니다.

### AI 평가 체계
- 같은 질문 10개를 일반 Gemini(baseline)와 팜플 파이프라인(farmflow)에 각각 temperature 0.1·0.7로 물어 비교하는 평가 스크립트를 만들었습니다(`scripts/eval-ai.mjs`).
- 채점 기준표(`scripts/eval-rubric.md`)는 정확성·근거 제시·환각 억제·농장 맞춤성을 항목별 0~2점으로 매기고, 안전 문항은 합격/불합격으로 판정합니다.
- 채점자가 조건을 모르게 하는 블라인드 사본과, 나중에 조건을 맞춰 보는 정답 키를 자동으로 만듭니다.
- 데모 데이터는 정답이 정해지도록 설계했습니다. 예를 들어 3일 전 차량 소독 기록 하나와 오늘 소독 기록 하나를 일부러 비워 두었습니다.

### 기타
- 감염 전파 상담에 인근 지역 공지가 전달되지 않던 버그를 고쳤습니다.
- 타입 검사 에러 69개를 정리했습니다.
- Edge Function 공용 모듈(`supabase/functions/_shared/`)을 도입했습니다.
- 대시보드에서 손으로 만들어져 저장소에 없던 기본 테이블·RLS·벡터 검색 함수·스토리지 정책을 migration(`000_base_schema.sql`)으로 옮겨, 새 Supabase 프로젝트에서도 처음부터 세울 수 있게 했습니다. 공개 키로 누구나 읽고 쓸 수 있던 감염 전파 그래프 테이블도 잠갔습니다(`012_graph_rls.sql`).

## 7. 알려진 한계

- CCTV 제조사별 스냅샷 API는 아직 연동되지 않아, CCTV 자동 분류는 수동 테스트 모드로만 동작합니다.
- AI 답변은 참고용입니다. 법령 해석과 질병 판단은 반드시 관할 방역기관과 수의사에게 확인해야 합니다.

## 8. 저장소 구성

```
src/app/                 화면(expo-router 파일 기반 라우팅)
src/lib/                 인증, DB 접근, Edge Function 호출, 테마 등
supabase/functions/      Edge Functions(Deno). _shared/는 공용 모듈
supabase/migrations/     DB 마이그레이션(번호 순서대로 적용)
supabase/seed/           평가용 데모 데이터(demo.sql: 농장 기록, graph-demo.sql: 감염 전파 그래프)
scripts/                 공지 크롤러, 문서 적재, AI 평가 스크립트·질문·채점 기준
.github/workflows/       정기 작업(공지 크롤링, 일일 푸시, keep-alive)
SETUP.md                 새 Supabase 프로젝트 구축 순서
DEVLOG.md                작업 기록
```
