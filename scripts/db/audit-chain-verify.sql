-- Audit chain link, gap and head checks in SQL (SRS 4.6.11). Each statement must return zero rows.
-- The audit-verify job additionally recomputes every row_hash in code with AUDIT_HMAC_KEY.
-- Run:  psql "$DATABASE_URL" -f scripts/db/audit-chain-verify.sql

-- Link and gap check in SQL. The job also recomputes every rowHash in code.
SELECT sequence
FROM (
  SELECT sequence, prev_hash,
         lag(sequence) OVER w AS prev_seq,
         lag(row_hash) OVER w AS prev_row_hash
  FROM audit_logs
  WINDOW w AS (ORDER BY sequence)
) t
WHERE (prev_seq IS NOT NULL AND (sequence <> prev_seq + 1 OR prev_hash <> prev_row_hash));

-- The first remaining row must link to the anchor (or to 64 zeros when nothing was purged)
SELECT l.sequence
FROM audit_logs l
WHERE l.sequence = (SELECT min(sequence) FROM audit_logs)
  AND l.prev_hash <> COALESCE((SELECT row_hash FROM audit_chain_anchor ORDER BY sequence DESC LIMIT 1),
                              repeat('0', 64));

-- The head must equal the last row
SELECT 1 FROM audit_chain_head h, (SELECT max(sequence) s FROM audit_logs) m WHERE h.last_sequence <> m.s;
