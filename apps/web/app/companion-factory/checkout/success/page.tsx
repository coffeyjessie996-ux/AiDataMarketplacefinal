'use client';

import { useEffect, useState } from 'react';

const API=process.env.NEXT_PUBLIC_API_URL||'/api';

type Purchase={
  purchaseId:string;productId:string;productName:string;status:string;
  paymentStatus:string;amountCents:number;currency:string;mode:'live'|'test';
};

export default function CompanionCheckoutSuccess(){
  const [purchase,setPurchase]=useState<Purchase|null>(null);
  const [message,setMessage]=useState('Verifying your payment securely with Stripe…');
  const [error,setError]=useState('');
  useEffect(()=>{
    let cancelled=false;
    const verify=async()=>{
      const sessionId=new URLSearchParams(window.location.search).get('session_id');
      const token=window.localStorage.getItem('auth_token');
      if(!sessionId){setError('The Checkout session reference is missing.');setMessage('');return;}
      if(!token){setError('Sign in with the account used at checkout to verify your purchase.');setMessage('');return;}
      for(let attempt=0;attempt<15&&!cancelled;attempt+=1){
        try{
          const response=await fetch(API+'/companion-store/purchases/session/'+encodeURIComponent(sessionId),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
          const data=await response.json().catch(()=>({}));
          if(!response.ok)throw new Error(data.error||'Unable to verify this payment.');
          if(cancelled)return;
          setPurchase(data as Purchase);
          if(data.status==='paid'){setMessage('Payment confirmed. Your Companion Creator entitlement is active. You can now save 3D companion profiles to your account.');return;}
          if(data.status==='failed'){setMessage('The payment was not completed. No entitlement was granted.');return;}
          setMessage('Stripe is confirming the payment. This page will check again automatically.');
        }catch(e){if(attempt===14){setError(e instanceof Error?e.message:'Unable to verify this purchase.');setMessage('');return;}}
        await new Promise(resolve=>window.setTimeout(resolve,2000));
      }
      if(!cancelled)setMessage('Confirmation is taking longer than expected. Refresh in a moment; access is granted only after webhook verification.');
    };
    void verify();
    return()=>{cancelled=true};
  },[]);
  return <main style={{minHeight:'100vh',padding:'32px 18px',background:'#07111f',color:'#edf5ff'}}>
    <section style={{maxWidth:680,margin:'8vh auto',padding:28,background:'#0b1c2d',border:'1px solid #28445c',borderRadius:18}}>
      <p style={{color:'#69e4e2',fontSize:11,letterSpacing:2,fontWeight:900}}>COMPANION FACTORY · SECURE CHECKOUT</p>
      <h1 style={{fontSize:30,margin:'12px 0'}}>Purchase verification</h1>
      <p role="status" style={{color:'#b7cadb',lineHeight:1.7}}>{message}</p>
      {purchase&&<p style={{color:'#90aabe',fontSize:13}}>{purchase.productName} · {'$'+(purchase.amountCents/100).toFixed(2)+' '+purchase.currency.toUpperCase()} · {purchase.status}</p>}
      {error&&<p role="alert" style={{color:'#ffb8c0'}}>{error}</p>}
      <p style={{marginTop:24}}><a href="/companion-factory" style={{color:'#8de7e4'}}>Return to Companion Factory</a></p>
    </section>
  </main>;
}
