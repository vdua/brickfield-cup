-- One-off: give the 50 Class 5 mock worksheet questions (uploaded Nov 25, ids 135-184) real topics.
-- They were imported with the section letter ("Mock A" to "Mock D") as the topic, which hid them from topic mastery.
-- Only rows still on a "Mock X" topic change, so running it twice is harmless. Attempts join questions by id, so
-- his past answers move to the right topics too. Take a D1 export first:
--   wrangler d1 export brickfield-db --remote --output=backup-before-topics.sql
-- then: wrangler d1 execute brickfield-db --remote --file=migrations/2026-12-worksheet-topics.sql

UPDATE questions SET topic='Patterns' WHERE id=135 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Logic' WHERE id=136 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Spatial' WHERE id=137 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Logic' WHERE id=138 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=139 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number sense' WHERE id=140 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=141 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=142 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=143 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=144 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=145 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number sense' WHERE id=146 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Percentage' WHERE id=147 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=148 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=149 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number sense' WHERE id=150 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=151 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number sense' WHERE id=152 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=153 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=154 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=155 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=156 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Spatial' WHERE id=157 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=158 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Patterns' WHERE id=159 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=160 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Percentage' WHERE id=161 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Logic' WHERE id=162 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Ratio' WHERE id=163 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Speed' WHERE id=164 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number sense' WHERE id=165 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=166 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=167 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=168 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Heuristics' WHERE id=169 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number sense' WHERE id=170 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=171 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=172 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Geometry' WHERE id=173 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=174 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=175 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Percentage' WHERE id=176 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Fractions & decimals' WHERE id=177 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Patterns' WHERE id=178 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=179 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Number theory' WHERE id=180 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Counting' WHERE id=181 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Patterns' WHERE id=182 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=183 AND topic LIKE 'Mock _';
UPDATE questions SET topic='Word problems' WHERE id=184 AND topic LIKE 'Mock _';
