# 앱 스크린샷

- **촬영 환경**: 운영 사이트(https://farmflow-seven.vercel.app, PR #7 UI 개편 반영), Playwright 헤드리스 Chromium, 화면 375×812(2배)
- **계정**: 공개 데모 계정 `demo`. 화면에 보이는 농장·기록·차량번호는 모두 `supabase/seed/demo.sql`·`graph-demo.sql`의 데모 데이터입니다.
- **운영 DB 쓰기**: 브라우저에서 막고 찍었습니다(막힌 요청 0건). AI 대화 3장은 실제 AI 함수 답입니다.
- **촬영일**: 2026-11-30 (처음 촬영 2026-11-29). 오늘 휴대폰 테스트 기록(실내 사진 포함)은 화면 응답에서 뺐습니다.
- 각 화면이 무엇을 확인한 것인지는 DEVLOG 2026-11-29·11-30에 있습니다.

## PR #2: AI 질문 통합(질문창 하나 + 자동 분류)
| 파일 | 화면 |
|---|---|
| `pr2-ai-questions-tab.png` | AI 질문 탭. 질문창 하나와 예시 질문(지금은 개인정보 안내 포함) |
| `pr2-ai-chat-graph.png` | "확진 농장과 연결된 차량" 질문 → 감염 경로 분석이 답함(답 아래 표시) |
| `pr2-ai-chat-defense.png` | "과태료 통지서" 질문 → 과태료 안내가 답함 |
| `pr2-ai-chat-consultant.png` | "소독은 얼마나 자주" 질문 → 방역 도우미가 답함, 참고한 지침 표시 |

## PR #3: Codex 검수 2차
| 파일 | 화면 |
|---|---|
| `pr3-ai-questions-tab-privacy-hint.png` | 질문창 아래 "이름·주소·연락처는 적지 마세요" 안내(#5). `pr2-ai-questions-tab.png`와 같은 화면 |
| `pr3-records-list-signed-url.png` | 기록 목록 썸네일. 비공개 버킷 대비 서명 URL로 표시(#1) |
| `pr3-record-detail-signed-url.png` | 기록 상세. 상태 문장·단계 표시, 사진은 서명 URL(#1) |
| `pr3-record-attachment.png` | 영수증 첨부 칸. 2026-11-30 재촬영은 DB 쓰기를 막아 첨부를 새로 올리지 않았고, 화면 아래로 넘기지 못해 기록 상세와 같은 화면이 찍혔다(다음 촬영 때 보완) |
| `pr3-certificate-hash-match.png` | 기록 확인서. 확인 코드를 다시 계산해 "같아요" 표시(#4) |
| `pr3-certificate-pdf-qr.png` | 확인서 문서. 앱 안에서 만든 QR(SVG), 사진은 1시간 서명 URL |
