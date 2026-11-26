const GEMINI_KEY = process.env.EXPO_PUBLIC_GEMINI_KEY!;
const MODEL = 'gemini-2.5-flash';

export type FormAutoFill = {
  method: string;
  chemical: string;
  area: string;
  notes: string;
};

export type BarnContext = {
  name?: string;
  kind?: string;
  headCount?: string;
  address?: string;
};

export async function analyzeImageForForm(imageUrl: string, barn?: BarnContext): Promise<FormAutoFill> {
  const empty: FormAutoFill = { method: '', chemical: '', area: '', notes: '' };
  try {
    const resp = await fetch(imageUrl);
    const blob = await resp.blob();
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const mimeType = blob.type || 'image/jpeg';

    const barnInfo = barn
      ? [
          barn.name      && `축사명: ${barn.name}`,
          barn.kind      && `축종: ${barn.kind}`,
          barn.headCount && `사육 두수: ${barn.headCount}두`,
          barn.address   && `주소: ${barn.address}`,
        ].filter(Boolean).join('\n')
      : null;

    const prompt = `이 사진은 가축 농장 방역 기록 사진입니다.${barnInfo ? `\n\n[농장 정보]\n${barnInfo}\n\n위 농장 정보를 참고하여` : ''} 사진을 분석해 아래 JSON만 반환하세요 (설명 없이):

{
  "method": "분무 | 훈증 | 침지 | 기타 중 하나 (확인 안 되면 빈 문자열)",
  "chemical": "약품 이름 (라벨에서 읽히면, 아니면 빈 문자열)",
  "area": "소독 면적 추정 — 농장 정보의 두수·축종을 참고해 현실적인 수치로 (예: 약 200㎡, 알 수 없으면 빈 문자열)",
  "notes": "기타 관찰사항 한 줄 — 축종이나 두수에 맞는 방역 특이사항 포함 (없으면 빈 문자열)"
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { inlineData: { mimeType, data: base64 } },
              { text: prompt },
            ],
          }],
          generationConfig: { maxOutputTokens: 200, temperature: 0 },
        }),
      }
    );
    if (!res.ok) return empty;
    const json = await res.json();
    const text: string = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '{}';
    const cleaned = text.replace(/```json\n?|\n?```/g, '').trim();
    const parsed = JSON.parse(cleaned);
    return {
      method:   parsed.method   || '',
      chemical: parsed.chemical || '',
      area:     parsed.area     || '',
      notes:    parsed.notes    || '',
    };
  } catch {
    return empty;
  }
}

