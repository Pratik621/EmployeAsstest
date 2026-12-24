import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileDown } from 'lucide-react';
import { api } from '../api';
import { AssetPicker, Box, EmployeePicker, Field, today } from '../components/ui';
import { handoverReceipt } from '../lib/pdf';
import { useSettings } from '../lib/settings';

export default function Assign() {
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const settings = useSettings();
  const [emp, setEmp] = useState<any>(null);
  const [assets, setAssets] = useState<any[]>([]);
  const [assignedAt, setAssignedAt] = useState(today());
  const [expectedReturn, setExpected] = useState('');
  const [remarks, setRemarks] = useState('');
  const [done, setDone] = useState<any[] | null>(null);

  // arriving from an asset page (?assetId=) pre-selects that asset
  useEffect(() => {
    const empId = sp.get('employeeId');
    if (empId) api.get(`/employees/${empId}`).then((x) => (x.status === 'ACTIVE' ? setEmp(x) : toast.error('This employee is not active'))).catch(() => {});
    const id = sp.get('assetId');
    if (id) api.get(`/assets/${id}`).then((a) => a.status === 'AVAILABLE' ? setAssets([a]) : toast.error(`${a.assetCode} is not available`)).catch(() => {});
  }, []);

  const submit = useMutation({
    mutationFn: () => api.post('/assignments', { employeeId: emp.id, assetIds: assets.map((a) => a.id), assignedAt, expectedReturn: expectedReturn || null, remarks }),
    onSuccess: (r) => {
      toast.success(`${r.assignments.length} asset(s) assigned to ${emp.name}`);
      qc.invalidateQueries();
      setDone(r.assignments);
      setAssets([]); setRemarks(''); setExpected('');
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const ready = emp && assets.length > 0;
  return (
    <>
      <div className="page-head"><h1>Assign assets</h1></div>
      {done && (
        <Box color="green" className="alert">
          <b>Assignment saved.</b> {done.length} asset(s) handed to {done[0].employee.name}.{' '}
          <button className="btn" onClick={() => handoverReceipt(done, settings.data)}><FileDown size={15} />Download handover receipt (PDF)</button>
        </Box>
      )}
      <div className="two-col">
        <div className="stack">
          <Box>
            <h2>1. Employee</h2>
            <EmployeePicker value={emp} onPick={setEmp} activeOnly />
          </Box>
          <Box>
            <h2>2. Assets (available only)</h2>
            <AssetPicker value={null} status="AVAILABLE" exclude={assets.map((a) => a.id)} placeholder="Search available assets — pick as many as needed" onPick={(a) => a && setAssets((x) => [...x, a])} />
            <div className="chips">
              {assets.map((a) => <span key={a.id} className="chip"><b className="mono">{a.assetCode}</b> {a.name}<button onClick={() => setAssets(assets.filter((x) => x.id !== a.id))}>×</button></span>)}
              {!assets.length && <span className="muted small">No assets selected yet</span>}
            </div>
          </Box>
          <Box>
            <h2>3. Details</h2>
            <div className="grid2">
              <Field label="Assignment date"><input type="date" value={assignedAt} onChange={(e) => setAssignedAt(e.target.value)} /></Field>
              <Field label="Expected return (optional)"><input type="date" min={assignedAt} value={expectedReturn} onChange={(e) => setExpected(e.target.value)} /></Field>
            </div>
            <Field label="Remarks"><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          </Box>
        </div>
        <Box color={ready ? 'green' : 'grey'}>
          <h2>Summary</h2>
          <p>Employee: <b>{emp ? `${emp.name} (${emp.empCode})` : '—'}</b></p>
          <p>Assets: <b>{assets.length}</b></p>
          <p className="muted small">On confirm: each asset becomes Assigned, stock updates, an audit entry is written and a handover receipt is available.</p>
          <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={!ready || submit.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? 'Assigning…' : 'Confirm assignment'}
          </button>
        </Box>
      </div>
    </>
  );
}
