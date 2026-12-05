const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');

function load(filename, bindings = {}, mocks = {}) {
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const resolve = (id) => {
    if (id in mocks) return mocks[id];
    if (id.startsWith('@/lib/')) return load(id.replace('@/', '') + '.ts', bindings, mocks);
    if (id.startsWith('./') && filename.startsWith('lib/')) return load('lib/' + id.slice(2) + '.ts', bindings, mocks);
    return require(id);
  };
  new Function('require', 'module', 'exports', ...Object.keys(bindings), compiled)(resolve, module, module.exports, ...Object.values(bindings));
  return module.exports;
}
test('local date inputs validate real calendar days and never throw for malformed input', () => {
  const { localDate, validLocalDate, localDayRange } = load('lib/dates.ts');
  assert.equal(localDate(new Date(2026, 9, 18, 0, 30)), '2026-10-18');
  assert.equal(validLocalDate('2024-02-29'), true);
  for (const input of ['', 'invalid', '2026-02-30', '2026-13-01', '10000-01-01']) {
    assert.equal(validLocalDate(input), false);
    assert.ok(Number.isFinite(Date.parse(localDayRange(input).from)));
  }
  const range = localDayRange('2026-10-18');
  assert.equal(range.from, new Date(2026, 9, 18).toISOString());
  assert.equal(range.to, new Date(2026, 9, 19).toISOString());
});
test('API failures cannot emit successful mutations or clear a newer session', async () => {
  const events = [];
  let resolveOld;
  let response = () => new Promise((resolve) => { resolveOld = resolve; });
  let url;
  const api = load('lib/api.ts', {
    fetch: async (endpoint) => { url = endpoint; return response(); },
    window: { dispatchEvent: (event) => events.push(event.type) }, console: { error() {} },
  });
  const old = api.fetchApi('/auth/me');
  api.advanceSessionGeneration();
  resolveOld(Response.json({ success: false, error: 'Expired' }, { status: 401 }));
  await assert.rejects(old, /Expired/);
  assert.deepEqual(events, []);
  for (const invalid of [{}, [], { success: 'true' }]) {
    response = () => Response.json(invalid);
    await assert.rejects(api.fetchApi('/leads', { method: 'POST' }), /invalid response/);
  }
  assert.deepEqual(events, []);
  response = () => Response.json({ success: false, error: 'Rejected' });
  await assert.rejects(api.fetchApi('/leads', { method: 'POST', body: '{}' }), /Rejected/);
  assert.deepEqual(events, []);
  response = () => Response.json({ success: true, data: {} });
  await api.leadApi.getLead('stock/id?fake=1');
  assert.equal(url, '/api/leads/stock%2Fid%3Ffake%3D1');
  response = () => Response.json({ success: false }, { status: 401 });
  await assert.rejects(api.fetchApi('/leads'));
  assert.deepEqual(events, ['booran:unauthorized']);
});

test('API deadlines show a useful retry message while caller cancellation remains an abort', async () => {
  let failure = new DOMException('signal timed out', 'TimeoutError');
  const api = load('lib/api.ts', {fetch:async()=>{throw failure;},console:{error(){}}});
  await assert.rejects(api.fetchApi('/connex/status'), /The request took too long\. Please retry\./);
  failure = new DOMException('cancelled', 'AbortError');
  await assert.rejects(api.fetchApi('/connex/status'), error=>error.name==='AbortError');
});

test('customer merge confirms a lost write response without replaying the mutation', async () => {
  const primary = { _id: 'primary', name: 'Merged customer' };
  const calls = [], deadlines = [], events = [];
  const { leadApi } = load('lib/api.ts', {
    fetch: async (url, options) => {
      calls.push([url, options.method || 'GET']);
      if (options.method === 'POST') throw new DOMException('signal timed out', 'TimeoutError');
      return Response.json({ success: true, data: primary });
    },
    AbortSignal: { timeout(ms) { deadlines.push(ms); return AbortSignal.timeout(ms); } },
    window: { dispatchEvent: event => events.push(event.type) }, console: { error() {} },
  });
  assert.deepEqual(await leadApi.merge('primary', 'secondary'), primary);
  assert.deepEqual(calls, [
    ['/api/leads/primary/merge', 'POST'],
    ['/api/leads/primary/merge-status?duplicateId=secondary', 'GET'],
  ]);
  assert.deepEqual(deadlines, [90000, 5000]);
  assert.deepEqual(events, ['booran:data-changed']);
});

test('the API proxy gives merge writes more time without extending status reads', async () => {
  const deadlines = [];
  const proxy = load('app/api/[...path]/route.ts', {
    fetch: async () => Response.json({ success: true }),
    AbortSignal: { timeout(ms) { deadlines.push(ms); return AbortSignal.timeout(ms); } },
    process: { env: { API_URL: 'https://backend.test/api' } },
  });
  for (const [method, action] of [['POST', 'merge'], ['GET', 'merge-status']]) {
    const path = ['leads', 'primary', action];
    const url = new URL(`https://floor.test/api/${path.join('/')}`);
    const response = await proxy[method](Object.assign(new Request(url, { method }), { nextUrl: url }), { params: Promise.resolve({ path }) });
    assert.equal(response.status, 200);
  }
  assert.deepEqual(deadlines, [85000, 25000]);
});

test('the API proxy gives monthly and weekly Pulse exports time to cover their full ranges', async () => {
  const deadlines = [];
  const proxy = load('app/api/[...path]/route.ts', {
    fetch: async () => new Response('%PDF', { headers: { 'Content-Type': 'application/pdf' } }),
    AbortSignal: { timeout(ms) { deadlines.push(ms); return AbortSignal.timeout(ms); } },
    process: { env: { API_URL: 'https://backend.test/api' } },
  });
  const path = ['daily-traffic', 'pdf'];
  for (const period of ['month', 'week', 'day']) {
    const url = new URL(`https://floor.test/api/daily-traffic/pdf?period=${period}`);
    const response = await proxy.GET(Object.assign(new Request(url), { nextUrl: url }), { params: Promise.resolve({ path }) });
    assert.equal(response.headers.get('content-type'), 'application/pdf');
  }
  assert.deepEqual(deadlines, [85000, 85000, 25000]);
});

test('customer merge separates an unconfirmed save from a rejected write', async () => {
  const calls = [], events = [];
  let writeStatus = 503, checkData = null;
  const { leadApi, MergeUnconfirmedError } = load('lib/api.ts', {
    fetch: async (_url, options) => {
      calls.push(options.method || 'GET');
      return options.method === 'POST'
        ? Response.json({ success: false, error: 'Write rejected' }, { status: writeStatus })
        : Response.json({ success: true, data: checkData });
    },
    window: { dispatchEvent: event => events.push(event.type) }, console: { error() {} },
  });
  await assert.rejects(leadApi.merge('primary', 'secondary'), MergeUnconfirmedError);
  assert.deepEqual(events, []);
  checkData = { _id: 'primary' };
  assert.deepEqual(await leadApi.checkMerge('primary', 'secondary'), checkData);
  writeStatus = 409;
  await assert.rejects(leadApi.merge('primary', 'secondary'), /Write rejected/);
  assert.deepEqual(calls, ['POST', 'GET', 'GET', 'POST']);
  assert.deepEqual(events, ['booran:data-changed']);
});

test('customer merge form checks the selected pair after an unconfirmed save', async t => {
  const { hookHarness, nodes, fakeTimers } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), timers = fakeTimers(), calls = [], completed = [];
  t.after(harness.cleanup);
  const primary = { _id: 'primary', name: 'Test customer' }, secondary = { _id: 'secondary', name: 'Test duplicate' };
  const updated = { ...primary, email: 'merged@example.test' };
  const { MergeUnconfirmedError } = load('lib/api.ts');
  const { CustomerMerge } = load('components/customer/CustomerMerge.tsx', { window: timers }, {
    react: harness.react,
    '@/lib/api': { MergeUnconfirmedError, leadApi: {
      getRelated: async () => ({ data: { duplicates: [secondary] } }),
      merge: async (...ids) => { calls.push(['merge', ...ids]); throw new MergeUnconfirmedError(); },
      checkMerge: async (...ids) => { calls.push(['check', ...ids]); return updated; },
    } },
  });
  const render = () => nodes(harness.render(() => CustomerMerge({ lead: primary, onMerged: lead => completed.push(lead) })));
  const button = (tree, label) => tree.find(node => node.type === 'button' && node.props.children === label);
  render().find(node => node.type === 'button').props.onClick();
  render();
  timers.run();
  await Promise.resolve();
  render().find(node => node.props['aria-label'] === 'Secondary customer').props.onChange({ target: { value: secondary._id } });
  render().find(node => node.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  await button(render(), 'Merge into primary').props.onClick();
  const pending = render();
  assert.deepEqual(completed, []);
  assert.equal(button(pending, 'Merge into primary').props.disabled, true);
  await button(pending, 'Check merge status').props.onClick();
  assert.deepEqual(calls, [['merge', 'primary', 'secondary'], ['check', 'primary', 'secondary']]);
  assert.deepEqual(completed, [updated]);
  assert.equal(button(render(), 'Check merge status'), undefined);
});

test('stock without imported vehicle details has a readable title', () => {
  const { vehicleTitle } = load('lib/vehicle-status.ts');
  assert.equal(vehicleTitle({ year: 2026, make: 'BYD', model: 'Sealion 7' }), '2026 BYD Sealion 7');
  assert.equal(vehicleTitle({ make: '', model: '' }), 'Vehicle details unavailable');
});

test('sold stock stays unavailable and expired holds become available in the UI', () => {
  const { vehicleStatus } = load('lib/vehicle-status.ts');
  assert.deepEqual(vehicleStatus({ status: 'Sold', softHold: { held: true } }), { label: 'Sold', held: false, available: false });
  assert.deepEqual(vehicleStatus({ status: 'In Transit' }), { label: 'In Transit', held: false, available: false });
  assert.deepEqual(vehicleStatus({ status: 'Soft Hold', softHold: { held: true, expiresAt: '2026-01-01T00:00:00Z' } }, Date.parse('2026-02-01')), { label: 'In Stock', held: false, available: true });
});

test('booking options exclude location groups and daylight-saving gaps cannot shift a booking silently', () => {
  const { specificDealerships } = load('lib/locations.ts');
  assert.deepEqual(specificDealerships(['All Locations', 'South Morang', 'BYD South Morang', 'South Morang Kia']), ['BYD South Morang', 'South Morang Kia']);
  const { appointmentTime } = load('lib/dates.ts');
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Australia/Melbourne';
    assert.throws(() => appointmentTime('2026-10-04', '02:30'), /daylight saving/);
    assert.equal(appointmentTime('2026-10-04', '03:30'), '2026-10-03T16:30:00.000Z');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('the dealership selector uses the signed-in account permissions and defaults to the South Morang cluster when available', () => {
  const { dealershipSelection, isSpecificDealership, southMorangCluster, southMorangSites } = load('lib/locations.ts');
  const [byd, hyundai] = southMorangSites;
  const kia = 'South Morang Kia', chery = 'Chery South Morang';
  const directory = ['South Morang', hyundai, kia, byd, chery];
  const user = { role: 'manager', site: hyundai, allowedSites: [hyundai, byd] };
  assert.deepEqual(dealershipSelection([], user), {
    sites: [byd, hyundai], scopes: [southMorangCluster, byd, hyundai], defaultScope: southMorangCluster,
  });
  for (const site of [byd, hyundai, kia, chery]) {
    assert.deepEqual(dealershipSelection(directory, { ...user, site, allowedSites: [site] }), {
      sites: [site], scopes: [site], defaultScope: site,
    });
  }
  const { RooftopOptions } = load('components/ui/RooftopOptions.tsx', {}, {
    '@/lib/auth': { useAuth: () => ({ user, locations: directory }) },
  });
  assert.deepEqual(RooftopOptions({}).props.children[1].map(option => option.props.value), [southMorangCluster, byd, hyundai]);
  assert.deepEqual(RooftopOptions({ allowAll: false }).props.children[1].map(option => option.props.value), [byd, hyundai]);
  const clusterUser = { ...user, allowedSites: [hyundai, byd, kia, chery] };
  const expanded = load('components/ui/RooftopOptions.tsx', {}, {
    '@/lib/auth': { useAuth: () => ({ user: clusterUser, locations: directory }) },
  }).RooftopOptions({}).props.children[1];
  assert.deepEqual(expanded.map(option => option.props.value), [southMorangCluster, byd, hyundai, kia, chery]);
  assert.equal(expanded.at(-1).props.children, 'South Morang Chery / Lepas');
  const admin = dealershipSelection(directory, { role: 'super_admin', site: 'All Locations', allowedSites: ['*'] });
  assert.equal(admin.defaultScope, 'All Locations');
  assert.deepEqual(admin.scopes.slice(0, 3), [southMorangCluster, byd, hyundai]);
  assert.ok(admin.scopes.includes('South Morang Kia'));
  assert.ok(!isSpecificDealership(southMorangCluster));
});

test('a prepared batch displays the next dealership immediately and drops expired reports', async () => {
  const { hookHarness } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget(), document = new EventTarget();
  window.setInterval = () => 0;
  window.clearInterval = () => {};
  document.visibilityState = 'visible';
  let now = Date.now();
  const report = { computedAt: new Date(now - 20000).toISOString() };
  const { usePreparedDashboardSummaries, useDashboardSummary } = load('lib/use-dashboard-summary.ts', {
    window, document, Date: { now: () => now, parse: Date.parse }, setTimeout: () => 0, clearTimeout: () => {},
  }, { react: harness.react, './api': { getSessionGeneration: () => 1,
    fetchApi: path => path.startsWith('/dashboard/summaries') ? Promise.resolve({ data: [{ rooftop: 'Kia', today: report }] }) : new Promise(() => {}),
  } });
  const render = rooftop => harness.render(() => {
    usePreparedDashboardSummaries('viewer', ['Hyundai', 'Kia']);
    return useDashboardSummary('today', 'viewer', { rooftop });
  });
  assert.equal(render('Hyundai').data, undefined);
  await new Promise(setImmediate);
  assert.equal(render('Kia').data, report);
  now += 40000;
  assert.equal(render('Kia').data, undefined);
  harness.cleanup();
});

test('pagination keeps current rows during refresh and hides results from a previous filter', async () => {
  const { hookHarness, fakeTimers } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), timers = fakeTimers(), window = new EventTarget();
  const { usePaginatedQuery } = load('lib/use-paginated-query.ts', { window, document: new EventTarget(), setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout }, { react: harness.react });
  const pending = [];
  const loader = (params, options) => new Promise((resolve) => pending.push({ params, options, resolve }));
  let query = { page: 1, limit: 20, status: 'new_lead' };
  const render = () => harness.render(() => usePaginatedQuery(loader, query, (page) => { query = { ...query, page }; }));
  render(); timers.run();
  query = { ...query, status: 'sold' };
  assert.deepEqual(render().data, []); timers.run();
  assert.equal(pending[0].options.signal.aborted, true);
  const response = (id) => ({ success: true, data: [{ id }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } });
  pending[0].resolve(response('old'));
  await new Promise(setImmediate);
  assert.deepEqual(render().data, []);
  pending[1].resolve(response('current'));
  await new Promise(setImmediate);
  assert.deepEqual(render().data, [{ id: 'current' }]);
  window.dispatchEvent(new Event('booran:data-changed'));
  assert.deepEqual(render().data, [{ id: 'current' }]);
  assert.equal(render().pagination.total, 1);
  assert.equal(render().isLoading, false);
  assert.equal(render().isRefreshing, true);
  timers.run();
  pending[2].resolve({ success: false, error: 'Refresh failed' });
  await new Promise(setImmediate);
  assert.equal(render().error, 'Refresh failed');
  assert.deepEqual(render().data, [{ id: 'current' }]);
  render().refresh();
  assert.equal(render().error, 'Refresh failed');
  timers.run();
  pending[3].resolve(response('updated'));
  await new Promise(setImmediate);
  assert.deepEqual(render().data, [{ id: 'updated' }]);
  assert.equal(render().isRefreshing, false);
  assert.equal(render().error, null);
  // Incrementing revision in params keeps current rows mounted without refresh blinking
  query = { ...query, revision: 1 };
  assert.deepEqual(render().data, [{ id: 'updated' }]);
  assert.equal(render().isLoading, false);
  assert.equal(render().isRefreshing, true);
  timers.run();
  pending[4].resolve(response('revised'));
  await new Promise(setImmediate);
  assert.deepEqual(render().data, [{ id: 'revised' }]);
  assert.equal(render().isLoading, false);
  assert.equal(render().isRefreshing, false);
  query = { ...query, status: 'lost' };
  assert.deepEqual(render().data, []);
  assert.equal(render().pagination.total, 0);
  harness.cleanup();
});

test('resume refresh uses the latest callback, ignores hidden tabs, and removes listeners on unmount', () => {
  const { hookHarness } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget(), document = new EventTarget();
  const { useRefreshOnResume } = load('lib/use-refresh-on-resume.ts', { window, document }, { react: harness.react });
  const calls = [];
  harness.render(() => useRefreshOnResume(() => calls.push('old')));
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(calls, []);
  harness.render(() => useRefreshOnResume(() => calls.push('current')));
  window.dispatchEvent(new Event('online'));
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(calls, ['current', 'current']);
  harness.cleanup(); window.dispatchEvent(new Event('online'));
  assert.equal(calls.length, 2);
});

test('search stays closed after Escape and shows action-only results and errors', async () => {
  const { hookHarness, nodes, fakeTimers } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), timers = fakeTimers();
  let resolve, reject, selected;
  const { Header } = load('components/layout/Header.tsx', { window: new EventTarget(), document: new EventTarget(), setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout }, {
    react: harness.react, '@/components/ui/BooranLogo': { BooranLogo: () => null }, '@/lib/auth': { useAuth: () => ({ user: { name: 'Manager' }, logout() {} }) },
    '@/lib/api': { unifiedApi: { search: () => new Promise((yes, no) => { resolve = yes; reject = no; }) } },
  });
  const props = { selectedRooftop: 'BYD South Morang', role: 'manager', onSelectAction: (action) => { selected = action; } };
  const render = () => harness.render(() => Header(props));
  let tree = render();
  const input = () => nodes(tree).find((node) => node.type === 'input');
  input().props.onChange({ target: { value: 'STOCK1' } });
  tree = render(); timers.run();
  input().props.onKeyDown({ key: 'Escape' });
  const action = { _id: 'action1', stockNumber: 'STOCK1', actionType: 'PRICE', reason: 'Review price', status: 'resolved' };
  resolve({ success: true, data: { leads: [], vehicles: [], actionItems: [action] } });
  await new Promise(setImmediate);
  tree = render();
  assert.ok(!nodes(tree).some((node) => node.props?.children === 'Review price'));
  input().props.onFocus(); tree = render();
  const actionButton = nodes(tree).find((node) => node.type === 'button' && nodes(node).some((child) => child.props?.children === 'STOCK1'));
  assert.ok(actionButton);
  actionButton.props.onClick(); assert.equal(selected, action);
  input().props.onChange({ target: { value: 'Another' } }); tree = render(); timers.run();
  reject(new Error('Search unavailable'));
  await new Promise(setImmediate);
  tree = render();
  assert.ok(nodes(tree).some((node) => node.props?.role === 'alert' && node.props.children === 'Search unavailable'));
  props.selectedRooftop = 'South Morang Kia'; tree = render();
  assert.ok(!nodes(tree).some((node) => node.props?.role === 'alert'));
  harness.cleanup();
});
test('PWA updates detect an already installing worker and reload only after local approval', async () => {
  const { hookHarness, nodes } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget(), document = new EventTarget();
  let reloads = 0, message;
  window.location = { reload: () => { reloads += 1; } };
  const installing = new EventTarget();
  installing.state = 'installing';
  installing.postMessage = (value) => { message = value; };
  const registration = new EventTarget();
  registration.installing = installing;
  const worker = new EventTarget();
  worker.controller = {}; worker.register = async () => registration;
  const registrar = load('components/pwa/ServiceWorkerRegistrar.tsx', { navigator: { onLine: true, serviceWorker: worker }, process: { env: { NODE_ENV: 'production' } }, window, document }, { react: harness.react });
  const render = () => harness.render(() => registrar.default());
  render(); await new Promise(setImmediate);
  installing.state = 'installed';
  installing.dispatchEvent(new Event('statechange'));
  let tree = render();
  const button = nodes(tree).find((node) => node.type === 'button');
  assert.ok(button, 'An update in progress before registration resolved must be detected');
  assert.equal(reloads, 0);
  button.props.onClick();
  assert.deepEqual(message, { type: 'SKIP_WAITING' });
  worker.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 1);
  harness.cleanup();
});

test('an update accepted in another PWA tab preserves the current form until Reload is clicked', async () => {
  const { hookHarness, nodes } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget(), document = new EventTarget();
  let reloads = 0;
  window.location = { reload: () => { reloads += 1; } };
  const worker = new EventTarget();
  worker.controller = null; worker.register = async () => new EventTarget();
  const registrar = load('components/pwa/ServiceWorkerRegistrar.tsx', { navigator: { onLine: true, serviceWorker: worker }, process: { env: { NODE_ENV: 'production' } }, window, document }, { react: harness.react });
  const render = () => harness.render(() => registrar.default());
  render(); await new Promise(setImmediate);
  worker.controller = {};
  worker.dispatchEvent(new Event('controllerchange')); // first install
  assert.equal(render(), null);
  worker.dispatchEvent(new Event('controllerchange')); // update from another tab
  assert.equal(reloads, 0);
  const button = nodes(render()).find((node) => node.type === 'button');
  assert.equal(button.props.children, 'Reload now');
  button.props.onClick();
  assert.equal(reloads, 1);
  harness.cleanup();
});

test('semantic theme colors resolve to valid CSS variables', () => {
  const config = require('../tailwind.config');
  const css = readFileSync('app/globals.css', 'utf8');
  function check(colors) {
    for (const color of Object.values(colors)) {
      if (typeof color === 'object') check(color);
      else if (color.includes('var(')) {
        assert.doesNotMatch(color, /hsl\(var/);
        assert.match(css, new RegExp(color.slice(4, -1) + ':\\s*(?:#|rgba?\\()'));
      }
    }
  }
  check(config.theme.extend.colors);
});
test('late session verification cannot overwrite a successful login', async () => {
  const React = require('react');
  const hooks = [];
  let index = 0;
  const effects = [];
  const hookReact = {
    ...React,
    useState(initial) { const i = index++; hooks[i] ||= { value: typeof initial === 'function' ? initial() : initial }; return [hooks[i].value, (next) => { hooks[i].value = typeof next === 'function' ? next(hooks[i].value) : next; }]; },
    useRef(initial) { const i = index++; hooks[i] ||= { value: { current: initial } }; return hooks[i].value; },
    useCallback(fn) { return fn; },
    useEffect(fn, dependencies) { const i = index++; const previous = hooks[i]; if (!previous || dependencies.some((value, n) => !Object.is(value, previous.dependencies[n]))) { effects.push(() => { previous?.cleanup?.(); hooks[i] = { dependencies, cleanup: fn() }; }); } },
  };
  let resolveInitial;
  const initial = new Promise((resolve) => { resolveInitial = resolve; });
  const user = { id: 'new-session', email: 'southmorang@booran.com', name: 'Manager', role: 'manager', site: 'South Morang', allowedSites: ['South Morang'] };
  const window = new EventTarget();
  window.setInterval = () => 0;
  const document = new EventTarget();
  const auth = load('lib/auth.tsx', { window, document, localStorage: { setItem() {} } }, {
    react: hookReact, '@/components/auth/LoginScreen': { LoginScreen: () => null },
    './api': { advanceSessionGeneration() {}, authApi: { me: () => initial, login: async () => ({ success: true, data: { user } }) }, leadApi: { getCrmRooftops: async () => ({ success: true, data: [{ name: 'BYD South Morang' }] }) }, inventoryApi: { getInventoryRooftops: async () => ({ success: true, data: [] }) } },
  });
  function render() { index = 0; const tree = auth.AuthProvider({ children: 'dashboard' }); while (effects.length) effects.shift()(); return tree; }
  let tree = render();
  await tree.props.value.login(user.email, '123456');
  resolveInitial({ success: true, data: { ...user, id: 'obsolete-session' } });
  await new Promise(setImmediate);
  tree = render();
  assert.equal(tree.props.value.user.id, 'new-session');
  assert.equal(tree.props.value.isLoading, false);
  window.dispatchEvent(new Event('booran:unauthorized'));
  tree = render();
  assert.equal(tree.props.value.isAuthenticated, false);
  for (const hook of hooks) hook?.cleanup?.();
});

test('permission changes remount protected content and hide the previous dealership directory', async () => {
  const { hookHarness } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget(), document = new EventTarget();
  document.visibilityState = 'visible';
  let verify;
  window.setInterval = (callback) => { verify = callback; return 0; };
  let user = { id: 'same-user', email: 'devs@omnisuiteai.com', name: 'User', role: 'super_admin', site: 'All Locations', allowedSites: ['*'] };
  const rooftops = async () => ({ success: true, data: [{ name: user.role === 'super_admin' ? 'Booran Cheltenham' : 'BYD South Morang' }] });
  const { AuthProvider } = load('lib/auth.tsx', { window, document }, { react: harness.react, '@/components/auth/LoginScreen': { LoginScreen: () => null }, './api': { advanceSessionGeneration() {}, authApi: { me: async () => ({ success: true, data: user }) }, leadApi: { getCrmRooftops: rooftops }, inventoryApi: { getInventoryRooftops: rooftops } } });
  const render = () => harness.render(() => AuthProvider({ children: 'protected' }));
  render(); await new Promise(setImmediate);
  let tree = render(); await new Promise(setImmediate); tree = render();
  const oldKey = tree.props.children.key;
  assert.deepEqual(tree.props.value.locations, ['Booran Cheltenham']);
  user = { ...user, role: 'manager', site: 'South Morang', allowedSites: ['South Morang'] };
  await verify();
  tree = render();
  assert.notEqual(tree.props.children.key, oldKey);
  assert.deepEqual(tree.props.value.locations, []);
  await new Promise(setImmediate); tree = render();
  assert.deepEqual(tree.props.value.locations, ['BYD South Morang']);
  harness.cleanup();
});

test('showroom lists load independently, coalesce refreshes and discard old dealership data', async () => {
  const { hookHarness } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget(), document = new EventTarget();
  document.visibilityState = 'visible';
  const timers = [];
  window.setInterval = callback => { timers.push(callback); return 0; };
  const { useShowroomQuery } = load('lib/use-showroom-query.ts', { window, document }, { react: harness.react });
  const leads = [], summaries = [];
  const queue = requests => signal => new Promise(resolve => requests.push({ signal, resolve }));
  const loadLeads = queue(leads), loadSummary = queue(summaries);
  const render = site => harness.render(() => ({ leads: useShowroomQuery(site, loadLeads), summary: useShowroomQuery(site, loadSummary) }));
  render('Hyundai');
  for (const timer of timers) timer();
  window.dispatchEvent(new Event('online'));
  assert.equal(leads.length, 1);
  assert.equal(summaries.length, 1);

  leads[0].resolve({ success: true, data: ['Hyundai customer'] });
  await new Promise(setImmediate);
  let state = render('Hyundai');
  assert.deepEqual(state.leads.data, ['Hyundai customer']);
  assert.equal(state.summary.isLoading, true);

  window.dispatchEvent(new Event('booran:data-changed'));
  window.dispatchEvent(new Event('booran:data-changed'));
  assert.equal(summaries.length, 1);
  summaries[0].resolve({ success: true, data: 'old counts' });
  await new Promise(setImmediate);
  assert.equal(summaries.length, 2);

  state = render('BYD');
  assert.equal(state.leads.data, undefined);
  assert.equal(summaries[1].signal.aborted, true);
  summaries[1].resolve({ success: true, data: 'wrong dealership' });
  summaries[2].resolve({ success: true, data: 'BYD counts' });
  await new Promise(setImmediate);
  assert.equal(render('BYD').summary.data, 'BYD counts');
  harness.cleanup();
});

test('late lead, vehicle and notification updates cannot reopen closed dialogs or replace another selection', async () => {
  const { hookHarness, nodes } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), window = new EventTarget();
  window.location = { href: 'https://floor.test/' };
  window.setInterval = () => 0;
  window.clearInterval = () => {};
  window.setTimeout = () => 0;
  window.clearTimeout = () => {};
  const mocks = { react: harness.react, '@/lib/auth': { useAuth: () => ({ user: { role: 'manager' }, locations: [] }) } };
  mocks['@/components/views/SalesWorkspace'] = { MySalesDay: () => null, TeamActivity: () => null };
  mocks['@/components/views/DailyOversight'] = { DailyOversight: () => null };
  mocks['@/components/views/AppraisalCentre'] = { AppraisalCentre: () => null };
  mocks['@/components/views/SalesOperations'] = { PulseDashboard: () => null, DeliveryCentre: () => null };
  mocks['@/components/views/DepartmentDeliveries'] = { DepartmentDeliveries: () => null };
  mocks['@/components/dp/DealerPrincipalDashboard'] = { DealerPrincipalDashboard: () => null };
  mocks['@/lib/use-sms-notifications'] = { useSmsNotifications: () => ({ feed: null, refresh() {}, read: async () => {} }) };
  mocks['@/lib/use-trade-in-alerts'] = { useTradeInAlerts: () => ({ items: [], total: 0, refresh() {}, read: async () => {} }) };
  mocks['@/lib/use-manager-note-alerts'] = { useManagerNoteAlerts: () => ({ items: [], total: 0, refresh() {}, read: async () => {} }) };
  mocks['@/components/customer/TradePriceBanner'] = { TradePriceBanner: () => null };
  for (const name of ['layout/Sidebar', 'layout/Header', 'layout/MobileNav', 'layout/BottomNav', 'views/TodayView', 'views/LeadsView', 'views/InventoryView', 'views/ActionItemsView', 'views/CalendarView', 'views/RooftopsView', 'views/StaffView', 'views/FeedLogsView', 'modals/Customer360Modal', 'modals/VehicleDetailModal', 'modals/AddProspectModal', 'modals/BookTestDriveModal', 'modals/NotificationCenterModal']) {
    mocks[`@/components/${name}`] = { [name.split('/').at(-1)]: () => null };
  }
  mocks['@/components/views/DeliveryCentreView'] = { DeliveryCentreView: () => null };
  mocks['next/dynamic'] = loader => {
    const code = loader.toString();
    const [, path] = code.match(/require\(['"]([^'"]+)['"]\)/);
    const [, name] = code.match(/module\.(\w+)/);
    return mocks[path][name];
  };
  const pending = () => new Promise(() => {});
  let resolveReply;
  mocks['@/lib/api'] = { leadApi: { getLeads: pending, getLead: () => new Promise(resolve => { resolveReply = resolve; }) }, inventoryApi: { getVehicles: pending, getActionItems: pending }, appointmentApi: { getAppointments: pending }, unifiedApi: { getSummary: pending } };
  const Page = load('app/page.tsx', { window, document: new EventTarget() }, mocks).default;
  // Exercise the protected application inside its new page-level auth boundary.
  const App = Page().props.children.type;
  const render = () => harness.render(() => App());
  let tree = render();
  const find = (name) => nodes(tree).find((node) => node.type === mocks[`@/components/${name}`][name.split('/').at(-1)]);
  for (const [entity, modal, updated] of [['Lead', 'modals/Customer360Modal', 'onLeadUpdated'], ['Vehicle', 'modals/VehicleDetailModal', 'onVehicleUpdated']]) {
    find('layout/Header').props[`onSelect${entity}`]({ _id: 'first' }); tree = render();
    const previous = find(modal).props;
    previous.onClose(); previous[updated]({ _id: 'first', status: 'changed' }); tree = render();
    assert.equal(find(modal), undefined);
    find('layout/Header').props[`onSelect${entity}`]({ _id: 'second' });
    previous[updated]({ _id: 'first', status: 'changed' }); tree = render();
    assert.equal(find(modal).props[entity.toLowerCase()]._id, 'second');
  }
  find('modals/Customer360Modal').props.onClose(); tree = render();
  find('layout/Header').props.onOpenNotifications(); tree = render();
  const notifications = find('modals/NotificationCenterModal').props;
  const opening = notifications.onOpenReply({ id: 'reply', leadId: 'late-reply' });
  notifications.onClose(); resolveReply({ data: { _id: 'late-reply' } }); await opening;
  tree = render(); assert.equal(find('modals/Customer360Modal'), undefined);
  find('layout/Header').props.onOpenNotifications(); tree = render();
  const serviceNotifications = find('modals/NotificationCenterModal').props;
  const openingService = serviceNotifications.onOpenTradeAlert({ _id: 'service-alert', lead_id: 'late-service' });
  serviceNotifications.onClose(); resolveReply({ data: { _id: 'late-service' } }); await openingService;
  tree = render(); assert.equal(find('modals/Customer360Modal'), undefined);
  harness.cleanup();
});

test('a hidden mobile drawer cannot take Escape handling from a visible dialog', () => {
  const { hookHarness } = require('./helpers/hook-harness.cjs');
  const harness = hookHarness(), document = new EventTarget();
  let closed = false;
  const dialog = { querySelectorAll: () => [], getClientRects: () => [1], focus() {}, contains: () => true };
  const hiddenDrawer = { getClientRects: () => [] };
  document.querySelectorAll = () => [dialog, hiddenDrawer];
  const { useDialog } = load('lib/use-dialog.ts', { document }, { react: harness.react });
  harness.render(() => { const ref = useDialog(true, () => { closed = true; }); ref.current = dialog; });
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(closed, true);
  harness.cleanup();
});
