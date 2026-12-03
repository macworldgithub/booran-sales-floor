const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const { hookHarness, nodes } = require('./helpers/hook-harness.cjs');

function load(file, mocks = {}) {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(id => mocks[id] || require(id), mod, mod.exports);
  return mod.exports;
}
const text = node => Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : String(node ?? '');

test('trade gallery JPEGs with a missing phone MIME type retain their original bytes', async () => {
  const { prepareInspectionPhoto } = load('lib/inspection-photo.ts', {
    './vehicle-quotes': { prepareQuotePhoto: async () => { throw new Error('Small JPEGs need no re-encoding'); } },
  });
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0xff, 0xd9]);
  const photo = await prepareInspectionPhoto(new File([jpeg], 'IMG_1234.JPG'), 'front');
  assert.equal(photo.type, 'image/jpeg');
  assert.equal(photo.name, 'front.jpg');
  assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), jpeg);
});

test('large gallery JPEG files and PNGs use the original bytes without requiring a browser image decoder', async () => {
  const { prepareInspectionPhoto } = load('lib/inspection-photo.ts', {
    './vehicle-quotes': { prepareQuotePhoto: async () => { throw new Error('The browser cannot decode this photo'); } },
  });
  const jpeg = new Uint8Array(3 * 1024 * 1024);
  jpeg.set([0xff, 0xd8, 0xff, 0xe1]);
  const large = await prepareInspectionPhoto(new File([jpeg], 'GALLERY.JFIF', { type: 'application/octet-stream' }), 'rear');
  assert.equal(large.type, 'image/jpeg');
  assert.equal(large.size, jpeg.length);
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const renamed = await prepareInspectionPhoto(new File([png], 'gallery.jpg', { type: 'image/jpeg' }), 'left');
  assert.equal(renamed.name, 'left.png');
  assert.equal(renamed.type, 'image/png');
  await assert.rejects(prepareInspectionPhoto(new File(['unreadable'], 'gallery.jpg', { type: 'image/jpeg' }), 'left'), /Choose a JPEG, PNG or WebP/);
});

test('quote builder sends the stock price and optional deposit, reuses a retry ID, and previews the saved PDF', async t => {
  const harness = hookHarness(); t.after(() => harness.cleanup());
  const calls = [], helpers = load('lib/vehicle-quotes.ts');
  const { VehicleQuoteBuilder } = load('components/customer/VehicleQuoteBuilder.tsx', {
    react: harness.react, '@/lib/vehicle-quotes': helpers,
    '@/lib/api': { fetchApi: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      if (calls.length === 1) throw new Error('Lost response');
      return { data: { id: 'saved', reference: 'Q-EXAMPLE', linked: false } };
    } },
    '@/lib/appraisals': load('lib/appraisals.ts', { './api': {} }), './VehicleQuoteHistory': { VehicleQuoteHistory: () => null },
  });
  const vehicle = { _id: 'stock', status: 'In Stock', advertisedPrice: 86717, make: 'Hyundai', model: 'Palisade', vin: '', rooftopName: 'South Morang Hyundai' };
  const render = () => harness.render(() => VehicleQuoteBuilder({ vehicle }));
  let tree = render();
  const byLabel = label => nodes(tree).find(node => node.type === 'label' && text(node) === label);
  nodes(byLabel('Add deposit')).find(node => node.type === 'input').props.onChange({ target: { checked: true } });
  tree = render();
  nodes(byLabel('Deposit (AUD)')).find(node => node.type === 'input').props.onChange({ target: { value: '1000.50' } });
  tree = render();
  assert.match(text(tree), /85,716\.50/);
  const submit = () => nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  await submit(); tree = render(); assert.match(text(tree), /Lost response/);
  await submit(); tree = render();
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(calls[0].url, '/inventory/vehicles/stock/quotes');
  assert.equal(calls[0].body.expectedPriceCents, 8671700);
  assert.equal(calls[0].body.deposit.cents, 100050);
  assert.equal(nodes(tree).find(node => node.type === 'iframe').props.src, '/api/quotes/saved/pdf');
  assert.ok(nodes(tree).some(node => node.type === 'a' && node.props.href === '/api/quotes/saved/pdf?download=true'));
});
