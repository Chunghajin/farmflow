// Edge Function 공용: 생성 모델 호출 (교내 LLM + Gemini, Deno 전용)
//
// 공급자 순서(체인)는 시크릿으로 정한다. 앞에서부터 부르고, 실패하면 다음 공급자로 넘어간다.
//   LLM_TEXT_CHAIN   : 텍스트 (Q&A 4종, 공지 요약)        기본 ysai:solar-open2,gemini:gemini-3.5-flash-lite,gemini:gemma-4-31b-it
//   LLM_VISION_CHAIN : 이미지 (사진 방역일지, CCTV 분석)   기본 ysai:gemma4-31b,gemini:gemma-4-31b-it,gemini:gemini-3.5-flash-lite
//   LLM_AUDIO_CHAIN  : 음성 (받아쓰기, Gemini만 지원)     기본 gemini:gemini-3.5-flash-lite
//   gemini-3.6/3.8-flash는 무료 등급 한도가 작아 자동 체인에서 뺐다(2026-11-28). 시크릿으로 넣을 수는 있다.
//   Gemini API의 gemma-4-31b-it는 음성 입력을 받지 않는다(400 "Audio input modality is not enabled").
//   형식: "공급자:모델"을 쉼표로. 공급자를 빼면 gemini-로 시작하는 모델은 gemini, 그 밖은 ysai로 본다.
//   키(YSAI_API_KEY, GEMINI_KEY)가 없는 공급자는 건너뛴다.
// 대체 조건: 429(한도), 500·502·503·504(서버 오류·과부하), 시간 초과, 연결 오류,
//   401·403(그 공급자의 키 문제. 다른 공급자는 키가 달라 성공할 수 있다),
//   HTTP 200이어도 답이 비었거나(empty) 출력 한도에서 잘린 답(truncated: ysai finish_reason "length", Gemini "MAX_TOKENS").
//   400·404 같은 요청 문제는 다음 공급자에서도 대개 같으므로 대체하지 않고 바로 실패한다.
//   (2026-11-29 Codex 검수 반영: 200 빈 답·잘린 답, 401·403 추가)
// 요청 전체 시간 예산: call.deadline(epoch ms)을 주면 공급자마다 시간 제한을 남은 시간 안으로 줄이고,
//   남은 시간이 MIN_ATTEMPT_MS(5초)보다 적으면 다음 공급자를 부르지 않는다(consultant-rag는 요청 시작 후 60초).
// 시간 제한: 한 번 호출에 LLM_TIMEOUT_MS(기본 20초).
//   예외: Gemini API의 gemma-* 는 LLM_TIMEOUT_MS_GEMMA(기본 45초). 2026-11-28 측정에서 성공한 호출이 22.9~27.4초 걸려
//   20초로는 항상 시간 초과였다. 텍스트 체인 최악의 경우 20+20+45 = 약 85초(함수 한도 150초 안).
//
// 공급자별 설정
//   ysai   : 교내 LLM(Yonsei LLM, OpenAI 호환). YSAI_BASE_URL(기본 https://ysai.yonsei.ac.kr/api/v1), Bearer YSAI_API_KEY.
//            solar 계열은 reasoning_effort(YSAI_REASONING_EFFORT, 기본 none)를 보낸다. gemma에는 보내지 않는다.
//   gemini : generateContent v1beta, 키는 x-goog-api-key 헤더.
//            thinking은 모델별 최저 단계. 2.5는 budget 0, 3.5-flash-lite·3.6-flash·gemma는 minimal, 그 밖은 low.
//            GEMINI_THINKING_LEVEL로 덮어쓴다(gemma는 덮어쓰지 않는다: low와 budget은 400 "not supported").
//            gemma에 thinking 설정을 빼면 생각에 출력 토큰을 다 써서 빈 답이 나왔다(197토큰, 2026-11-28).
//            system instruction은 쓰지 않는다(모든 내용을 사용자 메시지 하나로 보낸다). gemma 지원 여부와 상관없다.
// 임베딩(gemini-embedding-001)은 여기서 다루지 않는다.
//
// 이력: 2026-11-27 새 Gemini 키는 gemini-2.5-flash 접근 불가(신규 사용자 제한) → 3.x로 교체.
//       2026-11-28 Gemini 무료 등급이 모델별 하루 20건이라 교내 LLM을 기본으로 두고 Gemini를 대체로 둔다.
import { GeminiRateLimitError } from './gemini.ts';

export type LlmKind = 'text' | 'vision' | 'audio';
export type Provider = 'ysai' | 'gemini';
export type ChainEntry = { provider: Provider; model: string };

const DEFAULT_CHAINS: Record<LlmKind, string> = {
  text: 'ysai:solar-open2,gemini:gemini-3.5-flash-lite,gemini:gemma-4-31b-it',
  vision: 'ysai:gemma4-31b,gemini:gemma-4-31b-it,gemini:gemini-3.5-flash-lite',
  audio: 'gemini:gemini-3.5-flash-lite',
};
const CHAIN_ENV: Record<LlmKind, string> = { text: 'LLM_TEXT_CHAIN', vision: 'LLM_VISION_CHAIN', audio: 'LLM_AUDIO_CHAIN' };
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_GEMMA_TIMEOUT_MS = 45_000;
const DEFAULT_YSAI_BASE = 'https://ysai.yonsei.ac.kr/api/v1';
// 생각(추론) 토큰도 출력 한도 안에서 쓰이므로, 생각이 켜진 호출은 답 길이 제한에 이만큼 여유를 더한다
const THINKING_HEADROOM_TOKENS = 1024;
const RETRYABLE = new Set<number | string>([401, 403, 429, 500, 502, 503, 504, 'timeout', 'network', 'empty', 'truncated']);
const MIN_ATTEMPT_MS = 5_000;
const TRUNCATED_REASONS = new Set(['length', 'MAX_TOKENS']);

// HTTP 200 응답이 쓸 수 있는 답인가. 아니면 실패 상태('empty' | 'truncated')
export function unusableReason(text: string, finishReason: string | null): 'empty' | 'truncated' | null {
  if (!text.trim()) return 'empty';
  if (finishReason && TRUNCATED_REASONS.has(finishReason)) return 'truncated';
  return null;
}

const env = (name: string) => (Deno.env.get(name) ?? '').trim();

export function parseChain(raw: string): ChainEntry[] {
  return raw.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf(':');
    if (i > 0) {
      const p = s.slice(0, i).trim().toLowerCase();
      const model = s.slice(i + 1).trim();
      if ((p === 'ysai' || p === 'gemini') && model) return { provider: p as Provider, model };
    }
    return { provider: s.startsWith('gemini-') ? 'gemini' : 'ysai', model: s } as ChainEntry;
  });
}

export function llmChain(kind: LlmKind): ChainEntry[] {
  const parsed = parseChain(env(CHAIN_ENV[kind]) || DEFAULT_CHAINS[kind]);
  // 음성은 Gemini만 받는다
  return kind === 'audio' ? parsed.filter((e) => e.provider === 'gemini') : parsed;
}

const isGeminiGemma = (e: ChainEntry) => e.provider === 'gemini' && /^gemma-/.test(e.model);

export function timeoutMsFor(entry: ChainEntry): number {
  const name = isGeminiGemma(entry) ? 'LLM_TIMEOUT_MS_GEMMA' : 'LLM_TIMEOUT_MS';
  const n = Number(env(name));
  return Number.isFinite(n) && n > 0 ? n : (isGeminiGemma(entry) ? DEFAULT_GEMMA_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
}

export function geminiThinkingConfig(model: string): Record<string, unknown> | null {
  const level = env('GEMINI_THINKING_LEVEL').toLowerCase();
  if (level === 'default') return null;
  if (/^gemma-/.test(model)) return { thinkingLevel: 'minimal' };
  if (/^gemini-2\.5-/.test(model)) return { thinkingBudget: 0 };
  return { thinkingLevel: level || (/^gemini-3\.(5-flash-lite|6-flash)/.test(model) ? 'minimal' : 'low') };
}

function ysaiReasoningEffort(model: string): string | null {
  if (!/^solar/i.test(model)) return null;
  const v = env('YSAI_REASONING_EFFORT').toLowerCase();
  return v === 'default' ? null : (v || 'none');
}

// 호출 내용은 Gemini parts 형식으로 받는다: { text } 또는 { inlineData: { mimeType, data(base64) } }
export type LlmPart = { text: string } | { inlineData: { mimeType: string; data: string } };
export type LlmCall = {
  parts: LlmPart[];
  maxOutputTokens: number;   // 답(텍스트) 길이 제한. 생각 여유는 여기서 더한다
  temperature?: number;
  deadline?: number;         // 요청 전체 시간 예산의 끝(epoch ms). 없으면 공급자별 시간 제한만
};
export type LlmResult = {
  text: string;
  provider: Provider;   // 실제로 답한 공급자
  model: string;        // 실제로 답한 모델
  fallback: boolean;    // 체인의 첫 번째가 아닌 모델이 답했는지
};

type Attempt =
  | { ok: true; text: string }
  | { ok: false; status: number | 'timeout' | 'network' | 'no_key' | 'empty' | 'truncated' | 'budget'; retryAfterSec: number | null };

// OpenAI 호환 메시지: 텍스트만이면 문자열, 이미지가 있으면 content 배열(image_url에 data URL)
export function toOpenAiContent(parts: LlmPart[]): string | unknown[] {
  if (parts.every((p) => 'text' in p)) return parts.map((p) => (p as { text: string }).text).join('\n');
  return parts.map((p) => 'text' in p
    ? { type: 'text', text: p.text }
    : { type: 'image_url', image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
}

// 일부 모델은 답 앞에 <think>…</think>를 붙인다
const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

function buildRequest(entry: ChainEntry, call: LlmCall): { url: string; init: RequestInit } | null {
  if (entry.provider === 'ysai') {
    const key = env('YSAI_API_KEY');
    if (!key) return null;
    const effort = ysaiReasoningEffort(entry.model);
    const thinking = effort !== null && effort !== 'none';
    const body: Record<string, unknown> = {
      model: entry.model,
      messages: [{ role: 'user', content: toOpenAiContent(call.parts) }],
      max_tokens: call.maxOutputTokens + (thinking ? THINKING_HEADROOM_TOKENS : 0),
    };
    if (typeof call.temperature === 'number') body.temperature = call.temperature;
    if (effort) body.reasoning_effort = effort;
    return {
      url: `${(env('YSAI_BASE_URL') || DEFAULT_YSAI_BASE).replace(/\/+$/, '')}/chat/completions`,
      init: { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) },
    };
  }
  const key = env('GEMINI_KEY');
  if (!key) return null;
  const thinking = geminiThinkingConfig(entry.model);
  const thinkingOn = !(thinking && 'thinkingBudget' in thinking && thinking.thinkingBudget === 0);
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: call.maxOutputTokens + (thinkingOn ? THINKING_HEADROOM_TOKENS : 0),
  };
  if (typeof call.temperature === 'number') generationConfig.temperature = call.temperature;
  if (thinking) generationConfig.thinkingConfig = thinking;
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${entry.model}:generateContent`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: call.parts }], generationConfig }),
    },
  };
}

function parseResponse(provider: Provider, json: any) {
  if (provider === 'ysai') {
    const c = json?.choices?.[0];
    return {
      text: stripThink(String(c?.message?.content ?? '')),
      promptTokens: json?.usage?.prompt_tokens ?? null,
      outputTokens: json?.usage?.completion_tokens ?? null,
      thoughtsTokens: json?.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      finishReason: c?.finish_reason ?? null,
    };
  }
  const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
  const u = json?.usageMetadata ?? {};
  return {
    text: parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim(),
    promptTokens: u.promptTokenCount ?? null,
    outputTokens: u.candidatesTokenCount ?? null,
    thoughtsTokens: u.thoughtsTokenCount ?? 0,
    finishReason: json?.candidates?.[0]?.finishReason ?? null,
  };
}

async function attemptOnce(label: string, kind: LlmKind, entry: ChainEntry, index: number, call: LlmCall): Promise<Attempt> {
  const started = Date.now();
  const log = (status: number | string, extra: Record<string, unknown> = {}) => {
    console.log(JSON.stringify({
      llm_usage: {
        label, kind, provider: entry.provider, model: entry.model, role: index === 0 ? 'primary' : `fallback${index}`,
        status, ms: Date.now() - started, ...extra,
      },
    }));
  };
  const timeoutMs = call.deadline ? Math.min(timeoutMsFor(entry), Math.max(1, call.deadline - started)) : timeoutMsFor(entry);
  const req = buildRequest(entry, call);
  if (!req) {
    log('no_key');
    return { ok: false, status: 'no_key', retryAfterSec: null };
  }
  try {
    const res = await fetch(req.url, { ...req.init, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      log(res.status);
      const ra = Number(res.headers.get('retry-after'));
      const body = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
      console.error(`[${label}] ${entry.provider}:${entry.model} ${res.status}: ${body}`);
      return { ok: false, status: res.status, retryAfterSec: Number.isFinite(ra) && ra > 0 ? ra : null };
    }
    const parsed = parseResponse(entry.provider, await res.json());
    const { text, ...usage } = parsed;
    const bad = unusableReason(text, usage.finishReason);
    if (bad) {
      log(bad, usage);
      console.error(`[${label}] ${entry.provider}:${entry.model} 200이지만 ${bad === 'empty' ? '빈 답' : '출력 한도에서 잘린 답'} (finishReason ${usage.finishReason})`);
      return { ok: false, status: bad, retryAfterSec: null };
    }
    log(res.status, usage);
    return { ok: true, text };
  } catch (e) {
    const name = (e as Error)?.name;
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    log(timedOut ? 'timeout' : 'network');
    console.error(`[${label}] ${entry.provider}:${entry.model} ${timedOut ? `시간 초과(${timeoutMs}ms)` : `연결 오류: ${(e as Error)?.message ?? ''}`}`);
    return { ok: false, status: timedOut ? 'timeout' : 'network', retryAfterSec: null };
  }
}

// 체인 앞에서부터 부른다. 키 없는 공급자는 건너뛰고, 대체 조건(401·403·429·5xx·시간 초과·연결 오류·빈 답·잘린 답)이면 다음으로 넘어간다.
// 모두 실패하면: 한 번이라도 429였으면 GeminiRateLimitError(→ 클라이언트 "지금 요청이 많아요"), 아니면 `${label} 오류: <상태>` Error.
// 호출마다 llm_usage 로그를 남긴다: npx supabase@latest logs --remote --search llm_usage
export async function llmGenerateDetailed(kind: LlmKind, label: string, call: LlmCall): Promise<LlmResult> {
  const chain = llmChain(kind);
  const failures: Extract<Attempt, { ok: false }>[] = [];
  for (let i = 0; i < chain.length; i++) {
    if (call.deadline && call.deadline - Date.now() < MIN_ATTEMPT_MS) {
      console.error(`[${label}] 요청 시간 예산을 다 써서 ${chain[i].provider}:${chain[i].model}부터 부르지 않음`);
      failures.push({ ok: false, status: 'budget', retryAfterSec: null });
      break;
    }
    const a = await attemptOnce(label, kind, chain[i], i, call);
    if (a.ok) return { text: a.text, provider: chain[i].provider, model: chain[i].model, fallback: i > 0 };
    failures.push(a);
    if (a.status !== 'no_key' && !RETRYABLE.has(a.status)) break;
  }
  const limited = failures.find((f) => f.status === 429);
  if (limited) throw new GeminiRateLimitError(limited.retryAfterSec);
  const last = [...failures].reverse().find((f) => f.status !== 'no_key');
  if (!last) throw new Error(`${label} 오류: 사용할 수 있는 모델 키가 없습니다`);
  const s = ({ timeout: '시간 초과', network: '연결 오류', empty: '빈 답', truncated: '잘린 답', budget: '시간 예산 초과' } as Record<string, string>)[String(last.status)] ?? last.status;
  throw new Error(`${label} 오류: ${s}`);
}

// 텍스트만 필요할 때
export async function llmGenerate(kind: LlmKind, label: string, call: LlmCall): Promise<string> {
  return (await llmGenerateDetailed(kind, label, call)).text;
}
