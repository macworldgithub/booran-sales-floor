const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const ts=require('typescript');
function load(file,bindings={}) {
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const mod={exports:{}},names=Object.keys(bindings);
  new Function('require','module','exports',...names,code)(id=>id==='./api'?{fetchApi(){throw Error('Public form used authenticated helper');}}:id==='@/lib/phone-display'?require('../lib/phone-display.ts'):require(id),mod,mod.exports,...names.map(key=>bindings[key]));
  return mod.exports;
}
test('public trade helper preserves binary photos and reports errors without using the session helper',async()=>{
  const calls=[];
  const api=load('lib/trade-in.ts',{fetch:async(url,options)=>{calls.push({url,options});return Response.json({success:true,data:{next_offset:4}});}});
  const photo=new Blob([new Uint8Array([255,0,128,10])]);
  await api.customerTradeRequest('signed.token','/photos/id/content?offset=0',{method:'PUT',body:photo});
  assert.equal(calls[0].url,'/api/public/trade-ins/signed.token/photos/id/content?offset=0');
  assert.equal(calls[0].options.headers['Content-Type'],'application/octet-stream');
  assert.equal(calls[0].options.body,photo);assert.equal(calls[0].options.cache,'no-store');
  const failed=load('lib/trade-in.ts',{fetch:async()=>Response.json({success:false,error:'Invitation expired'},{status:410})});
  await assert.rejects(()=>failed.customerTradeRequest('token'),/Invitation expired/);
});

test('partner appraisal displays the exact seller details and loads photos through the private web proxy', async () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createElement } = require('react');
  const { PartnerAppraisalDetails } = load('components/customer/PartnerAppraisalDetails.tsx');
  const at = '2026-12-03T00:02:00.000Z';
  const consent = { accepted: true, timestamp: at, version: 'seller-v1' };
  const submission = { submissionId: 'fixture-v2', schemaVersion: '2.0', createdAt: at, completedAt: at,
    customer: { name: 'Test Seller', phone: '+61491570006', postcode: '0800' },
    vehicle: { category: 'Jet skis', condition: 'Not running', year: 2019, odometer: 0, odometerUnit: 'km', askingPrice: 0, currency: 'AUD', description: 'Line one\n<script>unsafe</script>' },
    verification: { smsSentAt: at, verifiedAt: at }, consent: { enquiry: consent, completion: consent },
    photos: [{ id: 'p-1', filename: 'front.png', contentType: 'image/png', byteSize: 80, createdAt: at }],
  };
  const markup = renderToStaticMarkup(createElement(PartnerAppraisalDetails, { submission, appraisalId: 'fixture' }));
  assert.match(markup, /0800/);
  assert.match(markup, /Jet skis/);
  assert.match(markup, /Not running/);
  assert.match(markup, /0 km/);
  assert.match(markup, /AUD 0\.00/);
  assert.match(markup, /Line one\n&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.match(markup, /\/api\/appraisals\/fixture\/partner-photos\/p-1/);

  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const proxy = load('app/api/[...path]/route.ts', { fetch: async (url, options) => {
    assert.match(url.pathname, /\/appraisals\/fixture\/partner-photos\/p-1$/);
    assert.equal(options.headers.get('cookie'), 'booran_session=fixture');
    return new Response(bytes, { headers: { 'content-type': 'image/png' } });
  } });
  const request = new Request('https://web.test/api/appraisals/fixture/partner-photos/p-1', { headers: { cookie: 'booran_session=fixture' } });
  request.nextUrl = new URL(request.url);
  const response = await proxy.GET(request, { params: Promise.resolve({ path: ['appraisals', 'fixture', 'partner-photos', 'p-1'] }) });
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
});
test('public trade photo upload survives the web proxy as binary and rejects an unrelated origin',async()=>{
  let sent;
  const proxy=load('app/api/[...path]/route.ts',{fetch:async(url,options)=>{sent={url,options};return Response.json({success:true,data:{next_offset:4}});}});
  const request=new Request('https://web.test/api/public/trade-ins/token/photos/id/content?offset=0',{method:'PUT',headers:{origin:'https://web.test','content-type':'application/octet-stream'},body:new Uint8Array([255,0,128,10])});
  request.nextUrl=new URL(request.url);
  const response=await proxy.PUT(request,{params:Promise.resolve({path:['public','trade-ins','token','photos','id','content']})});
  assert.equal(response.status,200);
  assert.equal(sent.options.headers.get('Content-Type'),'application/octet-stream');
  assert.deepEqual([...new Uint8Array(sent.options.body)],[255,0,128,10]);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  const wrong=new Request(request.url,{method:'PUT',headers:{origin:'https://other.test'}});
  wrong.nextUrl=new URL(wrong.url);
  assert.equal((await proxy.PUT(wrong,{params:Promise.resolve({path:[]})})).status,403);
});
