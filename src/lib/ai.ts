import { callEdgeAsUser } from './edge';

// Gemini는 클라이언트에서 직접 호출하지 않는다. Edge Function(ai-assist)이 로그인 사용자 확인 후 대신 호출한다.

export type FormAutoFill = {
  method: string;
  chemical: string;
  area: string;
  notes: string;
};

// 외부(Gemini)로 보내는 농장 정보는 축종·두수로 한정한다. 주소·축사명 등 식별 정보는 넣지 않는다.
export type BarnContext = {
  kind?: string;
  headCount?: string;
};

// imageUrl은 본인 폴더(quarantine-images/{userId}/)에 올라간 사진이어야 한다(서버에서 검사).
export async function analyzeImageForForm(imageUrl: string, barn?: BarnContext): Promise<FormAutoFill> {
  const empty: FormAutoFill = { method: '', chemical: '', area: '', notes: '' };
  try {
    const r = await callEdgeAsUser<Partial<FormAutoFill>>('ai-assist', {
      task: 'form-fill',
      imageUrl,
      barn: barn ? { kind: barn.kind, headCount: barn.headCount } : undefined,
    });
    return {
      method:   r.method   || '',
      chemical: r.chemical || '',
      area:     r.area     || '',
      notes:    r.notes    || '',
    };
  } catch {
    // 비로그인·서버 오류 시 자동 채우기만 건너뛴다
    return empty;
  }
}
