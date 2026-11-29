# 새 Supabase 프로젝트로 FarmFlow 세우기

새 Supabase 프로젝트를 만들고 DB, 시크릿, Edge Function, 지침 문서, 데모 데이터, Vercel까지 처음부터 연결하는 순서입니다. 위에서부터 차례대로 하면 됩니다. 처음 하면 문서 적재를 빼고 1~2시간 정도 걸립니다.

> 화면 메뉴 이름은 Supabase·Vercel 대시보드가 바뀌면 조금 다를 수 있습니다. 비슷한 이름을 찾으면 됩니다.

## 0. 준비물

| 준비물 | 확인 방법 |
|---|---|
| Node.js 20.19.4 이상 | `node -v` |
| 저장소 클론과 패키지 설치 | `npm install` |
| Supabase 계정 | https://supabase.com |
| Gemini API 키 | 아래 [3. 시크릿](#3-edge-function-시크릿-설정) 표 참고 |
| (배포할 때) Vercel 계정, GitHub 저장소 관리자 권한 | |

Supabase CLI는 따로 설치하지 않고 `npx supabase ...`로 씁니다.

---

## 1. Supabase 프로젝트 만들기

1. Supabase 대시보드에서 **New project**를 누릅니다.
   - Region: **Northeast Asia (Seoul)**
   - Database Password: 만든 비밀번호를 따로 적어 둡니다(나중에 DB에 직접 접속할 때 필요).
2. 프로젝트가 만들어지면(2~3분) 아래 값을 메모합니다.

| 값 | 위치 | 어디에 쓰나 |
|---|---|---|
| Project URL (`https://<ref>.supabase.co`) | Project Settings → API (또는 Data API) | Vercel, GitHub Actions, 문서 적재 |
| Project ref (URL의 `<ref>` 부분) | 위 URL에서 | 함수 배포 명령 |
| **publishable** 키 (`sb_publishable_...`) | Project Settings → API Keys → **Publishable and secret API keys** 탭 | `.env`·Vercel의 `EXPO_PUBLIC_SUPABASE_ANON_KEY`, GitHub Actions `SUPABASE_ANON_KEY` |
| **secret** 키 (`sb_secret_...`) | 같은 탭 (Reveal로 표시) | GitHub Actions, 문서 적재 (**절대 공개 금지**) |

> **새 형식 키(publishable·secret)를 씁니다.** Supabase는 legacy JWT 키(`anon`·`service_role`, `eyJ...`)를 지원 종료할 예정입니다(문서 기준 2027년 초). 변수·시크릿 이름은 예전 그대로(`..._ANON_KEY`, `..._SERVICE_KEY`, `..._SERVICE_ROLE_KEY`) 두고 **값만** 새 키를 넣습니다.
>
> - publishable 키는 anon 키와 권한이 같습니다(RLS 그대로). 번들에 들어가는 공개 값입니다.
> - secret 키는 service_role 권한(RLS 우회)입니다. 브라우저 User-Agent로 보내면 Supabase가 401로 거절합니다.
> - 새 키는 JWT가 아니므로 `apikey` 헤더로 보냅니다. `Authorization: Bearer`에는 로그인 사용자의 JWT만 넣습니다.
> - 앱(`.env`·Vercel)과 keep-alive·scrape-notices는 legacy 키 값으로 바꿔도 동작합니다(Legacy API Keys 탭이 켜져 있는 동안). 단 `send-push`는 legacy service_role 키를 받지 않았습니다(2026-11-27 호출 확인. 함수 런타임의 `SUPABASE_SERVICE_ROLE_KEY`가 대시보드의 legacy 키와 다름). daily-push는 secret 키로만 씁니다.

### 1-1. 이메일 확인 끄기 (필수)

**Authentication → Sign In / Providers → Email**에서 **Confirm email을 끕니다.**

앱은 사용자가 입력한 아이디를 `<아이디>@farmflow.local`이라는 가짜 이메일로 바꿔서 가입시킵니다(`src/app/login.tsx`). 확인 메일을 받을 수 없으므로, 이 설정이 켜져 있으면 아무도 로그인하지 못합니다. Email provider 자체는 켜 둡니다.

---

## 2. DB 만들기 (migration 적용)

`supabase/migrations/`의 SQL 16개를 **번호 순서대로** 실행합니다.

```
000_base_schema.sql      ← 기본 테이블, RLS, 벡터 검색, 스토리지 버킷, 가입 트리거
001_graph_rag.sql ~ 011_push_subscriptions.sql
012_graph_rls.sql        ← 그래프 테이블 잠금
013_revoke_api_grants.sql ← 서버 전용 테이블(graph_*, legal_docs)·트리거 함수의 anon/authenticated 권한 회수
014_same_owner_links.sql  ← records·attachments가 다른 사용자의 축사·카메라·기록을 가리키지 못하게
015_private_quarantine_images.sql ← 사진 버킷 비공개(새 프로젝트는 000에서 이미 비공개)
```

### 방법 A: Supabase CLI로 한 번에 (추천, DB 비밀번호 불필요)

`npx supabase login`(4-1)을 먼저 해 둡니다. CLI가 임시 접속 역할을 만들어 들어가므로 DB 비밀번호를 묻지 않습니다.

```bash
npx supabase@latest link --project-ref <ref>
npx supabase@latest db push --remote        # 적용할 migration 목록을 보여 주고 확인을 받음
npx supabase@latest migration list --remote # Local·Remote 열이 000~015로 같으면 완료
```

- **`--remote`를 꼭 붙입니다.** 빼면 CLI가 로컬 Docker DB(127.0.0.1:54322)에 붙으려다 실패합니다(원격에는 아무것도 적용되지 않음).
- 적용 이력이 `supabase_migrations.schema_migrations`에 남으므로, 나중에 migration을 추가해도 같은 명령으로 새 것만 적용됩니다.
- brew로 설치한 `supabase`가 실행 중 죽는 경우가 있어 `npx supabase@latest`로 씁니다.

### 방법 B: SQL Editor에 붙여넣기

1. 대시보드 왼쪽 **SQL Editor** → **New query**
2. 터미널에서 파일 내용을 클립보드로 복사합니다(macOS).
   ```bash
   pbcopy < supabase/migrations/000_base_schema.sql
   ```
3. SQL Editor에 붙여넣고 **Run**을 누릅니다. "Success. No rows returned"가 나오면 다음 파일로 넘어갑니다.
4. `001` → `002` → … → `013`까지 같은 방법으로 반복합니다.

> 이 방법은 적용 이력이 남지 않습니다. 나중에 방법 A로 바꾸면 CLI가 000부터 다시 적용하려고 하니, 한 프로젝트에서는 한 방법만 쓰세요.
>
> 중간에 에러가 나면 멈추고 에러 메시지를 확인하세요. `000`, `012`, `013`은 다시 실행해도 괜찮지만, `009`와 `011`은 두 번 실행하면 "policy already exists" 에러가 납니다(이미 적용된 것이므로 무시하고 다음으로 넘어가면 됩니다).

### 방법 C: psql로 한 번에

psql이 설치돼 있다면 대시보드 상단 **Connect** 버튼에서 연결 문자열(URI)을 복사해 한 번에 적용할 수 있습니다.

```bash
DB_URL='postgresql://postgres.<ref>:<DB비밀번호>@...pooler.supabase.com:5432/postgres'
for f in supabase/migrations/*.sql; do
  echo "== $f"; psql "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$f" || break
done
```

### 적용 확인

SQL Editor에서 실행합니다.

```sql
select table_name from information_schema.tables
where table_schema = 'public' order by 1;
```

다음 11개가 보이면 됩니다: `attachments`, `barns`, `cameras`, `graph_edges`, `graph_nodes`, `legal_docs`, `notices`, `notifications`, `profiles`, `push_subscriptions`, `records`

**Storage** 메뉴에 `quarantine-images` 버킷(비공개, Public 꺼짐)도 생겨 있어야 합니다. 앱은 서명 URL로 사진을 보여 줍니다(015, 2026-11-29).

RLS와 권한도 확인합니다. 대시보드에서 "Enable RLS on new tables automatically"나 "Grant API access to new tables automatically"를 켰든 껐든 결과는 같아야 합니다.

```sql
select c.relname,
       c.relrowsecurity as rls,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       (select count(*) from aclexplode(c.relacl) a
         where a.grantee in ('anon'::regrole, 'authenticated'::regrole)) as api_grants
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
order by 1;
```

- 11개 모두 `rls`가 `true`
- `graph_edges`, `graph_nodes`, `legal_docs`는 `policies` 0, `api_grants` 0 (서버 전용, service_role만 접근)
- 나머지 8개는 `policies` 1 이상(`profiles` 3, `notifications` 2), `api_grants` 16 (접근 제한은 RLS가 담당)

CLI로는 `npx supabase@latest db advisors --remote --type security`로 Supabase 보안 점검을 돌릴 수 있습니다. `get_subgraph`의 `function_search_path_mutable` 경고 하나만 남는 게 현재 정상입니다(실행 권한이 service_role뿐이라 위험도 낮음).

> migration을 실제 프로젝트에 넣기 전에 로컬에서 먼저 돌려 볼 수 있습니다: `npm run test:db`
> (PGlite라는 메모리 Postgres에 000~015와 seed를 적용하고 RLS를 점검합니다. 네트워크에 아무것도 보내지 않습니다.)

---

## 3. Edge Function 시크릿 설정

**Edge Functions → Secrets**(또는 Project Settings → Edge Functions)에서 이름과 값을 넣고 저장합니다.

> `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`(새 키, JSON), `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`(legacy)는 Supabase가 모든 함수에 **자동으로 넣어 줍니다.** 직접 만들지 마세요(`SUPABASE_`로 시작하는 이름은 설정할 수도 없습니다). 함수는 `_shared/auth.ts`의 `secretKey()`·`publishableKey()`로 새 키를 먼저 쓰고, 없을 때만 legacy로 넘어갑니다.

| 이름 | 필수/선택 | 없으면 어떻게 되나 | 발급처 | 걸리는 시간 |
|---|---|---|---|---|
| `GEMINI_KEY` | **필수** | 모든 AI 기능이 서버 오류로 실패합니다. Q&A 5개 카테고리 전부, 사진으로 방역일지 자동 채우기, 실시간 공지 요약, CCTV 분석이 안 됩니다. 기록 작성·체크리스트·공지 목록 같은 AI 아닌 기능은 정상입니다. | [Google AI Studio](https://aistudio.google.com) → Get API key | 즉시(몇 분) |
| `YSAI_API_KEY` | 권장 | 교내 LLM(Yonsei LLM) 키(`sk-...`). 없으면 체인에서 교내 LLM을 건너뛰고 Gemini부터 씁니다. Gemini 무료 등급은 **모델별 하루 20건**뿐이라 사실상 필요합니다. | 연세대 교내 LLM 포털 | 즉시 |
| `LLM_TEXT_CHAIN` | 선택 | 텍스트(Q&A 4종·공지 요약) 공급자 순서. 비우면 `ysai:solar-open2,gemini:gemini-3.5-flash-lite,gemini:gemma-4-31b-it`. `공급자:모델`을 쉼표로 적고, 이 값만 바꾸면 **재배포 없이** 순서·모델이 바뀝니다. 3.6·3.8-flash는 무료 한도가 작아 기본 체인에서 뺐습니다. | 직접 입력 | 즉시 |
| `LLM_VISION_CHAIN` | 선택 | 이미지(사진 방역일지·CCTV 분석). 비우면 `ysai:gemma4-31b,gemini:gemma-4-31b-it,gemini:gemini-3.5-flash-lite` | 직접 입력 | 즉시 |
| `LLM_AUDIO_CHAIN` | 선택 | 음성(받아쓰기). Gemini만 받습니다. 비우면 `gemini:gemini-3.5-flash-lite`(Gemini API의 gemma는 음성 입력을 받지 않음) | 직접 입력 | 즉시 |
| `LLM_TIMEOUT_MS` | 선택 | 한 번 호출의 시간 제한. 비우면 20000(20초). 대체 조건은 429·500·502·503·504·시간 초과·연결 오류이고, 400·401·403·404는 대체하지 않습니다. | 직접 입력 | 즉시 |
| `LLM_TIMEOUT_MS_GEMMA` | 선택 | Gemini API의 `gemma-*` 모델만 적용하는 시간 제한. 비우면 45000(45초). 성공한 호출이 22.9~27.4초 걸려 20초로는 항상 시간 초과였습니다(2026-11-28). 텍스트 체인 최악의 경우 20+20+45 = 약 85초(함수 한도 150초 안). | 직접 입력 | 즉시 |
| `RAG_MIN_SIMILARITY` | 선택 | consultant 지침 검색에서 남길 최소 유사도(코사인). 비우면 0.68. consultant는 질문과 상관없이 항상 지침을 검색하고 이 값보다 낮은 조각은 버립니다. 평가 질문으로 정한 값입니다(관련 있는 질문 1위 0.707~0.827, 관련 없는 사료비 질문 0.626). | 직접 입력 | 즉시 |
| `YSAI_REASONING_EFFORT` | 선택 | solar 계열의 추론 단계. 비우면 `none`(추론 없음, 2~4초). `high`면 느려집니다. | 직접 입력 | 즉시 |
| `GEMINI_THINKING_LEVEL` | 선택 | Gemini thinking. 비우면 모델마다 가장 낮은 단계(3.5-flash-lite·3.6-flash·gemma는 `minimal`, 그 밖은 `low`, 2.5는 budget 0). gemma는 이 값과 상관없이 `minimal`입니다(`low`·`thinkingBudget`은 400). `default`면 모델 기본값(medium)인데, 호출마다 thinking 토큰이 1,000~1,500개 더 들고 2~16배 느렸으며 답이 잘리기도 했습니다(2026-11-27, 3.6-flash 측정). | 직접 입력 | 즉시 |
| `MAFRA_API_KEY` | 선택 | 검역본부 가축질병 발생정보를 못 가져옵니다. 감염경로 Q&A(`graph-rag`)는 "전국 가축질병 발생 현황" 없이 이동 기록만으로, 농장 컨설턴트(`consultant-rag`)는 인근 발생 정보 없이 답합니다. 실시간 공지(`realtime-notices`)의 질병 발생 목록이 비어서 홈·공지 화면에는 DB 공지만 보입니다. 에러는 나지 않습니다. | [농림축산식품 공공데이터포털](https://data.mafra.go.kr) 회원가입 → 가축질병 발생정보 API 인증키 신청 | 신청 후 발급. 보통 당일~1일 정도로 알려져 있으나 확인 필요 |
| `LAW_OC` | 선택 | 국가법령정보센터의 농식품부 법령해석례 검색을 건너뜁니다. 법령 Q&A(`legal-rag`)와 방역 Q&A(`defense-rag`)는 `legal_docs`에 넣은 지침 문서만으로 답하고, 실시간 공지의 법령 목록이 비어 있습니다. 에러는 나지 않습니다. | [국가법령정보 공동활용](https://open.law.go.kr) 회원가입 → OPEN API 사용 신청. 값은 가입한 이메일의 `@` 앞부분(OC) | 신청 후 승인 필요. 보통 1~2일 정도로 알려져 있으나 확인 필요 |
| `VAPID_PUBLIC_KEY` | 선택 (푸시 알림을 쓸 때 필수) | `send-push`가 알림을 보내지 못하고 응답의 `errors`에 구독마다 오류가 쌓입니다. 앱의 다른 기능에는 영향이 없습니다. | 직접 생성: `npx web-push generate-vapid-keys` (Public Key) | 즉시 |
| `VAPID_PRIVATE_KEY` | 선택 (위와 한 쌍) | 위와 같음 | 같은 명령의 Private Key | 즉시 |
| `CRON_SECRET` | 선택 | CCTV 분석(`analyze-snapshot`)의 스케줄 모드가 항상 401로 거절됩니다. 수동 모드(로그인 사용자가 본인 카메라 사진 분석)는 정상입니다. 참고로 제조사별 스냅샷 연동이 아직 TODO라 스케줄 모드는 지금도 카메라를 건너뛰기만 합니다. | 직접 생성: `openssl rand -hex 32` | 즉시 |
| `EVAL_KEY` | 선택 (평가를 돌릴 때 필수) | `consultant-rag`가 평가 옵션(`eval`)을 조용히 무시합니다. 일반 사용에는 영향이 없고, `scripts/eval-ai.mjs` 결과의 status가 `eval_ignored`로 찍힙니다. | 직접 생성: `openssl rand -hex 32` | 즉시 |

### 3-1. 생성 모델 한도와 체인 (2026-11-28 기준)

AI 기능은 교내 LLM을 먼저 쓰고, 실패(429·5xx·시간 초과·연결 오류)하면 Gemini로 넘어갑니다. Gemini 무료 등급은 한도가 작아서, 교내 LLM 키(`YSAI_API_KEY`)가 없으면 시연 중에도 금방 막힙니다.

한도는 AI Studio 무료 등급 값입니다(2026-11-28, Rate limit 화면). RPM = 분당 요청, TPM = 분당 입력 토큰, RPD = 하루 요청.

| 모델 (공급자:ID) | 쓰는 곳 (체인 순서) | RPM | TPM | RPD | 확인한 내용 |
|---|---|---|---|---|---|
| `ysai:solar-open2` | 텍스트 1순위 | - | - | - | 한도는 매뉴얼에 없음. 학교 밖(Supabase 서울)에서 접속됨. 2~5초. 32,768토큰(입력+출력). 한국어 약 2자당 1토큰 |
| `ysai:gemma4-31b` | 이미지 1순위 | - | - | - | 한도는 매뉴얼에 없음. 이미지 입력 정상. 1~3초 |
| `gemini:gemini-3.5-flash-lite` | 텍스트 2순위, 이미지 3순위, 음성 1순위 | 15 | 250K | 500 | thinking `minimal` 지원(생각 토큰 0). 음성(WAV) 입력 정상. 1~3초 |
| `gemini:gemma-4-31b-it` | 텍스트 3순위, 이미지 2순위 | 30 | **16K** | 14,400 | 입력 262,144·출력 32,768토큰. thinking은 `minimal`만 지원(`low`·`thinkingBudget`은 400). 이미지 정상, **음성 입력 불가**(400). 성공 시 23~27초라 시간 제한 45초. 과부하(503)가 잦음(2026-11-28 호출 11번 중 4번 성공, 나머지 503). system instruction은 503으로 확인 못 함(앱은 쓰지 않음). TPM이 16K라 consultant(약 1.2K토큰)·사진(약 1.3K토큰) 기준 분당 10여 건까지 |
| `gemini:gemini-3.6-flash` | 자동 체인에서 제외 | 5 | 250K | **20** | 하루 20건이라 뺐다(11/27~28 Q&A가 429로 막힌 원인). 시크릿으로 체인에 넣을 수는 있음 |
| `gemini:gemini-3.8-flash` | 자동 체인에서 제외 | 5 | 250K | **20** | 11/27 내내 과부하(503) |
| `gemini:gemini-3.1-flash-lite` | 체인에 없음(후보) | 15 | 250K | 500 | 3.5-flash-lite와 한도가 같다. 3.5-flash-lite가 막힐 때 시크릿으로 넣을 수 있는 후보(기능은 확인 안 함) |
| `gemini:gemini-embedding-001` | 지침 검색 임베딩(적재·질의) | 100 | **30K** | **1,000** | 지침 적재(`ingest-legal.mjs`)는 분당 24K토큰·90건 예산으로 조절한다(5-3). 질의 임베딩은 Q&A마다 1건 |
| `gemini:gemini-embedding-2` | 쓰지 않음 | 100 | 30K | 1,000 | 바꾸려면 저장된 청크를 모두 다시 임베딩해야 한다(질의와 같은 모델이어야 검색됨) |

- Gemini 한도는 프로젝트 단위, 모델별로 따로 셉니다. 하루 한도는 태평양 시간 자정(한국 17:00)에 초기화됩니다.
- 대체 경로의 하루 용량: 텍스트는 3.5-flash-lite 500건 + gemma 14,400건, 이미지는 gemma 14,400건 + 3.5-flash-lite 500건(둘이 3.5-flash-lite 500건을 나눠 씀), 음성은 3.5-flash-lite 500건입니다.
- 지금 어떤 모델이 답하는지는 함수 로그로 봅니다: `npx supabase@latest logs --remote --search llm_usage --since 1h`. 응답의 `provider`·`model`·`modelFallback`에도 남습니다.

VAPID 키 만들기:

```bash
npx web-push generate-vapid-keys
# Public Key  → VAPID_PUBLIC_KEY (시크릿)  +  EXPO_PUBLIC_VAPID_PUBLIC_KEY (Vercel, 6단계)
# Private Key → VAPID_PRIVATE_KEY (시크릿에만. 절대 EXPO_PUBLIC_로 두지 말 것)
```

> 비밀 키(Gemini, secret 키, VAPID private 등)는 **절대 `EXPO_PUBLIC_*` 환경변수로 두지 마세요.** `EXPO_PUBLIC_*` 값은 웹 번들에 그대로 들어가 누구나 볼 수 있습니다.

---

## 4. Edge Function 배포

### 4-1. CLI 로그인 (처음 한 번)

```bash
npx supabase login      # 브라우저가 열리면 로그인 → 터미널로 돌아옴
```

### 4-2. 배포

저장소 루트에서 실행합니다. `<ref>`는 1단계에서 메모한 Project ref입니다.

```bash
REF=<ref>
for fn in ai-assist consultant-rag legal-rag defense-rag graph-rag realtime-notices register-push send-push analyze-snapshot; do
  npx supabase functions deploy "$fn" --project-ref "$REF" || break
done
```

- 기본 설정(`verify_jwt` 켜짐)으로 배포합니다. 게이트웨이는 `apikey`·`Authorization`이 둘 다 없으면 막고(`UNAUTHORIZED_NO_AUTH_HEADER`), 사용자 JWT는 서명을 확인하지만, 새 키(publishable·secret)는 `apikey` 헤더로만 와도 그대로 통과시킵니다(2026-11-27 호출 확인). 그래서 게이트웨이를 **인증 수단으로 보지 않고** 모든 함수가 함수 안에서 직접 인증합니다.
  - 로그인이 필요한 함수: `_shared/auth.ts`의 `requireUser`/`getUserId`가 `auth.getUser`로 사용자 JWT를 확인합니다. API 키만 보낸 요청은 401입니다.
  - `send-push`: 요청의 `apikey`(또는 Bearer)가 프로젝트 secret 키와 정확히 같을 때만 동작합니다.
- Docker 관련 에러가 나면 명령 끝에 `--use-api`를 붙여 다시 실행합니다(서버에서 번들링).
- `supabase/config.toml`이 없어서 "config not found" 같은 경고가 나올 수 있는데, 배포에는 문제없습니다.

배포 확인: 대시보드 **Edge Functions** 목록에 9개가 보이면 됩니다. 로그인 없이 호출하면 401이 나와야 정상입니다.

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST "https://$REF.supabase.co/functions/v1/consultant-rag"
# → 401
```

### 4-3. CCTV 스케줄 모드를 쓸 경우

`analyze-snapshot`을 주기적으로 부를 때는 publishable 키(게이트웨이 통과용)와 `x-cron-secret`을 같이 보냅니다. 본문은 비워 둡니다.

```bash
curl -X POST "https://$REF.supabase.co/functions/v1/analyze-snapshot" \
  -H "apikey: <publishable 키>" \
  -H "x-cron-secret: <CRON_SECRET 값>"
```

---

## 5. 방역 지침 문서 넣기 (RAG용)

법령 Q&A, 방역 Q&A, 농장 컨설턴트는 `legal_docs` 테이블에서 지침을 검색합니다. **이 테이블이 비어 있으면** 세 기능이 근거 없이 "제공된 자료로는 확인하기 어렵습니다"라고 답하는 일이 많아집니다.

### 5-1. 문서 준비

농림축산식품부 누리집(mafra.go.kr)에서 "긴급행동지침" 또는 "SOP"를 검색해 공개된 가축전염병 긴급행동지침을 내려받습니다. 예: 아프리카돼지열병, 구제역, 고병원성 조류인플루엔자.

- 형식: `.pdf`, `.docx`, `.txt`, `.md`
- **HWP는 바로 넣을 수 없습니다.** 한글 프로그램에서 "다른 이름으로 저장 → PDF"로 바꿔서 넣습니다.
- 스캔한 이미지 PDF(글자를 마우스로 선택할 수 없는 PDF)는 글자가 추출되지 않아 건너뜁니다.

### 5-2. 미리보기 (키 없이)

```bash
node scripts/ingest-legal.mjs --dry-run ~/Downloads/ASF_SOP.pdf
```

추출된 글자 수, 청크 개수, 청크 샘플 2개, 그리고 **source로 저장될 제목**이 나옵니다. 한글이 깨지지 않았는지 확인합니다. PDF는 쪽마다 반복되는 머리말·쪽 번호, 목차 점선 줄, 세로로 쪼개진 장 탭 글자를 자동으로 지웁니다.

#### 농가에 필요한 장·절만 넣기 (`--sections`)

SOP에는 방역기관 내부 업무(시료채취, 살처분, 초소 운영 등)도 많이 들어 있습니다. `scripts/sop-sections.json`에 문서별로 넣을 장·절과 제목(`title`)을 정해 두었고, 다음처럼 쓰면 됩니다.

```bash
node scripts/ingest-legal.mjs --dry-run --sections scripts/sop-sections.json ../sop-docs/*
```

절마다 포함/제외, 인쇄 쪽 범위, 청크 수가 표로 나옵니다. 넣을 절을 바꾸려면 json에서 해당 절의 `include`를 바꿉니다. 새 문서를 추가할 때는 목차의 장·절과 쪽 번호를 순서대로 적고, `pageOffset`(PDF 쪽 − 인쇄된 쪽 번호)을 넣습니다. 실행하면 본문의 쪽 번호와 맞는지 자동으로 확인해 줍니다.

### 5-3. 적재

키는 화면과 셸 기록에 남지 않게 `read -s`로 넣습니다(붙여넣고 Enter, 화면에 안 보임). 아래는 macOS 기본 셸(zsh) 문법입니다.

```bash
export SUPABASE_URL=https://<ref>.supabase.co
read -s "SUPABASE_SERVICE_KEY?secret 키(sb_secret_): " && export SUPABASE_SERVICE_KEY && echo
read -s "GEMINI_KEY?Gemini 키: " && export GEMINI_KEY && echo

# 설정 파일로 여러 문서를 한 번에 (제목은 설정의 title)
node scripts/ingest-legal.mjs --sections scripts/sop-sections.json ../sop-docs/*

# 문서 하나를 제목을 정해서
node scripts/ingest-legal.mjs --title "아프리카돼지열병 긴급행동지침(SOP)" ~/Downloads/ASF_SOP.pdf
```

- source(문서 제목)는 `--title` → 설정의 `title` → PDF 메타데이터 제목 → 파일명 순으로 정합니다. 앱의 "참고한 지침"과 AI 답변의 출처 표시에 그대로 보입니다.
- 임베딩은 청크 20개씩 묶어서(`batchEmbedContents`) 요청하고, 묶음마다 바로 저장합니다. 묶음 크기는 `--batch-size`(1~100)로 바꿀 수 있습니다.
- 임베딩 무료 한도(`gemini-embedding-001`: 분당 100건, **분당 토큰 30K**, 하루 1,000건, 3-1 표)에 걸리지 않게 최근 1분 동안 보낸 양을 세어 기다립니다. 기본 예산은 분당 24,000토큰(`--tpm`)과 90건(`--rpm`)이고, 청크 하나를 요청 하나로 셉니다. 토큰은 글자 수 ÷ 1.3으로 넉넉하게 어림합니다(500자 청크 ≈ 385토큰, 20개 묶음 ≈ 7.7K).
- `--dry-run` 끝에 예상 토큰과 걸리는 시간이 나옵니다. 농가용 장·절 5개 문서(639청크)는 약 24.7만 토큰, 약 11분입니다. 청크가 900개를 넘으면 하루 한도 경고가 나오는데, 그럴 때는 다음 날 같은 명령으로 이어서 넣으면 됩니다.
- **중간에 멈춰도 같은 명령을 다시 실행하면 이어서 넣습니다.** DB에 이미 있는 청크(같은 source, 같은 내용)는 건너뜁니다. 요청 한도(429)에 걸리면 기다렸다가 다시 시도하고, 하루 한도라면 다음 날 다시 실행하면 됩니다.
- 다 넣은 뒤에는 이번 결과에 없는 예전 청크(절 선택을 바꿨을 때 등)와 중복 청크를 지웁니다. 지우지 않으려면 `--append`.

확인:

```sql
select source, count(*) from legal_docs group by source order by 1;
```

2026-11-28 적재 결과(농가용 장·절, `scripts/sop-sections.json`): 구제역 151, 조류인플루엔자 274, 아프리카돼지열병 138, 아프리카돼지열병 중점방역관리지구 방역시설 기준 1, 럼피스킨 116, 살처분 보상금 감액 기준 3, 합계 683청크(약 11분).

- PDF 추출 결과에 NUL(U+0000) 같은 제어 문자가 있으면 Postgres가 저장을 거부합니다("unsupported Unicode escape sequence"). 적재 스크립트가 청크를 만들기 전에 지웁니다.
- 실패해도 저장된 묶음은 남으므로, 같은 명령을 다시 실행하면 나머지만 넣습니다.

---

## 6. 데모 데이터 넣기

### 6-1. 데모 계정 만들기

1. **Authentication → Users → Add user → Create new user**
   - Email: `demo@farmflow.local` (앱에서는 아이디 `demo`로 로그인)
   - Password: 데모용 비밀번호
   - **Auto Confirm User**에 체크
2. 목록에서 방금 만든 사용자의 **UID**를 복사합니다.

> 이 계정은 로그인 화면에 공개됩니다. 실제 농가 정보나 개인정보를 넣지 마세요.

### 6-2. 농장 기록 seed (`supabase/seed/demo.sql`)

1. `demo.sql`의 `demo_user uuid := '00000000-...'` 부분을 복사한 UID로 바꿉니다(저장소에는 커밋하지 마세요).
2. 파일 전체를 SQL Editor에 붙여넣고 Run을 누릅니다.
3. 결과의 NOTICE(메시지)에 평가 정답이 나옵니다.
   - `q03 정답: 차량 기록이 없는 날 = YYYY-MM-DD`
   - `q01 정답: 오늘(...) 미완료 필수 항목 = ...`

> 기록 날짜가 "실행일 기준 최근 7일"로 만들어지므로 **평가 직전에 다시 실행**하세요. 여러 번 실행해도 데모 계정 데이터만 지우고 새로 넣습니다.

### 6-3. 감염 전파 그래프 seed (`supabase/seed/graph-demo.sql`)

UID를 바꿀 필요 없이 파일 전체를 SQL Editor에서 실행합니다. 확인:

```sql
select distinct from_name, relation_type, to_name from get_subgraph(3);
-- 5행: 확진 농장(여주 ASF)과 연결된 사료차·컨설턴트, 그 차량이 들른 데모 농장 등
```

> `get_subgraph`는 최근 14일 이벤트만 봅니다. 14일이 지나면 다시 실행하세요.

### 6-4. 앱에 데모 계정 표시

`src/lib/demo-account.ts`에 값을 채웁니다.

```ts
export const DEMO_ACCOUNT = {
  id: 'demo',
  password: '<6-1에서 정한 비밀번호>',
};
```

---

## 7. Vercel 환경변수와 배포

### 7-1. 환경변수

Vercel 프로젝트 → **Settings → Environment Variables**에 넣습니다(Production, Preview 둘 다).

| 이름 | 값 |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | publishable 키 (`sb_publishable_...`). 이름은 예전 그대로 |
| `EXPO_PUBLIC_VAPID_PUBLIC_KEY` | VAPID Public Key (푸시를 안 쓰면 비워도 됨. 그러면 푸시 구독만 동작하지 않음) |

이 세 개 말고는 넣지 않습니다. 특히 `EXPO_PUBLIC_GEMINI_KEY`는 더 이상 쓰지 않으니 남아 있다면 **삭제**합니다.

### 7-2. 배포

- 처음이면 **Add New → Project**에서 GitHub 저장소를 가져옵니다. 빌드 설정은 `vercel.json`(`npx expo export --platform web`, 출력 `dist`)을 그대로 씁니다.
- 이미 있는 프로젝트면 환경변수를 바꾼 뒤 **Deployments → 최근 배포 → Redeploy**를 누릅니다. `EXPO_PUBLIC_*` 값은 빌드할 때 번들에 들어가므로 **다시 빌드해야 반영됩니다.**

로컬에서 확인하려면 저장소 루트에 `.env`(gitignore 대상)를 만들고 같은 세 값을 넣은 뒤 `npm run web`을 실행합니다.

### 7-3. GitHub Actions 시크릿 (공지 수집·푸시·keep-alive)

GitHub 저장소 → **Settings → Secrets and variables → Actions**

| 이름 | 값 | 쓰는 워크플로 |
|---|---|---|
| `SUPABASE_URL` | `https://<ref>.supabase.co` | 세 워크플로 모두 |
| `SUPABASE_ANON_KEY` | publishable 키 | keep-alive |
| `SUPABASE_SERVICE_KEY` | secret 키 | scrape-notices (공지 수집) |
| `SUPABASE_SERVICE_ROLE_KEY` | secret 키 (위와 같은 값) | daily-push (푸시) |
| `GEMINI_KEY` | Gemini 키 | scrape-notices (공지 요약) |
| `YSAI_API_KEY` | 교내 LLM 키(함수 시크릿과 같은 값). 없으면 Gemini부터 씁니다 | scrape-notices (공지 요약) |
| `LLM_TEXT_CHAIN`, `GEMINI_THINKING_LEVEL` | 선택. 함수 시크릿과 같은 의미 | scrape-notices |

넣은 뒤 **Actions** 탭에서 `Scrape Notices`를 **Run workflow**로 한 번 수동 실행하면 `notices` 테이블이 채워집니다.

---

## 8. 끝까지 확인하기

- [ ] 앱에서 새 아이디로 회원가입 → 바로 로그인됨 (안 되면 1-1의 Confirm email 확인)
- [ ] 농장 설정 완료 → 홈 화면으로 넘어감 (`profiles.farm_setup_done`)
- [ ] 축사 추가, 사진 찍어 방역 기록 저장 → Storage `quarantine-images/<UID>/`에 사진이 생김
- [ ] 기록 목록·상세에서 사진이 보임(서명 URL). 로그아웃 상태에서 사진 주소를 열면 거절됨
- [ ] 방역일지 자동 채우기(사진 분석) 동작 (`ai-assist`)
- [ ] Q&A 5개 카테고리가 모두 답함. 법령·방역·컨설턴트 답변에 "참고한 지침"으로 5단계에서 넣은 문서 제목이 보임
- [ ] 데모 계정으로 로그인 → 기록 7일치, 체크리스트 현황이 보임
- [ ] 컨설턴트에 "이번 주에 출입 차량 소독 기록이 빠진 날 있어?" → 6-2의 q03 날짜와 같음
- [ ] 감염경로 Q&A에 "우리 농장 근처 위험한 차량 있어?" → 사료차 경기81바1234 언급
- [ ] 공지 화면에 공지가 보임 (7-3의 Scrape Notices 실행 후)
- [ ] 로그아웃 상태에서 함수를 호출하면 401 (4-2의 curl)

## 자주 나는 문제

| 증상 | 원인과 해결 |
|---|---|
| 가입은 되는데 로그인이 안 됨 | 1-1의 Confirm email이 켜져 있음 |
| 농장 설정 저장이 안 됨 | 000 migration이 빠져 가입 트리거가 없음 → 2단계 확인 |
| 사진 업로드 실패 | `quarantine-images` 버킷이나 정책이 없음 → 000 다시 실행 |
| Q&A가 "로그인이 만료되었어요" | 함수의 JWT 확인 실패. Vercel의 publishable 키(`EXPO_PUBLIC_SUPABASE_ANON_KEY`)와 URL이 같은 프로젝트 것인지 확인 |
| Q&A가 "지금 연결이 어려워요" | 함수 배포가 안 됐거나 `GEMINI_KEY`가 없음 → Edge Functions → 해당 함수 → Logs 확인 |
| Q&A가 "지금 요청이 많아요" | Gemini 요청 한도 초과(429). 잠시 후 다시 시도 |
| 지침 근거가 안 나옴 | `legal_docs`가 비어 있음 → 5단계 |
| 감염경로 Q&A가 "관련 이동 기록이 없습니다" | 그래프 seed가 14일 지남 → 6-3 다시 실행 |
