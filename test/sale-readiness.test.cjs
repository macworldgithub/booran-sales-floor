const {test}=require('node:test'),assert=require('node:assert/strict'),{readFileSync}=require('node:fs'),ts=require('typescript');
const {hookHarness,nodes}=require('./helpers/hook-harness.cjs');
const text=node=>Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):String(node??'');
function load(file,harness,api){
 const mod={exports:{}},noop=()=>null,code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const mocks={react:harness.react,'@/lib/auth':{useAuth:()=>({user:{id:'rep',role:'manager',canAllocate:true}})},'@/lib/use-dialog':{useDialog:()=>({current:null})},'@/lib/api':api,'@/lib/crm-updates':{crmApi:api},
  '@/lib/appraisals':{canUseTrade:()=>false},'@/lib/vehicle-quotes':{quoteMoney:String},'@/lib/dates':require('../lib/dates.ts')};
 new Function('require','module','exports',code)(id=>mocks[id]||(id.startsWith('@/components/')||id.startsWith('./')?new Proxy({},{get:()=>noop}):require(id)),mod,mod.exports);return mod.exports;
}
const incomplete={ready:false,missing:['assigned salesperson','valid email address']},ready={ready:true,missing:[]};
test('Customer Sold is disabled with actionable requirements and cannot send a request until details are ready',async t=>{
 const harness=hookHarness();t.after(()=>harness.cleanup());let calls=0;
 const lead={_id:'lead',name:'Buyer',status:'following_up',dealership:'BYD South Morang',sale_readiness:incomplete};
 const {Customer360Modal}=load('components/modals/Customer360Modal.tsx',harness,{leadApi:{updateLead:async()=>{calls++;return {success:true,data:{...lead,status:'sold'}};}}});
 const render=()=>harness.render(()=>Customer360Modal({lead,isOpen:true,onClose(){}})),sold=tree=>nodes(tree).find(node=>node.type==='button'&&text(node)==='SOLD');
 let tree=render();assert.equal(sold(tree).props.disabled,true);assert.match(text(tree),/assigned salesperson, valid email address/);
 await sold(tree).props.onClick();assert.equal(calls,0);
 lead.sale_readiness=ready;tree=render();assert.equal(Boolean(sold(tree).props.disabled),false);
 await sold(tree).props.onClick();assert.equal(calls,1);
});
test('bulk Sold blocks mixed incomplete selections while Lost remains available',async t=>{
 const harness=hookHarness();t.after(()=>harness.cleanup());let calls=0;
 const leads=[{_id:'good',name:'Complete',sale_readiness:ready},{_id:'bad',name:'Missing',sale_readiness:incomplete}];
 const {BulkLeadAssignment}=load('components/customer/BulkLeadAssignment.tsx',harness,{leadApi:{getAssignees:async()=>({data:[]})},bulkStatus:async()=>{calls++;return {data:{updated:['good'],errors:[]}};}});
 const render=()=>harness.render(()=>BulkLeadAssignment({leads}));let tree=render();nodes(tree).find(node=>node.type==='button'&&text(node).startsWith('Select page')).props.onClick();tree=render();
 const sold=nodes(tree).find(node=>node.type==='button'&&/Mark 2 Sold/.test(text(node))),lost=nodes(tree).find(node=>node.type==='button'&&/Mark 2 Lost/.test(text(node)));
 assert.equal(sold.props.disabled,true);assert.equal(Boolean(lost.props.disabled),false);assert.match(text(tree),/Missing: assigned salesperson, valid email address/);
 sold.props.onClick();tree=render();const confirm=nodes(tree).find(node=>node.type==='button'&&text(node)==='Confirm bulk sold');assert.equal(confirm.props.disabled,true);await confirm.props.onClick();assert.equal(calls,0);
 nodes(tree).filter(node=>node.type==='input'&&node.props.type==='checkbox')[1].props.onChange({target:{checked:false}});tree=render();assert.equal(Boolean(nodes(tree).find(node=>node.type==='button'&&/Mark 1 Sold/.test(text(node))).props.disabled),false);
});
test('deal completion uses current customer readiness and keeps cancellation available',async t=>{
 const harness=hookHarness();t.after(()=>harness.cleanup());const calls=[];
 const api={fetchApi:async(path,options)=>{if(options?.method)calls.push(path);return {data:{sale_readiness:ready,appraisals:[],deals:[{_id:'deal',status:'registered'}]}};}};
 const {DealWorkflowActions}=load('components/customer/DealWorkflowActions.tsx',harness,api);let readiness=incomplete;
 const render=()=>harness.render(()=>DealWorkflowActions({leadId:'lead',saleReadiness:readiness}));let tree=render();nodes(tree).find(node=>node.type==='button').props.onClick();render();await new Promise(resolve=>setImmediate(resolve));tree=render();
 let complete=nodes(tree).find(node=>node.type==='button'&&text(node)==='Complete deal');assert.equal(complete.props.disabled,true);await complete.props.onClick();assert.deepEqual(calls,[]);
 assert.equal(Boolean(nodes(tree).find(node=>node.type==='button'&&text(node)==='Cancel deal').props.disabled),false);
 readiness=ready;tree=render();complete=nodes(tree).find(node=>node.type==='button'&&text(node)==='Complete deal');assert.equal(Boolean(complete.props.disabled),false);
 complete.props.onClick();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls,['/deals/deal/status']);
});
