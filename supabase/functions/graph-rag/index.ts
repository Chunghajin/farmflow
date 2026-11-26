import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireUser } from '../_shared/auth.ts';
import { assertGeminiOk, isRateLimitError, rateLimitResponse } from '../_shared/gemini.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';

// ── 농림축산검역본부 가축질병발생정보 API ──────────────────────────
async function fetchMafraOutbreaks(): Promise<string | null> {
  const apiKey = Deno.env.get('MAFRA_API_KEY');
  if (!apiKey) return null;
  try {
    const BASE = `http://211.237.50.150:7080/openapi/${apiKey}/json/Grid_20151204000000000316_1`;
    // 1단계: 총 건수 조회
    const r1 = await fetch(`${BASE}/1/1`, { signal: AbortSignal.timeout(5000) });
    if (!r1.ok) return null;
    const j1 = await r1.json();
    const total: number = j1.Grid_20151204000000000316_1?.totalCnt ?? 0;
    if (total === 0) return null;
    // 2단계: 최신 10건 조회
    const start = Math.max(1, total - 9);
    const r2 = await fetch(`${BASE}/${start}/${total}`, { signal: AbortSignal.timeout(5000) });
    if (!r2.ok) return null;
    const j2 = await r2.json();
    const rows: any[] = j2.Grid_20151204000000000316_1?.row ?? [];
    if (rows.length === 0) return null;
    return rows.slice(-5).reverse().map((r: any) =>
      `${r.OCCRRNC_DE} ${r.LKNTS_NM} 발생 (${r.FARM_LOCPLC}, ${r.LVSTCKSPC_NM})`
    ).join('\n');
  } catch {
    return null;
  }
}

// ── 1단계: 재귀 쿼리로 서브그래프 추출 ─────────────────────────
async function fetchSubgraph(): Promise<string> {
  // 클라이언트를 호출 시점에 생성 (환경변수 확실히 주입된 후)
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { data: edges, error } = await supabase.rpc('get_subgraph', { max_depth: 3 });

  if (error) throw new Error(`DB 조회 오류: ${error.message}`);
  if (!edges || edges.length === 0) return '관련 이동 기록이 없습니다.';

  // 중복 제거 후 텍스트 변환
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const e of edges as any[]) {
    const key = `${e.from_name}|${e.relation_type}|${e.to_name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const relationLabel =
      e.relation_type === 'VISITED' ? '방문' :
      e.relation_type === 'WORKED_AT' ? '작업' : e.relation_type;
    lines.push(
      `[${e.from_type}] ${e.from_name} →${relationLabel}→ [${e.to_type}] ${e.to_name} (${new Date(e.event_time).toLocaleString('ko-KR')})`
    );
  }
  return lines.join('\n');
}

// 질병 생물학 질문 감지 (전파·잠복기·임상증상·바이러스 특성 등)
function isDiseaseKnowledgeQ(q: string): boolean {
  return /잠복기|임상\s*증상|바이러스|감염률|생존\s*기간|교차\s*감염|면역|증상|병원체|전파|경로로|어떤\s*경로|감염\s*경로|전파\s*가능/.test(q);
}

// ── 2단계: Gemini로 위험도 분석 ─────────────────────────────────
async function analyzeWithGemini(question: string, subgraph: string): Promise<string> {
  const diseaseQ = isDiseaseKnowledgeQ(question);

  const prompt = diseaseQ
    ? `당신은 가축 전염병 전문 도우미입니다. 아래 질문에 수의학적 사실을 바탕으로 정확히 답하세요.

질문: ${question}

[답변 규칙]
- 쉬운 말로 3문장 이내
- 구체적 수치(일수·비율·거리) 반드시 포함
- **, ## 쓰지 말 것
- 특정 차량 번호나 농장 이름은 언급하지 말 것
- 인사말 없이 바로 답변`
    : `아래 이동 기록과 방역 공지를 보고 농장주 질문에 쉽게 답해주세요.

=== 이동 기록 ===
${subgraph}
================

질문: ${question}

[답변 규칙]
- 쉬운 말로 3문장 이내
- 위험 차량·농장 이름과 날짜 꼭 언급
- '내 농장 인근 방역 공지' 섹션이 있으면 해당 내용을 반드시 반영해 위험도 평가에 포함
- **, ## 쓰지 말 것
- 인사말 없이 바로 답변`;

  const bodyPayload: Record<string, unknown> = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } },
  };

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    }
  );

  await assertGeminiOk(res);
  const json = await res.json();
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p: any) => typeof p.text === 'string').map((p: any) => p.text).join('').trim();
  return text || '분석 결과를 가져올 수 없습니다.';
}

// ── Edge Function 핸들러 ─────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
      },
    });
  }

  // 로그인 사용자 JWT가 있을 때만 Gemini 호출 (anon 키·비로그인은 401)
  const auth = await requireUser(req, { 'Access-Control-Allow-Origin': '*' });
  if (!auth.ok) return auth.response;

  try {
    const { question, nearbyAlerts } = await req.json();
    if (!question) throw new Error('질문이 없습니다.');

    const [subgraph, mafraData] = await Promise.all([
      fetchSubgraph(),
      fetchMafraOutbreaks(),
    ]);
    let enrichedSubgraph = mafraData
      ? `${subgraph}\n\n=== 전국 가축질병 발생 현황 ===\n${mafraData}`
      : subgraph;
    if (Array.isArray(nearbyAlerts) && nearbyAlerts.length > 0) {
      enrichedSubgraph += `\n\n=== 내 농장 인근 방역 공지 (최근 7일) ===\n${nearbyAlerts.join('\n')}`;
    }
    const answer = await analyzeWithGemini(question, enrichedSubgraph);

    return new Response(JSON.stringify({ answer, subgraph }), {
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (e: any) {
    // Gemini 429는 다른 오류와 구분해 429로 돌려준다
    if (isRateLimitError(e)) return rateLimitResponse(e, { 'Access-Control-Allow-Origin': '*' });
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
});
