-- ============================================================
-- 서브그래프 재귀 탐색 함수
-- 최근 14일 이내 이벤트 기준, 최대 depth 단계 연결 추적
-- ============================================================
CREATE OR REPLACE FUNCTION get_subgraph(max_depth INT DEFAULT 3)
RETURNS TABLE (
  from_name     TEXT,
  from_type     TEXT,
  relation_type TEXT,
  to_name       TEXT,
  to_type       TEXT,
  event_time    TIMESTAMPTZ,
  depth         INT
)
LANGUAGE SQL
AS $$
  WITH RECURSIVE traversal AS (
    -- 기저: 확진 농장과 연결된 모든 엣지 (방향 무관)
    SELECT
      fn.name   AS from_name,
      fn.type   AS from_type,
      e.relation_type,
      tn.name   AS to_name,
      tn.type   AS to_type,
      e.event_time,
      1         AS depth
    FROM graph_edges e
    JOIN graph_nodes fn ON fn.id = e.from_node_id
    JOIN graph_nodes tn ON tn.id = e.to_node_id
    WHERE (fn.type = 'outbreak' OR tn.type = 'outbreak')
      AND e.event_time >= NOW() - INTERVAL '14 days'

    UNION ALL

    -- 재귀: 연결된 노드에서 추가 탐색
    SELECT
      fn.name   AS from_name,
      fn.type   AS from_type,
      e.relation_type,
      tn.name   AS to_name,
      tn.type   AS to_type,
      e.event_time,
      t.depth + 1
    FROM graph_edges e
    JOIN graph_nodes fn ON fn.id = e.from_node_id
    JOIN graph_nodes tn ON tn.id = e.to_node_id
    JOIN traversal t ON (t.to_name = fn.name OR t.from_name = fn.name)
    WHERE t.depth < max_depth
      AND e.event_time >= NOW() - INTERVAL '14 days'
  )
  SELECT DISTINCT * FROM traversal
  ORDER BY event_time DESC
  LIMIT 50;
$$;
