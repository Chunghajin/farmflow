// consultant-rag 프롬프트 (순수 함수, 외부 import 없음)
// index.ts와 비교·평가 스크립트가 같은 프롬프트를 쓰도록 분리했다.
//
// 2026-11-28 보정 (교내 LLM solar-open2 비교 결과 반영)
//   1. 증상·신고 안내 규칙은 질문에 증상·폐사 표현이 있을 때만 넣는다. 아니면 "넣지 말 것"을 명시한다.
//      (solar가 증상과 무관한 질문에도 신고 안내를 붙였다)
//   2. 우선순위는 "보상금 감액 위험 %가 큰 필수 항목부터, 최대 3가지, 나머지는 한 줄"로 분명히 한다.
//      (solar가 미완료 9개를 모두 나열하고 10% 항목을 20%보다 먼저 썼다)
//   3. 근거가 없어 모른다고 답할 때는 문의처 안내까지만 쓰고 다른 내용을 덧붙이지 않게 한다.
//      (solar가 "확인하기 어렵습니다" 뒤에 무관한 체크리스트를 덧붙였다)
//      이 규칙만 넣었더니 근거가 있는 경감 기준까지 "없다"고 답해서(1차 보정), 질문 일부에만 근거가 있으면
//      있는 부분은 답하고 "자료에 있는 내용을 없다고 말하지 말 것"을 추가했다(2차 보정).
//   2-1. 우선순위 순서를 "20% → 10% → 표시 없는 필수"로 예를 들어 적었다(1차 보정에서 10% 항목을 건너뜀).
//   4. 번호는 ①②③만 쓰게 한다(두 모델 모두 "1."을 썼다).
//   5. 기록이 빠진 날은 물었을 때만 말하게 한다(solar가 묻지 않은 내용을 덧붙였다).
// 2026-11-28 3차 보정 = 평가용 고정 버전 (CONSULTANT_PROMPT_VERSION)
//   지침 683청크 적재 후 q05·q06·q10 확인에서 나온 후보 3개를 한 번만 고쳤다(반복 튜닝하지 않음).
//   6. 자료로 다 답했으면 "확인하기 어렵습니다"·문의처를 덧붙이지 않는다(q06이 정확히 답한 뒤 붙였다)
//   7. 지침 자료가 있으면 그 방법·주기·기준을 먼저 근거로 쓰고, 체크리스트는 농장의 미완료 항목을 연결할 때만 쓴다
//      (q10이 지침을 두고 체크리스트 위주로 답했다)
//   8. 답은 ①②③ 최대 3가지와 앞뒤 한두 문장. 자료 항목을 전부 나열하지 않는다(q05가 감액 기준 전체를 나열했다)
//   ※ 평가(scripts/eval-ai.mjs) 결과는 이 버전 기준이다. 평가가 끝날 때까지 규칙을 바꾸지 말고,
//     바꾸면 CONSULTANT_PROMPT_VERSION도 바꿀 것(응답 promptVersion, 평가 CSV prompt_version 열에 남는다).
// 2026-11-28 v2 (CONSULTANT_PROMPT_VERSION = 'v2-2026-11-28'). 평가용 고정 버전 결과(eval-20261128-112144)는 그대로 보존한다.
//   9. q03 오답 대응: 유형별로 최근 7일 중 기록이 빠진 날을 코드로 계산해(buildRecordGaps) "유형별 기록이 빠진 날" 섹션으로 넣고,
//      빠진 날을 물으면 그 섹션의 날짜를 그대로 말하게 했다(직접 세지 않게).
//      평가용 고정 버전에서 solar가 7일 표를 읽으며 "11/22·23 없음", "빠진 날 없음"으로 틀렸다(정답 11/25).
//      각 유형이 채우는 체크리스트 항목도 적는다(차량 기록 = '사료 차량 출입 기록'·'차량 하부 소독 실시').
// 2026-11-29 v3 (CONSULTANT_PROMPT_VERSION = 'v3-2026-11-29', Codex 검수 반영). 평가는 다시 돌리지 않았다.
//   평가 결과(eval-20261128-112144)는 평가용 고정 버전, q01·q03 재평가는 v2 기준이다. v3 답은 평가 결과와 직접 비교할 수 없다.
//   10. 진단 금지 규칙을 모든 질문에 항상 넣는다. 예전에는 증상 단어(SYMPTOM_RE)가 없으면 진단 금지 규칙이 빠지고
//       "신고 안내를 넣지 말 것"이 들어가서, 정규식이 못 잡는 증상 질문("잘 못 일어나요")에 진단을 막지 못했다.
//       신고·수의사 안내는 "증상·폐사·질병 의심과 관련된 질문일 때만"으로 모델이 판단하고,
//       정규식에 걸리면 "첫 문장에서 안내"만 덧붙인다.
//   11. 기록 조회 실패와 0건을 구분해 context에 적고, 조회 실패를 0건·미완료로 해석하지 말라고 한다.
//       KAHIS는 질문에 나온 지역 자료와 전국 자료를 따로 섹션으로 둔다(지역 자료가 없을 때 전국 자료가 지역 자료처럼 보였다).
// 2026-11-29 v4 (CONSULTANT_PROMPT_VERSION = 'v4-2026-11-29'). eval-fixed·v3 코드는 git 이력에 그대로 있다.
//   12. 지침만 묻는 질문(q06 "출입기록부에 뭘 적어야 해?")에도 오늘 미완료 체크리스트를 ①②③로 덧붙였다(v3).
//       규칙("체크리스트는 미완료 항목을 연결할 때만")만으로는 못 막아서, 질문이 우리 농장의 상태·기록·할 일을
//       물을 때만(asksAboutFarm) 체크리스트 현황과 최근 7일 기록을 context에 넣는다. 모델이 보지 못한 것은 붙일 수 없다.
//       못 잡는 질문은 체크리스트 없이 지침으로만 답한다(빠져도 안전한 쪽). 회귀 확인: scripts/eval-results/v4/
// 2026-11-29 v5 (CONSULTANT_PROMPT_VERSION = 'v5-2026-11-29'). v4 회귀 결과(scripts/eval-results/v4/)는 그대로 둔다.
//   13. v4가 q10("겨울철 특별방역기간에 소 농가가 매일 꼭 해야 할 방역은 뭐야?")을 지침 질문으로 분류해 체크리스트를 뺐다.
//       eval-questions.json의 q10 expected는 "우리 농장 체크리스트와 연결해 주면 가산점", 평가 기준에 농장 맞춤성이 있다.
//       농가가 할 일을 묻는 표현(매일·날마다·해야 할 방역·조치·일·것, 뭘·무엇을 해야)도 농장 질문으로 본다.
//       q06(뭘 적어야)·q07(며칠마다 갈아야)은 여전히 지침 질문이다.
//   14. 체크리스트 규칙("그 밖에 미완료:" 형식 포함)과 빠진 날 규칙은 그 자료가 context에 있을 때만 넣는다.
//       v4 q10이 체크리스트 없이 지침 항목에 "그 밖에 미완료:"를 붙였다. "그 밖에 미완료:"는 체크리스트 미완료 항목에만 쓰게 했다.
// 2026-11-29 v6 (CONSULTANT_PROMPT_VERSION = 'v6-2026-11-29'). v5 회귀 결과(scripts/eval-results/v5/)는 그대로 둔다.
//   15. q07(소독조 교체 주기): 정답 문장(구제역 SOP 2.10.6 "2~3일에 한 번씩 교체")이 든 청크가 지침 검색 상위 3개 밖이었다.
//       검색 개수를 3 → 5로 늘렸다(index.ts VECTOR_MATCH_COUNT). 길이 상한은 아래 PROMPT_LIMITS 참고.
//   16. q03처럼 묻지 않은 "그 밖에 미완료:" 목록이 길게(12개) 붙었다. 감액 비율이 큰 순으로 최대 3개만 쓰게 하고,
//       모델이 지키지 않아도 limitOtherIncomplete가 답에서 감액 순으로 다시 정렬해 3개로 자른다.
// 2026-11-29 v8 (CONSULTANT_PROMPT_VERSION = 'v8-2026-11-29'). v7은 Codex가 시도하고 v6로 되돌린 버전 이름이라 건너뛴다.
//   17. 체크리스트 감액 %를 시행령 [별표 2](2026.4.21)에 직접 해당하는 항목만 남겼다(_shared/checklist.ts).
//       미완료 정렬은 penaltyMinPct·byPenaltyPriority(체크리스트 화면·회귀 검사기와 같은 값), %가 없는 항목은 뒤로.
//       예시 문구를 "20% → 10%"에서 "10% → 5%"로 바꾸고, 표시가 없는 항목에 %를 붙이지 말라고 했다.
// 2026-11-29 v9 (CONSULTANT_PROMPT_VERSION = 'v9-2026-11-29'). v8 회귀 결과(scripts/eval-results/v8/)는 그대로 둔다.
//   18. v8 q04: 검색된 구제역 SOP 예찰 점검표 이름을 따라 "구제역 임상증상을 관찰"이라고 썼다(병명 연결).
//       자료 제목·점검표 이름에 병명이 있어도 증상을 병명과 연결하지 말라고 했다.
//   19. v6·v8 q03: 빠진 날 답에 "그 밖에 미완료:"·지난 날 확인 불가·문의 안내가 붙었다. 빠진 날을 물으면 붙이지 말라고 했다.
//   20. v8 q05: 별표 2의 "100분의 60"을 "60가"로 옮겼다. 지침 글자는 _shared/grounding.ts normalizeLawText로 "60%"로 바꿔 넣는다(index.ts).
// 2026-11-30 v10 (CONSULTANT_PROMPT_VERSION = 'v10-2026-11-30'). v9 회귀 결과(scripts/eval-results/v9/)는 그대로 둔다.
//   21. 보상금 질문(QA, q11 "닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?")에서 발생 농가 감액(별표 2 제2호나목)과
//       신고 지연 단계·미신고를 빠뜨리고, 신고 기준일을 정하는 폐사율 기준을 감액 비율처럼 설명했다.
//       보상금을 물으면(asksAboutCompensation) 지침 검색을 COMPENSATION_QUERIES로 더 돌려 합치고(index.ts),
//       위 두 가지를 빠뜨리지 말고 폐사율 기준을 감액 비율로 쓰지 말라는 규칙을 넣는다. 숫자는 넣지 않는다(근거는 legal_docs).
// 길이 상한 (교내 LLM 32,768토큰, 한국어 약 2자당 1토큰)
//   질문 1,000자, 기록 제목 40자, 하루 기록 20건(나머지 "외 n건"), 프롬프트 전체 24,000자(약 12k 토큰).
//   전체가 넘으면 7일 기록 → 지침 순으로 줄인다. 보통은 2~4천 자다.

// 이력: 'eval-fixed-2026-11-28'(평가용 고정, 3차 보정) → 'v2-2026-11-28'(유형별 빠진 날) → 'v3-2026-11-29'(진단 금지 항상, 조회 실패·전국 자료 구분)
//       → 'v4-2026-11-29'(농장 상태·할 일을 물을 때만 체크리스트·기록) → 'v5-2026-11-29'(할 일 표현 추가, 자료 있을 때만 해당 규칙)
//       → 'v6-2026-11-29'(지침 5개, "그 밖에 미완료" 최대 3개) → 'v8-2026-11-29'(별표 2 감액 %)
//       → 'v9-2026-11-29'(자료 제목의 병명 연결 금지, 빠진 날 답에 덧붙임 금지)
//       → 'v10-2026-11-30'(보상금 질문: 발생 농가 감액·신고 지연 단계·미신고 포함, 폐사율 기준은 감액 비율 아님)
export const CONSULTANT_PROMPT_VERSION = 'v10-2026-11-30';

// 질문이 우리 농장의 상태·기록·할 일을 묻는가 (체크리스트 현황·최근 7일 기록을 context에 넣을지 정한다)
// '농장'만으로는 보지 않는다("농장 출입기록부에는 뭘 적어야 해?"는 지침 질문). '안 한'은 넣고 '안 지키면'은 안 걸리게 한다.
// v5: 농가가 할 일을 묻는 표현(매일, 해야 할 방역·조치, 뭘 해야)도 넣는다(q10). '뭘 적어야'·'갈아야'는 지침 질문으로 남긴다.
const FARM_STATE_RE = /(우리|저희|내\s*농장|오늘|어제|이번\s*(주|달)|지난\s*(주|달)|아직|못\s*한|안\s*한|미완료|완료|빠진|빠졌|누락|할\s*일|현황|했는지|했나|했어|우선\s*순위|뭐부터|먼저\s*해야|매일|날마다|해야\s*할\s*(방역|조치|일|것)|(뭘|무엇을)\s*해야)/;
export function asksAboutFarm(question: string): boolean {
  return FARM_STATE_RE.test(question);
}

// promptChars: v6에서 24,000 → 16,000자. 대체 모델 Gemini API gemma-4-31b-it의 분당 토큰 한도가 16K라서,
//   보수적으로 1.3자당 1토큰(scripts/ingest-legal.mjs estimateTokens와 같은 기준)으로 잡아도
//   16,000자 ≈ 12.3K 토큰 + 출력 최대 1,524토큰(500 + 생각 여유 1,024) ≈ 13.8K로 한 번의 호출이 한도 안에 든다.
//   실제 프롬프트는 2026-11-29 v6 회귀에서 q01~q10 최대 약 6천 자였다(DEVLOG). 넘으면 7일 기록 → 지침 순으로 줄인다.
export const PROMPT_LIMITS = {
  questionChars: 1000,
  recordTitleChars: 40,
  recordsPerDay: 20,
  promptChars: 16000,
  otherIncomplete: 3,     // "그 밖에 미완료:" 최대 개수
} as const;

// 보수적 토큰 추정(1.3자당 1토큰). 로그·한도 확인용
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 1.3);
}

// 답의 "그 밖에 미완료: a, b, …" 목록을 감액 비율이 큰 순(priorityTitles 순서)으로 다시 정렬해 max개로 자른다.
// priorityTitles: 체크리스트 항목 이름을 우선순위 순으로(감액 % 큰 것 → 필수 → 그 밖). 괄호·가운뎃점·공백 차이는 무시한다.
// 목록에 없는 이름은 뒤로 보낸다. 목록이 비면 그 줄의 "그 밖에 미완료:" 부분을 지운다.
export function limitOtherIncomplete(answer: string, priorityTitles: string[], max: number = PROMPT_LIMITS.otherIncomplete): string {
  const norm = (t: string) => t.replace(/\([^)]*\)/g, '').replace(/[\s·,.]/g, '');
  const rank = (item: string) => {
    const n = norm(item);
    const i = priorityTitles.findIndex((t) => { const m = norm(t); return m === n || m.includes(n) || n.includes(m); });
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return answer.replace(/그\s*밖에\s*미완료\s*:\s*([^\n]*)/g, (_all, list: string) => {
    // 끝의 "입니다."·"." 는 떼어 두었다가 마침표만 다시 붙인다
    const tail = /\s*(입니다|이에요|예요)?\s*([.。])?\s*$/.exec(list);
    const body = tail ? list.slice(0, tail.index) : list;
    const period = tail?.[2] ? '.' : '';
    const items = body.split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
    const kept = items.map((x, i) => ({ x, i, r: rank(x) })).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, max).map((o) => o.x);
    return kept.length ? `그 밖에 미완료: ${kept.join(', ')}${period}` : '';
  });
}

export function clampQuestion(q: unknown): string {
  const s = typeof q === 'string' ? q.trim() : '';
  return s.length > PROMPT_LIMITS.questionChars ? s.slice(0, PROMPT_LIMITS.questionChars) + '…' : s;
}

// 하루 기록 한 줄: "소독(축사 소독), 차량(사료차 출입)" — 제목 40자, 20건까지
export function formatDayItems(items: { type: string; title: string | null }[]): string {
  const cut = (t: string) => (t.length > PROMPT_LIMITS.recordTitleChars ? t.slice(0, PROMPT_LIMITS.recordTitleChars) + '…' : t);
  const shown = items.slice(0, PROMPT_LIMITS.recordsPerDay).map((r) => `${r.type}(${cut(r.title ?? '')})`);
  const rest = items.length - shown.length;
  return shown.join(', ') + (rest > 0 ? ` 외 ${rest}건` : '');
}

// 가축 증상·폐사를 묻는 질문인가 (걸리면 신고 안내를 "첫 문장에서" 하라고 덧붙인다. 진단 금지 규칙은 이것과 상관없이 항상 들어간다)
// "의심축 신고 지연" 같은 제도 질문에는 걸리지 않게 '의심'은 '의심돼·의심되·의심스러'만 보고, '아프'는 '아프리카(돼지열병)'를 뺀다
const SYMPTOM_RE = /(증상|폐사|죽었|죽어|죽는|죽은|아파|아픈|아프(?!리카)|열이|고열|발열|기침|콧물|설사|침을|침 흘|침흘|물집|수포|결절|혹이|절뚝|파행|식욕|안 먹|못 먹|쓰러|유산|의심돼|의심되|의심스러|이상해|이상한|이상 증|숨을|호흡)/;
export function mentionsSymptom(question: string): boolean {
  return SYMPTOM_RE.test(question);
}

// 보상금·감액·신고 지연을 묻는 질문인가 (v10). 걸리면 별표 2 조항을 더 찾고(COMPENSATION_QUERIES·COMPENSATION_KEYWORDS) 보상금 규칙을 넣는다
// 2026-11-30: 처음엔 보상금·감액·"살처분 … 받/얼마/보상"만 봐서 "신고를 늦게 하면 어떻게 돼?", "신고 안 하면 보상 못 받아?"
// 같은 신고 지연 질문에서 꺼졌다 → 보상(을/못/덜/받), 신고 지연(신고 … 늦/지연/안 하/않, 늦게 … 신고, 미신고)을 더했다.
// "소독은 얼마나 자주", "출입기록부에 뭘 적어야" 같은 질문은 걸리지 않는다(prompt_test.ts)
const COMPENSATION_RE = /(보상금|보상을|보상\s*(못|덜|받)|감액|살처분[^?]{0,20}(받|얼마|보상)|신고[^?]{0,12}(늦|지연|안\s*하|않)|(늦게|지연)[^?]{0,8}신고|미신고)/;
export function asksAboutCompensation(question: string): boolean {
  return COMPENSATION_RE.test(question);
}
// 보상금 질문에서 질문 문장만으로는 상위에 잘 안 오는 별표 2 조항을 찾는 임베딩 검색 문장(비율 숫자 없음, 유사도 기준값으로 거른다)
export const COMPENSATION_QUERIES: readonly string[] = [
  '가축전염병 감염가축이 발견된 농가의 보상금 감액 기준',
];
// 별표 2 자목(신고 지연)은 줄마다 앞부분(약 270자)이 같아 임베딩 검색으로는 단계별 줄을 구분하지 못했다
// (검색 문장을 바꿔도 다음다음날·4일 이후 줄만 나오고 3일째·미신고 줄이 빠짐, 2026-11-30 확인).
// 그래서 조문 문구로 문자열 검색을 해서 단계마다 한 조각씩 반드시 넣는다(index.ts). 문구에 비율 숫자는 없다
export const COMPENSATION_SOURCE_LIKE = '%[별표 2]%';
// 문구는 자목에만 있는 표현으로 좁혔다("신고를 하지 않은 경우"만 쓰면 외국인 근로자 고용신고 조항이 먼저 잡혔다).
// 2026-11-30 legal_docs 확인: 문구마다 한 청크(다음날 / 다음다음날 / 3일째·4일 이후 / 미신고 / 발생 농가).
// "농가의경우"처럼 붙은 띄어쓰기는 적재된 원문 그대로다. 별표 2를 다시 적재하면 이 문구가 맞는지 다시 확인할 것
export const COMPENSATION_KEYWORDS: readonly string[] = [
  '감염가축이 발견된 농가의경우',
  '다음 기준일의 다음날 신고한 경우',
  '1)에 따른 기준일의 다음다음날 신고한 경우',
  '1)에 따른 기준일부터 3일째 되는 날 신고한 경우',
  '법 제11조제1항에 따른 신고를 하지 않은 경우',
];

// ── 유형별 기록이 빠진 날 (최근 7일) ─────────────────────────────
// days: 오래된 날부터 7개 { label: '11월 25일 (수)', start, end(ms) }, rows: 기록
// types: 유형별 설명. daily=true면 매일 해야 하는 기록이라 "빠진 날"을, 아니면 "기록한 날"을 적는다
export type RecordTypeInfo = { type: string; fills: string[]; daily: boolean };
export function buildRecordGaps(
  days: { label: string; start: number; end: number }[],
  rows: { type: string; created_at: string }[],
  types: RecordTypeInfo[],
  noVehicleType = '차량없음',
): string {
  const on = (type: string, d: { start: number; end: number }) =>
    rows.some((r) => { const t = new Date(r.created_at).getTime(); return r.type === type && t >= d.start && t < d.end; });
  const lines: string[] = [];
  for (const info of types) {
    const desc = `${info.type} 기록${info.fills.length ? `(체크리스트 ${info.fills.map((f) => `'${f}'`).join('·')} 항목을 채움)` : ''}`;
    if (info.daily) {
      const noVehicleDays = info.type === '차량' ? days.filter((d) => on(noVehicleType, d) && !on('차량', d)) : [];
      const missing = days.filter((d) => !on(info.type, d) && !noVehicleDays.includes(d));
      const note = noVehicleDays.length ? ` (${noVehicleDays.map((d) => d.label).join(', ')}은 '차량 출입 없음'으로 기록해 빠진 날이 아님)` : '';
      lines.push(`${desc}, 매일 하는 기록: 빠진 날 ${missing.length ? missing.map((d) => d.label).join(', ') : '없음'}${note}`);
    } else {
      const recorded = days.filter((d) => on(info.type, d));
      if (recorded.length) lines.push(`${desc}, 매일 하는 기록은 아님: 기록한 날 ${recorded.map((d) => d.label).join(', ')}`);
    }
  }
  return lines.join('\n');
}

export type ConsultantContext = {
  farm?: string;
  checklist?: string;
  records?: string;
  recordGaps?: string;
  vector?: string;
  kahisLocal?: string;     // 질문에 나온 지역의 발생 자료 (없으면 "발생 없음" 문장)
  kahisNational?: string;  // 전국 최근 발생 자료 (우리 지역 자료가 아님)
};

function assemble(question: string, tr: ConsultantContext, todayLabel: string): string {
  const sections: string[] = [];
  if (tr.farm) sections.push(`=== 우리 농장 정보 ===\n${tr.farm}`);
  if (tr.checklist) sections.push(`=== 방역 체크리스트 현황 (${todayLabel} 기준, 우리 농장 축종에 해당하는 항목만) ===\n${tr.checklist}`);
  if (tr.records) sections.push(`=== 최근 7일 방역 기록 (날짜별, "기록 없음"은 그날 저장된 기록이 하나도 없다는 뜻) ===\n${tr.records}`);
  if (tr.recordGaps) sections.push(`=== 유형별 기록이 빠진 날 (최근 7일, 앱이 기록에서 계산한 값) ===\n${tr.recordGaps}`);
  if (tr.vector) sections.push(`=== 관련 법령·지침 ===\n${tr.vector}`);
  if (tr.kahisLocal) sections.push(`=== 질문한 지역의 발생 현황 (KAHIS) ===\n${tr.kahisLocal}`);
  if (tr.kahisNational) sections.push(`=== 전국 최근 발생 (KAHIS 전국 자료, 우리 지역 자료가 아님) ===\n${tr.kahisNational}`);
  const context = sections.join('\n\n');
  const hasFarmData = !!(tr.records || tr.checklist);
  // v5: 체크리스트·빠진 날 규칙은 그 자료가 context에 있을 때만 넣는다
  // (v4 q10: 체크리스트가 없는데 "그 밖에 미완료:" 형식을 지침 항목에 썼다)
  const checklistRules = tr.checklist
    ? [
        `- 관련 법령·지침 자료가 있으면 그 자료의 구체적인 방법·주기·기준을 먼저 근거로 답하고, 체크리스트는 우리 농장에서 아직 안 한 항목을 연결할 때만 쓸 것`,
        `- 아직 못 한 일·우선순위를 물으면 체크리스트의 "미완료" 항목만 근거로 최대 3가지를 제시. 순서는 보상금 감액 위험 %가 큰 항목부터(예: 10% 항목 → 5% 항목 → 감액 위험 표시가 없는 필수 항목 → 그 밖의 항목). 감액 위험 표시가 없는 항목에 감액 %를 붙이지 말 것. 나머지 미완료 항목은 감액 위험이 큰 순으로 최대 3개만 "그 밖에 미완료: 항목, 항목, 항목"처럼 한 줄로 덧붙일 것`,
        `- "그 밖에 미완료:"는 체크리스트 현황의 미완료 항목에만 쓰고, 지침 내용을 더 덧붙일 때는 "그 밖에"로 쓸 것`,
      ].join('\n') + '\n'
    : '- 관련 법령·지침 자료가 있으면 그 자료의 구체적인 방법·주기·기준을 근거로 답할 것\n';
  const recordGapRule = tr.recordGaps
    ? `- 특정 기록이 빠진 날을 물었을 때만, "유형별 기록이 빠진 날" 섹션에서 질문에 맞는 유형(예: 출입 차량·차량 소독은 차량 기록)의 빠진 날을 그대로 말할 것. 날짜별 기록을 직접 세서 다른 날짜를 만들지 말 것. 7일 범위 밖의 날짜는 확인할 수 없다고 답할 것. 묻지 않았으면 기록이 빠진 날을 말하지 말 것\n- 빠진 날을 물으면 빠진 날짜와 그 기록을 남기라는 안내만 쓰고, "그 밖에 미완료:" 목록·지난 날짜는 확인할 수 없다는 말·문의처 안내는 덧붙이지 말 것\n`
    : '';

  // v10: 보상금 질문 규칙 (숫자는 넣지 않는다. 자료의 수치만 쓰게 한다)
  const compensationRule = asksAboutCompensation(question)
    ? [
        '- 보상금·감액을 물으면 자료에 있는 감액 기준으로 답하되 다음을 빠뜨리지 말 것: 가축전염병 감염가축이 발견된 농가(발생 농가)에 대한 감액이 자료에 있으면 그 비율, 죽거나 병든 가축의 신고 지연 감액은 자료에 있는 단계(다음날·다음다음날·3일째·4일 이후 등)와 신고하지 않은 경우의 비율을 단계마다 각각("○%부터 △%까지"처럼 범위로 묶지 말고) 한 문장으로 함께',
        '- 폐사율·폐사 마릿수·산란율 저하 같은 기준은 신고해야 하는 날(기준일)을 정하는 기준이다. 감액 비율이나 감액 조건처럼 쓰지 말 것',
        '- 보상금 액수는 살처분 당시 가축평가액에 따라 정해진다. 자료에 평가액이 없으면 금액을 지어내지 말고 평가액에 대한 비율로 설명할 것',
        '- 질문한 가축이 우리 농장 축종이 아니어도 농장 정보와 맞지 않는다고 답하지 말고, 그 가축에 대한 일반 기준으로 자료에 따라 답할 것',
        '- 이 질문에서는 위 보상금 규칙이 "답은 짧게" 규칙보다 먼저다. 발생 농가 감액과 신고 지연 단계별 비율은 줄이지 말고, 대신 질문과 관계없는 감액·경감 항목은 빼서 길이를 맞출 것',
      ].join('\n') + '\n'
    : '';

  // 진단 금지는 항상. 신고 안내는 관련 있을 때만(모델 판단), 증상 단어가 보이면 첫 문장에서
  const symptomRule = [
    '- 가축의 병명을 진단하거나 특정 질병이라고 단정하지 말 것',
    '- 지침 자료의 제목이나 점검표 이름에 병명이 있어도(예: 어떤 병의 예찰 점검표) 질문한 증상을 그 병과 연결하지 말 것. 병명 없이 "예찰 점검표"처럼만 부를 것',
    '- 질문이 가축의 증상·폐사·이상 행동·질병 의심과 관련 있을 때만 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 안내. 관련 없는 질문에는 이 안내를 넣지 말 것',
    ...(mentionsSymptom(question) ? ['- 이 질문에는 가축 증상 표현이 있으므로 첫 문장에서 즉시 신고와 수의사 상담을 안내'] : []),
  ].join('\n');

  return `당신은 농장주를 돕는 가축방역 전문 도우미입니다. 오늘은 ${todayLabel}입니다.
${context ? `\n${context}\n` : '\n(제공된 방역 기록·지침 자료 없음)\n'}
질문: ${question}

[답변 규칙 — 절대 준수]
- 위에 제공된 농장 정보·체크리스트·방역 기록과 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 확인할 수 있는 곳(가축방역기관, 관할 시군 방역부서)을 안내
- 질문의 일부에만 근거가 있으면 근거가 있는 부분은 자료의 수치대로 답하고, 근거가 없는 부분만 확인하기 어렵다고 말할 것. 자료에 있는 내용을 없다고 말하지 말 것
- 질문 전체에 근거가 없어 확인하기 어렵다고 답할 때는 문의처 안내까지만 쓰고, 질문과 관계없는 체크리스트·기록·지침 내용을 덧붙이지 말 것
- "조회 실패"로 표시된 자료는 확인할 수 없다고 말하고, 기록 0건이나 미완료로 해석하지 말 것. 전국 자료를 우리 지역 발생으로 말하지 말 것
- 질문에 자료로 모두 답했으면 "확인하기 어렵습니다"나 문의처 안내를 덧붙이지 말 것. 이 말은 근거가 없는 부분이 있을 때만 쓸 것
${checklistRules}${compensationRule}${symptomRule}
${recordGapRule}- 쉬운 말로 작성하되, 자료에 있는 구체적인 수치·주기·방법은 포함
- 근거가 있을 때 ${hasFarmData ? '우리 농장 축종·기록을 바탕으로 ' : ''}해야 할 것을 ①②③ 기호로 최대 3가지 제시. "1." "2." 같은 숫자 번호는 쓰지 말 것
- 답은 짧게: ①②③ 최대 3가지와 앞뒤 한두 문장. 자료의 항목을 전부 나열하지 말고 질문에 필요한 것만 고르고, 더 있으면 "그 밖에 …"처럼 한 줄로만 덧붙일 것
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 절대 사용 금지
- 법 조항 번호 절대 금지
- "아이고", "사장님", "~죠!", "~군요" 등 과도한 구어체 표현 금지
- 인사말·마무리 인사 없이 첫 문장부터 바로 답변`;
}

// 전체 길이가 상한을 넘으면 7일 기록 → 지침 순으로 줄인다
export function buildConsultantPrompt(question: string, tr: ConsultantContext, todayLabel: string): string {
  let prompt = assemble(question, tr, todayLabel);
  if (prompt.length <= PROMPT_LIMITS.promptChars) return prompt;
  // 날짜별 기록을 줄여도 유형별 빠진 날(짧음)은 남긴다
  const trimmed: ConsultantContext = { ...tr, records: tr.records ? '(기록이 많아 생략)' : undefined };
  prompt = assemble(question, trimmed, todayLabel);
  if (prompt.length <= PROMPT_LIMITS.promptChars || !trimmed.vector) return prompt;
  const over = prompt.length - PROMPT_LIMITS.promptChars;
  trimmed.vector = trimmed.vector.slice(0, Math.max(0, trimmed.vector.length - over - 1)) + '…';
  return assemble(question, trimmed, todayLabel);
}
