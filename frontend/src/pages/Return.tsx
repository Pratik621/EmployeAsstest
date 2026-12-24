import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../api';
import { AssetPicker, Badge, Box, EmployeePicker, Field, Table, today } from '../components/ui';
import { fmtDate } from '../lib/settings';

const OUTCOMES: [string, string, string][] = [
  ['GOOD', 'Good – back to stock', 'Asset becomes Available'],
  ['FAIR', 'Fair – back to stock', 'Asset becomes Available, condition Fair'],
  ['NEEDS_REPAIR', 'Needs repair', 'Asset becomes Under Repair and a maintenance record is opened'],
  ['DAMAGED', 'Damaged', 'Asset becomes Damaged'],
  ['LOST', 'Not returned / lost', 'Asset becomes Lost. Remarks required.'],
];

export default function Return() {
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const [asset, setAsset] = useState<any>(null);
  const [byEmp, setByEmp] = useState<any>(null);
  const [returnedAt, setDate] = useState(today());
  const [outcome, setOutcome] = useState('GOOD');
  const [remarks, setRemarks] = useState('');
  const [files, setFiles] = useState<File[]>([]);

  const loadAsset = (id: number | string) => api.get(`/assets/${id}`).then((a) => {
    if (a.status !== 'ASSIGNED') toast.error(`${a.assetCode} is not currently assigned (${a.status.toLowerCase()})`);
    else setAsset(a);
  }).catch((e) => toast.error(e.message));

  useEffect(() => {
    const id = sp.get('assetId');
    if (id) loadAsset(id);
    const asg = sp.get('assignmentId');
    if (asg) api.get(`/assignments/${asg}`).then((a) => loadAsset(a.asset.id));
  }, []);

  const empAssets = useQuery({ queryKey: ['employee-assets', byEmp?.id], queryFn: () => api.get(`/employees/${byEmp.id}/assets`), enabled: !!byEmp });

  const submit = useMutation({
    mutationFn: () => {
      const f = new FormData();
      f.set('assignmentId', String(asset.currentAssignment.id));
      f.set('returnedAt', returnedAt); f.set('outcome', outcome); f.set('remarks', remarks);
      files.forEach((x) => f.append('images', x));
      return api.post('/returns', f);
    },
    onSuccess: () => {
      toast.success(`${asset.assetCode} return recorded`);
      qc.invalidateQueries();
      setAsset(null); setRemarks(''); setFiles([]); setOutcome('GOOD');
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const needsRemark = ['DAMAGED', 'LOST', 'NEEDS_REPAIR'].includes(outcome);
  const holder = asset?.currentAssignment?.employee;

  return (
    <>
      <div className="page-head"><h1>Return assets</h1></div>
      <div className="two-col">
        <div className="stack">
          <Box>
            <h2>1. Find the asset</h2>
            <AssetPicker value={asset} status="ASSIGNED" placeholder="Asset ID, serial number or name (assigned assets only)" onPick={(a) => (a ? loadAsset(a.id) : setAsset(null))} />
            <p className="muted small">Or scan the sticker on the <Link to="/scanner">scanner page</Link>, then press Return on the asset.</p>
            {!asset && (
              <>
                <h3 style={{ marginTop: 14 }}>Or look up by employee</h3>
                <EmployeePicker value={byEmp} onPick={setByEmp} />
                {byEmp && <Table rows={empAssets.data} loading={empAssets.isLoading} emptyText="This employee holds no assets" onRow={(r: any) => loadAsset(r.asset.id)} cols={[
                  { key: 'c', label: 'Asset ID', render: (r: any) => <b className="mono">{r.asset.assetCode}</b> },
                  { key: 'n', label: 'Asset', render: (r: any) => r.asset.name },
                  { key: 'd', label: 'Assigned', render: (r: any) => fmtDate(r.assignedAt) },
                ]} />}
              </>
            )}
          </Box>
          {asset && (
            <Box color="orange">
              <h2>Currently assigned to</h2>
              <p><Link to={`/employees/${holder.id}`}><b>{holder.name}</b></Link> <span className="muted">({holder.empCode} · {holder.department?.name})</span></p>
              <p className="muted small">Since {fmtDate(asset.currentAssignment.assignedAt)} · <Link to={`/assets/${asset.id}`}>{asset.assetCode}</Link> <Badge value={asset.status} /></p>
            </Box>
          )}
          {asset && (
            <Box>
              <h2>2. Inspection</h2>
              <Field label="Return date"><input type="date" min={asset.currentAssignment.assignedAt.slice(0, 10)} value={returnedAt} onChange={(e) => setDate(e.target.value)} /></Field>
              <Field label="Condition on return">
                <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>{OUTCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </Field>
              <p className="muted small">{OUTCOMES.find((o) => o[0] === outcome)![2]}</p>
              <Field label={`Remarks${needsRemark ? ' (required)' : ''}`}><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
              <Field label="Photos (optional, up to 4)"><input type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))} /></Field>
            </Box>
          )}
        </div>
        <Box color={asset ? 'green' : 'grey'}>
          <h2>Confirm</h2>
          {asset ? <p><b className="mono">{asset.assetCode}</b> from <b>{holder.name}</b></p> : <p className="muted">Select an asset first.</p>}
          <p className="muted small">The assignment is closed, not deleted. The asset keeps its Asset ID and QR code and the full history stays visible.</p>
          <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={!asset || submit.isPending || (needsRemark && remarks.trim().length < 3)} onClick={() => submit.mutate()}>
            {submit.isPending ? 'Saving…' : 'Confirm return'}
          </button>
        </Box>
      </div>
    </>
  );
}
