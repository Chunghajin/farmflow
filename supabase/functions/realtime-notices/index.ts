import { requireUser } from '../_shared/auth.ts';

const MAFRA_KEY  = Deno.env.get('MAFRA_API_KEY');
const LAW_OC     = Deno.env.get('LAW_OC');
const GEMINI_KEY = Deno.env.get('GEMINI_KEY');
const MODEL      = 'gemini-2.5-flash';

// 요약 중 Gemini 429가 있었는지(요청마다 초기화). 공지 목록은 그대로 주고 rateLimited로만 알린다
let rateLimited = false;

async function summarize(title: string, body: string): Promise<string> {
  if (!GEMINI_KEY || !body) return body.slice(0, 60) + '…';
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text:
            `다음 방역 법령 안내 내용을 농장주가 읽기 쉽게 한 문장으로 요약하세요. 핵심 결론만, 쉬운 말로. **, ##, 인사말 절대 금지.\n\n제목: ${title}\n내용: ${body}`
          }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 80, thinkingConfig: { thinkingBudget: 0 } },
        }),
      }
    );
    if (res.status === 429) rateLimited = true;
    if (!res.ok) return body.slice(0, 80) + '…';
    const json = await res.json();
    return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? body.slice(0, 80) + '…';
  } catch {
    return body.slice(0, 80) + '…';
  }
}

export interface RealtimeNotice {
  id: string;
  tag: '질병 발생' | '방역 법령';
  title: string;
  body: string;
  date: string;
  level: 'danger' | 'warning' | 'info';
}

const HIGH_RISK = ['고병원성', '아프리카돼지열병', '구제역'];
const MED_RISK  = ['저병원성', '뉴캣슬병', '결핵병', '브루셀라'];

function diseaseLevel(name: string): 'danger' | 'warning' | 'info' {
  if (HIGH_RISK.some(d => name.includes(d))) return 'danger';
  if (MED_RISK.some(d => name.includes(d)))  return 'warning';
  return 'info';
}

function fmtDate(d: string): string {
  if (d.length !== 8) return d;
  return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;
}

// YYYYMMDD 형식의 7일 전 기준일
function cutoffDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

// ── 가축질병 발생 알림 (최근 7일 이내만) ─────────────────────────
async function getDiseaseAlerts(): Promise<RealtimeNotice[]> {
  if (!MAFRA_KEY) return [];
  try {
    const BASE = `http://211.237.50.150:7080/openapi/${MAFRA_KEY}/json/Grid_20151204000000000316_1`;
    const r1 = await fetch(`${BASE}/1/1`, { signal: AbortSignal.timeout(5000) });
    if (!r1.ok) return [];
    const j1 = await r1.json();
    const total: number = j1.Grid_20151204000000000316_1?.totalCnt ?? 0;
    if (!total) return [];

    const start = Math.max(1, total - 99); // 최신 100건 조회
    const r2 = await fetch(`${BASE}/${start}/${total}`, { signal: AbortSignal.timeout(5000) });
    if (!r2.ok) return [];
    const j2 = await r2.json();
    const rows: any[] = j2.Grid_20151204000000000316_1?.row ?? [];

    const cutoff = cutoffDate();
    const recentRows = rows.filter((r: any) => r.OCCRRNC_DE >= cutoff);
    if (recentRows.length === 0) return []; // 7일 이내 발생 없으면 빈 배열

    const grouped: Record<string, any[]> = {};
    for (const r of recentRows) {
      if (!grouped[r.LKNTS_NM]) grouped[r.LKNTS_NM] = [];
      grouped[r.LKNTS_NM].push(r);
    }

    const items: RealtimeNotice[] = Object.entries(grouped).map(([name, list]) => {
      const latest = list[list.length - 1];
      const regions = [...new Set(list.map((i: any) =>
        i.FARM_LOCPLC?.split(' ').slice(0, 2).join(' ')
      ))].slice(0, 2).join(', ');
      return {
        id: `disease-${name}`,
        tag: '질병 발생',
        title: `${name} ${list.length}건 발생`,
        body: `발생 지역: ${regions} 외 | 축종: ${latest.LVSTCKSPC_NM} | 최근 발생: ${fmtDate(latest.OCCRRNC_DE)}`,
        date: fmtDate(latest.OCCRRNC_DE),
        level: diseaseLevel(name),
      };
    });

    const order = { danger: 0, warning: 1, info: 2 };
    return items.sort((a, b) => order[a.level] - order[b.level]);
  } catch {
    return [];
  }
}

// ── 법령 해석 ─────────────────────────────────────────────────────
async function getLawUpdates(): Promise<RealtimeNotice[]> {
  if (!LAW_OC) return [];
  try {
    const seen = new Set<string>();
    type RawItem = { id: string; title: string; date: string };
    const raw: RawItem[] = [];

    // 1단계: 검색 (순차, 빠름)
    for (const q of ['방역', '소독', '가축']) {
      const res = await fetch(
        `https://www.law.go.kr/DRF/lawSearch.do?OC=${LAW_OC}&target=mafraCgmExpc&type=JSON&display=3&query=${encodeURIComponent(q)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) continue;
      const json = await res.json();
      const list = json.CgmExpc?.cgmExpc;
      const items: any[] = Array.isArray(list) ? list : list ? [list] : [];
      for (const item of items) {
        const id = String(item['법령해석일련번호'] ?? '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        raw.push({ id, title: item['안건명'] ?? '법령해석', date: item['해석일자'] ?? '' });
      }
    }

    // 2단계: 본문 조회 + 요약 병렬 실행
    const results = await Promise.all(
      raw.slice(0, 5).map(async ({ id, title, date }) => {
        let body = '';
        try {
          const dr = await fetch(
            `https://www.law.go.kr/DRF/lawService.do?OC=${LAW_OC}&target=mafraCgmExpc&ID=${id}&type=JSON`,
            { signal: AbortSignal.timeout(6000) }
          );
          if (dr.ok) {
            const dj = await dr.json();
            const d = dj.CgmExpcService ?? dj.CgmExpc;
            body = (d?.['회답'] ?? d?.['이유'] ?? d?.['질의요지'] ?? '').trim().slice(0, 500);
          }
        } catch { /* 무시 */ }

        const summary = await summarize(title, body);
        return {
          id: `law-${id}`,
          tag: '방역 법령' as const,
          title,
          body: summary || `농림축산식품부 법령해석 (${date})`,
          date,
          level: 'info' as const,
        };
      })
    );

    return results;
  } catch {
    return [];
  }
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

  // 법령해석 요약에 Gemini를 쓰므로 다른 AI 함수처럼 로그인 사용자 JWT가 있어야 동작 (없거나 anon 키면 401)
  const auth = await requireUser(req, { 'Access-Control-Allow-Origin': '*' });
  if (!auth.ok) return auth.response;

  rateLimited = false;
  const [disease, law] = await Promise.all([getDiseaseAlerts(), getLawUpdates()]);

  // rateLimited: true면 일부 요약이 Gemini 한도 초과로 본문 앞부분으로 대체됨
  return new Response(JSON.stringify({ disease, law, rateLimited }), {
    headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
});
