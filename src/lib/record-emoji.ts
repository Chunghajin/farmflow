// 기록 유형·체크리스트 구역별 컬러 이모지(2026-11-30 UI 개편 2차). 레퍼런스 3D 그림 대신 쓴다. 화면 표시용일 뿐 저장값과 무관하다.
export const RECORD_EMOJI: Record<string, string> = {
  소독: '🧴', 차량: '🚛', 방문자: '🚶', 접종: '💉', 점검: '🔍', 긴급: '🚨', 교육: '🎓',
  건강: '🩺', 체크리스트: '📋', 차량없음: '🚫', 근로자: '👷', 영상: '🎥',
};

export const recordEmoji = (type?: string | null): string => (type && RECORD_EMOJI[type]) || '📝';

// 체크리스트 구역(_shared/checklist.ts CheckCategory)
export const CATEGORY_EMOJI: Record<string, string> = {
  disinfection: '🧴', vehicle: '🚛', facility: '🏠', record: '📋',
  pest: '🪰', health: '🐄', worker: '👷', education: '🎓',
};
