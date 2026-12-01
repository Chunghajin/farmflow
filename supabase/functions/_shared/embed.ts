// Edge Function 공용: 질문 임베딩(gemini-embedding-001, 768차원) + DB 캐시 (Deno 전용)
// consultant-rag·defense-rag·legal-rag가 함수마다 복사해 쓰던 embedQuery를 여기로 모았다(2026-12-01).
// 캐시는 migration 016(query_embedding_cache, embedding_usage_daily). 순수 부분은 embed-cache.ts
import { adminClient } from './auth.ts';
import { assertGeminiOk } from './gemini.ts';
import { EMBED_DIM, EMBED_MODEL, embedWithCache, parseVector, type EmbedStats } from './embed-cache.ts';

export { newEmbedStats, type EmbedStats } from './embed-cache.ts';

const EMBED_TIMEOUT_MS = 10_000;

async function fetchEmbedding(text: string): Promise<number[]> {
  const key = Deno.env.get('GEMINI_KEY') ?? '';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent?key=${key}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: { parts: [{ text }] }, outputDimensionality: EMBED_DIM }),
      signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    },
  );
  await assertGeminiOk(res, '임베딩');   // 429 → GeminiRateLimitError
  const json = await res.json();
  return json.embedding.values;
}

async function lookup(key: string): Promise<number[] | null> {
  const { data, error } = await adminClient().rpc('get_cached_query_embedding', { p_key: key });
  if (error) throw new Error(error.message);
  return parseVector(data);
}

async function store(key: string, embedding: number[]): Promise<void> {
  const { error } = await adminClient().rpc('put_query_embedding', { p_key: key, p_embedding: JSON.stringify(embedding) });
  if (error) throw new Error(error.message);
}

// 질문 임베딩. 캐시에 있으면 API를 부르지 않는다. stats를 주면 API·캐시 수를 센다
export function embedQuery(text: string, stats?: EmbedStats): Promise<number[]> {
  return embedWithCache(text, { lookup, store, fetchEmbedding }, stats);
}
