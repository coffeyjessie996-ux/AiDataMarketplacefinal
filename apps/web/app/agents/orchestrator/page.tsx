'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AgentWorkspaceNav from '../AgentWorkspaceNav';

const API = process.env.NEXT_PUBLIC_API_URL || '/api';
type Role = { roleId: string; team: string; capabilities: string[]; executionStatus: string; boundedExecutorAvailable: boolean; capabilityStatus: string; restrictions: string[] };
type Task = { id: string; parentTaskId: string | null; agentType: string; agentName: string; assignedRoleName: string | null; taskName: string; status: string; message: string; approvalStatus: string; blockedReason: string | null; resultSummary: string | null; attemptNumber: number; maxAttempts: number; createdAt: string };
type ApiState = { tasks: Task[]; counts: Array<{ status: string; count: number }> };

const panel: React.CSSProperties = { border: '1px solid #334155', borderRadius: 12, background: '#101a2b', padding: 16 };
const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', marginTop: 6, padding: 10, borderRadius: 7, border: '1px solid #475569', background: '#0b1220', color: '#e5edf8' };
const button: React.CSSProperties = { border: 0, borderRadius: 7, padding: '9px 12px', background: '#1d4ed8', color: 'white', fontWeight: 700, cursor: 'pointer' };
const secondary: React.CSSProperties = { ...button, background: '#334155' };
const statusColor = (status: string) => status === 'COMPLETED' ? '#86efac' : status === 'FAILED' || status === 'CANCELLED' ? '#fca5a5' : status === 'NEEDS_APPROVAL' || status === 'BLOCKED' ? '#fcd34d' : '#93c5fd';

export default function AgentOrchestratorPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskName, setTaskName] = useState('Global buyer and partner intelligence review');
  const [objective, setObjective] = useState('Review verified buyer demand, partner capacity, delivery risks and next actions. Keep leads separate from confirmed buyers and cleared revenue.');
  const [parentId, setParentId] = useState('');
  const [childName, setChildName] = useState('Review current buyer pipeline evidence');
  const [roleId, setRoleId] = useState('');
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [runnerResult, setRunnerResult] = useState<any>(null);

  const headers = () => {
    const token = localStorage.getItem('auth_token');
    if (!token) throw new Error('Sign in with an administrator account to manage the shared workforce.');
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  };

  const load = useCallback(async () => {
    try {
      const response = await fetch(API + '/agent-orchestrator/roles', { headers: headers(), cache: 'no-store' });
      const roleData = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(roleData.error || 'Unable to load registered specialist roles.');
      setRoles(Array.isArray(roleData.roles) ? roleData.roles : []);
      const taskResponse = await fetch(API + '/agent-orchestrator/tasks', { headers: headers(), cache: 'no-store' });
      const taskData = await taskResponse.json().catch(() => ({}));
      if (!taskResponse.ok) throw new Error(taskData.error || 'Unable to load workforce tasks.');
      setTasks(Array.isArray(taskData.tasks) ? taskData.tasks : []);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load shared workforce.'); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const runnableRoles = useMemo(() => roles.filter(role => role.boundedExecutorAvailable), [roles]);
  useEffect(() => { if (!roleId && runnableRoles.length) setRoleId(runnableRoles[0].roleId); }, [roleId, runnableRoles]);

  async function createParent(event: React.FormEvent) {
    event.preventDefault(); setBusy('create-parent'); setError(''); setFeedback('');
    try {
      const response = await fetch(API + '/agent-orchestrator/tasks', {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ taskName, roleName: 'AI Workforce Orchestrator', message: objective, requiresApproval: true, maxAttempts: 1, idempotencyKey: 'parent-' + crypto.randomUUID() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not create the parent task.');
      setParentId(data.task.id);
      setFeedback('Parent task created and waiting for owner approval. Add specialist assignments, then approve the parent.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create task.'); }
    finally { setBusy(''); }
  }

  async function addChild(event: React.FormEvent) {
    event.preventDefault(); if (!parentId) { setError('Create or select a parent task first.'); return; }
    setBusy('add-child'); setError(''); setFeedback('');
    try {
      const role = roles.find(item => item.roleId === roleId);
      const response = await fetch(API + `/agent-orchestrator/tasks/${encodeURIComponent(parentId)}/children`, {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ assignments: [{ taskName: childName, roleName: roleId, message: 'Assigned to ' + (role?.team || roleId) + '. Read-only audit only; cite evidence and report limitations.', requiresApproval: true, maxAttempts: 1, idempotencyKey: 'child-' + crypto.randomUUID() }] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not assign the specialist.');
      setFeedback('Specialist assignment created. It remains approval-gated.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not assign specialist.'); }
    finally { setBusy(''); }
  }

  async function taskAction(id: string, action: 'approve' | 'reject') {
    setBusy(action + id); setError(''); setFeedback('');
    try {
      const response = await fetch(API + `/agent-orchestrator/tasks/${encodeURIComponent(id)}/${action}`, {
        method: 'POST', headers: headers(),
        body: JSON.stringify(action === 'approve' ? { approved: true, note: 'Owner approved this internal bounded task.' } : { approved: false, note: 'Owner rejected this task.' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Approval action failed.');
      setFeedback(action === 'approve' ? 'Task approved and queued.' : 'Task rejected and cancelled.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Approval action failed.'); }
    finally { setBusy(''); }
  }

  async function runReady() {
    setBusy('run-ready'); setError(''); setFeedback('Running bounded read-only specialist tasks…'); setRunnerResult(null);
    try {
      const response = await fetch(API + '/agent-orchestrator/run-ready', { method: 'POST', headers: headers(), body: JSON.stringify({ limit: 5 }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Specialist runner failed.');
      setRunnerResult(data);
      setFeedback(`Runner processed ${data.claimed ?? 0} task(s). Review each recorded result below.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Specialist runner failed.'); }
    finally { setBusy(''); }
  }

  const parents = tasks.filter(task => task.agentType === 'orchestrated_parent');
  const children = tasks.filter(task => task.agentType === 'specialist_child');
  const counts = tasks.reduce<Record<string, number>>((acc, task) => { acc[task.status] = (acc[task.status] || 0) + 1; return acc; }, {});

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: '24px 16px 48px', color: '#e5edf8' }}>
      <AgentWorkspaceNav />
      <header style={{ marginBottom: 20 }}>
        <p style={{ color: '#93c5fd', fontSize: 12, fontWeight: 700, letterSpacing: 1 }}>PROJECT EVERYTHING · OPERATIONS CONTROL</p>
        <h1 style={{ fontSize: 30, margin: '4px 0 8px' }}>Shared agent orchestration</h1>
        <p style={{ color: '#94a3b8', lineHeight: 1.5, maxWidth: 850 }}>One parent task, registered specialist assignments, dependency-aware execution, approvals and an append-only task history. This first runner performs zero-cost read-only database audits only; it does not browse, contact buyers, submit bids, change production data or move money.</p>
      </header>

      <section style={{ ...panel, marginBottom: 16 }}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Workforce task status</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(100px,1fr))', gap: 8 }}>
          {['DRAFT','QUEUED','RUNNING','NEEDS_APPROVAL','BLOCKED','COMPLETED','FAILED','CANCELLED'].map(status => (
            <div key={status} style={{ padding: 10, borderRadius: 8, background: '#0b1220' }}>
              <strong style={{ display: 'block', color: statusColor(status), fontSize: 20 }}>{counts[status] || 0}</strong>
              <span style={{ color: '#94a3b8', fontSize: 11 }}>{status.replaceAll('_',' ')}</span>
            </div>
          ))}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 16, marginBottom: 16 }}>
        <form onSubmit={createParent} style={panel}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>1. Create a coordinated workstream</h2>
          <label style={{ display: 'block', fontSize: 13 }}>Workstream name<input required value={taskName} onChange={e => setTaskName(e.target.value)} style={field} /></label>
          <label style={{ display: 'block', fontSize: 13, marginTop: 10 }}>Objective and instructions<textarea required value={objective} onChange={e => setObjective(e.target.value)} style={{ ...field, minHeight: 105 }} /></label>
          <button disabled={busy !== ''} style={{ ...button, marginTop: 12 }}>Create approval-gated parent task</button>
        </form>

        <form onSubmit={addChild} style={panel}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>2. Assign a specialist</h2>
          <label style={{ display: 'block', fontSize: 13 }}>Parent task ID<input required value={parentId} onChange={e => setParentId(e.target.value)} placeholder="Create a parent task or paste its ID" style={field} /></label>
          <label style={{ display: 'block', fontSize: 13, marginTop: 10 }}>Specialist profile<select value={roleId} onChange={e => setRoleId(e.target.value)} style={field} required>
            {runnableRoles.map(role => <option key={role.roleId} value={role.roleId}>{role.team} — {role.roleId}</option>)}
          </select></label>
          <label style={{ display: 'block', fontSize: 13, marginTop: 10 }}>Assignment<input required value={childName} onChange={e => setChildName(e.target.value)} style={field} /></label>
          <button disabled={busy !== '' || !runnableRoles.length} style={{ ...button, marginTop: 12 }}>Create specialist assignment</button>
          <p style={{ color: '#94a3b8', fontSize: 12, lineHeight: 1.4 }}>Only profiles with an implemented bounded audit executor are selectable here. Other specialist profiles remain configured, not executable.</p>
        </form>
      </div>

      <section style={{ ...panel, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div><h2 style={{ fontSize: 18, margin: 0 }}>3. Approve and run ready work</h2><p style={{ color: '#94a3b8', fontSize: 12 }}>Approving a task queues it; it does not approve bids, contracts, spending or external actions.</p></div>
          <button onClick={runReady} disabled={busy !== ''} style={button}>{busy === 'run-ready' ? 'Running…' : 'Run approved read-only tasks'}</button>
        </div>
        {feedback && <p role="status" style={{ color: '#86efac', marginBottom: 0 }}>{feedback}</p>}
        {error && <p role="alert" style={{ color: '#fca5a5' }}>{error}</p>}
        {runnerResult && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#cbd5e1', background: '#0b1220', padding: 12, borderRadius: 8 }}>{JSON.stringify(runnerResult, null, 2)}</pre>}
      </section>

      <section style={panel}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: 18, margin: 0 }}>Task tree and audit trail</h2>
          <button onClick={() => void load()} disabled={busy !== ''} style={secondary}>Refresh</button>
        </div>
        {[...parents, ...children].map(task => (
          <article key={task.id} style={{ borderTop: '1px solid #334155', marginTop: 12, paddingTop: 12, paddingLeft: task.agentType === 'specialist_child' ? 18 : 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <strong>{task.agentType === 'specialist_child' ? '↳ ' : ''}{task.taskName}</strong>
                <p style={{ margin: '4px 0', color: '#94a3b8', fontSize: 12 }}>{task.assignedRoleName || task.agentName} · {task.id}</p>
              </div>
              <strong style={{ color: statusColor(task.status), fontSize: 12 }}>{task.status} · approval {task.approvalStatus}</strong>
            </div>
            {task.blockedReason && <p style={{ color: '#fcd34d', fontSize: 12 }}>Blocker: {task.blockedReason}</p>}
            {task.resultSummary && <p style={{ color: '#cbd5e1', fontSize: 13 }}>{task.resultSummary}</p>}
            <p style={{ color: '#64748b', fontSize: 11 }}>Attempt {task.attemptNumber}/{task.maxAttempts} · created {new Date(task.createdAt).toLocaleString()}</p>
            {task.approvalStatus === 'REQUIRED' && ['DRAFT','NEEDS_APPROVAL'].includes(task.status) && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => void taskAction(task.id,'approve')} disabled={busy !== ''} style={button}>Approve</button>
                <button onClick={() => void taskAction(task.id,'reject')} disabled={busy !== ''} style={secondary}>Reject</button>
              </div>
            )}
          </article>
        ))}
        {!tasks.length && <p style={{ color: '#94a3b8' }}>No coordinated tasks yet. Create a parent task to start the shared workflow.</p>}
      </section>

      <section style={{ marginTop: 16, ...panel }}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Registered specialist profiles</h2>
        <p style={{ color: '#94a3b8', fontSize: 12 }}>Profile configuration is not qualification. These statuses describe current execution support only.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 8 }}>
          {roles.map(role => <div key={role.roleId} style={{ background: '#0b1220', borderRadius: 8, padding: 10 }}>
            <strong style={{ fontSize: 13 }}>{role.team}</strong>
            <p style={{ margin: '5px 0', fontSize: 11, color: role.boundedExecutorAvailable ? '#86efac' : '#fcd34d' }}>{role.executionStatus.replaceAll('_',' ')}</p>
            <p style={{ margin: 0, color: '#94a3b8', fontSize: 11 }}>{role.roleId}</p>
          </div>)}
        </div>
      </section>
    </main>
  );
}
