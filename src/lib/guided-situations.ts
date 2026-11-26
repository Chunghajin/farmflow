export type OverlayType =
  | 'lime_grid'
  | 'door_lock'
  | 'boot_line'
  | 'ppe_silhouette'
  | 'angle_up'
  | 'angle_side'
  | 'angle_down'
  | 'document_scan'
  | 'vehicle_low'
  | 'ear_tag'
  | 'injection'
  | 'seal_rect'
  | 'gps_location';

export type GuidedStep = {
  id: string;
  label: string;
  instruction: string;
  overlay: OverlayType;
  gyroTarget?: number;
  gyroLabel?: string;
  aiPrompt: string;
  tip?: string;
  checklistItemId?: string;
};

export type GuidedSituation = {
  id: string;
  recordType: string;
  title: string;
  subtitle: string;
  iconName: string;
  color: string;
  steps: GuidedStep[];
};

export const GUIDED_SITUATIONS: GuidedSituation[] = [
  {
    id: 'lime_barrier',
    recordType: '소독',
    title: '외부 차단 방역',
    subtitle: '생석회 도포 · 출입구 폐쇄 확인',
    iconName: 'shield',
    color: '#15803d',
    steps: [
      {
        id: 'lime_belt',
        label: '생석회 벨트',
        checklistItemId: 'd2',
        instruction: '입구 주변 바닥에 생석회가 넓게 도포된 모습을 촬영하세요',
        overlay: 'lime_grid',
        aiPrompt: `이 사진에서 농장 입구나 바닥에 흰색 생석회 가루, 분말 라인, 또는 흰색 소독제가 도포된 것이 보이나요?
흰 가루나 흰 액상 흔적이 있으면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "생석회 도포 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '흰색 생석회 선이 화면 가로 기준선 안에 보이도록 맞추세요',
      },
      {
        id: 'door_closed',
        label: '부출입구 폐쇄',
        checklistItemId: 'f2',
        instruction: '부출입구(측면 문)가 완전히 닫혀 잠금된 상태를 촬영하세요',
        overlay: 'door_lock',
        aiPrompt: `이 사진에서 문 또는 출입구가 닫혀 있고, 자물쇠나 잠금장치가 보이나요?
문이 명확히 닫혀 있으면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "출입구 폐쇄 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '잠금장치가 타겟 원 안에 들어오도록 맞추세요',
      },
    ],
  },
  {
    id: 'personal_hygiene',
    recordType: '소독',
    title: '개인 방역 수칙',
    subtitle: '장화 교체 · 방역복 착용 확인',
    iconName: 'person',
    color: '#1d4ed8',
    steps: [
      {
        id: 'boot_change',
        label: '장화 교체',
        checklistItemId: 'd3',
        instruction: '외부 신발과 내부 장화가 모두 보이도록 발 아랫쪽을 촬영하세요',
        overlay: 'boot_line',
        aiPrompt: `이 사진에서 신발 두 켤레(외부용과 내부 장화)가 모두 보이나요?
두 종류의 신발이 모두 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "장화 교체 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '기준선 아래에 두 켤레 신발이 모두 들어오게 찍으세요',
      },
      {
        id: 'ppe_worn',
        label: '방역복 착용',
        checklistItemId: 'd3',
        instruction: '방역복, 마스크, 장갑을 착용한 전신 모습을 촬영하세요',
        overlay: 'ppe_silhouette',
        aiPrompt: `이 사진에서 흰색 방역복 또는 위생 작업복을 착용한 사람이 보이나요?
마스크 또는 장갑을 착용했다면 더 확실합니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "방역복 착용 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '실루엣 안에 전신이 들어오도록 맞추세요',
      },
    ],
  },
  {
    id: 'facility_disinfection',
    recordType: '소독',
    title: '시설 장비 소독',
    subtitle: '천장 → 벽 → 바닥 순서 소독 확인',
    iconName: 'home',
    color: '#7c3aed',
    steps: [
      {
        id: 'ceiling',
        label: '① 천장 소독',
        checklistItemId: 'd4',
        instruction: '카메라를 위로 향해 천장 소독 분무 흔적을 촬영하세요',
        overlay: 'angle_up',
        gyroTarget: 15,
        gyroLabel: '위쪽 (천장)',
        aiPrompt: `이 사진은 위쪽(천장 방향)을 찍은 사진입니다. 천장에 소독제 분무 흔적, 젖은 표면, 또는 분무기가 보이나요?
천장이 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "천장 소독 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '각도 표시가 초록색이 되면 촬영하세요',
      },
      {
        id: 'wall',
        label: '② 벽면 소독',
        checklistItemId: 'd4',
        instruction: '카메라를 수평으로 향해 벽면 소독 흔적을 촬영하세요',
        overlay: 'angle_side',
        gyroTarget: 90,
        gyroLabel: '수평 (벽면)',
        aiPrompt: `이 사진은 수평으로 찍은 벽면 사진입니다. 벽면에 소독제 분무 흔적이나 젖은 표면이 보이나요?
벽면이 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "벽면 소독 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '각도 표시가 초록색이 되면 촬영하세요',
      },
      {
        id: 'floor',
        label: '③ 바닥 소독',
        checklistItemId: 'd4',
        instruction: '카메라를 아래로 향해 바닥 소독 흔적을 촬영하세요',
        overlay: 'angle_down',
        gyroTarget: 160,
        gyroLabel: '아래쪽 (바닥)',
        aiPrompt: `이 사진은 아래쪽(바닥 방향)을 찍은 사진입니다. 바닥에 소독제 분무 흔적이나 젖은 표면이 보이나요?
바닥이 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "바닥 소독 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '각도 표시가 초록색이 되면 촬영하세요',
      },
    ],
  },
  {
    id: 'vehicle_control',
    recordType: '차량',
    title: '차량 출입 통제',
    subtitle: '소독필증 OCR · 차량 하부 소독',
    iconName: 'car',
    color: '#b45309',
    steps: [
      {
        id: 'disinfection_cert',
        label: '소독필증',
        checklistItemId: 'v1',
        instruction: '차량 소독 완료 스티커 또는 소독기록증을 화면 안에 맞추어 촬영하세요',
        overlay: 'document_scan',
        aiPrompt: `이 사진에 소독 완료 스티커, 방역 확인서, 소독기록증, 또는 검역 관련 문서가 보이나요?
문서, 스티커, 또는 날짜·서명이 있는 종이가 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요 (ocrText에는 읽힌 날짜나 번호를 적어주세요):
{"pass": true, "feedback": "소독필증 확인됨", "ocrText": "읽힌 텍스트"}
또는
{"pass": false, "feedback": "구체적인 보완 방법", "ocrText": ""}`,
        tip: '문서가 직사각형 안에 꽉 차게 맞추세요',
      },
      {
        id: 'undercarriage',
        label: '차량 하부',
        checklistItemId: 'v2',
        instruction: '차량 타이어 및 하부에 소독이 완료된 모습을 낮은 각도에서 촬영하세요',
        overlay: 'vehicle_low',
        aiPrompt: `이 사진에서 차량의 타이어나 하부가 보이나요?
타이어 또는 차량 하부가 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "차량 하부 소독 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '차량 옆에 낮게 쪼그려 앉아 타이어가 화면에 보이게 찍으세요',
      },
    ],
  },
  {
    id: 'vaccination',
    recordType: '접종',
    title: '개체 예방 접종',
    subtitle: '귀 태그 확인 · 1두1침 접종 기록',
    iconName: 'medkit',
    color: '#dc2626',
    steps: [
      {
        id: 'ear_tag',
        label: '개체 확인',
        instruction: '접종할 동물의 귀에 부착된 이표(식별 태그) 번호가 보이도록 촬영하세요',
        overlay: 'ear_tag',
        aiPrompt: `이 사진에서 소, 돼지 등 가축의 귀가 보이나요? 귀에 태그, 번호 표지, 또는 이표가 있나요?
가축의 귀가 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "개체 식별 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '이표 번호가 읽힐 만큼 가까이서 찍으세요',
      },
      {
        id: 'injection_act',
        label: '접종 시술',
        instruction: '새 주사기로 접종하는 장면을 촬영하세요. 주사기와 동물이 모두 보여야 합니다',
        overlay: 'injection',
        aiPrompt: `이 사진에서 주사기, 바늘, 또는 백신 접종 장면이 보이나요?
주사기가 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "접종 시술 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '주사기와 동물이 모두 보이는 각도에서 찍으세요',
      },
    ],
  },
  {
    id: 'special_measures',
    recordType: '긴급',
    title: '특수 방역 조치',
    subtitle: '폐사체 밀폐 포장 · 매몰지 위치 기록',
    iconName: 'warning',
    color: '#9a3412',
    steps: [
      {
        id: 'carcass_sealed',
        label: '폐사체 밀폐',
        instruction: '폐사 가축이 전용 포장재로 완전히 밀폐된 상태를 촬영하세요',
        overlay: 'seal_rect',
        aiPrompt: `이 사진에서 불투명 비닐 또는 방역 포장재로 밀봉된 물체가 보이나요?
완전히 포장된 봉지, 포장재가 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "밀폐 포장 확인됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '포장재 전체가 사각형 안에 보이게 찍으세요',
      },
      {
        id: 'burial_site',
        label: '매몰지 기록',
        instruction: '매몰 지점의 전체 모습을 촬영하세요. GPS 위치가 자동으로 기록됩니다',
        overlay: 'gps_location',
        aiPrompt: `이 사진이 야외 지면, 땅, 밭, 또는 굴착된 구덩이의 모습을 찍은 건가요?
야외 지면이 보이면 통과입니다.
반드시 JSON 형식으로만 답하세요:
{"pass": true, "feedback": "매몰지 위치 기록됨"}
또는
{"pass": false, "feedback": "구체적인 보완 방법"}`,
        tip: '매몰지 전체가 보이도록 조금 뒤에서 찍으세요',
      },
    ],
  },
];
