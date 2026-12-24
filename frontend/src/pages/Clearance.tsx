import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileDown, Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Box, EmployeePicker, ErrorState, Field, Loading, Modal, Pager, Table, label } from '../components/ui';
import { useList } from '../lib/useList';
import { fmtDate, useSettings } from '../lib/settings';
import { clearanceReport } from '../lib/pdf';

function StartModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [emp, setEmp] = useState<any>(null);
  const [exitStatus, setType] = useState('RESIGNED');
  const [exitDate, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const m = useMutation({
    mutationFn: () => api.post('/clearance', { employeeId: emp.id, exitStatus, exitDate: exitDate || null, notes }),
    onSuccess: () => { toast.success('Exit process started. IT has been notified.'); qc.invalidateQueries(); onClose(); nav(`/clearance/${emp.id}`); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title="Start employee exit" onClose={onClose}>
      <Field label="Employee"><EmployeePicker value={emp} onPick={setEmp} activeOnly /></Field>
      <div className="grid2">
        <Field label="Exit type"><select value={exitStatus} onChange={(e) => setType(e.target.value)}><option value="RESIGNED">Resigned</option><option value="TERMINATED">Terminated</option></select></Field>
        <Field label="Last working day"><input type="date" value={exitDate} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <p className="muted small">The employee's status changes and they can no longer receive assets. All their assets must be returned before clearance completes.</p>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!emp || m.isPending} onClick={() => m.mutate()}>Start exit</button></div>
    </Modal>
  );
}

export function ClearanceList() {
  const nav = useNavigate();
  const { can } = useAuth();
  const list = useList('clearance', '/clearance');
  const [start, setStart] = useState(false);
  return (
    <>
      <div className="page-head">
        <h1>Exit clearance</h1>
        {can('clearance:initiate') && <button className="btn primary" onClick={() => setStart(true)}><Plus size={15} />Start employee exit</button>}
      </div>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <input className="grow" placeholder="Search employee…" value={list.filters.q ?? ''} onChange={(e) => list.setFilter('q', e.target.value)} />
          <select value={list.filters.status ?? ''} onChange={(e) => list.setFilter('status', e.target.value)}><option value="">All</option>{['PENDING', 'PARTIALLY_CLEARED', 'FULLY_CLEARED'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
        </div>
        <Table rows={list.data?.data} loading={list.isLoading} error={list.error} emptyText="No exit clearances" onRow={(r: any) => nav(`/clearance/${r.employeeId}`)} cols={[
          { key: 'e', label: 'Employee', render: (r: any) => <><b>{r.employee.name}</b> <span className="muted">{r.employee.empCode}</span></> },
          { key: 'd', label: 'Department', render: (r: any) => r.employee.department.name },
          { key: 't', label: 'Exit type', render: (r: any) => <Badge value={r.employee.status} /> },
          { key: 'x', label: 'Last day', render: (r: any) => fmtDate(r.exitDate) },
          { key: 'p', label: 'Assets pending', render: (r: any) => <b style={{ color: r.pendingAssets ? 'var(--orange)' : undefined }}>{r.pendingAssets}</b> },
          { key: 's', label: 'Clearance', render: (r: any) => <Badge value={r.status} /> },
        ]} />
        {list.data && <Pager page={list.page} pageSize={list.data.pageSize} total={list.data.total} onPage={list.setPage} />}
      </Box>
      {start && <StartModal onClose={() => setStart(false)} />}
    </>
  );
}

function ExceptionModal({ employeeId, row, onClose }: { employeeId: string; row: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [outcome, setOutcome] = useState('LOST');
  const [remarks, setRemarks] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/clearance/${employeeId}/exception`, { assignmentId: row.id, outcome, remarks }),
    onSuccess: () => { toast.success('Exception recorded'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={`Authorised exception · ${row.asset.assetCode}`} onClose={onClose}>
      <div className="box orange alert">Use only when the asset cannot be physically returned. It will be closed as lost / damaged and your name is stored in the history.</div>
      <Field label="Outcome"><select value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="LOST">Lost / not returned</option><option value="DAMAGED">Damaged beyond return</option></select></Field>
      <Field label="Reason (required)"><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger" disabled={remarks.trim().length < 5 || m.isPending} onClick={() => m.mutate()}>Record exception</button></div>
    </Modal>
  );
}

export function ClearanceDetail() {
  const { employeeId } = useParams();
  const { can } = useAuth();
  const settings = useSettings();
  const [exc, setExc] = useState<any>(null);
  const q = useQuery({ queryKey: ['clearance', employeeId], queryFn: () => api.get(`/clearance/${employeeId}`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const c = q.data;
  const cleared = c.status === 'FULLY_CLEARED';
  return (
    <>
      <div className="page-head">
        <h1>{c.employee.name} <span className="muted">· {c.employee.empCode}</span> <Badge value={c.status} /></h1>
        <div className="actions">
          <Link className="btn" to={`/employees/${c.employee.id}`}>Employee profile</Link>
          <button className="btn" onClick={() => clearanceReport(c, settings.data)}><FileDown size={15} />Clearance report (PDF)</button>
        </div>
      </div>
      <Box color={cleared ? 'green' : 'orange'} className="alert">
        {cleared ? <>All assets returned or resolved. Cleared on {fmtDate(c.clearedAt)}.</> : <><b>{c.pending.length}</b> asset(s) still with the employee. Clearance completes automatically when the last one is returned or resolved.</>}
        <div className="small muted">{c.employee.department.name} · {label(c.employee.status)} · last day {fmtDate(c.exitDate)} · started by {c.initiatedBy.name}{c.notes && <> · “{c.notes}”</>}</div>
      </Box>
      <h2>Pending returns</h2>
      <Box className="flush" color={c.pending.length ? 'orange' : 'green'}>
        <Table rows={c.pending} emptyText="Nothing pending" cols={[
          { key: 'c', label: 'Asset ID', render: (r: any) => <Link className="mono" to={`/assets/${r.asset.id}`}>{r.asset.assetCode}</Link> },
          { key: 'n', label: 'Asset', render: (r: any) => r.asset.name },
          { key: 's', label: 'Serial', render: (r: any) => r.asset.serialNumber ?? '—' },
          { key: 'a', label: 'Assigned', render: (r: any) => fmtDate(r.assignedAt) },
          { key: 'x', label: '', render: (r: any) => (
            <span style={{ display: 'flex', gap: 6 }}>
              {can('returns:write') && <Link className="btn primary" to={`/return?assignmentId=${r.id}`}>Process return</Link>}
              {can('clearance:exception') && <button className="btn danger" onClick={() => setExc(r)}>Exception</button>}
            </span>) },
        ]} />
      </Box>
      <h2 style={{ marginTop: 16 }}>Returned during exit and before</h2>
      <Box className="flush">
        <Table rows={c.returned} emptyText="Nothing returned yet" cols={[
          { key: 'c', label: 'Asset ID', render: (r: any) => <Link className="mono" to={`/assets/${r.asset.id}`}>{r.asset.assetCode}</Link> },
          { key: 'n', label: 'Asset', render: (r: any) => r.asset.name },
          { key: 'r', label: 'Returned', render: (r: any) => fmtDate(r.returnedAt) },
          { key: 'o', label: 'Outcome', render: (r: any) => r.return && <Badge value={r.return.outcome === 'GOOD' || r.return.outcome === 'FAIR' ? 'AVAILABLE' : r.return.outcome === 'NEEDS_REPAIR' ? 'UNDER_REPAIR' : r.return.outcome} /> },
          { key: 'b', label: 'Received by', render: (r: any) => r.return?.receivedBy.name },
          { key: 'k', label: 'Remarks', render: (r: any) => r.return?.remarks },
        ]} />
      </Box>
      {!!c.problems.length && <Box color="red" className="alert" ><b>{c.problems.length}</b> asset(s) came back damaged, needing repair, or lost: {c.problems.map((p: any) => p.asset.assetCode).join(', ')}.</Box>}
      {exc && <ExceptionModal employeeId={employeeId!} row={exc} onClose={() => setExc(null)} />}
    </>
  );
}
