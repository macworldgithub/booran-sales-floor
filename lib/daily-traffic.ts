import {fetchApi} from './api';
import type {Lead} from './types';
import type {ProspectPreview} from './prospect-preview';
export type TrafficState='green'|'amber'|'red'|'grey';
export type TrafficMetric='customersUpdated'|'videosAdded'|'videosSent'|'nextActionsSet'|'tasksCompleted'|'sales'|'lost'|'diaryItems';
export type TrafficProgress={newCustomers:number;fullyCovered:number;coveragePercent:number|null;coverageSignal:TrafficState;targets:Record<Exclude<TrafficMetric,'sales'|'lost'>,number>;coverage:Record<Exclude<TrafficMetric,'sales'|'lost'>,number>;signals:Record<TrafficMetric,TrafficState>;counts:Record<TrafficMetric,number>;allGreen:boolean};
export type TrafficMember=TrafficProgress&{id:string;name:string;diary?:{total:number;outstanding:number;carriedForward:number};events:{kind:string;at:string;leadId:string|null;customer:string;detail:string}[]};
export type TrafficData={date:string;today:string;timezone:string;computedAt:string;members:TrafficMember[];summary:TrafficProgress;dailyUnassigned:number;definitions:Record<string,string>;
 priorities:{unassigned:number;overdue:number;asOf:string;approvals:{total:number;loss:number;dates:number;consent:number;merges:number}}};
export type TrafficAction={id:string;leadId?:string;kind:'customer'|'task'|'sale'|'loss';name?:string;customer?:string;title?:string;missing:string[];ownerId?:string;due_at?:string;createdAt?:string;at?:string};
export type DiaryItem={id:string;leadId:string;memberId:string;kind:'task'|'appointment'|'followup'|'new_lead';customer:string;title:string;notes?:string;dueAt:string;originalDueAt:string;diaryDate:string;status:string;complete:boolean;carriedForward:boolean;overdue:boolean};
export type TrafficQueueRow={lead:Lead;ageMinutes:number|null;dueAt:string|null};
export type TrafficCustomer={id:string;name:string;dealership:string;ownerId:string|null;ownerName:string;createdToday:boolean;allocatedToday:boolean;rolloverAt?:string;coverage:{customersUpdated:boolean;videosAdded:boolean;videosSent:boolean;nextActionsSet:boolean};fullyCovered:boolean;followUpDue:string|null;notesPreview?:ProspectPreview};
export const trafficColumns:[TrafficMetric,string][]=[['diaryItems','Diary Items'],['nextActionsSet','Next Action Set'],['lost','Lost'],['sales','Sold']];
export const missingActionLabels:Record<string,string>={customersUpdated:'Update customer',videosAdded:'Add a video',videosSent:'Send a video',nextActionsSet:'Schedule follow-up',tasksCompleted:'Complete task'};
const query=(params:Record<string,string|number>)=>new URLSearchParams(Object.entries(params).map(([key,value])=>[key,String(value)])).toString();
export const trafficApi={
 summary:(params:Record<string,string|number>,options?:RequestInit)=>fetchApi<TrafficData>('/daily-traffic?'+query(params),options),
 actions:(params:Record<string,string|number>,options?:RequestInit)=>fetchApi<TrafficAction[]>('/daily-traffic/actions?'+query(params),options),
 queue:(params:Record<string,string|number>,options?:RequestInit)=>fetchApi<TrafficQueueRow[]>('/daily-traffic/queue?'+query(params),options),
 diary:(params:Record<string,string|number>,options?:RequestInit)=>fetchApi<DiaryItem[]>('/daily-traffic/diary?'+query(params),options),
 customers:(params:Record<string,string|number>,options?:RequestInit)=>fetchApi<TrafficCustomer[]>('/daily-traffic/customers?'+query(params),options),
};
export function exportDailyTraffic(data:TrafficData,scope:string){
 const rows:unknown[][]=[['Daily PULSE / Traffic report',scope],['Workday',data.date],['Timezone',data.timezone],['Generated',data.computedAt],['Daily new customers',data.summary.newCustomers],['Fully covered',data.summary.fullyCovered],['Team coverage',data.summary.coveragePercent===null?'Not applicable':data.summary.coveragePercent+'%'],
 ['Salesperson','Daily new','Fully covered','Coverage %',...trafficColumns.flatMap(([,title])=>[title+' activity',title+' coverage',title+' target',title+' light'])]];
 data.members.forEach(person=>rows.push([person.name,person.newCustomers,person.fullyCovered,person.coveragePercent??'Not applicable',...trafficColumns.flatMap(([key])=>[person.counts[key]||0,key==='sales'||key==='lost'?'No target':person.coverage[key],key==='sales'||key==='lost'?'No target':person.targets[key],person.signals[key]||'grey'])]));
 rows.push(['Current unassigned',data.priorities.unassigned],['Current pending approvals',data.priorities.approvals.total],['Current overdue SLA',data.priorities.overdue]);
 for(const [name,text]of Object.entries(data.definitions))rows.push([name,text]);
 const cell=(value:unknown)=>{let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
 const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download='daily-pulse-traffic-'+data.date+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export type PulsePeriod='day'|'week'|'month';
export function pulseReportDates(date:string,period:PulsePeriod){
 const start=new Date(date+'T00:00:00Z'),end=new Date(start);
 if(period==='week'){start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);end.setTime(+start);end.setUTCDate(end.getUTCDate()+6);}
 if(period==='month'){start.setUTCDate(1);end.setUTCMonth(end.getUTCMonth()+1,0);}
 return {startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10)};
}
export async function downloadDailyPulsePdf(data:TrafficData,scope:string,user?:{name?:string;role?:string}|null,period:PulsePeriod='day'){
 const params=new URLSearchParams({date:data.date,rooftop:scope,period});
 if(user?.name)params.set('userName',user.name);
 if(user?.role)params.set('userRole',user.role);
 const endpoint='/api/daily-traffic/pdf?'+params.toString();
 try{
  const res=await fetch(endpoint,{method:'GET',headers:{Accept:'application/pdf, text/html, */*'}});
  if(!res.ok){
   const detail=res.headers.get('content-type')?.includes('application/json')?await res.json().catch(()=>null):null;
   throw new Error(typeof detail?.error==='string'?detail.error:'Pulse report could not be generated. Please retry.');
  }
  const contentType=res.headers.get('content-type')||'';
  if(contentType.includes('application/pdf')){
   const blob=await res.blob();
   const blobUrl=URL.createObjectURL(blob);
   const link=document.createElement('a');
   link.href=blobUrl;
   const range=pulseReportDates(data.date,period);
   link.download=period==='day'?'daily-pulse-wrap-'+data.date+'.pdf':(period==='week'?'weekly':'monthly')+'-pulse-'+range.startDate+'-to-'+range.endDate+'.pdf';
   link.click();
   setTimeout(()=>URL.revokeObjectURL(blobUrl),2000);
   return;
  }
  const html=await res.text();
  const printWindow=window.open('','_blank');
  if(printWindow){
   printWindow.document.write(html);
   printWindow.document.close();
   printWindow.focus();
   setTimeout(()=>{try{printWindow.print();}catch(_){}},500);
  }else throw new Error('Allow pop-ups to open the printable Pulse report, then retry.');
 }catch(error){
  throw error instanceof Error?error:new Error('Pulse report could not be generated. Please retry.');
 }
}
