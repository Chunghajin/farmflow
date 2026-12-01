// 질문 임베딩 캐시의 순수 부분 (2026-12-01, migration 016)
// 같은 질문 문장(공백·문장부호를 정리한 글)이면 저장해 둔 임베딩을 다시 쓴다.
// DB·Gemini 호출은 deps로 받는다(실제 연결은 embed.ts). 외부 import 없음 → 단위 테스트(embed-cache_test.ts)

export const EMBED_MODEL = 'gemini-embedding-001';
export const EMBED_DIM = 768;

// 공백·문장부호 정리: NFC, 문장부호·기호를 공백으로, 공백 하나로, 앞뒤 공백 제거, 영문 소문자.
// "소독 얼마에요?"와 "소독  얼마에요"는 같은 키가 된다. 글자·숫자는 바꾸지 않는다
export function normalizeQueryText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// 캐시 키: sha256("모델|차원|정리한 질문") 16진수. 질문 글 자체는 DB에 남기지 않는다
export async function embedCacheKey(text: string): Promise<string> {
  const data = new TextEncoder().encode(`${EMBED_MODEL}|${EMBED_DIM}|${normalizeQueryText(text)}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// 요청 하나에서 쓴 임베딩 수(응답 embedUsage로 돌려줘 회귀 평가가 회차마다 센다)
export type EmbedStats = { api: number; cached: number };
export const newEmbedStats = (): EmbedStats => ({ api: 0, cached: 0 });

export type EmbedDeps = {
  lookup: (key: string) => Promise<number[] | null>;           // 캐시에서 꺼내기(없으면 null)
  store: (key: string, embedding: number[]) => Promise<void>;   // 캐시에 넣기(+API 호출 수)
  fetchEmbedding: (text: string) => Promise<number[]>;          // Gemini 임베딩 API
  log?: (msg: string) => void;
};

// 캐시 조회·저장이 실패해도 검색은 계속한다(API로 받아 쓴다). API 오류(429 포함)는 그대로 던진다.
// 임베딩은 처음 들어온 원래 문장으로 만든다(문장부호만 다른 질문은 같은 임베딩을 함께 쓴다)
export async function embedWithCache(text: string, deps: EmbedDeps, stats?: EmbedStats): Promise<number[]> {
  const log = deps.log ?? ((m: string) => console.error(m));
  let key: string | null = null;
  try {
    key = await embedCacheKey(text);
    const hit = await deps.lookup(key);
    if (hit && hit.length === EMBED_DIM) {
      if (stats) stats.cached++;
      return hit;
    }
  } catch (e) {
    log(`[embed-cache] 캐시 조회 실패, API로 받음: ${(e as Error)?.message ?? e}`);
  }
  const embedding = await deps.fetchEmbedding(text);
  if (stats) stats.api++;
  if (key && embedding.length === EMBED_DIM) {
    try {
      await deps.store(key, embedding);
    } catch (e) {
      log(`[embed-cache] 캐시 저장 실패: ${(e as Error)?.message ?? e}`);
    }
  }
  return embedding;
}

// PostgREST가 vector를 돌려주는 형식("[0.1,0.2,…]" 문자열)을 숫자 배열로. 형식이 다르면 null
export function parseVector(v: unknown): number[] | null {
  if (Array.isArray(v)) return v.every((x) => typeof x === 'number') ? (v as number[]) : null;
  if (typeof v !== 'string' || !v.startsWith('[')) return null;
  try {
    const arr = JSON.parse(v);
    return Array.isArray(arr) && arr.every((x) => typeof x === 'number') ? arr : null;
  } catch {
    return null;
  }
}
