const assert = require('assert');
const { analyzeRisks } = require('./risk');

const risks = analyzeRisks({
  days: [
    { number: 1, date: '2026-12-10', type: 'NIGHT', eighths: 16 },
    { number: 2, date: '2026-12-11', type: 'DAY', eighths: 48 }
  ],
  scenes: [
    { id: 1, number: '1', int_ext: 'EXT' },
    { id: 2, number: '2', int_ext: 'INT' }
  ],
  elements: [
    { scene_id: 1, category: 'sfx', name: 'rain tower', status: 'proposed' }
  ],
  docs: [
    { kind: 'script', status: 'approved' }
  ]
});

assert.ok(risks.some(r => r.area === 'Turnaround'));
assert.ok(risks.some(r => r.area === 'Permits'));
assert.ok(risks.some(r => r.area === 'Insurance'));
assert.ok(risks.some(r => r.area === 'Schedule Load'));
assert.ok(risks.some(r => r.area === 'Breakdown'));
assert.ok(risks.some(r => r.area === 'Safety / Compliance'));

console.log('risk radar OK');
