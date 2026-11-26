-- ============================================================
-- GraphRAG: 감염 전파 경로 추적 그래프 스키마
-- 노드: 농장 / 차량 / 작업자 / 발생 농장(외부)
-- 엣지: 방문 이벤트 / 작업 이벤트
-- ============================================================

-- 그래프 노드 테이블
CREATE TABLE IF NOT EXISTS graph_nodes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type        TEXT NOT NULL CHECK (type IN ('farm', 'vehicle', 'worker', 'outbreak')),
  name        TEXT NOT NULL,
  metadata    JSONB DEFAULT '{}',
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- 그래프 엣지 테이블 (방문/작업 이벤트)
CREATE TABLE IF NOT EXISTS graph_edges (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_node_id  UUID NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  to_node_id    UUID NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL,  -- 'VISITED', 'WORKED_AT', 'OUTBREAK_NEAR'
  event_time    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata      JSONB DEFAULT '{}',
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_edges_from ON graph_edges(from_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_to   ON graph_edges(to_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_time ON graph_edges(event_time DESC);

-- ============================================================
-- 시드 데이터 (데모용)
-- ============================================================

-- 농장 노드
INSERT INTO graph_nodes (id, type, name, metadata) VALUES
  ('11111111-0000-0000-0000-000000000001', 'farm', '김철수 양계장',     '{"region":"경기 평택","species":"닭","head":5000}'),
  ('11111111-0000-0000-0000-000000000002', 'farm', '박영희 오리농장',   '{"region":"경기 안성","species":"오리","head":3000}'),
  ('11111111-0000-0000-0000-000000000003', 'farm', '이민준 돼지농장',   '{"region":"충남 천안","species":"돼지","head":800}'),
  ('11111111-0000-0000-0000-000000000004', 'farm', '최순자 산란계농장', '{"region":"경기 화성","species":"닭","head":12000}')
ON CONFLICT (id) DO NOTHING;

-- 차량 노드
INSERT INTO graph_nodes (id, type, name, metadata) VALUES
  ('22222222-0000-0000-0000-000000000001', 'vehicle', '사료차 경기12가3456', '{"company":"한국사료","driver":"홍길동"}'),
  ('22222222-0000-0000-0000-000000000002', 'vehicle', '방역차 충남34나5678', '{"company":"농협방역","driver":"이순신"}'),
  ('22222222-0000-0000-0000-000000000003', 'vehicle', '출하차 경기56다7890', '{"company":"도드람","driver":"강감찬"}')
ON CONFLICT (id) DO NOTHING;

-- 작업자 노드
INSERT INTO graph_nodes (id, type, name, metadata) VALUES
  ('33333333-0000-0000-0000-000000000001', 'worker', '외국인근로자 A (베트남)', '{"nationality":"VN","role":"소독"}'),
  ('33333333-0000-0000-0000-000000000002', 'worker', '외국인근로자 B (캄보디아)', '{"nationality":"KH","role":"사육"}')
ON CONFLICT (id) DO NOTHING;

-- 발생 농장 노드 (KAHIS 연동 예정 — 현재는 수동 입력)
INSERT INTO graph_nodes (id, type, name, metadata) VALUES
  ('44444444-0000-0000-0000-000000000001', 'outbreak', '[확진] 평택 A농장 (H5N1)', '{"region":"경기 평택","virus":"H5N1","confirmed_at":"2025-05-15","status":"이동제한"}')
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 엣지: 방문 이벤트 (차량 → 농장)
-- 사료차가 확진 농장 방문 후 다른 농장들도 방문 — 교차 오염 시나리오
-- ============================================================
INSERT INTO graph_edges (from_node_id, to_node_id, relation_type, event_time, metadata) VALUES
  -- 사료차 경기12가3456의 동선
  ('22222222-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001', 'VISITED', '2025-05-17 09:00:00+09', '{"purpose":"사료 납품"}'),
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'VISITED', '2025-05-17 11:30:00+09', '{"purpose":"사료 납품"}'),
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', 'VISITED', '2025-05-17 14:00:00+09', '{"purpose":"사료 납품"}'),
  -- 출하차 경기56다7890의 동선
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000001', 'VISITED', '2025-05-18 08:00:00+09', '{"purpose":"출하"}'),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000004', 'VISITED', '2025-05-18 13:00:00+09', '{"purpose":"출하"}'),
  -- 방역차 충남34나5678의 동선
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000003', 'VISITED', '2025-05-19 10:00:00+09', '{"purpose":"방역 소독"}'),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'VISITED', '2025-05-19 15:00:00+09', '{"purpose":"방역 소독"}')
ON CONFLICT DO NOTHING;

-- 엣지: 작업자 이벤트 (작업자 → 농장)
INSERT INTO graph_edges (from_node_id, to_node_id, relation_type, event_time, metadata) VALUES
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'WORKED_AT', '2025-05-18 07:00:00+09', '{"task":"소독"}'),
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', 'WORKED_AT', '2025-05-16 07:00:00+09', '{"task":"소독"}'),
  ('33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'WORKED_AT', '2025-05-19 07:00:00+09', '{"task":"사육"}')
ON CONFLICT DO NOTHING;
