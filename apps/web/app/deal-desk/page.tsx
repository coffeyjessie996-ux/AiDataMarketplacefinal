'use client';

import { useCallback, useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
const GATES = [
  ['OPPORTUNITY_VERIFICATION','Opportunity verification'],
  ['BUYER_DELIVERY_QUALIFICATION','Buyer & delivery qualification'],
  ['COMMERCIAL_APPROVAL','Commercial approval'],
  ['CONTRACT_PAYMENT_READINESS','Contract & payment readiness'],
  ['DELIVERY_PLAN','Delivery plan'],
  ['DELIVERY_ACCEPTANCE','Delivery acceptance'],
  ['INVOICE_COLLECTION','Invoice & collection'],
  ['CLOSEOUT_PROFITABILITY','Closeout & profitability'],
] as const;
type GateKey = typeof GATES[number][0];
type Gate = {status:string;ownerName:string;note:string;evidenceReference:string|null;checkedAt:string};
type FinancialEvent = {id:string;eventType:string;amountCents:number;currency:string;status:string;invoiceNumber:string|null;externalReference:string|null;evidenceReference:string|null;note:string;occurredAt:string;dueAt:string|null};
type Deal = {id:string;dealCode:string;title:string;buyerName:string;buyerCompany:string|null;buyerContactEmail:string|null;source:string;stage:string;overallStatus:string;deliveryAuthorizedAt:string|null;ownerName:string;createdAt:string;latestGates:Record<string,Gate>;financialEvents:FinancialEvent[]};
type Draft = {status:string;ownerName:string;note:string;evidenceReference:string};
const money=(cents:number,currency='USD')=>new Intl.NumberFormat(undefined,{style:'currency',currency}).format(cents/100);
const panel:React.CSSProperties={background:'#111d30',border:'1px solid #2c405a',borderRadius:12,padding:16};
const muted:React.CSSProperties={color:'#9aabc2',fontSize:12};
const input:React.CSSProperties={width:'100%',padding:10,borderRadius:8,background:'#0a1424',color:'#e5edf8',border:'1px solid #30445e'};
const button:React.CSSProperties={padding:'9px 13px',borderRadius:8,background:'#173b55',color:'#e5edf8',border:'1px solid #3c6582',fontWeight:700};
const headers=()=>{const token=localStorage.getItem('auth_token');if(!token)throw new Error('Sign in with an administrator account.');return {Authorization:'Bearer '+token,'Content-Type':'application/json'};};

export default function CommercialDealDesk(){
 const [deals,setDeals]=useState<Deal[]>([]);const [summary,setSummary]=useState<any>(null);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const [newDeal,setNewDeal]=useState({title:'',buyerName:'',buyerCompany:'',buyerContactEmail:'',source:'MANUAL',ownerName:'',notes:''});
 const [gateDrafts,setGateDrafts]=useState<Record<string,Draft>>({});
 const [eventDrafts,setEventDrafts]=useState<Record<string,{eventType:string;amount:string;currency:string;invoiceNumber:string;externalReference:string;evidenceReference:string;dueAt:string;note:string}>>({});
 const load=useCallback(async()=>{setLoading(true);setError('');try{const r=await fetch(API+'/deal-control/deals',{headers:headers(),cache:'no-store'});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Unable to load deals.');setDeals(d.deals||[]);setSummary(d.summary||null);}catch(e){setError(e instanceof Error?e.message:'Unable to load deals.');}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();},[load]);
 async function createDeal(e:React.FormEvent){e.preventDefault();setBusy('new');setError('');setNotice('');try{const r=await fetch(API+'/deal-control/deals',{method:'POST',headers:headers(),body:JSON.stringify(newDeal)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Could not create deal.');setNewDeal({title:'',buyerName:'',buyerCompany:'',buyerContactEmail:'',source:'MANUAL',ownerName:'',notes:''});setNotice(d.note);await load();}catch(e){setError(e instanceof Error?e.message:'Could not create deal.');}finally{setBusy('');}}
 function gateDraft(deal:Deal,key:GateKey):Draft{return gateDrafts[deal.id+'|'+key]||{status:deal.latestGates[key]?.status||'CONDITIONAL',ownerName:deal.latestGates[key]?.ownerName||deal.ownerName,note:'',evidenceReference:''};}
 async function saveGate(deal:Deal,key:GateKey){const d=gateDraft(deal,key);setBusy(deal.id+key);setError('');setNotice('');try{const r=await fetch(API+'/deal-control/deals/'+deal.id+'/gates/'+key,{method:'POST',headers:headers(),body:JSON.stringify(d)});const x=await r.json().catch(()=>({}));if(!r.ok)throw new Error(x.error||'Could not save gate.');setNotice(x.note);await load();}catch(e){setError(e instanceof Error?e.message:'Could not save gate.');}finally{setBusy('');}}
 async function authorize(deal:Deal){setBusy(deal.id+'authorize');setError('');setNotice('');try{const r=await fetch(API+'/deal-control/deals/'+deal.id+'/authorize-delivery',{method:'POST',headers:headers(),body:'{}'});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error((d.error||'Delivery blocked.')+(d.blockedGates?' Missing: '+d.blockedGates.join(', '):''));setNotice(d.note);await load();}catch(e){setError(e instanceof Error?e.message:'Delivery authorization failed.');}finally{setBusy('');}}
 function eventDraft(deal:Deal){return eventDrafts[deal.id]||{eventType:'INVOICE_ISSUED',amount:'',currency:'USD',invoiceNumber:'',externalReference:'',evidenceReference:'',dueAt:'',note:''};}
 async function recordEvent(deal:Deal){const d=eventDraft(deal);const cents=Math.round(Number(d.amount)*100);if(!Number.isSafeInteger(cents)||cents<=0){setError('Enter a positive amount.');return;}setBusy(deal.id+'event');setError('');setNotice('');try{const r=await fetch(API+'/deal-control/deals/'+deal.id+'/financial-events',{method:'POST',headers:headers(),body:JSON.stringify({...d,amountCents:cents})});const x=await r.json().catch(()=>({}));if(!r.ok)throw new Error(x.error||'Could not record financial event.');setNotice(x.note);setEventDrafts(v=>({...v,[deal.id]:{...d,amount:'',invoiceNumber:'',externalReference:'',evidenceReference:'',dueAt:'',note:''}}));await load();}catch(e){setError(e instanceof Error?e.message:'Could not record financial event.');}finally{setBusy('');}}
 async function verifyPayment(deal:Deal,event:FinancialEvent){const reference=window.prompt('Confirm the independently verified payment reference:',event.externalReference||'');if(!reference)return;const evidence=window.prompt('Enter the evidence reference (bank/processor settlement record):',event.evidenceReference||'');if(!evidence)return;setBusy(event.id);setError('');setNotice('');try{const r=await fetch(API+'/deal-control/deals/'+deal.id+'/financial-events/'+event.id+'/verify',{method:'PATCH',headers:headers(),body:JSON.stringify({externalReference:reference,evidenceReference:evidence})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Could not verify payment.');setNotice(d.note);await load();}catch(e){setError(e instanceof Error?e.message:'Could not verify payment.');}finally{setBusy('');}}
 return <main style={{minHeight:'100vh',background:'#0b1220',color:'#e5edf8',padding:22}}><div style={{maxWidth:1200,margin:'0 auto'}}>
 <nav style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',marginBottom:20}}><a href="/deal-control" style={{color:'#93c5fd'}}>← Introduction review</a><a href="/dashboard" style={{color:'#93c5fd'}}>Dashboard</a><button style={button} onClick={()=>void load()} disabled={loading}>Refresh</button></nav>
 <p style={{color:'#4dd6cf',fontSize:12,fontWeight:800,letterSpacing:2}}>PROJECT EVERYTHING · ADMIN ONLY</p><h1 style={{fontSize:32,fontWeight:850,margin:'5px 0'}}>Commercial Deal Desk</h1><p style={{color:'#9aabc2',maxWidth:850,lineHeight:1.6}}>The central record for opportunity evidence, owner-assigned stage gates, delivery authorization, invoices, payment verification, and actual cleared revenue. A gate pass requires a note and evidence reference.</p>
 {error&&<div role="alert" style={{...panel,background:'#421f2a',color:'#ffd5dc',margin:'12px 0'}}>{error}</div>}{notice&&<div role="status" style={{...panel,background:'#123a31',color:'#c5f7df',margin:'12px 0'}}>{notice}</div>}
 {summary&&<section style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:10,margin:'20px 0'}}>{[['Deals',summary.totalDeals],['Delivery authorized',summary.deliveryAuthorized],['Invoices issued',summary.invoicesIssued],['Cleared revenue',money(summary.clearedRevenueCents)],['Pending payments',money(summary.pendingPaymentCents)]].map(([label,value])=><div key={String(label)} style={panel}><div style={muted}>{label}</div><strong style={{fontSize:21}}>{value}</strong></div>)}</section>}
 <section style={{...panel,marginBottom:18}}><h2 style={{fontSize:20,marginTop:0}}>Create deal record</h2><form onSubmit={createDeal} style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:10}}>
 <label style={muted}>Opportunity title<input required minLength={4} style={input} value={newDeal.title} onChange={e=>setNewDeal({...newDeal,title:e.target.value})}/></label>
 <label style={muted}>Buyer name<input required style={input} value={newDeal.buyerName} onChange={e=>setNewDeal({...newDeal,buyerName:e.target.value})}/></label>
 <label style={muted}>Buyer company<input style={input} value={newDeal.buyerCompany} onChange={e=>setNewDeal({...newDeal,buyerCompany:e.target.value})}/></label>
 <label style={muted}>Buyer email<input type="email" style={input} value={newDeal.buyerContactEmail} onChange={e=>setNewDeal({...newDeal,buyerContactEmail:e.target.value})}/></label>
 <label style={muted}>Source<input style={input} value={newDeal.source} onChange={e=>setNewDeal({...newDeal,source:e.target.value})}/></label>
 <label style={muted}>Owner<input style={input} placeholder="Assigned owner" value={newDeal.ownerName} onChange={e=>setNewDeal({...newDeal,ownerName:e.target.value})}/></label>
 <label style={{...muted,gridColumn:'1/-1'}}>Notes<textarea style={input} rows={2} value={newDeal.notes} onChange={e=>setNewDeal({...newDeal,notes:e.target.value})}/></label>
 <button style={button} disabled={busy==='new'}>{busy==='new'?'Creating…':'Create deal'}</button></form></section>
 {loading?<p style={muted}>Loading deal records…</p>:deals.length===0?<div style={panel}>No commercial deal records yet. Create the first record above. Existing prospect and introduction records are not automatically converted into contracted deals.</div>:<div style={{display:'grid',gap:16}}>{deals.map(deal=><article key={deal.id} style={panel}>
 <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}><div><span style={{color:'#72d8c5',fontSize:12,fontWeight:800}}>{deal.dealCode}</span><h2 style={{fontSize:20,margin:'5px 0'}}>{deal.title}</h2><p style={muted}>{deal.buyerName}{deal.buyerCompany?' · '+deal.buyerCompany:''} · Owner: {deal.ownerName}</p></div><div style={{textAlign:'right'}}><strong>{deal.overallStatus.replaceAll('_',' ')}</strong><p style={muted}>{deal.deliveryAuthorizedAt?'Delivery authorized':'Delivery not authorized'}</p></div></div>
 <h3 style={{fontSize:16,marginTop:20}}>Stage gates</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(235px,1fr))',gap:10}}>{GATES.map(([key,label])=>{const current=deal.latestGates[key];const d=gateDraft(deal,key);return <div key={key} style={{background:'#0a1424',border:'1px solid #30445e',borderRadius:9,padding:11}}>
 <div style={{display:'flex',justifyContent:'space-between',gap:6}}><strong style={{fontSize:13}}>{label}</strong><span style={{fontSize:11,color:current?.status==='PASS'?'#82e0ad':current?.status==='FAIL'?'#ff9eae':'#f4cf82'}}>{current?.status||'NOT CHECKED'}</span></div>
 {current&&<p style={muted}>Last checked by {current.ownerName} · {new Date(current.checkedAt).toLocaleString()}</p>}
 <select style={input} value={d.status} onChange={e=>setGateDrafts(v=>({...v,[deal.id+'|'+key]:{...d,status:e.target.value}}))}><option value="PASS">Pass</option><option value="FAIL">Fail</option><option value="CONDITIONAL">Conditional</option></select>
 <input style={{...input,marginTop:6}} placeholder="Owner name" value={d.ownerName} onChange={e=>setGateDrafts(v=>({...v,[deal.id+'|'+key]:{...d,ownerName:e.target.value}}))}/>
 <textarea style={{...input,marginTop:6}} rows={2} placeholder="Reason / check result" value={d.note} onChange={e=>setGateDrafts(v=>({...v,[deal.id+'|'+key]:{...d,note:e.target.value}}))}/>
 <input style={{...input,marginTop:6}} placeholder="Evidence URL or record ID" value={d.evidenceReference} onChange={e=>setGateDrafts(v=>({...v,[deal.id+'|'+key]:{...d,evidenceReference:e.target.value}}))}/>
 <button style={{...button,marginTop:7,width:'100%'}} disabled={Boolean(busy)} onClick={()=>void saveGate(deal,key)}>{busy===deal.id+key?'Saving…':'Record gate result'}</button>
 </div>})}</div>
 <div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:12}}><button style={{...button,background:'#14543f'}} disabled={Boolean(busy)||Boolean(deal.deliveryAuthorizedAt)} onClick={()=>void authorize(deal)}>Authorize delivery (5 required gates)</button><span style={muted}>Server blocks authorization unless all five pre-delivery gates are currently PASS.</span></div>
 <h3 style={{fontSize:16,marginTop:22}}>Invoice & payment ledger</h3><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:8,background:'#0a1424',padding:12,borderRadius:9}}>
 {(()=>{const d=eventDraft(deal);return <><label style={muted}>Event<select style={input} value={d.eventType} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,eventType:e.target.value}}))}><option value="INVOICE_ISSUED">Invoice issued</option><option value="PAYMENT_RECEIVED">Payment received (pending)</option><option value="COST_INCURRED">Cost incurred</option><option value="REFUND">Refund</option></select></label>
 <label style={muted}>Amount<input style={input} type="number" min="0.01" step="0.01" value={d.amount} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,amount:e.target.value}}))}/></label>
 <label style={muted}>Currency<input style={input} maxLength={3} value={d.currency} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,currency:e.target.value.toUpperCase()}}))}/></label>
 <label style={muted}>Invoice number<input style={input} value={d.invoiceNumber} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,invoiceNumber:e.target.value}}))}/></label>
 <label style={muted}>Due date<input style={input} type="date" value={d.dueAt} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,dueAt:e.target.value}}))}/></label>
 <label style={muted}>Payment reference<input style={input} value={d.externalReference} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,externalReference:e.target.value}}))}/></label>
 <label style={muted}>Evidence reference<input style={input} value={d.evidenceReference} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,evidenceReference:e.target.value}}))}/></label>
 <label style={muted}>Notes<input style={input} value={d.note} onChange={e=>setEventDrafts(v=>({...v,[deal.id]:{...d,note:e.target.value}}))}/></label>
 <button style={button} onClick={()=>void recordEvent(deal)} disabled={Boolean(busy)}>Record financial event</button></>})()}</div>
 {deal.financialEvents.length>0&&<div style={{display:'grid',gap:7,marginTop:10}}>{deal.financialEvents.map(ev=><div key={ev.id} style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap',padding:9,borderBottom:'1px solid #30445e'}}><div><strong>{ev.eventType.replaceAll('_',' ')} · {money(ev.amountCents,ev.currency)}</strong><p style={muted}>{ev.invoiceNumber?'Invoice '+ev.invoiceNumber+' · ':''}{ev.status.replaceAll('_',' ')}{ev.dueAt?' · Due '+new Date(ev.dueAt).toLocaleDateString():''}</p></div>{ev.eventType==='PAYMENT_RECEIVED'&&ev.status==='PENDING_VERIFICATION'&&<button style={button} disabled={Boolean(busy)} onClick={()=>void verifyPayment(deal,ev)}>Verify cleared payment</button>}</div>)}</div>}
 </article>)}</div>}
 <p style={{...muted,marginTop:22}}>Cleared revenue includes only PAYMENT_RECEIVED events explicitly marked VERIFIED with a unique external reference and evidence. Pending receipts, forecasts, invoices, and unverified payments are excluded.</p>
 </div></main>;
}
