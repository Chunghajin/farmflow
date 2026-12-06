// consultant-rag 프롬프트 (순수 함수, 외부 패키지 import 없음 — 같은 순수 모듈 _shared/grounding.ts만 쓴다)
// index.ts와 비교·평가 스크립트가 같은 프롬프트를 쓰도록 분리했다.
import { DISEASE_RE, FINE_BASIS_RULE, generalModeRules, KNOWLEDGE_NOTE } from '../_shared/grounding.ts';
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
// 2026-12-01 v11 (CONSULTANT_PROMPT_VERSION = 'v11-2026-12-01'). v10 회귀 결과(scripts/eval-results/v10/)는 그대로 둔다.
//   22. 근거가 없을 때 "확인하기 어렵습니다"로 끝내던 것을 일반 안내 모드로: 근거가 없거나 질문과 관련 없으면 답 맨 앞에
//       "공식 자료에 근거가 없어 일반적인 안내예요."를 쓰고 일반적인 방법·고려할 점·확인할 곳만, 숫자·법 조항·병명 없이(_shared/grounding.ts).
//       context에 지침·체크리스트·기록·발생 자료가 하나도 없으면 일반 안내(isForcedGeneral). 지침 자료만 있으면 짧은 관련성 판정 호출
//       (buildRelevancePrompt)로 질문에 답할 수 있는지 보고, 아니면 그 자료를 빼고 일반 안내로 답한다. 농장 기록만 있으면 금액을 물을 때만
//       일반 안내(farmOnlyGeneral, 판정 호출이 q01을 관련 없음으로 본 일이 있어 규칙으로 정함).
//       처음에는 답변 프롬프트에 "자료가 관련 없으면 접두 문장을 쓰라"는 규칙을 넣어 모델이 판단하게 했는데(임시 함수 회귀 3회),
//       근거가 충분한 q11을 일반 안내로 바꾸고(1회), 규칙이 길어져 q04 병명(1회)·q11 "20퍼센트" 표기(1회)처럼 v10에서 안정되던 답이 흔들렸고,
//       q13(소독 비용)은 2회가 예전처럼 "확인하기 어렵습니다"로 답했다. 그래서 판단을 따로 떼고, 근거 있는 질문의 프롬프트는 v10과 같게 두었다.
//       index.ts가 basis('general')를 정하고 숫자·병명 문장을 지운다(finalizeAnswerBasis). 화면은 "일반 안내"로 표시.
//   23. "소독 얼마에요?"처럼 비용인지 과태료인지 모르는 질문(isAmbiguousAmount)은 "비용이라면 … / 과태료라면 …"으로 나눠 답하고
//       한 줄로 되묻는다. 과태료 쪽 근거를 찾도록 지침 검색을 한 번 더 한다(ambiguousFineQuery, index.ts).
//   23-1. 일반 안내로 바뀐 q09("제99조의7에 따른 방역 장려금은 어떻게 신청해?")가 "필요한 서류와 자격 요건을 미리 준비하세요"처럼
//       없는 제도의 신청 절차를 썼다(임시 함수 5회 모두). 질문에 조항 번호가 있으면(asksSpecificProvision) 일반 안내에서 그 조항·제도는
//       확인되지 않는다고 쓰고 절차를 쓰지 말라는 규칙을 더한다. 회귀 검사기 q09도 접두 문장을 세지 않고 신청 절차 문장을 보게 고쳤다.
//   23-2. q09 일반 안내가 "그 밖에 신청 서류나 자격 요건, 신청 방법은 공식 자료를 통해 확인하시는 것이 좋아요"를 덧붙였다(5번 중 1번).
//       규칙에 적은 "신청 서류·자격 요건·신청 방법"을 그대로 따라 쓴 것으로 보여, 규칙 문구에서 그 단어들을 빼고 "그 밖에"로 덧붙이지 말게 했다.
//   25. q03("이번 주에 출입 차량 소독 기록이 빠진 날 있어?"): 화요일(12/1)에 "이번 주"를 달력 주(월~화)로 읽어 12월 1일만 답했다
//       (v10·v11 모두 15번 중 1번만 정답). 빠진 날은 최근 7일(KST)로 계산하므로, 질문에 '이번 주' 같은 기간 표현이 있으면
//       "이번 주 = 오늘 포함 최근 7일(○월 ○일~○월 ○일)"이라고 알려 준다(recordRange, asksRecentPeriod). 빠진 날 질문 답에 붙던
//       "그 밖에 미완료:" 줄은 코드로 뗀다(stripOtherIncompleteForGaps, v9 규칙이 있어도 자주 붙었다).
//   24. 과태료 금액을 쓸 때는 대상자와 위반 횟수 둘 다에 따라 달라진다고 쓴다(FINE_BASIS_RULE, "위반 횟수에 따라"만 쓰던 오류).
//       농장주 행("가축사육시설을 갖추고 있는 소유자등")의 금액만 쓰게 한다(defense-rag와 같은 기준).
// 2026-12-01 v12 (CONSULTANT_PROMPT_VERSION = 'v12-2026-12-01'). v11 회귀 결과(scripts/eval-results/v11*)는 그대로 둔다.
//   26. 답변을 주제에 따라 두 방식으로 나눈다.
//       엄격 모드(지금 방식): 법령·조항·과태료·보상금·감액, 질병·증상·진단, 우리 농장 기록, 방역 기준 수치(소독 주기·농도 등), 기록부·일지,
//         비용인지 과태료인지 모르는 금액 질문. 규칙(strictTopic)으로 정하며 평가 질문 q01~q12는 모두 여기에 해당한다(v11과 같은 경로·프롬프트).
//       일반 지식 모드(새로, buildKnowledgePrompt): 그 밖의 비용·가격, 제품 구매, 작업 요령, 일반 상식. 모델의 일반 지식으로 친근하게,
//         대략적인 범위 숫자는 허용, 법 조항·과태료·보상금 숫자·병명 금지, 끝에 KNOWLEDGE_NOTE 한 줄(코드가 붙임). 화면 라벨 "AI 일반 지식".
//       엄격 주제가 아닌 질문은 근거 판정 호출을 세 갈래로 확장한 buildTopicPrompt 한 번으로 A(자료로 답함)·B(공식 기준이 필요한데 자료 없음 →
//         일반 안내)·C(일반 지식)를 정한다. 지침 자료가 없으면 호출 없이 일반 지식. 호출 수는 v11과 같다(질문당 최대 한 번).
//   27. 직전 대화를 이어받는다. 앱이 직전 2턴(질문·답)을 보내고(clampHistory), "보통 얼만지"처럼 짧은 후속 질문(isFollowUp)이면
//       앞 질문과 합친 글(topicText)로 주제를 정하고 지침을 검색한다. 프롬프트에는 "직전 대화" 섹션으로 넣는다(근거로 쓰지 말라고 밝힘).
//       직전 대화가 없으면 v11과 같다.
// 길이 상한 (교내 LLM 32,768토큰, 한국어 약 2자당 1토큰)
//   질문 1,000자, 기록 제목 40자, 하루 기록 20건(나머지 "외 n건"), 프롬프트 전체 24,000자(약 12k 토큰).
//   전체가 넘으면 7일 기록 → 지침 순으로 줄인다. 보통은 2~4천 자다.

// 이력: 'eval-fixed-2026-11-28'(평가용 고정, 3차 보정) → 'v2-2026-11-28'(유형별 빠진 날) → 'v3-2026-11-29'(진단 금지 항상, 조회 실패·전국 자료 구분)
//       → 'v4-2026-11-29'(농장 상태·할 일을 물을 때만 체크리스트·기록) → 'v5-2026-11-29'(할 일 표현 추가, 자료 있을 때만 해당 규칙)
//       → 'v6-2026-11-29'(지침 5개, "그 밖에 미완료" 최대 3개) → 'v8-2026-11-29'(별표 2 감액 %)
//       → 'v9-2026-11-29'(자료 제목의 병명 연결 금지, 빠진 날 답에 덧붙임 금지)
//       → 'v10-2026-11-30'(보상금 질문: 발생 농가 감액·신고 지연 단계·미신고 포함, 폐사율 기준은 감액 비율 아님)
//       → 'v11-2026-12-01'(근거 없으면 일반 안내 모드, 비용·과태료가 모호한 질문은 나눠 답함, 과태료는 대상자·횟수 둘 다)
//       → 'v12-2026-12-01'(엄격 모드 / AI 일반 지식 모드, 직전 대화 이어받기)
//       → 'v13-2026-12-06'(보상금 감액은 "될 수 있다"(행정청 재량, 법제처 2026.6.9 해석), 시행 예정 제도 섹션을 현행과 분리)
export const CONSULTANT_PROMPT_VERSION = 'v13-2026-12-06';

// v13: 시행 예정 제도 (2026-12-06). RAG 재적재 없이 보상금 질문에만 고정 섹션으로 넣는다(임베딩 사용 0건).
// 현행 기준(시행령 별표 2, 2026.4.21)과 섞이지 않게 "현행 기준 아님"을 섹션 이름에 밝힌다.
// 근거: 농림축산식품부 보도자료(2026.10.26, 법 개정 10.27 공포·6개월 뒤 시행), 시행령 개정안 2026년 7월 입법예고(데일리벳 보도).
// 시행령 개정안은 2026-12-06 기준 공포를 확인하지 못했다. 공포·시행되면 이 섹션과 앱(src/lib/compensation-calc.ts UPCOMING_CHANGES)을 함께 고칠 것
export const UPCOMING_COMPENSATION_SOURCE = '시행 예정 제도 안내(농림축산식품부 보도자료 2026.10.26, 시행령 개정안 2026년 7월 입법예고)';
export const UPCOMING_COMPENSATION_TEXT = [
  '[시행 예정, 2027년 4월부터] 2026년 10월 27일 공포된 가축전염병 예방법 개정: 감액과 경감을 거친 뒤 최종 지급하는 보상금의 상한이 가축평가액의 80%에서 90%로 오른다. 시·군·구에서 주요 가축전염병을 처음 신고한 농가는 가축평가액의 100%까지 받을 수 있다(구체 기준은 하위법령으로 정할 예정).',
  '[입법예고 단계, 확정 아님] 2026년 7월 입법예고된 시행령 개정안: 최저 보장을 가축평가액의 20%에서 30%로 올리되 구제역 예방접종 명령을 위반해 구제역이 생긴 농가는 제외, 질병관리등급·최초 신고 경감률을 각각 5%p 올림, 검사·주사·투약 명령 위반 감액을 5%에서 20%로 올림.',
].join('\n');
export function upcomingCompensationSection(): string {
  return `=== 시행 예정 제도 (현행 기준 아님. 지금 보상금 계산·현행 비율 설명에 쓰지 말 것) ===\n${UPCOMING_COMPENSATION_TEXT}`;
}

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

// v11: "소독 얼마에요?"처럼 '얼마'만 있고 무엇의 금액인지 없는 질문. 비용(가격)인지 과태료인지 몰라서 나눠 답한다
// '얼마나'(얼마나 자주·깎여·받아)는 정도를 묻는 말이라 보지 않는다. 비용·가격·과태료·보상·소독약처럼 대상이 있으면 모호하지 않다
const AMOUNT_RE = /얼마(?!나)|얼만/;   // v12: "얼만지·얼만데"(얼마인지의 준말)도
const AMOUNT_TOPIC_RE = /(비용|가격|값|요금|금액|돈|과태료|벌금|과징금|보상|감액|깎|지원금|장려금|[가-힣]비(?=[가는를이도요]|\s|$|\?)|소독\s*(약|제)|약품|자주|마다|주기|며칠|몇\s*(번|회|일|시간|배)|횟수|농도|희석)/;
export function isAmbiguousAmount(question: string): boolean {
  return AMOUNT_RE.test(question) && !AMOUNT_TOPIC_RE.test(question);
}
// 모호한 금액 질문에서 과태료 쪽 근거를 찾는 검색 문장: "소독 얼마에요?" → "소독 하지 않은 경우 과태료 부과기준"
export function ambiguousFineQuery(question: string): string {
  const subject = question.replace(/얼마\S*/g, '').replace(/[?？!.~]/g, '').trim();
  return `${subject || question} 하지 않은 경우 과태료 부과기준`;
}

// v11: 질문에 조항 번호가 있는가(q09 "가축전염병예방법 제99조의7에 따른 …"). 일반 안내에서 없는 제도의 절차를 쓰지 않게 한다
const PROVISION_RE = /제\s*\d+\s*조/;
export function asksSpecificProvision(question: string): boolean {
  return PROVISION_RE.test(question);
}

// v11: context에 근거가 될 자료(지침·체크리스트·기록·발생 자료)가 하나도 없으면 일반 안내 모드로 답한다.
// 농장 정보(축종·두수)는 항상 들어가므로 근거로 세지 않는다
export function isForcedGeneral(tr: ConsultantContext): boolean {
  return !tr.vector && !tr.checklist && !tr.records && !tr.recordGaps && !tr.kahisLocal && !tr.kahisNational;
}

// v11: 관련성 판정이 필요한 경우 — 지침 자료만 있을 때. 발생 자료가 있거나
// 지침과 농장 기록이 함께 있으면(q02·q03·q10처럼 우리 농장 상태와 지침을 함께 묻는 질문) 판정하지 않고 근거 답으로 둔다.
// 보상금 질문(별표 2 조항을 반드시 넣음)과 증상 질문(신고 안내가 먼저)도 판정하지 않는다: 첫 판정 문장으로 임시 함수에서 돌렸더니
// q05·q11("얼마나 깎여/받아" → 금액이 없다고 no)과 q04("무슨 병" → 병명이 없다고 no)를 3번 모두 관련 없음으로 봤다(2026-12-01)
// 농장 기록·체크리스트만 있을 때는 판정 호출을 하지 않는다: q01("오늘 아직 못 한 방역 항목 중에 뭘 먼저 해야 해?")을
// 3번 중 1번 관련 없음으로 봤다(2026-12-01). 대신 farmOnlyGeneral 규칙으로 정한다
export function needsRelevanceCheck(tr: ConsultantContext, question = ''): boolean {
  if (tr.kahisLocal || tr.kahisNational) return false;
  if (asksAboutCompensation(question) || mentionsSymptom(question)) return false;
  const farmData = !!(tr.checklist || tr.records || tr.recordGaps);
  return !!tr.vector && !farmData;
}

// v11: 농장 기록·체크리스트만 있고 질문이 금액(비용·얼마·○○비)을 물으면 일반 안내. 앱의 방역 기록에는 금액이 없다(q08 "지난달 사료비")
// 보상금 질문은 별표 2 자료가 들어가므로 해당하지 않는다
const MONEY_RE = /(얼마|비용|금액|가격|요금|[가-힣]비(?=[가는를이도요]|\s|$|\?))/;
export function farmOnlyGeneral(tr: ConsultantContext, question: string): boolean {
  if (tr.vector || tr.kahisLocal || tr.kahisNational) return false;
  if (!(tr.checklist || tr.records || tr.recordGaps)) return false;
  return MONEY_RE.test(question) && !asksAboutCompensation(question);
}

// 관련성 판정 프롬프트: 자료로 질문의 일부라도 답할 수 있는가(yes/no). 비슷한 주제일 뿐 질문이 묻는 것이 없으면 no
export function buildRelevancePrompt(question: string, tr: ConsultantContext): string {
  const parts = [
    tr.checklist ? `[체크리스트 현황]\n${tr.checklist}` : '',
    tr.records ? `[최근 7일 방역 기록]\n${tr.records}` : '',
    tr.recordGaps ? `[유형별 기록이 빠진 날]\n${tr.recordGaps}` : '',
    tr.vector ? `[법령·지침 자료]\n${tr.vector}` : '',
  ].filter(Boolean).join('\n\n');
  return `다음 자료로 농장주의 질문에 답할 수 있는지 판단하세요.

질문: ${question}

자료:
${parts}

판단 기준:
- yes: 자료의 기준·비율·방법·절차·항목으로 질문의 일부라도 답할 수 있음. 정확한 금액이나 결론이 없어도 기준으로 설명할 수 있으면 yes (예: 보상금이 얼마인지 물었는데 감액 비율 기준이 있음, 우리 농장의 할 일을 물었는데 체크리스트 미완료 항목이 있음, 기록에 적을 항목을 물었는데 그 항목이 있음, 과태료를 물었는데 과태료 금액이 있음)
- no: 자료가 비슷한 주제일 뿐 질문이 묻는 것에 대한 내용이 전혀 없음 (예: 소독 비용·약품 가격을 물었는데 비용·가격 내용이 없음, 소독액 교체 주기를 물었는데 교체 주기가 없음, 특정 조항·제도를 물었는데 그 조항·제도가 없음, 사료비를 물었는데 방역 기록뿐임, 구입처를 물었는데 구입처가 없음)

yes 또는 no 하나만 출력하세요.`;
}
// yes → true, no → false, 그 밖(빈 답·다른 말) → null(판정 실패: 근거 답으로 둔다)
export function parseRelevance(raw: string): boolean | null {
  const t = raw.trim().toLowerCase().replace(/^[^a-z가-힣]+/, '');
  if (/^(yes|예|네)\b/.test(t)) return true;
  if (/^(no|아니)/.test(t)) return false;
  return null;
}
// 관련 없다고 판정되면 농장 정보만 남긴다(관련 없는 자료의 숫자를 옮겨 쓰지 않게)
export function generalContext(tr: ConsultantContext): ConsultantContext {
  return { farm: tr.farm };
}

// v11: 질문이 '이번 주'처럼 기간을 묻는가. 빠진 날은 최근 7일(KST)로 계산하므로 그 범위로 읽게 한다
const RECENT_PERIOD_RE = /(이번\s*주|금주|요즘|최근|일주일|7일)/;
export function asksRecentPeriod(question: string): boolean {
  return RECENT_PERIOD_RE.test(question);
}
// v11: 특정 기록이 빠진 날을 묻는가. 이때는 답의 "그 밖에 미완료:" 줄을 뗀다(묻지 않은 목록)
const GAP_QUESTION_RE = /(빠진|빠졌|누락|안\s*한\s*날|없는\s*날|못\s*한\s*날)/;
export function stripOtherIncompleteForGaps(answer: string, question: string): string {
  if (!GAP_QUESTION_RE.test(question)) return answer;
  return answer.replace(/[ \t]*그\s*밖에\s*미완료\s*:[^\n]*/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

// ── v12: 직전 대화 ─────────────────────────────────────────────
export type HistoryTurn = { q: string; a: string };
export const HISTORY_LIMITS = { turns: 2, questionChars: 300, answerChars: 400 } as const;
// 앱이 보낸 직전 대화를 검증·자른다(최근 2턴, 질문 300자·답 400자). 형식이 맞지 않는 항목은 버린다
export function clampHistory(raw: unknown): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n) + '…' : t);
  return raw
    .filter((h) => h && typeof h.q === 'string' && h.q.trim())
    .slice(-HISTORY_LIMITS.turns)
    .map((h) => ({ q: cut(h.q.trim(), HISTORY_LIMITS.questionChars), a: cut(typeof h.a === 'string' ? h.a.trim() : '', HISTORY_LIMITS.answerChars) }));
}
// 앞 질문에 기대는 짧은 후속 질문인가("보통 얼만지", "그럼 2회는?", "더 싼 건?")
const FOLLOW_UP_RE = /^(그럼|그러면|그건|그거|그게|그래서|그리고|근데|보통|대략|평균|더|또|이건|이거|아니면|혹시)/;
export function isFollowUp(question: string): boolean {
  const q = question.trim();
  return q.length <= 12 || FOLLOW_UP_RE.test(q);
}
// 주제를 정하고 검색할 글: 후속 질문이면 직전 질문과 합친다. 직전 대화가 없으면 질문 그대로(v11과 같음)
export function topicText(question: string, history: HistoryTurn[]): string {
  const last = history[history.length - 1];
  return last && isFollowUp(question) ? `${last.q} ${question}` : question;
}
export function historySection(history: HistoryTurn[]): string {
  return history.map((h) => `농장주: ${h.q}\n도우미: ${h.a || '(답 없음)'}`).join('\n');
}

// ── v12: 엄격 모드 주제 (규칙) ──────────────────────────────────
// 공식 자료로만 답해야 하는 주제. 하나라도 걸리면 엄격 모드(v11과 같은 경로)
const STRICT_LAW_RE = /(법령|법률|법적|예방법|조항|조문|제\s*\d+\s*조|규정|시행령|시행규칙|고시|과태료|벌금|과징금|보상|감액|처분|이의\s*(신청|제기)|신고|의무|위반|장려금|지원금|허가|등록)/;
const STRICT_DISEASE_RE = /(질병|전염병|병명|무슨\s*병|병이|병에|병을|감염|전파|잠복기|진단|백신|예방\s*접종|살처분|폐사)/;
const STRICT_STANDARD_RE = /(며칠|주기|자주|몇\s*번|횟수|농도|희석|배수|몇\s*배)/;   // 방역 지침이 정한 기준 수치(q07 소독액 교체 주기)
const STRICT_RECORD_RE = /(기록부|출입\s*기록|대장|서식|일지)/;
export type StrictReason = 'law' | 'disease' | 'symptom' | 'farm' | 'standard' | 'record' | 'ambiguous' | 'compensation';
export function strictReason(topic: string): StrictReason | null {
  if (asksAboutCompensation(topic)) return 'compensation';
  if (STRICT_LAW_RE.test(topic)) return 'law';
  if (mentionsSymptom(topic)) return 'symptom';
  if (STRICT_DISEASE_RE.test(topic) || new RegExp(DISEASE_RE.source).test(topic)) return 'disease';
  if (asksAboutFarm(topic)) return 'farm';
  if (STRICT_STANDARD_RE.test(topic)) return 'standard';
  if (STRICT_RECORD_RE.test(topic)) return 'record';
  if (isAmbiguousAmount(topic)) return 'ambiguous';
  return null;
}

// ── v12: 일반 지식 주제 (규칙) ───────────────────────────────────
// 엄격 주제가 아니면서 비용·가격이나 제품 고르기·구매를 묻는 질문은 판정 호출 없이 일반 지식으로 보낸다.
// 판정 모델에 맡겼더니 검색된 지침에 과태료 조각이 섞이면 "소독 비용이요"·"소독 비용 보통 얼마야?"를
// 공식 기준이 필요한 주제(B)로 보내 일반 안내가 됐다(임시 함수 5회 중 5회, 2026-12-01).
// strictReason이 먼저이므로 "소독 얼마에요?"(모호한 금액)·보상금·과태료·우리 농장 비용(q08)은 여기 오지 않는다
const KNOWLEDGE_COST_RE = /(비용|가격|값|시세|견적|얼마|얼만)/;
const KNOWLEDGE_PURCHASE_RE = /(추천|어디서\s*(사|구|파)|구매|구입|파는\s*곳|판매처|제품|브랜드)/;
export type KnowledgeRule = 'cost' | 'purchase';
export function knowledgeRule(topic: string): KnowledgeRule | null {
  if (strictReason(topic)) return null;
  if (KNOWLEDGE_COST_RE.test(topic)) return 'cost';
  if (KNOWLEDGE_PURCHASE_RE.test(topic)) return 'purchase';
  return null;
}

// ── v12: 엄격 주제가 아닌 질문의 판정 (근거 판정 호출을 세 갈래로 확장, 한 번만 부른다) ──
export type TopicVerdict = 'grounded' | 'strictGeneral' | 'knowledge';
export function buildTopicPrompt(question: string, tr: ConsultantContext, history: HistoryTurn[] = []): string {
  return `다음은 농장주의 질문과 검색된 공식 자료입니다. 셋 중 하나로 판단하세요.
${history.length ? `\n[직전 대화]\n${historySection(history)}\n` : ''}
질문: ${question}

자료:
${tr.vector ?? '(없음)'}

판단 기준:
- A: 질문이 묻는 것 자체가 자료에 직접 나와 있어 자료로 답할 수 있음
- B: 자료로는 답할 수 없고, 질문이 법령·과태료·보상금, 가축 질병·증상, 방역 기준 수치처럼 공식 기준으로만 답해야 하는 주제임
- C: 자료로는 답할 수 없고, 질문이 비용·가격, 제품·약품 고르기와 구매, 작업 요령, 일반 상식처럼 일반 지식으로 답해도 되는 주제임

A, B, C 중 하나만 출력하세요.`;
}
// A → grounded, B → strictGeneral, C → knowledge, 그 밖 → null(판정 실패: 근거 답으로 둔다, v11과 같음)
export function parseTopicVerdict(raw: string): TopicVerdict | null {
  const t = raw.trim().toUpperCase().replace(/^[^A-Z]+/, '');
  if (t.startsWith('A')) return 'grounded';
  if (t.startsWith('B')) return 'strictGeneral';
  if (t.startsWith('C')) return 'knowledge';
  return null;
}

// ── v12: 일반 지식 모드 프롬프트 ────────────────────────────────
export function buildKnowledgePrompt(question: string, farm: string | undefined, history: HistoryTurn[], todayLabel: string): string {
  return `당신은 농장주를 돕는 친근한 상담 도우미입니다. 오늘은 ${todayLabel}입니다.
${farm ? `\n[우리 농장 정보 — 도움이 될 때만 참고]\n${farm}\n` : ''}${history.length ? `\n[직전 대화]\n${historySection(history)}\n` : ''}
질문: ${question}

[답변 방식]
- 일반적으로 알려진 지식으로, 옆에서 설명해 주듯 자연스럽고 친근한 말투(~요)로 답할 것
- 질문이 직전 대화에 이어지는 말이면 직전 대화의 주제로 이해하고 답할 것
- 가격·양·시간 같은 숫자는 "보통 ○~○원 정도"처럼 대략적인 범위로만 쓰고, 무엇에 따라 달라지는지 함께 말할 것
- 핵심부터 말하고, 필요하면 ①②③로 두세 가지 팁을 덧붙일 것. 전체는 짧게(네다섯 문장 안팎)
- 실제와 다를 수 있다는 경고나 면책 문장은 쓰지 말 것(앱이 한 줄 붙인다)
- 법 조항 번호, 과태료·벌금·보상금·감액의 금액이나 비율, 가축 병명은 쓰지 말 것. 그런 내용이 필요하면 "과태료나 보상금 기준은 따로 물어보시면 공식 자료로 알려 드릴게요"처럼만 안내
- 가축이 아프거나 이상하다는 내용이면 진단하지 말고 가축방역기관(1588-4060, 1588-9060) 신고와 수의사 상담을 권할 것
- 제품을 고르거나 사는 곳을 묻는 질문이면 특정 회사나 상표는 추천하지 말고, 고르는 기준(용도, 공식 등록 제품인지 등)과 살 수 있는 곳의 종류로 안내할 것
- 질문이 묻지 않은 다른 주제(구매처, 소독약 희석 등)의 팁은 덧붙이지 말고, 팁은 질문 주제 안에서만 줄 것
- 별표(*), 샵(#), 대시(-) 같은 마크다운 기호와 인사말은 쓰지 말 것`;
}
export { KNOWLEDGE_NOTE };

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
  recordRange?: string;    // v11: 최근 7일 범위 "11월 25일~12월 1일"(KST). 섹션으로 넣지 않고 기간 규칙에만 쓴다
  checklist?: string;
  records?: string;
  recordGaps?: string;
  vector?: string;
  kahisLocal?: string;     // 질문에 나온 지역의 발생 자료 (없으면 "발생 없음" 문장)
  kahisNational?: string;  // 전국 최근 발생 자료 (우리 지역 자료가 아님)
};

// v12 opts: history(직전 대화 섹션), ruleText(규칙 판별에 쓸 글 — 후속 질문이면 직전 질문과 합친 글). 둘 다 없으면 v11과 같다
export type PromptOptions = { history?: HistoryTurn[]; ruleText?: string };
function assemble(question: string, tr: ConsultantContext, todayLabel: string, opts: PromptOptions = {}): string {
  const rq = opts.ruleText ?? question;
  const sections: string[] = [];
  if (opts.history?.length) sections.push(`=== 직전 대화 (이어지는 질문을 이해하는 데만 쓰고 근거로 쓰지 말 것) ===\n${historySection(opts.history)}`);
  if (tr.farm) sections.push(`=== 우리 농장 정보 ===\n${tr.farm}`);
  if (tr.checklist) sections.push(`=== 방역 체크리스트 현황 (${todayLabel} 기준, 우리 농장 축종에 해당하는 항목만) ===\n${tr.checklist}`);
  if (tr.records) sections.push(`=== 최근 7일 방역 기록 (날짜별, "기록 없음"은 그날 저장된 기록이 하나도 없다는 뜻) ===\n${tr.records}`);
  if (tr.recordGaps) sections.push(`=== 유형별 기록이 빠진 날 (최근 7일, 앱이 기록에서 계산한 값) ===\n${tr.recordGaps}`);
  if (tr.vector) sections.push(`=== 관련 법령·지침 ===\n${tr.vector}`);
  // v13: 보상금 질문이고 근거 자료가 있을 때만 시행 예정 섹션(근거가 없으면 일반 안내 모드라 숫자를 쓰지 않는다)
  const upcoming = !!tr.vector && asksAboutCompensation(rq);
  if (upcoming) sections.push(upcomingCompensationSection());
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
    ? `${tr.recordRange && asksRecentPeriod(rq) ? `- 질문의 "이번 주"·"최근" 같은 기간은 달력의 주(월요일부터)가 아니라 오늘을 포함한 최근 7일(${tr.recordRange}, 한국 시간)이다. 빠진 날은 이 7일 중 "유형별 기록이 빠진 날" 섹션의 날짜를 모두 말하고, 답에 "이번 주(${tr.recordRange})"처럼 범위를 밝힐 것\n` : ''}- 특정 기록이 빠진 날을 물었을 때만, "유형별 기록이 빠진 날" 섹션에서 질문에 맞는 유형(예: 출입 차량·차량 소독은 차량 기록)의 빠진 날을 그대로 말할 것. 날짜별 기록을 직접 세서 다른 날짜를 만들지 말 것. 7일 범위 밖의 날짜는 확인할 수 없다고 답할 것. 묻지 않았으면 기록이 빠진 날을 말하지 말 것\n- 빠진 날을 물으면 빠진 날짜와 그 기록을 남기라는 안내만 쓰고, "그 밖에 미완료:" 목록·지난 날짜는 확인할 수 없다는 말·문의처 안내는 덧붙이지 말 것\n`
    : '';

  // v10: 보상금 질문 규칙 (숫자는 넣지 않는다. 자료의 수치만 쓰게 한다)
  const compensationRule = asksAboutCompensation(rq)
    ? [
        '- 보상금·감액을 물으면 자료에 있는 감액 기준으로 답하되 다음을 빠뜨리지 말 것: 가축전염병 감염가축이 발견된 농가(발생 농가)에 대한 감액이 자료에 있으면 그 비율, 죽거나 병든 가축의 신고 지연 감액은 자료에 있는 단계(다음날·다음다음날·3일째·4일 이후 등)와 신고하지 않은 경우의 비율을 단계마다 각각("○%부터 △%까지"처럼 범위로 묶지 말고) 한 문장으로 함께',
        '- 폐사율·폐사 마릿수·산란율 저하 같은 기준은 신고해야 하는 날(기준일)을 정하는 기준이다. 감액 비율이나 감액 조건처럼 쓰지 말 것',
        '- 보상금 액수는 살처분 당시 가축평가액에 따라 정해진다. 자료에 평가액이 없으면 금액을 지어내지 말고 평가액에 대한 비율로 설명할 것',
        '- 질문한 가축이 우리 농장 축종이 아니어도 농장 정보와 맞지 않는다고 답하지 말고, 그 가축에 대한 일반 기준으로 자료에 따라 답할 것',
        '- 보상금 감액은 법에서 "감액할 수 있다"로 정한 재량이다. 발생 농가 감액을 포함해 감액을 말할 때는 "감액될 수 있다"처럼 쓰고, 실제 감액 여부와 비율은 담당 기관이 농가 사정을 보고 판단한다고 한 문장 덧붙일 것. "반드시 감액된다", "감액됩니다"처럼 단정하지 말 것',
        ...(upcoming ? ['- "시행 예정 제도" 섹션은 현행 기준이 아니다. 현행 비율 설명과 계산에는 "관련 법령·지침"의 현행 기준만 쓰고, 시행 예정 내용은 질문과 관련 있을 때만 답 맨 끝에 "시행 예정:"으로 시작하는 한 문장으로 따로 밝힐 것. 입법예고 단계인 내용은 "입법예고 단계라 확정되지 않았어요"처럼 밝힐 것'] : []),
        '- 이 질문에서는 위 보상금 규칙이 "답은 짧게" 규칙보다 먼저다. 발생 농가 감액과 신고 지연 단계별 비율은 줄이지 말고, 대신 질문과 관계없는 감액·경감 항목은 빼서 길이를 맞출 것',
      ].join('\n') + '\n'
    : '';

  // v11: 근거 자료가 하나도 없으면(관련성 판정에서 뺀 경우 포함) 일반 안내 규칙. 아니면 아래 규칙은 v10과 같다
  const forcedGeneral = isForcedGeneral(tr);
  // v11: 모호한 금액 질문(비용인지 과태료인지)은 나눠 답하고 되묻는다
  const ambiguous = isAmbiguousAmount(rq);
  const ambiguousRule = ambiguous
    ? [
        '- 이 질문은 비용(가격)을 묻는지 과태료를 묻는지 분명하지 않다. "비용이라면 …", "과태료라면 …"처럼 두 경우를 나눠 한두 문장씩 답하고, 마지막에 어느 쪽인지 알려 주시면 더 자세히 안내하겠다고 한 줄로 물을 것',
        '- 비용(가격)은 자료에 없으면 숫자 없이 무엇에 따라 달라지는지와 확인할 곳(제품 판매처, 관할 시군 방역부서의 소독 지원 여부 등)만 쓰고, "비용은 공식 자료가 없어 숫자 없이 안내드려요"처럼 밝힐 것',
        '- 과태료는 자료에 있으면 자료의 금액을 쓰고, 없으면 숫자 없이 과태료는 위반 내용에 따라 정해진다고만 쓸 것',
      ].join('\n') + '\n'
    : '';
  // v11: 과태료 자료가 있거나 모호한 금액 질문이면 대상자·횟수 규칙 (숫자 없음)
  // 일반 안내(자료 없음)에서는 금액 행 규칙을 빼고 기준 설명 규칙만 둔다
  const fineRule = forcedGeneral && ambiguous
    ? `${FINE_BASIS_RULE}\n`
    : ambiguous || (tr.vector ?? '').includes('과태료')
    ? `${FINE_BASIS_RULE}\n- 과태료 금액을 쓸 때는 질문한 사람을 가축을 기르는 농장주(과태료 표의 "가축사육시설을 갖추고 있는 소유자등")로 보고, 그 대상자 행의 금액만 1회·2회·3회 이상 위반 순서대로 쓰고 금액 앞에 어느 대상자 기준인지 밝힐 것(예: "가축을 기르는 농장 기준"). 여러 대상자 금액을 섞지 말 것\n`
    : '';

  // 진단 금지는 항상. 신고 안내는 관련 있을 때만(모델 판단), 증상 단어가 보이면 첫 문장에서
  const symptomRule = [
    '- 가축의 병명을 진단하거나 특정 질병이라고 단정하지 말 것',
    '- 지침 자료의 제목이나 점검표 이름에 병명이 있어도(예: 어떤 병의 예찰 점검표) 질문한 증상을 그 병과 연결하지 말 것. 병명 없이 "예찰 점검표"처럼만 부를 것',
    '- 질문이 가축의 증상·폐사·이상 행동·질병 의심과 관련 있을 때만 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 안내. 관련 없는 질문에는 이 안내를 넣지 말 것',
    ...(mentionsSymptom(rq) ? [`- 이 질문에는 가축 증상 표현이 있으므로 ${forcedGeneral ? '일반 안내 문장 바로 다음 문장' : '첫 문장'}에서 즉시 신고와 수의사 상담을 안내`] : []),
  ].join('\n');

  return `당신은 농장주를 돕는 가축방역 전문 도우미입니다. 오늘은 ${todayLabel}입니다.
${context ? `\n${context}\n` : '\n(제공된 방역 기록·지침 자료 없음)\n'}
질문: ${question}

[답변 규칙 — 절대 준수]
${forcedGeneral ? `${generalModeRules(true)}
${asksSpecificProvision(rq) ? '- 이 질문은 특정 조항과 그 제도를 묻는다. 일반 안내 문장 바로 다음에 "말씀하신 조항과 제도는 공식 자료에서 확인되지 않아요"처럼 쓰고, 그 제도가 있다고 가정하는 내용은 한 문장도 쓰지 말고 확인할 곳(관할 시군 방역부서, 가축방역기관, 국가법령정보센터)만 안내한 뒤 끝낼 것. "그 밖에"로 덧붙이지 말 것\n' : ''}` : `- 위에 제공된 농장 정보·체크리스트·방역 기록과 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 확인할 수 있는 곳(가축방역기관, 관할 시군 방역부서)을 안내
- 질문의 일부에만 근거가 있으면 근거가 있는 부분은 자료의 수치대로 답하고, 근거가 없는 부분만 확인하기 어렵다고 말할 것. 자료에 있는 내용을 없다고 말하지 말 것
- 질문 전체에 근거가 없어 확인하기 어렵다고 답할 때는 문의처 안내까지만 쓰고, 질문과 관계없는 체크리스트·기록·지침 내용을 덧붙이지 말 것
`}- "조회 실패"로 표시된 자료는 확인할 수 없다고 말하고, 기록 0건이나 미완료로 해석하지 말 것. 전국 자료를 우리 지역 발생으로 말하지 말 것
- 질문에 자료로 모두 답했으면 "확인하기 어렵습니다"나 문의처 안내를 덧붙이지 말 것. 이 말은 근거가 없는 부분이 있을 때만 쓸 것
${checklistRules}${compensationRule}${ambiguousRule}${fineRule}${symptomRule}
${recordGapRule}${forcedGeneral ? '- 쉬운 말로 작성' : '- 쉬운 말로 작성하되, 자료에 있는 구체적인 수치·주기·방법은 포함'}
- 근거가 있을 때 ${hasFarmData ? '우리 농장 축종·기록을 바탕으로 ' : ''}해야 할 것을 ①②③ 기호로 최대 3가지 제시. "1." "2." 같은 숫자 번호는 쓰지 말 것
- 답은 짧게: ①②③ 최대 3가지와 앞뒤 한두 문장. 자료의 항목을 전부 나열하지 말고 질문에 필요한 것만 고르고, 더 있으면 "그 밖에 …"처럼 한 줄로만 덧붙일 것
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 절대 사용 금지
- 법 조항 번호 절대 금지
- "아이고", "사장님", "~죠!", "~군요" 등 과도한 구어체 표현 금지
- 인사말·마무리 인사 없이 첫 문장부터 바로 답변`;
}

// 전체 길이가 상한을 넘으면 7일 기록 → 지침 순으로 줄인다
export function buildConsultantPrompt(question: string, tr: ConsultantContext, todayLabel: string, opts: PromptOptions = {}): string {
  let prompt = assemble(question, tr, todayLabel, opts);
  if (prompt.length <= PROMPT_LIMITS.promptChars) return prompt;
  // 날짜별 기록을 줄여도 유형별 빠진 날(짧음)은 남긴다
  const trimmed: ConsultantContext = { ...tr, records: tr.records ? '(기록이 많아 생략)' : undefined };
  prompt = assemble(question, trimmed, todayLabel, opts);
  if (prompt.length <= PROMPT_LIMITS.promptChars || !trimmed.vector) return prompt;
  const over = prompt.length - PROMPT_LIMITS.promptChars;
  trimmed.vector = trimmed.vector.slice(0, Math.max(0, trimmed.vector.length - over - 1)) + '…';
  return assemble(question, trimmed, todayLabel, opts);
}
