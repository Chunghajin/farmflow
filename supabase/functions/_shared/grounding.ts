// 근거 규칙 (순수 문자열, 외부 import 없음) — legal-rag·defense-rag·graph-rag 프롬프트 공용, 일반 안내 모드는 consultant-rag·defense-rag 공용
// consultant-rag/prompt.ts의 근거 규칙(2026-11-28 2차 보정)과 같은 내용이다.
//   1. 자료에 근거해서만 답하고, 없는 내용(특히 금액·기간·비율 같은 숫자)은 지어내지 않는다
//   2. 질문 일부에만 근거가 있으면 있는 부분만 답하고, 자료에 있는 내용을 없다고 하지 않는다
//   3. 질문 전체에 근거가 없으면 문의처 안내까지만 쓰고 다른 내용을 덧붙이지 않는다
//   4. 다른 항목의 숫자를 옮겨 쓰지 않는다
//      (2026-11-28: 지침 문서가 비어 있을 때 solar가 프롬프트에 박힌 "보상금 신청 최대 6개월"을
//       "출입 기록 최소 6개월 보관"으로 옮겨 답했다)

export const NO_BASIS = '제공된 자료로는 확인하기 어렵습니다';
const CONTACT = '관할 시군 방역부서나 가축방역기관';

// sourceLabel: 프롬프트 안에서 자료 섹션을 부르는 이름 (예: "법령·지침 자료", "이동 기록과 방역 공지")
// generalMode(2026-12-01, defense-rag): 질문 전체에 근거가 없을 때 "확인하기 어렵다"로 끝내지 않고 일반 안내 모드로 답한다
//   (generalModeRules를 함께 넣는다). legal-rag·graph-rag는 예전 그대로(generalMode 없음)
export function groundingRules(sourceLabel: string, opts: { generalMode?: boolean } = {}): string {
  const noBasis = opts.generalMode
    ? `- 위에 제공된 ${sourceLabel}에 근거해서만 답변. 자료에 없는 내용, 특히 금액·기간·비율·일수 같은 숫자는 추측하거나 지어내지 말 것`
    : `- 위에 제공된 ${sourceLabel}에 근거해서만 답변. 자료에 없는 내용, 특히 금액·기간·비율·일수 같은 숫자는 추측하거나 지어내지 말고 "${NO_BASIS}"라고 분명히 말한 뒤 ${CONTACT}에 확인하라고 안내`;
  return [
    noBasis,
    '- 질문의 일부에만 근거가 있으면 근거가 있는 부분은 자료의 수치대로 답하고, 근거가 없는 부분만 확인하기 어렵다고 말할 것. 자료에 있는 내용을 없다고 말하지 말 것',
    ...(opts.generalMode ? [] : ['- 질문 전체에 근거가 없어 확인하기 어렵다고 답할 때는 문의처 안내까지만 쓰고, 질문과 관계없는 내용을 덧붙이지 말 것']),
    '- 자료에 있는 숫자라도 질문이 묻는 대상과 다른 항목의 숫자(예: 보상금 신청 기한을 기록 보관 기간으로)를 옮겨 쓰지 말 것',
  ].join('\n');
}

// 법령 문장의 비율 표기를 모델에 넘기기 전에 바꾼다: "100분의 60" → "60%" (2026-11-29)
// solar가 별표 2의 "가축평가액의 100분의 60에 해당하는 금액"을 "가축평가액의 60가 감액"처럼 옮겨 비율이 깨졌다.
// 원문(legal_docs.chunk)과 화면의 출처(sources)는 바꾸지 않고, 프롬프트에 들어가는 글자만 바꾼다
export function normalizeLawText(s: string): string {
  return s.replace(/100\s*분의\s*(\d+(?:\.\d+)?)/g, '$1%');
}

// ── 일반 안내 모드 (2026-12-01) ─────────────────────────────────────
// 검색된 근거가 없거나 질문과 관련 없으면 답 맨 앞에 GENERAL_PREFIX를 붙이고, 일반적인 방법·고려할 점·확인할 곳만 안내한다.
// 이 모드에서는 금액·가격·비율·기간 같은 숫자, 법 조항, 병명을 쓰지 않는다. consultant-rag·defense-rag 공용.
// 응답의 basis('grounded' | 'general')로 화면이 "참고한 지침" 대신 "일반 안내"로 표시한다.
export const GENERAL_PREFIX = '공식 자료에 근거가 없어 일반적인 안내예요.';
// 'knowledge'(v12): 엄격 주제가 아닌 질문을 모델의 일반 지식으로 답함 — 화면 라벨 "AI 일반 지식"
export type AnswerBasis = 'grounded' | 'general' | 'knowledge';

// forced: 코드가 근거 없음을 확정했을 때(검색 결과 0건 등). 아니면 모델이 자료와 질문의 관련성을 보고 고른다
export function generalModeRules(forced: boolean): string {
  const when = forced
    ? `- 이번 질문에는 제공된 근거 자료가 없다. 답 맨 앞에 "${GENERAL_PREFIX}"를 그대로 쓰고, 아래 일반 안내 규칙으로만 답할 것`
    : `- 위 자료가 질문과 관련이 없어 질문의 어느 부분에도 근거가 없으면, 답 맨 앞에 "${GENERAL_PREFIX}"를 그대로 쓰고 아래 일반 안내 규칙으로만 답할 것. 질문의 일부라도 자료에 근거가 있으면 이 문장을 쓰지 말 것`;
  return [
    when,
    '- 일반 안내 규칙: 일반적인 방법, 고려할 점, 확인할 곳(관할 시군 방역부서, 가축방역기관, 제품 설명서·판매처 등)만 쉬운 말로 두세 문장 또는 ①②③로 안내',
    '- 일반 안내에서는 금액·가격·비율·기간·횟수·일수 같은 숫자를 숫자로도 말로도(예: 일주일, 이틀, 두 번) 절대 쓰지 말 것. 법 조항과 병명도 쓰지 말 것',
    '- 질문이 우리 농장의 특정 값(금액·수량 등)이나 특정 조항·제도를 묻는데 자료에 없으면, 일반 안내 문장 바로 다음에 그 값이나 조항·제도는 공식 자료에서 확인되지 않는다고 분명히 쓰고, 그 값을 추정하거나 그 제도가 있다고 가정한 절차(준비물·대상·방법)를 쓰지 말 것. 이때는 확인할 곳만 안내하고 끝낼 것',
  ].join('\n');
}

// 과태료 기준 설명 규칙 (2026-12-01): 과태료 금액은 위반한 사람(대상자)과 위반 횟수 둘 다에 따라 달라진다.
// "축종이나 시설 종류가 아닌 위반 횟수에 따라"처럼 한쪽만 기준이라고 답한 일이 있었다. v10 q12는 "축종·시설별로"라고 했다(별표 3 소독 과태료에 축종 구분 없음)
export const FINE_BASIS_RULE =
  '- 과태료 금액은 위반한 사람(대상자)과 위반 횟수 둘 다에 따라 달라진다. 기준을 설명할 때는 "대상자와 위반 횟수에 따라 다르다"고 쓰고, 둘 중 하나만 기준이라거나 다른 하나는 상관없다고 쓰지 말 것. 자료에 없는 기준(예: 축종별)을 덧붙이지 말 것';

// 일반 안내 답에서 지울 표현. 질문에 이미 나온 병명은 질문을 되짚는 것이라 허용한다.
// 신고 전화(1588-4060·1588-9060)는 프롬프트가 주는 번호라 숫자로 세지 않는다
const PHONE_RE = /1588\s*-\s*(4060|9060)/g;
// '단독'은 "단독으로"와 겹쳐서 뺐다(check-regression.mjs의 q04 병명 목록과는 다르다)
export const DISEASE_RE = /구제역|아프리카\s*돼지\s*열병|돼지\s*열병|ASF|CSF|PRRS|생식기\s*호흡기|써코|PCV|유행성\s*설사|PED|TGE|전염성\s*위장염|인플루엔자|조류\s*독감|독감|폐렴|살모넬라|일본\s*뇌염|파보|결핵|브루셀라|렙토|글래서|부종병|대장균증|오제스키|수포병|SVD|럼피스킨|뉴캣슬|블루텅|광견병|탄저/g;
const NUMBER_WORD_RE = /(이틀|사흘|나흘|열흘|일주일|보름|한\s*달|두\s*달|석\s*달|반년|(두|세|네|다섯)\s*(번|차례|배))/;
const MONEY_WORD_RE = /[만천백억]\s*원|퍼센트|(?<![가-힣])프로(?!그램|세스|젝트|필)/;

// 한 문장에서 일반 안내 규칙 위반을 찾는다 (없으면 빈 배열). 회귀 검사기(scripts/check-regression.mjs)도 같은 함수를 쓴다
export function generalViolations(sentence: string, question = ''): string[] {
  const s = sentence.replace(PHONE_RE, '');
  const out: string[] = [];
  const digit = /\d+(?:[.,]\d+)?\s*(%|원|만\s*원|일|주|개월|달|년|시간|분|회|번|배|마리|두|ml|mL|L|리터|kg|g)?/.exec(s);
  if (digit) out.push(`숫자 "${digit[0].trim()}"`);
  const word = NUMBER_WORD_RE.exec(s) ?? MONEY_WORD_RE.exec(s);
  if (word) out.push(`숫자 표현 "${word[0]}"`);
  for (const m of s.matchAll(DISEASE_RE)) {
    if (!question.replace(/\s/g, '').includes(m[0].replace(/\s/g, ''))) { out.push(`병명 "${m[0]}"`); break; }
  }
  return out;
}

// 문장 나누기: 줄을 지키면서 줄 안을 마침표·물음표·느낌표 뒤에서 나눈다
function splitSentences(line: string): string[] {
  return line.split(/(?<=[.!?。])\s+/).filter((x) => x.trim());
}

// 답에서 일반 안내 모드인지 정하고 정리한다.
//  - 답 어디에든 GENERAL_PREFIX가 있으면(또는 forcedGeneral이면) 일반 안내: 접두 문장을 맨 앞에 한 번만 두고,
//    숫자·병명이 든 문장을 지운다(모델이 규칙을 어겨도 숫자를 내보내지 않는 안전장치). removed는 지운 문장 수(로그·평가용)
//  - 아니면 근거 답: 그대로
export function finalizeAnswerBasis(answer: string, opts: { forcedGeneral: boolean; question?: string }): { text: string; basis: AnswerBasis; removed: string[] } {
  const prefixRe = /공식\s*자료에\s*근거가\s*없어\s*일반적인\s*안내(예요|입니다)\.?/g;
  const hasPrefix = prefixRe.test(answer);
  if (!hasPrefix && !opts.forcedGeneral) return { text: answer, basis: 'grounded', removed: [] };
  const body = answer.replace(prefixRe, '').trim();
  const removed: string[] = [];
  const lines = body.split('\n').map((line) => {
    const kept = splitSentences(line).filter((sent) => {
      const v = generalViolations(sent, opts.question ?? '');
      if (v.length) removed.push(sent.trim());
      return v.length === 0;
    });
    return kept.join(' ');
  });
  const cleaned = lines.filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim())).join('\n').trim();
  const fallback = '관할 시군 방역부서나 가축방역기관에 확인해 보세요.';
  return { text: `${GENERAL_PREFIX}\n${cleaned || fallback}`, basis: 'general', removed };
}

// 증상 질문 답에서 질문에 없는 병명을 지운다 (2026-12-01, consultant-rag)
// 진단 금지·"점검표 이름의 병명을 증상과 연결하지 말 것" 규칙(v9)이 있어도 "이 증상들은 구제역 예찰 점검표에서 확인하는 항목입니다"처럼
// 가끔 병명을 붙였다(같은 프롬프트로 v10 15번 중 1번, v11 임시 함수 15번 중 3번).
//  1) 자료 이름 앞의 병명("구제역 예찰 점검표", "구제역 긴급행동지침")은 병명만 뗀다 → "예찰 점검표"
//  2) 그래도 병명이 남은 문장 중 신고·수의사 안내 문장(신고, 수의사, 1588)은 병명을 "가축 질병"으로 바꾸고 문장은 남긴다(신고 안내가 먼저)
//  3) 그 밖에 병명이 남은 문장(증상을 병과 연결하는 문장)은 지운다
// 처음에는 신고 전화가 든 문장은 병명째 남기고 나머지는 문장을 통째로 지웠다(행동 안내 "② 구제역 예찰 점검표 … 점검하십시오"까지 지움)
const DOC_AFTER_DISEASE = String.raw`\s*(예찰|점검표|긴급\s*행동\s*지침|행동\s*지침|SOP|방역\s*실시\s*요령|표준)`;
function fixParticles(t: string): string {
  return t
    .replace(/가축 질병([\s·,]*(및|또는|이나|나|과|와|그리고)?[\s·,]*가축 질병)+/g, '가축 질병')
    .replace(/가축 질병가(?=[\s.,)]|$)/g, '가축 질병이').replace(/가축 질병를/g, '가축 질병을')
    .replace(/가축 질병는/g, '가축 질병은').replace(/가축 질병와/g, '가축 질병과').replace(/가축 질병로(?!서)/g, '가축 질병으로');
}
export function dropDiseaseSentences(answer: string, question: string): { text: string; removed: string[]; edited: string[] } {
  const q = question.replace(/\s/g, '');
  const foreign = (name: string) => !q.includes(name.replace(/\s/g, ''));
  const removed: string[] = [];
  const edited: string[] = [];
  const lines = answer.split('\n').map((line) => splitSentences(line).map((sent) => {
    // 1) 자료 이름 앞 병명만 떼기
    let out = sent.replace(new RegExp(`(${DISEASE_RE.source})(?=${DOC_AFTER_DISEASE})\\s*`, 'g'), (m, name) => (foreign(name) ? '' : m));
    const left = [...out.matchAll(DISEASE_RE)].some((m) => foreign(m[0]));
    if (left) {
      if (/신고|수의사|1588\s*-\s*(4060|9060)/.test(out)) {
        // 2) 신고·수의사 안내 문장: 병명만 바꾸고 남긴다
        out = fixParticles(out.replace(DISEASE_RE, (name) => (foreign(name) ? '가축 질병' : name)));
      } else {
        // 3) 증상을 병과 연결하는 문장: 지운다
        removed.push(sent.trim());
        return '';
      }
    }
    if (out !== sent) edited.push(`${sent.trim()} → ${out.trim()}`);
    return out;
  }).filter((x) => x.trim()).join(' '));
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), removed, edited };
}

// 답의 "20퍼센트" 표기를 "20%"로 (2026-12-01). 모델이 가끔 퍼센트로 써서(v10·v11 모두 q05·q11 답의 약 5~10%) 화면 표기가 섞이고
// 회귀 검사기가 비율을 못 찾았다. 일반 안내 답에서는 숫자 문장이 지워지므로 근거 답에만 쓴다
export function normalizePercentWords(text: string): string {
  return text.replace(/(\d+(?:\.\d+)?)\s*퍼센트/g, '$1%');
}

// ── AI 일반 지식 모드 (2026-12-01 v12, consultant-rag) ──────────────
// 엄격 주제(법령·과태료·보상금·질병·농장 기록·방역 기준)가 아닌 질문을 모델의 일반 지식으로 답한다.
// 대략적인 범위 숫자는 허용하되 법 조항·과태료/보상금/감액 숫자·병명은 쓰지 않고, 끝에 아래 한 줄만 붙인다(반복 경고 금지)
export const KNOWLEDGE_NOTE = 'AI 일반 지식이라 실제 가격·상황과 다를 수 있어요.';
const FINE_MONEY_RE = /(과태료|벌금|과징금|보상금|감액)[^.!?。\n]*\d|\d[^.!?。\n]*(과태료|벌금|과징금|보상금|감액)/;
// 모델이 스스로 붙인 AI·면책 경고 문장(앱이 한 줄을 붙이므로 지운다)
const DISCLAIMER_RE = /(AI|인공지능)[^.!?。\n]{0,20}(지식|답변|정보|안내)|실제[^.!?。\n]{0,20}다를\s*수|참고용|정확하지\s*않을\s*수/;

// 일반 지식 답 한 문장의 금지 표현(없으면 빈 배열). 회귀 검사기도 같은 함수를 쓴다
export function knowledgeViolations(sentence: string, question = ''): string[] {
  const s = sentence.replace(PHONE_RE, '');
  const out: string[] = [];
  const art = /제\s*\d+\s*조/.exec(s);
  if (art) out.push(`조항 "${art[0]}"`);
  const fine = FINE_MONEY_RE.exec(s);
  if (fine) out.push(`과태료·보상금 숫자 "${fine[0].slice(0, 20)}"`);
  for (const m of s.matchAll(DISEASE_RE)) {
    if (!question.replace(/\s/g, '').includes(m[0].replace(/\s/g, ''))) { out.push(`병명 "${m[0]}"`); break; }
  }
  return out;
}

// 일반 지식 답 정리: 금지 표현이 든 문장과 모델이 붙인 경고 문장을 지우고, 끝에 KNOWLEDGE_NOTE를 한 번만 붙인다
export function finalizeKnowledgeAnswer(answer: string, question: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const lines = answer.split('\n').map((line) => splitSentences(line).filter((sent) => {
    if (knowledgeViolations(sent, question).length || DISCLAIMER_RE.test(sent)) { removed.push(sent.trim()); return false; }
    return true;
  }).join(' '));
  const body = lines.filter((l) => l.trim()).join('\n').trim();
  return { text: `${body || '관할 시군 방역부서나 가까운 농협·동물약품 판매점에 물어보시면 정확하게 알려 줄 거예요.'}\n${KNOWLEDGE_NOTE}`, removed };
}
