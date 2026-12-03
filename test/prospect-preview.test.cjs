const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');

const moduleShim = { exports: {} };
const preview = ts.transpileModule(readFileSync('lib/prospect-preview.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } });
new Function('module', 'exports', preview.outputText)(moduleShim, moduleShim.exports);
const { newestProspectNotes, prospectFollowUp } = moduleShim.exports;

test('the preview sorts by note date, takes the latest three, and preserves Customer 360 ordering', () => {
  const entries = [
    { date: '2026-12-02T13:00:00.000Z', note: 'Second' },
    { date: '', note: 'Undated' },
    { date: '2026-12-01T00:00:00.000Z', note: 'Old' },
    { date: '2026-12-02T13:00:00.000Z', note: 'Newer on tie' },
    { date: '2026-12-02T12:00:00.000Z', note: 'Third' },
    { date: '2026-12-03T00:00:00.000Z', note: '  ' },
  ];
  const original = entries.slice();
  assert.deepEqual(newestProspectNotes({ diary_entries: entries }).map(entry => entry.note), ['Newer on tie', 'Second', 'Third']);
  assert.deepEqual(entries, original);
  assert.equal(newestProspectNotes({ notes: 'Imported note', source: 'Connex integration' })[0].author, 'Connex integration');
  assert.deepEqual(newestProspectNotes({}), []);
});

test('the follow-up card shows pending approval or an appointment and skips completed or invalid actions', () => {
  const due = '2026-12-08T03:29:00.000Z';
  const next_appointment = { due_at: due, status: 'Confirmed', title: 'Test Drive' };
  assert.deepEqual(prospectFollowUp({ next_action: { due_at: due, title: 'Call back', status: 'completed' }, next_appointment }), { date: due, title: 'Test Drive', status: 'Confirmed' });
  assert.equal(prospectFollowUp({ next_action_review: { status: 'pending', title: 'Call back', due_at: due }, next_appointment }).status, 'Awaiting Manager Approval');
  assert.equal(prospectFollowUp({ next_action: { status: 'open', title: 'Call back', due_at: due } }).status, 'Scheduled');
  assert.equal(prospectFollowUp({ next_action: { due_at: 'bad date', status: 'open' } }), null);
});
