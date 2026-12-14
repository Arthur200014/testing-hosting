// Test-only selection by authoritative ordered revision, not cross-host wall time.
import assert from 'node:assert/strict';
const valid = n => Number.isSafeInteger(n) && n > 0;
export function revisionBase(perEditor) {
  assert.ok(perEditor.length > 0, 'No editor watermark evidence');
  const latest = perEditor.map(rows => {
    assert.ok(rows.length && rows.every(valid), 'Missing or invalid pre-phase revision watermark');
    return Math.max(...rows);
  });
  assert.ok(latest.every(n => n === latest[0]), 'Pre-phase editors did not reach the same revision');
  return latest[0];
}
export function inRevisionWindow(seq, base) {
  assert.ok(valid(seq) && valid(base), 'Invalid ordered revision');
  return seq > base;
}
export function completeRevisionWindow(base, acks, perEditor) {
  assert.ok(valid(base) && perEditor.length && acks.length, 'Empty revision window');
  const expected = [...new Set(acks)].sort((a,b)=>a-b);
  assert.equal(acks.length, expected.length, 'Duplicate acknowledgement accounting');
  assert.ok(expected.every((n,i)=>valid(n)&&n===base+i+1), 'Missing or invalid committed revision');
  for(const rows of perEditor) {
    assert.ok(rows.every(valid), 'Invalid applied revision');
    assert.deepEqual([...new Set(rows)].sort((a,b)=>a-b), expected, 'Missing or unacknowledged applied revision');
  }
  return {base,final:expected.at(-1),commits:expected.length,editors:perEditor.length};
}
