'use client';

import { useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';

type Verification = {
  chain: string;
  transactionHash: string;
  state: string;
  confirmationCount: number | null;
  blockHeight: number | null;
  blockHash: string | null;
  transactionTime: string | null;
  transactionFacts: Record<string, unknown>;
  provider: string;
  providerCount: number;
  verificationLevel: string;
  corroboration: { status: string; providers: Array<{ name: string; status: string }>; mismatchFields: string[] };
  riskFlags: string[];
  paymentReleaseEligible: boolean;
  observedAt: string;
  evidenceDigest: string;
  disclaimer: string;
  evidenceRecordId: string;
  evidenceRecordedAt: string;
};

type HistoryRecord = { id: string; chain: string; transactionHash: string; state: string; confirmationCount: number | null; provider: string; evidenceDigest: string; createdAt: string };
type NodeStatus = { id: string; chain: string; role: string; label: string; endpointHost: string; independenceGroup: string; status: string; latencyMs: number | null; detail: string; ownership: string };
type MonitorObservation = { chain: string; provider: string; endpointHost: string; status: string; persistenceStatus?: 'saved' | 'unavailable' | 'not_attempted'; blockHeight?: string; blockHash?: string; eventType?: string };
type MonitorEvent = { id: string; chain: string; provider: string; endpointHost: string; blockHeight: string; blockHash: string; parentHash: string | null; eventType: string; previousBlockHeight: string | null; previousBlockHash: string | null; observedAt: string };
type Watch = { id: string; chain: string; transactionHash: string; active: boolean; lastState: string | null; lastCheckedAt: string | null; nextCheckAt: string };
type Agreement = { id: string; customerFeeCents: number; platformShareBps: number; currency: string; pricingPlanVersion: string; signedScopeReference: string; termsText: string; acceptedByUserId: string | null; acceptedAt: string | null; active: boolean };
type FeeLedger = { id: string; chain: string; transactionHash: string; customerFeeCents: number; platformShareCents: number; providerShareCents: number; currency: string; status: string; paidAt: string | null };
type NetworkMonitor = { observedAt: string; chains: Array<{ chain: string; providerCount: number; status: string }>; observations: MonitorObservation[]; historyStatus: 'available' | 'unavailable'; evidencePersistence: 'available' | 'degraded'; recentEvents: MonitorEvent[]; limitations: string; paymentReleaseEligible: false };

export default function BlockchainVerifierPage() {
  const [chain, setChain] = useState('ethereum');
  const [transactionHash, setTransactionHash] = useState('');
  const [result, setResult] = useState<Verification | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [nodes, setNodes] = useState<NodeStatus[]>([]);
  const [nodeSummary, setNodeSummary] = useState<{ configured: number; healthy: number; unhealthy: number; missingChains: string[] } | null>(null);
  const [networkMonitor, setNetworkMonitor] = useState<NetworkMonitor | null>(null);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [monitorError, setMonitorError] = useState('');
  const [dealId, setDealId] = useState('');
  const [paymentEventId, setPaymentEventId] = useState('');
  const [attachLoading, setAttachLoading] = useState(false);
  const [attachMessage, setAttachMessage] = useState('');
  const [watches, setWatches] = useState<Watch[]>([]);
  const [agreements, setAgreements] = useState<Agreement[]>([]);
  const [feeLedger, setFeeLedger] = useState<FeeLedger[]>([]);
  const [commercialError, setCommercialError] = useState('');
  const [commercialBusy, setCommercialBusy] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    if (!token) return;
    void fetch(API + '/blockchain/nodes', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (data && Array.isArray(data.nodes)) { setNodes(data.nodes); setNodeSummary(data.summary); } })
      .catch(() => undefined);
    void refreshNetworkMonitor(token);
    void refreshCommercial(token);
    void fetch(API + '/blockchain/history', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (data && Array.isArray(data.records)) setHistory(data.records); })
      .catch(() => undefined);
  }, []);

  async function refreshNetworkMonitor(existingToken?: string) {
    setMonitorLoading(true);
    setMonitorError('');
    try {
      const token = existingToken || localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/network/monitor', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Network monitor is temporarily unavailable.');
      setNetworkMonitor(data);
    } catch (err) {
      setMonitorError(err instanceof Error ? err.message : 'Network monitor failed.');
    } finally {
      setMonitorLoading(false);
    }
  }

  async function verify() {
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ chain, transactionHash: transactionHash.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Verification failed.');
      setResult(data);
      const historyResponse = await fetch(API + '/blockchain/history', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
      if (historyResponse.ok) {
        const historyData = await historyResponse.json();
        setHistory(Array.isArray(historyData.records) ? historyData.records : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  }

  async function attachEvidenceToPayment() {
    setAttachLoading(true);
    setAttachMessage('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      if (!result?.evidenceRecordId) throw new Error('Run a successful verification first.');
      if (!dealId.trim() || !paymentEventId.trim()) throw new Error('Enter the Deal ID and pending payment event ID.');
      const response = await fetch(API + '/deal-control/deals/' + encodeURIComponent(dealId.trim()) + '/financial-events/' + encodeURIComponent(paymentEventId.trim()) + '/blockchain-evidence', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ blockchainEvidenceRecordId: result.evidenceRecordId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not attach blockchain evidence.');
      setAttachMessage(data.note || 'Evidence attached for review. Payment remains pending.');
    } catch (err) {
      setAttachMessage(err instanceof Error ? err.message : 'Could not attach blockchain evidence.');
    } finally {
      setAttachLoading(false);
    }
  }


  async function refreshCommercial(existingToken?: string) {
    const token = existingToken || localStorage.getItem('auth_token');
    if (!token) return;
    setCommercialError('');
    try {
      const [watchResponse, agreementResponse, ledgerResponse] = await Promise.all([
        fetch(API + '/blockchain/watches', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }),
        fetch(API + '/blockchain/agreements', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }),
        fetch(API + '/blockchain/fees/ledger', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }),
      ]);
      const [watchData, agreementData, ledgerData] = await Promise.all([
        watchResponse.json().catch(() => ({})), agreementResponse.json().catch(() => ({})), ledgerResponse.json().catch(() => ({})),
      ]);
      if (!watchResponse.ok || !agreementResponse.ok || !ledgerResponse.ok) {
        throw new Error(watchData.error || agreementData.error || ledgerData.error || 'Could not load monitoring and fee records.');
      }
      setWatches(Array.isArray(watchData.watches) ? watchData.watches : []);
      setAgreements(Array.isArray(agreementData.agreements) ? agreementData.agreements : []);
      setFeeLedger(Array.isArray(ledgerData.entries) ? ledgerData.entries : []);
    } catch (err) {
      setCommercialError(err instanceof Error ? err.message : 'Could not load monitoring and fee records.');
    }
  }

  async function registerWatch() {
    setCommercialBusy('watch');
    setCommercialError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/watches', {
        method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ chain, transactionHash: transactionHash.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not register transaction.');
      await refreshCommercial(token);
    } catch (err) {
      setCommercialError(err instanceof Error ? err.message : 'Could not register transaction.');
    } finally { setCommercialBusy(''); }
  }

  async function stopWatch(id: string) {
    setCommercialBusy(id);
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/watches/' + encodeURIComponent(id), {
        method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not stop monitoring.');
      await refreshCommercial(token);
    } catch (err) { setCommercialError(err instanceof Error ? err.message : 'Could not stop monitoring.'); }
    finally { setCommercialBusy(''); }
  }

  async function acceptAgreement(id: string) {
    setCommercialBusy(id);
    setCommercialError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/agreements/' + encodeURIComponent(id) + '/accept', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not accept agreement.');
      await refreshCommercial(token);
    } catch (err) { setCommercialError(err instanceof Error ? err.message : 'Could not accept agreement.'); }
    finally { setCommercialBusy(''); }
  }

  async function createFeeDraft() {
    if (!result?.evidenceRecordId) return;
    const agreement = agreements.find(item => item.active && item.acceptedAt && item.acceptedByUserId);
    if (!agreement) { setCommercialError('An active customer-accepted agreement is required before creating a fee draft.'); return; }
    setCommercialBusy('draft');
    setCommercialError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/fees/draft', {
        method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ chain, transactionHash: result.transactionHash, agreementId: agreement.id, idempotencyKey: 'ui-' + agreement.id + '-' + result.evidenceRecordId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not create fee draft.');
      await refreshCommercial(token);
    } catch (err) { setCommercialError(err instanceof Error ? err.message : 'Could not create fee draft.'); }
    finally { setCommercialBusy(''); }
  }

  async function payFeeDraft(id: string) {
    setCommercialBusy(id);
    setCommercialError('');
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) throw new Error('Please sign in first.');
      const response = await fetch(API + '/blockchain/fees/' + encodeURIComponent(id) + '/checkout', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Checkout is not available.');
      window.location.assign(data.checkoutUrl);
    } catch (err) { setCommercialError(err instanceof Error ? err.message : 'Could not start checkout.'); }
    finally { setCommercialBusy(''); }
  }

  const panel = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
  const label = 'mb-2 block text-sm font-semibold text-slate-700';
  const value = 'break-all text-sm font-medium text-slate-900';

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-700">Project EVERYTHING · Financial controls</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Blockchain transaction verifier</h1>
            <p className="mt-2 max-w-3xl text-slate-600">Inspect transaction inclusion, execution status, block details and confirmation state across three major networks.</p>
          </div>
          <div className="flex flex-wrap gap-2"><a href="/dashboard" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Back to dashboard</a><a href="/deal-desk" className="rounded-lg border border-blue-300 bg-white px-4 py-2 text-sm font-semibold text-blue-800">Commercial Deal Desk</a></div>
        </div>

        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          {[
            ['Network Observer', 'Fetches transaction and block data'],
            ['Provider Corroboration', 'Bitcoin uses two explorers; Ethereum and Solana support optional secondary RPCs'],
            ['Evidence Fingerprint', 'Creates a SHA-256 response fingerprint'],
          ].map(([name, detail]) => <div key={name} className={panel}><p className="font-bold">{name}</p><p className="mt-1 text-sm text-slate-500">{detail}</p><span className="mt-3 inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">{name === 'Provider Corroboration' ? 'Bitcoin: two sources · ETH/SOL: optional' : 'Available'}</span></div>)}
        </div>

        <section className={panel + ' mb-5'}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-xl font-bold">Node manager</h2><p className="mt-1 text-sm text-slate-500">Live reachability checks for server-configured node and RPC endpoints. Credentials are never shown.</p></div>
            {nodeSummary && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{nodeSummary.healthy}/{nodeSummary.configured} healthy</span>}
          </div>
          {nodes.length === 0 ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No self-managed node endpoints are configured yet. Existing public explorers/RPC fallbacks can still support read-only observations, but they are not Project EVERYTHING-owned nodes.</p> : <div className="mt-4 space-y-2">{nodes.map(node => <div key={node.id} className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{node.label}</p><p className="mt-1 text-xs text-slate-500">{node.chain.toUpperCase()} · {node.endpointHost} · {node.role.replaceAll('_', ' ')}</p></div><span className={'rounded-full px-2.5 py-1 text-xs font-bold ' + (node.status === 'healthy' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800')}>{node.status}</span></div>
            <p className="mt-2 text-xs text-slate-500">Group: {node.independenceGroup} · {node.latencyMs === null ? 'No latency' : String(node.latencyMs) + ' ms'} · {node.detail}</p>
          </div>)}</div>}
          {nodeSummary?.missingChains?.length ? <p className="mt-3 text-xs text-amber-800">No managed endpoint configured for: {nodeSummary.missingChains.join(', ')}.</p> : null}
          <p className="mt-3 text-xs text-slate-500">Reachability is not proof of node ownership or independent consensus. A true Ethereum self-hosted setup needs execution and consensus clients; Bitcoin Core and Solana validator RPC require separately operated infrastructure.</p>
        </section>
        <section className={panel + " mb-5"}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl font-bold">Network tip monitor</h2><p className="mt-1 text-sm text-slate-500">Compare current block and slot observations across available providers.</p></div>
            <button onClick={() => void refreshNetworkMonitor()} disabled={monitorLoading} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{monitorLoading ? "Checking…" : "Refresh network tips"}</button>
          </div>
          {monitorError && <p role="alert" className="mt-3 text-sm text-rose-700">{monitorError}</p>}
          {networkMonitor ? <>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">{networkMonitor.chains.map(item => <div key={item.chain} className="rounded-xl border border-slate-200 p-3"><p className="font-bold uppercase">{item.chain}</p><p className="mt-1 text-sm capitalize text-slate-600">{item.status.replaceAll("_", " ")}</p><p className="mt-1 text-xs text-slate-500">{item.providerCount} provider(s) responded</p></div>)}</div>
            <div className="mt-4 space-y-2">{networkMonitor.observations.map(item => <div key={item.chain + item.provider} className="rounded-lg bg-slate-50 p-3"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold">{item.provider} · {item.chain.toUpperCase()}</p><span className="text-xs font-semibold capitalize">{item.status === "observed" ? (item.eventType || "tip observed").replaceAll("_", " ").toLowerCase() : "unavailable"}</span></div>{item.blockHeight && <p className="mt-1 text-xs text-slate-600">Height / slot {item.blockHeight} · {item.blockHash?.slice(0, 20)}…</p>}</div>)}</div>
            <div className="mt-5 border-t border-slate-200 pt-4">
              <h3 className="font-bold">Recent observation and reorganization-signal history</h3>
              <p className="mt-1 text-xs text-slate-500">Latest 40 successful provider observations saved by the monitor. Possible tip replacements are signals for review, not confirmed reorg determinations.</p>
              {networkMonitor.recentEvents.length === 0 ? <p className="mt-3 text-sm text-slate-500">No saved network observations yet.</p> : <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">{networkMonitor.recentEvents.map(event => <div key={event.id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold">{event.chain.toUpperCase()} · {event.provider}</p><span className={"text-xs font-semibold " + (event.eventType === "TIP_OBSERVED" ? "text-slate-500" : "text-amber-700")}>{event.eventType.replaceAll("_", " ").toLowerCase()}</span></div><p className="mt-1 text-xs text-slate-600">Height / slot {event.blockHeight} · {event.blockHash.slice(0, 20)}…</p><p className="mt-1 text-xs text-slate-400">{new Date(event.observedAt).toLocaleString()} · {event.endpointHost}</p></div>)}</div>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold"><span className={"rounded-full px-2.5 py-1 " + (networkMonitor.evidencePersistence === "available" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>Evidence storage: {networkMonitor.evidencePersistence}</span><span className={"rounded-full px-2.5 py-1 " + (networkMonitor.historyStatus === "available" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>History: {networkMonitor.historyStatus}</span></div>
            {networkMonitor.observations.some(item => item.status === "observed" && item.persistenceStatus !== "saved") && <p role="status" className="mt-2 text-sm text-amber-800">One or more live provider results could not be saved. Treat these as temporary observations, not durable evidence.</p>}
            <p className="mt-3 text-xs leading-5 text-slate-500">{networkMonitor.limitations} Payment release remains disabled.</p>
            <p className="mt-2 text-xs text-slate-400">Last checked {new Date(networkMonitor.observedAt).toLocaleString()}</p>
          </> : !monitorLoading && <p className="mt-3 text-sm text-slate-500">Sign in and refresh to compare current chain tips.</p>}
        </section>

        <section className={panel + ' mb-5'}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl font-bold">Automated monitoring & verification fees</h2><p className="mt-1 text-sm text-slate-500">Register transactions for scheduled read-only checks, review your commercial agreement, and track fee payment status.</p></div>
            <button onClick={() => void refreshCommercial()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Refresh records</button>
          </div>
          {commercialError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{commercialError}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button onClick={() => void registerWatch()} disabled={commercialBusy === 'watch' || !transactionHash.trim()} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{commercialBusy === 'watch' ? 'Registering…' : 'Monitor entered transaction'}</button>
            <span className="text-xs text-slate-500">Uses the blockchain and transaction ID entered below. Monitoring runs on the configured server schedule.</span>
          </div>
          <div className="mt-5">
            <h3 className="font-bold">Your monitored transactions</h3>
            {watches.length === 0 ? <p className="mt-2 text-sm text-slate-500">No transaction watches registered for this account.</p> : <div className="mt-3 space-y-2">{watches.map(watch => <div key={watch.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{watch.chain.toUpperCase()} · {watch.active ? 'Monitoring active' : 'Stopped'}</p>{watch.active && <button onClick={() => void stopWatch(watch.id)} disabled={commercialBusy === watch.id} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold">Stop</button>}</div>
              <p className="mt-1 break-all font-mono text-xs text-slate-600">{watch.transactionHash}</p>
              <p className="mt-2 text-xs text-slate-500">Last result: {watch.lastState || 'Waiting for first check'} · Last checked: {watch.lastCheckedAt ? new Date(watch.lastCheckedAt).toLocaleString() : 'Not checked yet'} · Next check: {new Date(watch.nextCheckAt).toLocaleString()}</p>
            </div>)}</div>}
          </div>
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h3 className="font-bold">Commercial agreements</h3>
            {agreements.length === 0 ? <p className="mt-2 text-sm text-slate-500">No verification-fee agreement has been issued to this account.</p> : <div className="mt-3 space-y-2">{agreements.map(agreement => <div key={agreement.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{(agreement.customerFeeCents / 100).toLocaleString(undefined, { style: 'currency', currency: agreement.currency })} per verification</p><span className="text-xs font-semibold">{agreement.acceptedAt ? 'Accepted' : 'Awaiting your acceptance'}</span></div>
              <p className="mt-1 text-sm text-slate-600">Project EVERYTHING share: {(agreement.platformShareBps / 100).toFixed(2)}% of the verification fee · Plan {agreement.pricingPlanVersion}</p>
              <p className="mt-1 text-xs text-slate-500">Scope reference: {agreement.signedScopeReference}</p><div className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-700">{agreement.termsText}</div>
              {!agreement.acceptedAt && agreement.active && <button onClick={() => void acceptAgreement(agreement.id)} disabled={commercialBusy === agreement.id} className="mt-3 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white">Accept agreement</button>}
            </div>)}</div>}
          </div>
          <div className="mt-5 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Verification fee ledger</h3><button onClick={() => void createFeeDraft()} disabled={!result?.evidenceRecordId || commercialBusy === 'draft' || !agreements.some(item => item.active && item.acceptedAt)} className="rounded-lg border border-blue-300 px-3 py-2 text-xs font-semibold text-blue-800 disabled:opacity-50">{commercialBusy === 'draft' ? 'Creating…' : 'Create fee draft from latest verification'}</button></div>
            {feeLedger.length === 0 ? <p className="mt-2 text-sm text-slate-500">No verification fee records yet. A fee draft requires an accepted agreement and a successful two-provider verification.</p> : <div className="mt-3 space-y-2">{feeLedger.map(entry => <div key={entry.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{entry.chain.toUpperCase()} · {entry.status}</p><p className="font-semibold">{(entry.customerFeeCents / 100).toLocaleString(undefined, { style: 'currency', currency: entry.currency })}</p></div>
              <p className="mt-1 text-xs text-slate-600">Project EVERYTHING share: {(entry.platformShareCents / 100).toFixed(2)} · Provider allocation: {(entry.providerShareCents / 100).toFixed(2)}</p>
              {entry.status === 'DRAFT' && <button onClick={() => void payFeeDraft(entry.id)} disabled={commercialBusy === entry.id} className="mt-3 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Pay verification fee</button>}
              {entry.paidAt && <p className="mt-2 text-xs text-emerald-700">Stripe payment confirmed {new Date(entry.paidAt).toLocaleString()}</p>}
            </div>)}</div>}
            <p className="mt-3 text-xs leading-5 text-slate-500">Payment checkout remains disabled until the server owner enables the billing flag after confirming pricing, Stripe account readiness and the provider settlement arrangement. The monitor never moves funds. The provider allocation is tracked separately from Project EVERYTHING&apos;s fee share.</p>
          </div>
        </section>

        <section className={panel}>
          <h2 className="text-xl font-bold">Verify a transaction</h2>
          <p className="mt-1 text-sm text-slate-500">Read-only lookup. No wallet connection or private key is required.</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-[180px_1fr]">
            <div>
              <label className={label} htmlFor="chain">Blockchain</label>
              <select id="chain" value={chain} onChange={event => setChain(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-3">
                <option value="bitcoin">Bitcoin</option>
                <option value="ethereum">Ethereum</option>
                <option value="solana">Solana</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="txid">Transaction ID / signature</label>
              <input id="txid" value={transactionHash} onChange={event => setTransactionHash(event.target.value)} placeholder={chain === 'ethereum' ? '0x…' : chain === 'bitcoin' ? '64-character transaction ID' : 'Solana transaction signature'} className="w-full rounded-lg border border-slate-300 px-3 py-3 font-mono text-sm" />
            </div>
          </div>
          <button onClick={verify} disabled={loading || !transactionHash.trim()} className="mt-4 rounded-lg bg-blue-700 px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{loading ? 'Checking network…' : 'Verify transaction'}</button>
          {error && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
        </section>

        {result && <section className="mt-5 space-y-4">
          <div className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-sm text-slate-500">Network result</p><h2 className="text-2xl font-bold capitalize">{result.state.replaceAll('_', ' ')}</h2></div>
              <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (result.corroboration?.status === 'two_provider_agreement' ? 'bg-emerald-50 text-emerald-800' : result.corroboration?.status === 'provider_mismatch' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-800')}>{result.corroboration?.status?.replaceAll('_', ' ') || 'single provider'}</span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><p className={label}>Transaction</p><p className={value}>{result.transactionHash}</p></div>
              <div><p className={label}>Provider</p><p className={value}>{result.provider}</p></div>
              <div><p className={label}>Block / slot</p><p className={value}>{result.blockHeight ?? 'Not yet included'}</p></div>
              <div><p className={label}>Confirmations</p><p className={value}>{result.confirmationCount ?? 'Provider did not report a count'}</p></div>
              <div><p className={label}>Block hash</p><p className={value}>{result.blockHash || 'Not available'}</p></div>
              <div><p className={label}>Observed at</p><p className={value}>{new Date(result.observedAt).toLocaleString()}</p></div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={() => void registerWatch()} disabled={commercialBusy === 'watch'} className="rounded-lg border border-blue-300 px-4 py-2.5 text-sm font-semibold text-blue-800">Add this transaction to automatic monitoring</button>
            <button onClick={() => void createFeeDraft()} disabled={commercialBusy === 'draft' || !agreements.some(item => item.active && item.acceptedAt)} className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Create agreed fee draft</button>
          </div>
          <div className={panel}>
            <h3 className="font-bold">Independent provider checks</h3>
            <p className="mt-1 text-sm text-slate-500">A two-provider match is corroboration between API endpoints, not proof that we operate independent full nodes.</p>
            <div className="mt-3 space-y-2">{(result.corroboration?.providers || [{ name: result.provider, status: 'responded' }]).map(provider => <div key={provider.name} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="font-medium">{provider.name}</span><span className={provider.status === 'responded' ? 'text-emerald-700' : 'text-amber-700'}>{provider.status}</span></div>)}</div>
            {result.corroboration?.mismatchFields?.length > 0 && <p className="mt-3 text-sm font-semibold text-rose-700">Provider disagreement: {result.corroboration.mismatchFields.join(', ')}. Do not rely on this result.</p>}
          </div>
          <div className={panel}>
            <h3 className="font-bold">Transaction facts</h3>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-emerald-200">{JSON.stringify(result.transactionFacts, null, 2)}</pre>
            <h3 className="mt-5 font-bold">Risk and verification limitations</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">{result.riskFlags.map(flag => <li key={flag}>{flag}</li>)}</ul>
            <p className="mt-4 text-sm font-semibold text-rose-700">Payment release: disabled. This verifier never authorizes or executes a transfer.</p>
            <p className="mt-4 text-xs text-slate-500">Saved evidence record · {result.evidenceRecordId} · saved {new Date(result.evidenceRecordedAt).toLocaleString()}</p>
            <p className="mt-4 text-xs text-slate-500">Response fingerprint (SHA-256)</p>
            <p className="mt-1 break-all font-mono text-xs text-slate-700">{result.evidenceDigest}</p>
            <p className="mt-4 text-xs leading-5 text-slate-500">{result.disclaimer}</p>
          </div>
        </section>}

        {result && <section className={panel + ' mt-5'}>
          <h2 className="text-xl font-bold">Attach evidence to a pending payment</h2>
          <p className="mt-1 text-sm text-slate-500">Adds this verification record to a Deal Control payment event for review. It does not verify payment, clear revenue, or pass the Payment Status gate.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div><label className={label} htmlFor="deal-id">Deal ID</label><input id="deal-id" value={dealId} onChange={event => setDealId(event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-3 text-sm" placeholder="Deal record ID" /></div>
            <div><label className={label} htmlFor="payment-event-id">Pending payment event ID</label><input id="payment-event-id" value={paymentEventId} onChange={event => setPaymentEventId(event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-3 text-sm" placeholder="Financial event ID" /></div>
          </div>
          <button onClick={() => void attachEvidenceToPayment()} disabled={attachLoading || !dealId.trim() || !paymentEventId.trim() || !['included', 'included_success', 'finalized'].includes(result.state)} className="mt-3 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{attachLoading ? 'Attaching evidence…' : 'Attach evidence for review'}</button>
          {attachMessage && <p role="status" className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{attachMessage}</p>}
          <p className="mt-3 text-xs text-slate-500">A blockchain transaction is supporting evidence only. Confirm actual settlement with the payment processor or bank before an administrator marks funds verified.</p>
        </section>}

        <section className={panel + ' mt-5'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold">Verification evidence history</h2>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">{history.length} recent records</span>
          </div>
          {history.length === 0 ? <p className="mt-3 text-sm text-slate-500">No saved verifications in the current account&apos;s saved history. Run a verification to create the first record.</p> : <div className="mt-4 space-y-3">{history.map(record => <div key={record.id} className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold capitalize">{record.chain} · {record.state.replaceAll('_', ' ')}</p><p className="text-xs text-slate-500">{new Date(record.createdAt).toLocaleString()}</p></div>
            <p className="mt-1 break-all font-mono text-xs text-slate-600">{record.transactionHash}</p>
            <p className="mt-2 break-all font-mono text-[11px] text-slate-500">SHA-256: {record.evidenceDigest}</p>
          </div>)}</div>}
          <p className="mt-3 text-xs text-slate-500">History is scoped to the signed-in account. The feature exposes no edit or delete route. Database administrators with direct database access can still alter records; the SHA-256 fingerprint helps detect changes only when compared with a separately retained trusted copy.</p>
        </section>

        <p className="mt-6 text-xs leading-5 text-slate-500">Important: Bitcoin is checked against two public explorers. Ethereum and Solana use a second provider only when the corresponding secondary RPC environment variable is configured. Provider agreement is not a substitute for running and independently validating full nodes. It does not run owned validator/full nodes, perform sanctions or wallet-risk screening, or provide legal/financial assurance. Add independent RPC corroboration and durable audit storage before using the output as a settlement control.</p>
      </div>
    </main>
  );
}
