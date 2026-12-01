// eval-ai.mjs 임베딩 예산 계산 테스트 (네트워크 없음)
//   node --no-warnings scripts/test-eval-budget.mjs
import { readFileSync } from 'node:fs';
import { estimateEmbeddings, embeddingTexts } from './eval-ai.mjs';

let fail = 0;
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${cond ? '' : ` — ${detail}`}`);
  if (!cond) fail++;
};
const load = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const FF = [{ condition: 'farmflow', useContext: true, temperature: 0.1 }];
const BOTH = [{ condition: 'baseline', useContext: false, temperature: 0.1 }, ...FF, { condition: 'farmflow', useContext: true, temperature: 0.7 }];

const base = load('./eval-questions.json');
const reg = load('./regression-questions.json');
const ids = new Set(base.map((q) => q.id));
const all = [...base, ...reg.filter((q) => !ids.has(q.id))];

ok('baseline 조건은 임베딩 0', embeddingTexts('consultant-rag', '소독 얼마에요?', BOTH[0], false).texts.length === 0);
const amb = embeddingTexts('consultant-rag', '소독 얼마에요?', FF[0], false);
ok('모호한 금액 질문은 과태료 검색 문장까지 2건', amb.texts.length === 2, JSON.stringify(amb));
const comp = embeddingTexts('consultant-rag', '살처분 보상금은 얼마나 받아요?', FF[0], false);
ok('보상금 질문은 COMPENSATION_QUERIES까지', comp.texts.length >= 2, JSON.stringify(comp));
ok('defense는 질문 1 + 재검색 1', JSON.stringify(embeddingTexts('defense-rag-staging', '소독 안 하면 과태료 얼마야?', FF[0], true)) === JSON.stringify({ texts: ['소독 안 하면 과태료 얼마야?'], rewrites: 1 }));

const fu = embeddingTexts('consultant-rag', '보통 얼만지', FF[0], false, [{ q: '소독 비용 얼마야?', a: '소독 비용은 …' }]);
ok('v12 이어지는 질문은 직전 질문과 합친 글로 센다', fu.texts.length >= 1 && fu.texts[0].includes('소독 비용'), JSON.stringify(fu));
const e1 = estimateEmbeddings('consultant-rag', all, FF, false);
ok(`회귀 질문 ${all.length}개 × farmflow-0.1 한 번: 최대 ${e1.worst}건, 캐시 적용 ${e1.cached}건 — 예산 300 안`, e1.worst <= 300 && e1.cached <= e1.worst, JSON.stringify(e1));
const e2 = estimateEmbeddings('consultant-rag', all, BOTH, false);
ok('조건 3개면 baseline은 0, farmflow 두 조건은 같은 문장이라 캐시 적용 값은 그대로', e2.worst === e1.worst * 2 && e2.cached === e1.cached, JSON.stringify(e2));
const many = Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, question: `살처분 보상금 질문 ${i}` }));
const e3 = estimateEmbeddings('consultant-rag', many, BOTH, false);
ok('보상금 검색 문장은 질문이 달라도 한 번만(캐시 적용 값)', e3.cached === 41, JSON.stringify(e3));
ok('질문 40개 × 조건 3개(보상금)는 최대 160건', e3.worst === 160, JSON.stringify(e3));

console.log(fail ? `\n실패 ${fail}` : '\n모두 통과');
process.exit(fail ? 1 : 0);
