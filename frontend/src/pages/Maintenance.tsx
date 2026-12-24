import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { AssetPicker, Badge, Box, Field, Modal, Pager, Table, today } from '../components/ui';
import { useList } from '../lib/useList';
import { fmtDate, money } from '../lib/settings';

function SendModal({ initial, onClose }: { initial?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [asset, setAsset] = useState<any>(initial ?? null);
  const [issue, setIssue] = useState('');
  const [vendor, setVendor] = useState('');
  const [startDate, setStart] = useState(today());
  const m = useMutation({
    mutationFn: () => api.post('/maintenance', { assetId: asset.id, issue, vendor, startDate }),
    onSuccess: () => { toast.success('Asset sent for repair'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title="Send asset for repair" onClose={onClose}>
      <Field label="Asset (must be Available or Damaged)"><AssetPicker value={asset} onPick={setAsset} /></Field>
      <Field label="Issue description *"><textarea value={issue} onChange={(e) => setIssue(e.target.value)} /></Field>
      <div className="grid2">
        <Field label="Repair vendor"><input value={vendor} onChange={(e) => setVendor(e.target.value)} /></Field>
        <Field label="Repair start date"><input type="date" value={startDate} onChange={(e) => setStart(e.target.value)} /></Field>
      </div>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!asset || issue.trim().length < 3 || m.isPending} onClick={() => m.mutate()}>Send for repair</button></div>
    </Modal>
  );
}

function CompleteModal({ rec, onClose }: { rec: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [completedDate, setDate] = useState(today());
  const [cost, setCost] = useState('');
  const [remarks, setRemarks] = useState('');
  const [result, setResult] = useState('AVAILABLE');
  const m = useMutation({
    mutationFn: () => api.put(`/maintenance/${rec.id}/complete`, { completedDate, cost: cost || null, remarks, result }),
    onSuccess: () => { toast.success('Repair recorded'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={`Complete repair · ${rec.asset.assetCode}`} onClose={onClose}>
      <Field label="Inspection result">
        <select value={result} onChange={(e) => setResult(e.target.value)}>
          <option value="AVAILABLE">Repaired and inspected – mark Available</option>
          <option value="DAMAGED">Could not be repaired – mark Damaged</option>
        </select>
      </Field>
      <div className="grid2">
        <Field label="Completion date"><input type="date" min={rec.startDate.slice(0, 10)} value={completedDate} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Repair cost"><input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
      </div>
      <Field label="Remarks"><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={m.isPending} onClick={() => m.mutate()}>Save</button></div>
    </Modal>
  );
}

export default function Maintenance() {
  const { can } = useAuth();
  const [sp] = useSearchParams();
  const list = useList('maintenance', '/maintenance');
  const [send, setSend] = useState<any>(false);
  const [done, setDone] = useState<any>(null);
  useEffect(() => {
    const id = sp.get('assetId');
    if (id) api.get(`/assets/${id}`).then((a) => setSend(a)).catch(() => {});
  }, []);
  return (
    <>
      <div className="page-head">
        <h1>Maintenance</h1>
        {can('maintenance:write') && <button className="btn primary" onClick={() => setSend(true)}><Plus size={15} />Send for repair</button>}
      </div>
      <Box className="flush">
        <div style={{ padding: 12 }} className="filters">
          <input className="grow" placeholder="Search Asset ID, issue, vendor…" value={list.filters.q ?? ''} onChange={(e) => list.setFilter('q', e.target.value)} />
          <select value={list.filters.status ?? ''} onChange={(e) => list.setFilter('status', e.target.value)}><option value="">All</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option></select>
        </div>
        <Table rows={list.data?.data} loading={list.isLoading} error={list.error} emptyText="No maintenance records" cols={[
          { key: 'a', label: 'Asset', render: (r: any) => <Link to={`/assets/${r.asset.id}`}><b className="mono">{r.asset.assetCode}</b> {r.asset.name}</Link> },
          { key: 'issue', label: 'Issue' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'startDate', label: 'Started', render: (r: any) => fmtDate(r.startDate) },
          { key: 'completedDate', label: 'Completed', render: (r: any) => fmtDate(r.completedDate) },
          { key: 'cost', label: 'Cost', render: (r: any) => money(r.cost) },
          { key: 'status', label: 'Status', render: (r: any) => <Badge value={r.status} /> },
          { key: 'x', label: '', render: (r: any) => r.status === 'IN_PROGRESS' && can('maintenance:write') ? <button className="btn" onClick={() => setDone(r)}>Complete</button> : null },
        ]} />
        {list.data && <Pager page={list.page} pageSize={list.data.pageSize} total={list.data.total} onPage={list.setPage} />}
      </Box>
      {send && <SendModal initial={send === true ? undefined : send} onClose={() => setSend(false)} />}
      {done && <CompleteModal rec={done} onClose={() => setDone(null)} />}
    </>
  );
}
