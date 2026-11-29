export type KahisRow = {
  OCCRRNC_DE: string;
  LKNTS_NM: string;
  FARM_LOCPLC: string;
  LVSTCKSPC_NM?: string | null;
};

function speciesName(value: string) {
  const name = value.split(/[-–(]/)[0].trim();
  if (name === '한우' || name === '육우' || name === '젖소') return '소';
  if (name === '산양' || name === '흑염소') return '염소';
  return name;
}

export function summarizeKahisOutbreaks(rows: KahisRow[], region: string, farmKinds: Set<string> | null) {
  const recent = (list: KahisRow[]) => list.slice(-5).reverse().map(r =>
    `${r.OCCRRNC_DE} ${r.LKNTS_NM} 발생 (${r.FARM_LOCPLC}, ${r.LVSTCKSPC_NM})`
  ).join('\n');
  const species = new Set([...(farmKinds ?? [])]
    .flatMap(kind => kind.split('·').map(speciesName))
    .filter(kind => kind && kind !== '기타'));
  const matching = rows.filter(r => species.has(speciesName(r.LVSTCKSPC_NM ?? '')));
  const national = species.size
    ? recent(matching) || `조회한 최근 전국 발생 ${rows.length}건 중 우리 농장 축종과 일치하는 기록 없음`
    : undefined;
  const localRows = region ? rows.filter(r => r.FARM_LOCPLC?.includes(region)) : [];
  const local = region
    ? recent(localRows) || `최근 전국 발생 ${rows.length}건 중 ${region} 발생 없음`
    : undefined;
  return { local, national };
}
