// 한국 시간(KST, UTC+9) 날짜 도우미 (순수 함수)
// toISOString().slice(0, 10)은 UTC 날짜라 한국 시간 0~9시에는 하루 전 날짜가 된다(Codex 검수 #9).
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 'YYYY-MM-DD' (KST 기준)
export function kstDateString(d: Date = new Date()): string {
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

// KST 하루('YYYY-MM-DD')의 UTC 범위 [start, end) — DB created_at(timestamptz) 조회용
export function kstDayRangeUtc(day: string): { start: string; end: string } {
  const start = new Date(`${day}T00:00:00.000Z`).getTime() - KST_OFFSET_MS;
  return { start: new Date(start).toISOString(), end: new Date(start + 24 * 60 * 60 * 1000).toISOString() };
}
