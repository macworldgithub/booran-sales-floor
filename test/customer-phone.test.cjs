const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const { hookHarness, nodes } = require('./helpers/hook-harness.cjs');
const phoneDisplay = require('../lib/phone-display.ts');

function mount(updateLead, lead = { _id: 'lead-1', phone: '' }, disabled = false, clipboard) {
  const harness = hookHarness(), busy = [], updates = [];
  const props = { lead, disabled, onUpdated(updated) { updates.push(updated); props.lead = updated; }, onEditingChange(value) { busy.push(value); } };
  const compiled = ts.transpileModule(readFileSync('components/customer/CustomerPhoneEditor.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const mocks = { react: harness.react, '@/lib/api': { leadApi: { updateLead } }, '@/lib/phone-display': phoneDisplay };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'navigator', compiled)((id) => mocks[id] || require(id), module, module.exports, { clipboard });
  let tree;
  const render = () => { tree = harness.render(() => module.exports.CustomerPhoneEditor(props)); return tree; };
  const find = (predicate) => { const result = nodes(tree).find(predicate); assert.ok(result, 'Expected phone control'); return result; };
  const text = (node) => Array.isArray(node) ? node.map(text).join('') : typeof node === 'string' ? node : node?.props ? text(node.props.children) : '';
  return { render, find, text, busy, updates, cleanup: harness.cleanup };
}

test('a missing customer number can be added and the saved lead updates immediately', async () => {
  let call;
  const view = mount(async (id, input) => { call = { id, input }; return { data: { _id: id, phone: '+61412345678' } }; });
  assert.equal(nodes(view.render()).some(node => node.props['aria-label'] === 'Copy mobile number'), false);
  view.find((node) => node.type === 'button' && view.text(node) === 'Add number').props.onClick();
  view.render();
  view.find((node) => node.type === 'input').props.onChange({ target: { value: '0412 345 678' } });
  view.render();
  await view.find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  view.render();
  assert.deepEqual(call, { id: 'lead-1', input: { customer_phone: '0412 345 678' } });
  assert.equal(view.updates[0].phone, '+61412345678');
  assert.deepEqual(view.busy, [true, false]);
  assert.ok(view.find((node) => node.type === 'p' && view.text(node) === '0412345678'));
  assert.ok(view.find((node) => node.type === 'button' && view.text(node) === 'Edit number'));
  view.cleanup();
});

test('invalid numbers preserve the edited draft and show an error; cancel restores the saved number', async () => {
  const view = mount(async () => { throw new Error('Enter a valid Australian mobile number.'); }, { _id: 'lead-1', phone: '+61412345678' });
  view.render(); view.find((node) => node.type === 'button' && view.text(node) === 'Edit number').props.onClick(); view.render();
  view.find((node) => node.type === 'input').props.onChange({ target: { value: 'incorrect' } }); view.render();
  await view.find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} }); view.render();
  assert.equal(view.find((node) => node.type === 'input').props.value, 'incorrect');
  assert.match(view.text(view.find((node) => node.props.role === 'alert')), /valid Australian mobile/);
  view.find((node) => node.type === 'button' && view.text(node) === 'Cancel').props.onClick(); view.render();
  assert.ok(view.find((node) => node.type === 'p' && view.text(node) === '0412345678'));
  assert.equal(view.updates.length, 0);
  view.cleanup();
});

test('phone editing is unavailable while a message send is being confirmed', () => {
  const view = mount(async () => { throw new Error('Must not save'); }, { _id: 'lead-1', phone: '+61412345678' }, true);
  view.render();
  assert.equal(view.find((node) => node.type === 'button' && view.text(node) === 'Edit number').props.disabled, true);
  view.cleanup();
});

test('copy uses the displayed local mobile and handles clipboard errors', async () => {
  const copied = [];
  const clipboard = { async writeText(number) { copied.push(number); } };
  const view = mount(async () => { throw new Error('Must not save'); }, { _id: 'lead-1', customer_phone: '+61 416 196 110' }, false, clipboard);
  const copyButton = node => node.props['aria-label'] === 'Copy mobile number';
  const status = node => node.props.role === 'status';
  view.render();
  assert.ok(view.find(node => node.type === 'p' && view.text(node) === '0416196110'));
  await view.find(copyButton).props.onClick(); view.render();
  assert.deepEqual(copied, ['0416196110']);
  assert.equal(view.text(view.find(status)), 'Copied to clipboard');
  clipboard.writeText = async () => { throw new Error('Clipboard permission denied'); };
  await view.find(copyButton).props.onClick(); view.render();
  assert.match(view.text(view.find(status)), /Could not copy/);
  assert.equal(view.updates.length, 0);
  view.cleanup();
});

test('only Australian mobile numbers are converted for display', () => {
  const { displayCustomerPhone } = phoneDisplay;
  for (const number of ['+61416196110', '0416 196 110', '61416196110', '0061 416 196 110', '+61 (0)416-196-110']) {
    assert.equal(displayCustomerPhone(number), '0416196110');
  }
  for (const number of ['+64 21 345 6789', '+61 3 9123 4567', '+6141619611']) {
    assert.equal(displayCustomerPhone(number), number);
  }
  assert.equal(displayCustomerPhone(undefined), '');
});
