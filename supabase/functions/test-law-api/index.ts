Deno.serve(async () => {
  const LAW_OC = Deno.env.get('LAW_OC') ?? '(없음)';
  const results: Record<string, any> = { oc: LAW_OC };

  // Edge Function 실제 외부 IP 확인
  try {
    const ipRes = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(5000) });
    const ipJson = await ipRes.json();
    results.edgeFunctionIp = ipJson.ip;
  } catch (e: any) {
    results.ipError = e.message;
  }

  // law.go.kr 접근 테스트
  try {
    const res = await fetch(
      `https://www.law.go.kr/DRF/lawSearch.do?OC=${LAW_OC}&target=mafraCgmExpc&type=JSON&display=2&query=방역`,
      { signal: AbortSignal.timeout(8000) }
    );
    results.lawStatus = res.status;
    const text = await res.text();
    results.lawBody = text.slice(0, 200);
    results.lawIsJson = text.trimStart().startsWith('{');
  } catch (e: any) {
    results.lawError = e.message;
  }

  return new Response(JSON.stringify(results, null, 2), {
    headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
});
