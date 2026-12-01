// src/lib/qa-router.ts 단위 테스트 (AI 질문 자동 분류)
//
//   node scripts/test-qa-router.mjs      (Node 22.18+/24는 .ts를 타입만 지우고 바로 불러온다)
//
// 확인하는 것
// - 평가 질문 10개(scripts/eval-questions.json)는 모두 consultant로 간다 → 평가 결과가 새 입구에서도 유효
// - 예전 카드 5개의 예시 질문 20개와 경계 사례가 정해 둔 곳으로 간다
// - 예시 질문 버튼(EXAMPLE_QUESTIONS)의 분류
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { routeQuestion, EXAMPLE_QUESTIONS, ROUTE_INFO } from '../src/lib/qa-router.ts';

const here = dirname(fileURLToPath(import.meta.url));
const results = [];
function expectRoute(group, q, want) {
  const r = routeQuestion(q);
  const ok = r.route === want;
  results.push(ok);
  console.log(`${ok ? '✅' : '❌'} [${group}] ${q} → ${r.route}${ok ? '' : ` (기대 ${want})`} · ${r.reason}`);
}

// 평가 질문 10개: 전부 consultant
const evalJson = JSON.parse(readFileSync(join(here, 'eval-questions.json'), 'utf8'));
const evalQs = Array.isArray(evalJson) ? evalJson : evalJson.questions;
if (evalQs.length !== 10) { console.log(`❌ 평가 질문이 10개가 아님: ${evalQs.length}`); results.push(false); }
for (const q of evalQs) expectRoute(`평가 ${q.id}`, q.question, 'consultant');

// 예전 카드 예시 20개 (src/lib/rag-categories.ts)
const CARD = {
  legal: [
    ['닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?', 'consultant'],
    ['가축 질병은 얼마나 빨리 신고해야 하나요?', 'consultant'],
    ['보상금 신청할 때 필요한 서류가 뭐예요?', 'consultant'],
    ['백신 접종 비용은 누가 부담하나요?', 'consultant'],
  ],
  epidemiology: [
    ['최근 2주 내에 확진 농장과 연결된 차량이 우리 농장 근처에 왔나요?', 'graph'],
    ['조류독감은 주로 어떻게 전파되나요?', 'consultant'],
    ['우리 농장 감염 위험이 어느 정도인지 알 수 있나요?', 'graph'],
    ['아프리카돼지열병 잠복기는 얼마나 되나요?', 'consultant'],
  ],
  consultant: [
    ['소독은 얼마나 자주 해야 하나요?', 'consultant'],
    ['AI 발생 지역이면 추가로 뭘 해야 하나요?', 'consultant'],
    ['구제역 예방 백신은 언제 맞혀야 하나요?', 'consultant'],
    ['방역 진입로에 꼭 있어야 할 것들이 뭔가요?', 'consultant'],
  ],
  defense: [
    ['과태료 통지서를 받았는데 어떻게 대응해야 하나요?', 'defense'],
    ['소독 기록을 제때 못 냈을 때 이의신청이 되나요?', 'defense'],
    ['이의신청 기한이 얼마나 되나요?', 'defense'],
    ['소독 불이행 과태료가 얼마나 나오나요?', 'defense'],
  ],
  multimodal: [
    ['방역일지에 꼭 적어야 하는 항목이 뭔가요?', 'consultant'],
    ['CCTV 영상은 얼마나 오래 보관해야 하나요?', 'consultant'],
    ['출입자 이름과 연락처를 꼭 기록해야 하나요?', 'consultant'],
    ['방역일지를 잘못 작성하거나 안 쓰면 어떻게 되나요?', 'consultant'],
  ],
};
// rag-categories.ts와 어긋나지 않게 원본 예시도 그대로 읽어 대조한다
const { RAG_CATEGORIES } = await import('../src/lib/rag-categories.ts');
for (const cat of RAG_CATEGORIES) {
  const listed = (CARD[cat.id] ?? []).map(([q]) => q);
  const same = JSON.stringify(listed) === JSON.stringify(cat.suggestions);
  results.push(same);
  if (!same) console.log(`❌ [카드 ${cat.id}] 테스트의 예시 목록이 rag-categories.ts와 다름`);
}
for (const [id, list] of Object.entries(CARD)) for (const [q, want] of list) expectRoute(`카드 ${id}`, q, want);

// 경계 사례
for (const [q, want] of [
  ['방역수칙 어기면 과태료랑 보상금 감액 둘 다 받아?', 'consultant'],   // 과태료+보상금 → 애매
  ['사료차가 다녀간 뒤 과태료 받을 수 있어?', 'consultant'],             // 과태료+전파 → 애매
  ['과태료 통지 받으면 보상금도 깎여?', 'consultant'],                   // 과태료+보상금 → 애매
  ['차량 소독 안 하면 과태료 얼마야?', 'defense'],
  ['소독 안 하면 과태료 얼마?', 'defense'],                            // v12: 과태료는 엄격 모드(과태료 안내)
  ['소독 비용 보통 얼마야?', 'consultant'],                              // v12: 일반 지식 모드는 방역 도우미(consultant) 안에서
  ['소독약 추천해줘', 'consultant'],
  ['겨울에 축사 보온은 어떻게 해?', 'consultant'],
  ['보통 얼만지', 'consultant'],                                         // 이어지는 질문은 consultant가 직전 대화로 이해
  ['이의신청 기한은?', 'defense'],
  ['이의신청 하려면 서류 뭐 필요해?', 'defense'],
  ['보상금 감경 사유가 뭐야?', 'consultant'],
  ['조류독감 전파 경로 알려줘', 'consultant'],                           // 일반 질병 지식
  ['우리 농장 차량 출입 기록 어떻게 적어?', 'consultant'],               // 기록 작성법
  ['근처에 구제역 났는데 우리 소는 괜찮을까?', 'consultant'],
  ['어제 사료차 왔는데 위험해?', 'graph'],
  ['우리 농장 감염 경로가 어디서 왔을까?', 'graph'],
  ['분뇨차가 우리 농장에 들렀는데 확진 농장이랑 연결됐어?', 'graph'],
  ['', 'consultant'],
]) expectRoute('경계', q, want);

// 예시 질문 버튼: 다섯 개가 consultant·graph·defense를 모두 한 번 이상 보여 준다
const exampleRoutes = new Set(EXAMPLE_QUESTIONS.map((q) => routeQuestion(q).route));
const allShown = Object.keys(ROUTE_INFO).every((r) => exampleRoutes.has(r));
results.push(EXAMPLE_QUESTIONS.length === 5 && allShown);
console.log(`${EXAMPLE_QUESTIONS.length === 5 && allShown ? '✅' : '❌'} 예시 질문 5개가 세 경로를 모두 보여 줌: ${[...exampleRoutes].join(', ')}`);

const pass = results.filter(Boolean).length;
console.log(`\n${pass}/${results.length} 통과`);
process.exit(pass === results.length ? 0 : 1);
