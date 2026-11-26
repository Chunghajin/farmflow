import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';

// ── 농림축산검역본부 가축질병발생정보 API ──────────────────────────
async function toolMafraOutbreakRisk(region: string): Promise<string | null> {
  const apiKey = Deno.env.get('MAFRA_API_KEY');
  if (!apiKey) return null;
  try {
    const BASE = `http://211.237.50.150:7080/openapi/${apiKey}/json/Grid_20151204000000000316_1`;
    const r1 = await fetch(`${BASE}/1/1`, { signal: AbortSignal.timeout(5000) });
    if (!r1.ok) return null;
    const j1 = await r1.json();
    const total: number = j1.Grid_20151204000000000316_1?.totalCnt ?? 0;
    if (total === 0) return null;
    const start = Math.max(1, total - 49); // 최신 50건에서 지역 필터
    const r2 = await fetch(`${BASE}/${start}/${total}`, { signal: AbortSignal.timeout(5000) });
    if (!r2.ok) return null;
    const j2 = await r2.json();
    const rows: any[] = j2.Grid_20151204000000000316_1?.row ?? [];
    if (rows.length === 0) return null;
    const filtered = region ? rows.filter((r: any) => r.FARM_LOCPLC?.includes(region)) : rows;
    const items = (filtered.length > 0 ? filtered : rows).slice(-5).reverse();
    return items.map((r: any) =>
      `${r.OCCRRNC_DE} ${r.LKNTS_NM} 발생 (${r.FARM_LOCPLC}, ${r.LVSTCKSPC_NM})`
    ).join('\n');
  } catch {
    return null;
  }
}

// ── 임베딩 ─────────────────────────────────────────────────────────
async function embedQuery(text: string): Promise<number[]> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: { parts: [{ text }] },
        outputDimensionality: 768,
      }),
    }
  );
  if (!res.ok) throw new Error(`임베딩 오류: ${res.status}`);
  const json = await res.json();
  return json.embedding.values;
}

// ── Tool 1: SQL DB — 최근 방역 기록 조회 ──────────────────────────
async function toolSqlFarmRecords(userId: string): Promise<string> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const { data, error } = await supabase
    .from('records')
    .select('type, title, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(15);

  if (error || !data || data.length === 0) return '최근 방역 기록 없음';

  return data
    .map(r => {
      const date = new Date(r.created_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
      return `[${date}] ${r.type} - ${r.title}`;
    })
    .join('\n');
}

// ── Tool 2: Vector DB — 방역 지침·법령 검색 ───────────────────────
async function toolVectorSearch(query: string): Promise<string> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const embedding = await embedQuery(query);
  const { data, error } = await supabase.rpc('search_legal_docs', {
    query_embedding: embedding,
    match_count: 3,
  });
  if (error || !data || data.length === 0) return '';
  return (data as any[]).map((row, i) => `[${i + 1}] ${row.chunk}`).join('\n\n');
}

// ── Planner: 키워드 기반 도구 선택 ────────────────────────────────
function plan(question: string): { useRecords: boolean; useVector: boolean; useKahis: boolean; region: string } {
  const q = question.toLowerCase();
  const useRecords = /내|우리|농장|기록|현황|했는지|했나|완료/.test(q);
  const useVector = /법|규정|의무|보상|처분|소독|방역|접종|차량|신고|지침/.test(q);
  const useKahis = /주변|인근|지역|확산|위험|발생/.test(q);

  const regionMatch = question.match(/([가-힣]+(?:시|군|구|읍|면|동))/);
  const region = regionMatch?.[1] ?? '';

  // 아무 도구도 선택 안 됐으면 기본적으로 둘 다
  const resolvedUseRecords = useRecords || (!useVector && !useKahis);
  const resolvedUseVector = useVector || (!useRecords && !useKahis);

  return { useRecords: resolvedUseRecords, useVector: resolvedUseVector, useKahis, region };
}

// ── Reasoner: 도구 결과 종합 → 방역 컨설팅 답변 ──────────────────
async function generateConsultantAnswer(
  question: string,
  toolResults: Record<string, string>
): Promise<string> {
  const sections: string[] = [];
  if (toolResults.records) sections.push(`=== 최근 방역 기록 ===\n${toolResults.records}`);
  if (toolResults.vector) sections.push(`=== 관련 법령·지침 ===\n${toolResults.vector}`);
  if (toolResults.kahis) sections.push(`=== 지역 발생 현황 (KAHIS) ===\n${toolResults.kahis}`);

  const context = sections.join('\n\n');
  const hasRecords = !!toolResults.records && toolResults.records !== '최근 방역 기록 없음';

  const prompt = `당신은 농장주를 돕는 가축방역 전문 도우미입니다.
${context ? `\n${context}\n` : ''}
질문: ${question}

[답변 규칙 — 절대 준수]
- 쉬운 말로 작성하되 구체적인 수치·주기·방법 포함
- ${hasRecords ? '농장 기록을 바탕으로 ' : ''}해야 할 것 ①②③ 번호로 2~3가지
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 절대 사용 금지
- 법 조항 번호 절대 금지
- "아이고", "사장님", "~죠!", "~군요" 등 과도한 구어체 표현 금지
- 인사말·마무리 인사 없이 첫 문장부터 바로 답변`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 500, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini 오류: ${res.status}`);
  const json = await res.json();
  const raw = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
  const text = raw.replace(/^(아이고[,!\s]*|사장님[,!\s]*|안녕하세요[,!\s]*)+/g, '').trim();
  return text || '답변을 생성할 수 없습니다.';
}

// ── Edge Function 핸들러 ─────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, content-type',
      },
    });
  }

  try {
    const { question, userId } = await req.json();
    if (!question) throw new Error('질문이 없습니다.');

    // Step 1: Plan
    const planResult = plan(question);

    // Step 2: Execute tools in parallel
    const toolResults: Record<string, string> = {};
    const promises: Promise<void>[] = [];

    if (planResult.useRecords && userId) {
      promises.push(toolSqlFarmRecords(userId).then(r => { toolResults.records = r; }));
    }
    if (planResult.useVector) {
      promises.push(toolVectorSearch(question).then(r => { if (r) toolResults.vector = r; }));
    }
    if (planResult.useKahis) {
      promises.push(toolMafraOutbreakRisk(planResult.region).then(r => { if (r) toolResults.kahis = r; }));
    }

    await Promise.all(promises);

    // Step 3: Reason & generate
    const answer = await generateConsultantAnswer(question, toolResults);

    return new Response(JSON.stringify({ answer, toolsUsed: Object.keys(toolResults) }), {
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
});
