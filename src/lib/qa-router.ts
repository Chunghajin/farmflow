// AI 질문 자동 분류 (순수 함수, 외부 import 없음 — scripts/test-qa-router.mjs가 Node로 바로 불러 테스트한다)
//
// 기본은 consultant(방역 도우미). AI 평가가 consultant로 돌았으므로 의도가 분명할 때만 다른 함수로 보낸다.
//   defense : 과태료·이의신청·행정처분
//   graph   : "우리 농장 기준" 전파 경로, 차량·사람 이동 위험
//             (○○병은 어떻게 전파되나·잠복기 같은 일반 질병 지식은 consultant가 지침에서 찾는다.
//              graph-rag의 질병 지식 모드는 근거 자료 없이 답하기 때문)
//   두 의도가 섞이면(과태료+전파, 과태료+보상금) 애매하므로 consultant
// 키워드 규칙을 고른 이유(Solar 분류 호출 대비): 0ms, 호출 한도 없음, 같은 질문은 항상 같은 결과라 테스트로 고정할 수 있음,
// 못 잡은 질문은 기본(consultant)으로 가서 안전함. 2026-11-29 DEVLOG 참고.

export type QaRoute = 'consultant' | 'graph' | 'defense';

export type RouteResult = { route: QaRoute; reason: string };

export const ROUTE_INFO: Record<QaRoute, { fn: string; label: string; answeredBy: string; icon: string; accent: string; accentSoft: string }> = {
  consultant: { fn: 'consultant-rag', label: '방역 도우미', answeredBy: '방역 도우미가 답했어요', icon: 'person-circle', accent: '#059669', accentSoft: '#ecfdf5' },
  graph:      { fn: 'graph-rag',      label: '감염 경로 분석', answeredBy: '감염 경로 분석이 답했어요', icon: 'git-network', accent: '#7c3aed', accentSoft: '#f5f3ff' },
  defense:    { fn: 'defense-rag',    label: '과태료 안내', answeredBy: '과태료 안내가 답했어요', icon: 'shield-half', accent: '#dc2626', accentSoft: '#fef2f2' },
};

const DEFENSE = /과태료|이의\s*(신청|제기)|행정\s*처분|처분\s*(통지|사전)|과징금|벌금/;
// 보상금 감액·감경은 consultant 영역(살처분 보상금 지침). 과태료와 함께 나오면 애매로 본다
const COMPENSATION = /보상금|살처분\s*보상|감액/;
const GRAPH: RegExp[] = [
  /(우리|내|이)\s*농장.{0,15}(감염|전파|전염)\s*(경로|원인)|(감염|전파|전염)\s*(경로|원인).{0,15}(우리|내|이)\s*농장|어디서\s*(옮|들어|전염|감염)/,
  /(차량|사료차|분뇨차|가축\s*운반|컨설턴트|방문자|사람).{0,12}(위험|다녀|왔|들렀|방문했|접촉|이동\s*(경로|기록))/,
  /(위험한|의심\s*되는|오염된)\s*(차량|농장|사람)/,
  /확진\s*농장.{0,12}(연결|접촉|다녀|방문|들렀)/,
  /(우리\s*농장|내\s*농장).{0,10}감염\s*위험/,
];

export function routeQuestion(question: string): RouteResult {
  const q = question.trim();
  const d = DEFENSE.exec(q);
  const g = GRAPH.map((r) => r.exec(q)).find((m): m is RegExpExecArray => !!m);
  const c = COMPENSATION.exec(q);
  if (d && g) return { route: 'consultant', reason: `애매: 과태료('${d[0]}')와 전파('${g[0]}')가 함께 나옴` };
  if (d && c) return { route: 'consultant', reason: `애매: 과태료('${d[0]}')와 보상금('${c[0]}')이 함께 나옴` };
  if (d) return { route: 'defense', reason: `'${d[0]}'` };
  if (g) return { route: 'graph', reason: `'${g[0]}'` };
  return { route: 'consultant', reason: '기본' };
}

// 질문창 아래 안내 (Codex 검수 #5: 질문은 교내 LLM·Gemini로 전송된다)
export const PRIVACY_HINT = '이름·주소·연락처는 적지 마세요. 질문은 AI 모델로 전송됩니다.';

// AI 질문 탭의 예시 질문 (예전 카드 5개에서 하나씩)
export const EXAMPLE_QUESTIONS: string[] = [
  '소독은 얼마나 자주 해야 하나요?',
  '최근 2주 내에 확진 농장과 연결된 차량이 우리 농장 근처에 왔나요?',
  '닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?',
  '과태료 통지서를 받았는데 어떻게 대응해야 하나요?',
  '방역일지에 꼭 적어야 하는 항목이 뭔가요?',
];
