// src/lib/source-lines.ts 단위 테스트 ("참고한 지침" 표시)
//
//   npm run test:sources      (Node 22.18+/24는 .ts를 타입만 지우고 바로 불러온다)
import { groupSources, pickSourceLine, shortHeading, splitRow } from '../src/lib/source-lines.ts';

const results = [];
function check(name, cond, detail = '') {
  results.push(cond);
  console.log(`${cond ? '✅' : '❌'} ${name}${cond ? '' : ` — ${detail}`}`);
}

// 운영 legal_docs의 별표 3 정리본 조각(id 697)과 같은 형식
const FINE = '가축전염병 예방법 시행령 [별표 3] 과태료의 부과기준 (2026.4.21 개정, 2026.4.23 시행)';
const H = '퍼. 법 제17조제2항 전단 또는 제3항을 위반하여 소독을 하지 않은 경우';
const chunk697 = [
  `${H} — 1) 가축사육시설을 갖추고 있는 소유자등: 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원 (근거: 법 제60조제3항제3호)`,
  `${H} — 2) 식용란의 수집판매업자: 1회 위반 50만원, 2회 위반 100만원, 3회 이상 위반 200만원 (근거: 법 제60조제3항제3호)`,
  `${H} — 3) 「축산물 위생관리법」에 따른도축장, 집유장의 영업자 및 식용란선별포장업자: 1회 위반 100만원, 2회 위반 150만원, 3회 이상 위반 200만원 (근거: 법 제60조제3항제3호)`,
].join('\n');
const answer = '가축을 기르는 농장 기준으로 소독을 하지 않으면 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원의 과태료가 부과될 수 있어요.';

check('머리말 줄이기', shortHeading(H) === '퍼. 소독을 하지 않은 경우', shortHeading(H));
check('"위반하여"가 없는 머리말은 그대로', shortHeading('다. 법 제5조제5항에 따른 서류의 제출을 거부한 경우') === '다. 법 제5조제5항에 따른 서류의 제출을 거부한 경우');
const row = splitRow(chunk697.split('\n')[0]);
check('행 나누기: 머리말·본문, (근거: …) 뗌', row.heading === '퍼. 소독을 하지 않은 경우' && row.text === '1) 가축사육시설을 갖추고 있는 소유자등: 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원', JSON.stringify(row));

const picked = pickSourceLine(chunk697, answer);
check('답에 쓴 행(농장주 50·200·300) 하나를 고름', picked.text.startsWith('1) 가축사육시설을 갖추고 있는 소유자등'), JSON.stringify(picked));

// 같은 문서 조각 둘이 같은 머리말 → 머리말은 한 번만, 다른 문서는 따로
const chunkB = `${H} — 2) 식용란의 수집판매업자: 1회 위반 50만원, 2회 위반 100만원, 3회 이상 위반 200만원 (근거: 법 제60조제3항제3호)\n고. 법 제17조제4항을 위반하여 소독실시기록부를 갖추어 두지 않은 경우: 1회 위반 50만원, 2회 위반 150만원, 3회 이상 위반 300만원 (근거: 법 제60조제3항제4호)`;
const sop = '2.10.6 축사 입구에는 발판소독조가 설치되어야 하며 소독액은 2~3일에 한 번씩 교체하며 유기물 오염 시 즉시 교체한다. 2.10.7 축사 내부는 주 1회 이상 소독한다.';
const groups = groupSources(
  [{ source: FINE, chunk: chunk697 }, { source: '구제역 긴급행동지침(SOP).pdf', chunk: sop }, { source: FINE, chunk: chunkB }],
  answer + ' 소독조 소독액은 2~3일에 한 번씩 교체하세요.',
  (s) => s.replace(/\.(pdf|docx?|txt)$/i, ''),
);
check('문서 제목별로 모음(2개 문서)', groups.length === 2 && groups[0].title === FINE && groups[1].title === '구제역 긴급행동지침(SOP)', JSON.stringify(groups.map((g) => g.title)));
const fineLines = groups[0].lines;
check('같은 문서의 조각마다 한 행', fineLines.length === 2, JSON.stringify(fineLines));
check('같은 머리말은 처음 한 번만', fineLines.filter((l) => l.heading === '퍼. 소독을 하지 않은 경우').length === 1 && fineLines.every((l) => !l.text.startsWith('퍼.')), JSON.stringify(fineLines));
check('문장 조각은 답과 겹치는 문장 하나', groups[1].lines.length === 1 && groups[1].lines[0].text.includes('2~3일'), JSON.stringify(groups[1].lines));
check('같은 행은 두 번 보이지 않음', groupSources([{ source: FINE, chunk: chunk697 }, { source: FINE, chunk: chunk697 }], answer, (s) => s)[0].lines.length === 1);

// 한 줄짜리 "머리말 — 행" 조각(별표 2)은 항목 기호 "파." 뒤에서 나누지 않는다
const one = groupSources([{ source: 'B2', chunk: '파. 법 제17조제2항 전단 또는 제3항을 위반하여 소독을 하지 않은 경우 — 가축평가액의 5%에 해당하는 금액' }], answer, (s) => s)[0].lines;
check('한 줄 조각: 머리말 "파. …"과 행', one.length === 1 && one[0].heading === '파. 소독을 하지 않은 경우' && one[0].text === '가축평가액의 5%에 해당하는 금액', JSON.stringify(one));
const prose = pickSourceLine('가. 축사 입구에는 발판소독조를 설치한다. 소독액은 2~3일에 한 번씩 교체한다.', '소독액은 2~3일마다 교체하세요.');
check('문장 조각: 항목 기호 뒤에서 나누지 않고 답과 겹치는 문장', prose.text === '소독액은 2~3일에 한 번씩 교체한다.', JSON.stringify(prose));

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} 통과`);
process.exit(passed === results.length ? 0 : 1);
