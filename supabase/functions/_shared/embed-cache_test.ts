// deno test supabase/functions/_shared/embed-cache_test.ts
import { assert, assertEquals, assertNotEquals, assertRejects } from 'jsr:@std/assert@1';
import { EMBED_DIM, embedCacheKey, embedWithCache, newEmbedStats, normalizeQueryText, parseVector, type EmbedDeps } from './embed-cache.ts';

const vec = (x: number) => Array.from({ length: EMBED_DIM }, (_, i) => (i === 0 ? x : 0));

function fakeDeps(over: Partial<EmbedDeps> = {}) {
  const db = new Map<string, number[]>();
  const calls = { api: 0, store: 0, texts: [] as string[] };
  const deps: EmbedDeps = {
    lookup: async (k) => db.get(k) ?? null,
    store: async (k, e) => { calls.store++; db.set(k, e); },
    fetchEmbedding: async (t) => { calls.api++; calls.texts.push(t); return vec(calls.api); },
    log: () => {},
    ...over,
  };
  return { deps, db, calls };
}

Deno.test('normalizeQueryText: 공백·문장부호만 정리', () => {
  assertEquals(normalizeQueryText('  소독  얼마에요?! '), '소독 얼마에요');
  assertEquals(normalizeQueryText('소독, 얼마에요…'), '소독 얼마에요');
  assertEquals(normalizeQueryText('ASF 신고는?'), 'asf 신고는');
  assertEquals(normalizeQueryText('1회 50만원'), '1회 50만원');   // 숫자·글자는 그대로
});

Deno.test('embedCacheKey: 문장부호만 다르면 같은 키, 글자가 다르면 다른 키', async () => {
  assertEquals(await embedCacheKey('소독 얼마에요?'), await embedCacheKey('소독   얼마에요'));
  assertNotEquals(await embedCacheKey('소독 얼마에요?'), await embedCacheKey('소독 얼마야?'));
  assertEquals((await embedCacheKey('x')).length, 64);
});

Deno.test('embedWithCache: 처음은 API, 두 번째는 캐시', async () => {
  const { deps, calls } = fakeDeps();
  const stats = newEmbedStats();
  const a = await embedWithCache('소독 비용 보통 얼마야?', deps, stats);
  const b = await embedWithCache('소독 비용 보통 얼마야', deps, stats);
  assertEquals(a, b);
  assertEquals(calls.api, 1);
  assertEquals(stats, { api: 1, cached: 1 });
  assertEquals(calls.texts, ['소독 비용 보통 얼마야?']);   // 임베딩은 원래 문장으로 만든다
});

Deno.test('embedWithCache: 캐시 조회·저장이 실패해도 API 결과로 계속', async () => {
  const { deps, calls } = fakeDeps({
    lookup: async () => { throw new Error('db down'); },
    store: async () => { throw new Error('db down'); },
  });
  const stats = newEmbedStats();
  const e = await embedWithCache('질문', deps, stats);
  assertEquals(e.length, EMBED_DIM);
  assertEquals(calls.api, 1);
  assertEquals(stats, { api: 1, cached: 0 });
});

Deno.test('embedWithCache: API 오류(한도 초과 등)는 그대로 던지고 저장하지 않음', async () => {
  class RateLimit extends Error {}
  const { deps, db } = fakeDeps({ fetchEmbedding: async () => { throw new RateLimit('429'); } });
  const stats = newEmbedStats();
  await assertRejects(() => embedWithCache('질문', deps, stats), RateLimit);
  assertEquals(db.size, 0);
  assertEquals(stats, { api: 0, cached: 0 });
});

Deno.test('embedWithCache: 차원이 다른 캐시 값은 무시하고 API로', async () => {
  const { deps, db, calls } = fakeDeps();
  db.set(await embedCacheKey('질문'), [1, 2, 3]);
  await embedWithCache('질문', deps);
  assertEquals(calls.api, 1);
});

Deno.test('parseVector: PostgREST 문자열·배열', () => {
  assertEquals(parseVector('[0.5,-1,2e-3]'), [0.5, -1, 0.002]);
  assertEquals(parseVector([1, 2]), [1, 2]);
  assertEquals(parseVector(null), null);
  assertEquals(parseVector('nope'), null);
  assert(parseVector('[1,"a"]') === null);
});
