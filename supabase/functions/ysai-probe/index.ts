// ysai-probe: 교내 LLM(Yonsei LLM, OpenAI 호환) 접속 확인용 (개발용, 앱에서 쓰지 않음)
// - Supabase Edge Function(학교 밖 서버)에서 https://ysai.yonsei.ac.kr/api/v1/models 가 닿는지 본다.
// - 프로젝트 secret 키(apikey 헤더)로만 호출할 수 있다. YSAI_API_KEY 값은 응답·로그에 넣지 않는다.
//
//   curl -X POST https://<ref>.supabase.co/functions/v1/ysai-probe -H "apikey: <secret 키>"
import { isSecretKey } from '../_shared/auth.ts';

const BASE = (Deno.env.get('YSAI_BASE_URL') ?? 'https://ysai.yonsei.ac.kr/api/v1').replace(/\/+$/, '');
const TIMEOUT_MS = 15_000;

type Probe = { status: number | 'timeout' | 'error'; ms: number; error?: string; body?: string; models?: string[] };

async function probe(url: string, headers: Record<string, string>, secret?: string): Promise<Probe> {
  const started = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await res.text();
    const out: Probe = { status: res.status, ms: Date.now() - started };
    try {
      const j = JSON.parse(text);
      if (Array.isArray(j?.data)) out.models = j.data.map((m: { id?: string }) => m?.id ?? '').filter(Boolean);
    } catch { /* JSON 아님 */ }
    if (!out.models) out.body = (secret ? text.replaceAll(secret, '<KEY>') : text).replace(/\s+/g, ' ').slice(0, 300);
    return out;
  } catch (e) {
    const name = (e as Error)?.name;
    return {
      status: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'error',
      ms: Date.now() - started,
      error: `${name}: ${(e as Error)?.message ?? ''}`.slice(0, 300),
    };
  }
}

// ── 비교 모드: 같은 프롬프트를 여러 공급자·모델에 보내 답·시간·토큰을 비교 ──────────
// body: { mode: 'compare', prompt, maxTokens, temperature, targets: [{ provider: 'ysai'|'gemini', model, reasoningEffort?, thinkingLevel? }] }
type Target = { provider: 'ysai' | 'gemini'; model: string; reasoningEffort?: string; thinkingLevel?: string };
const COMPARE_TIMEOUT_MS = 60_000;   // 측정용이라 앱(20초)보다 길게

async function runTarget(t: Target, prompt: string, maxTokens: number, temperature: number) {
  const started = Date.now();
  const ysaiKey = Deno.env.get('YSAI_API_KEY') ?? '';
  const geminiKey = Deno.env.get('GEMINI_KEY') ?? '';
  try {
    if (t.provider === 'ysai') {
      const body: Record<string, unknown> = {
        model: t.model, messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens, temperature,
      };
      if (t.reasoningEffort) body.reasoning_effort = t.reasoningEffort;
      const res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ysaiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(COMPARE_TIMEOUT_MS),
      });
      const text = await res.text();
      if (!res.ok) return { ...t, status: res.status, ms: Date.now() - started, error: text.replaceAll(ysaiKey, '<KEY>').slice(0, 400) };
      const j = JSON.parse(text);
      const msg = j?.choices?.[0]?.message ?? {};
      return {
        ...t, status: res.status, ms: Date.now() - started,
        answer: String(msg.content ?? ''), reasoningChars: String(msg.reasoning_content ?? msg.reasoning ?? '').length,
        finish: j?.choices?.[0]?.finish_reason ?? null, usage: j?.usage ?? null,
      };
    }
    const generationConfig: Record<string, unknown> = { maxOutputTokens: maxTokens + 1024, temperature };
    if (t.thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel: t.thinkingLevel };
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${t.model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
      signal: AbortSignal.timeout(COMPARE_TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) return { ...t, status: res.status, ms: Date.now() - started, error: text.replace(/\s+/g, ' ').slice(0, 400) };
    const j = JSON.parse(text);
    const parts: any[] = j?.candidates?.[0]?.content?.parts ?? [];
    return {
      ...t, status: res.status, ms: Date.now() - started,
      answer: parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join(''),
      finish: j?.candidates?.[0]?.finishReason ?? null,
      usage: { prompt_tokens: j?.usageMetadata?.promptTokenCount, completion_tokens: j?.usageMetadata?.candidatesTokenCount, thoughts: j?.usageMetadata?.thoughtsTokenCount ?? 0 },
    };
  } catch (e) {
    const name = (e as Error)?.name;
    return { ...t, status: name === 'TimeoutError' ? 'timeout' : 'error', ms: Date.now() - started, error: String((e as Error)?.message ?? '').slice(0, 300) };
  }
}

Deno.serve(async (req) => {
  if (!isSecretKey(req.headers.get('apikey') ?? '')) {
    return new Response('Unauthorized', { status: 401 });
  }
  const reqBody = await req.json().catch(() => ({}));
  if (reqBody?.mode === 'compare') {
    const prompt = String(reqBody.prompt ?? '');
    const targets = (Array.isArray(reqBody.targets) ? reqBody.targets : []) as Target[];
    const results = [];
    for (const t of targets) results.push(await runTarget(t, prompt, Number(reqBody.maxTokens ?? 500), Number(reqBody.temperature ?? 0.1)));
    return Response.json({ promptChars: prompt.length, results });
  }
  const key = Deno.env.get('YSAI_API_KEY') ?? '';
  const result: Record<string, unknown> = { base: BASE, keySet: !!key };

  // 학교에 허용 IP를 요청해야 할 때를 대비해 이 함수의 나가는 IP를 함께 본다
  try {
    const ip = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(5000) });
    result.egressIp = (await ip.json()).ip;
  } catch (e) {
    result.egressIp = `확인 실패: ${(e as Error).message}`;
  }

  result.noAuth = await probe(`${BASE}/models`, {});
  if (key) result.withKey = await probe(`${BASE}/models`, { authorization: `Bearer ${key}` }, key);

  return Response.json(result);
});
