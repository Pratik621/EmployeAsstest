import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { Archive, Pencil, Printer, QrCode, Repeat, Wrench } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Box, Confirm, EmployeePicker, Empty, ErrorState, Field, Loading, Modal, label, today } from '../components/ui';
import { SecureImage } from '../components/SecureImage';
import { fmtDate, fmtDateTime, money, scanUrl, useSettings } from '../lib/settings';
import { downloadQr, printArea } from '../lib/qr';
import { AssetForm } from './Assets';

const TL_COLOR: Record<string, string> = { ASSIGNED: '', REASSIGNED: '', RETURNED: 'green', REPAIR_COMPLETED: 'green', SENT_FOR_REPAIR: 'orange', MARKED_DAMAGED: 'red', MARKED_LOST: 'red', ASSET_CREATED: 'grey', ASSET_UPDATED: 'grey', RETIRED: 'grey', DISPOSED: 'grey' };

export function Timeline({ logs }: { logs: any[] }) {
  if (!logs.length) return <Empty text="No history yet" />;
  return (
    <div className="timeline">
      {logs.map((l) => (
        <div key={l.id} className={`tl ${TL_COLOR[l.action] ?? ''}`}>
          <b>{label(l.action)}</b>{l.employee && <> · <Link to={`/employees/${l.employee.id}`}>{l.employee.name}</Link> <span className="muted">({l.employee.empCode})</span></>}
          {l.asset && <> · <Link className="mono" to={`/assets/${l.asset.id}`}>{l.asset.assetCode}</Link></>}
          <div className="small">
            {l.prevStatus && l.newStatus && l.prevStatus !== l.newStatus && <>{label(l.prevStatus)} → {label(l.newStatus)} · </>}
            {l.condition && <>Condition: {label(l.condition)} · </>}By {l.performedBy.name}
          </div>
          {l.remarks && <div className="small">“{l.remarks}”</div>}
          <div className="when">{fmtDateTime(l.createdAt)}</div>
        </div>
      ))}
    </div>
  );
}

function ReassignModal({ asset, onClose }: { asset: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [emp, setEmp] = useState<any>(null);
  const [date, setDate] = useState(today());
  const [remarks, setRemarks] = useState('');
  const m = useMutation({
    mutationFn: () => api.post('/assignments/reassign', { assetId: asset.id, toEmployeeId: emp.id, date, remarks }),
    onSuccess: () => { toast.success('Asset reassigned. A return was recorded for the previous holder.'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title={`Reassign ${asset.assetCode}`} onClose={onClose}>
      <div className="box orange alert">Currently with <b>{asset.currentAssignment.employee.name}</b>. A return will be recorded for them first, then the asset is assigned to the new employee. The QR code stays the same.</div>
      <Field label="New employee"><EmployeePicker value={emp} onPick={setEmp} activeOnly /></Field>
      <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Remarks"><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!emp || m.isPending} onClick={() => m.mutate()}>Reassign</button></div>
    </Modal>
  );
}

function StatusModal({ asset, onClose }: { asset: any; onClose: () => void }) {
  const qc = useQueryClient();
  const options = asset.status === 'LOST' ? ['AVAILABLE', 'RETIRED', 'DISPOSED'] : ['DAMAGED', 'LOST', 'RETIRED', 'DISPOSED'].filter((s) => s !== asset.status);
  const [status, setStatus] = useState(options[0]);
  const [remarks, setRemarks] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/assets/${asset.id}/status`, { status, remarks }),
    onSuccess: () => { toast.success('Status updated'); qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Modal title="Change asset status" onClose={onClose}>
      <Field label="New status"><select value={status} onChange={(e) => setStatus(e.target.value)}>{options.map((o) => <option key={o} value={o}>{o === 'AVAILABLE' ? 'Found – back to Available' : label(o)}</option>)}</select></Field>
      <Field label="Remarks (required)"><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={remarks.trim().length < 3 || m.isPending} onClick={() => m.mutate()}>Save</button></div>
    </Modal>
  );
}

export default function AssetDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const settings = useSettings();
  const [modal, setModal] = useState<'edit' | 'reassign' | 'status' | 'archive' | null>(null);
  const asset = useQuery({ queryKey: ['asset', id], queryFn: () => api.get(`/assets/${id}`) });
  const hist = useQuery({ queryKey: ['asset-history', id], queryFn: () => api.get(`/assets/${id}/history`) });
  const archive = useMutation({
    mutationFn: () => api.del(`/assets/${id}`),
    onSuccess: () => { toast.success('Asset archived. Its history is kept.'); qc.invalidateQueries(); nav('/assets'); },
    onError: (e) => toast.error((e as Error).message),
  });
  const restore = useMutation({ mutationFn: () => api.post(`/assets/${id}/restore`), onSuccess: () => { toast.success('Asset restored'); qc.invalidateQueries(); } });

  if (asset.isLoading) return <Loading />;
  if (asset.error) return <ErrorState error={asset.error} />;
  const a = asset.data;
  const holder = a.currentAssignment?.employee;
  const write = can('assets:write');
  const url = scanUrl(settings.data, 'scan', a.qrToken);

  return (
    <>
      <div className="page-head">
        <h1><span className="mono">{a.assetCode}</span> · {a.name} <Badge value={a.status} /> {a.isArchived && <span className="badge">Archived</span>}</h1>
        <div className="actions">
          {can('assignments:write') && a.status === 'AVAILABLE' && <Link className="btn primary" to={`/assign?assetId=${a.id}`}>Assign</Link>}
          {can('returns:write') && a.status === 'ASSIGNED' && <Link className="btn primary" to={`/return?assetId=${a.id}`}>Return</Link>}
          {can('assignments:write') && a.status === 'ASSIGNED' && <button className="btn" onClick={() => setModal('reassign')}><Repeat size={15} />Reassign</button>}
          {can('maintenance:write') && ['AVAILABLE', 'DAMAGED'].includes(a.status) && <Link className="btn" to={`/maintenance?assetId=${a.id}`}><Wrench size={15} />Send for repair</Link>}
          {write && !['ASSIGNED', 'UNDER_REPAIR'].includes(a.status) && <button className="btn" onClick={() => setModal('status')}>Change status</button>}
          {write && <button className="btn" onClick={() => setModal('edit')}><Pencil size={15} />Edit</button>}
          {write && !a.isArchived && a.status !== 'ASSIGNED' && <button className="btn danger" onClick={() => setModal('archive')}><Archive size={15} />Archive</button>}
          {write && a.isArchived && <button className="btn" onClick={() => restore.mutate()}>Restore</button>}
        </div>
      </div>
      <div className="two-col">
        <div className="stack">
          <Box color={holder ? '' : 'green'}>
            <h2>Current holder</h2>
            {holder ? (
              <>
                <p><Link to={`/employees/${holder.id}`}><b>{holder.name}</b></Link> <span className="muted">({holder.empCode} · {holder.department?.name})</span></p>
                <p className="muted small">Since {fmtDate(a.currentAssignment.assignedAt)}{a.currentAssignment.expectedReturn && <> · expected back {fmtDate(a.currentAssignment.expectedReturn)}</>}</p>
              </>
            ) : <p className="muted">Not assigned to anyone ({label(a.status)}).</p>}
          </Box>
          <Box>
            <h2>Details</h2>
            <dl className="kv">
              <dt>Category</dt><dd>{a.category.name}</dd>
              <dt>Brand / model</dt><dd>{[a.brand, a.model].filter(Boolean).join(' ') || '—'}</dd>
              <dt>Serial number</dt><dd>{a.serialNumber || '—'}</dd>
              <dt>Condition</dt><dd><Badge value={a.condition} /></dd>
              <dt>Purchase</dt><dd>{fmtDate(a.purchaseDate)} · {money(a.purchaseCost)}</dd>
              <dt>Warranty expiry</dt><dd>{fmtDate(a.warrantyExpiry)} {a.warrantyExpiry && new Date(a.warrantyExpiry) < new Date() && <span className="badge red">Expired</span>}</dd>
              <dt>Vendor</dt><dd>{a.vendor || '—'}</dd>
              <dt>Description</dt><dd>{a.description || '—'}</dd>
              <dt>Created</dt><dd>{fmtDateTime(a.createdAt)}</dd>
            </dl>
            {a.image && <div style={{ marginTop: 10, maxWidth: 260 }}><SecureImage name={a.image} alt={a.name} /></div>}
          </Box>
          <div><h2>History</h2>{hist.isLoading ? <Loading /> : <Timeline logs={hist.data ?? []} />}</div>
        </div>
        <Box color="purple" className="qr-box print-area">
          <h2><QrCode size={15} /> Permanent QR</h2>
          <QRCodeSVG id="asset-qr" value={url} size={190} marginSize={2} level="M" />
          <p className="mono" style={{ margin: '6px 0 0', fontWeight: 700 }}>{a.assetCode}</p>
          <p className="small">{a.name}</p>
          <p className="muted small no-print" style={{ wordBreak: 'break-all' }}>{url}</p>
          <div className="no-print" style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => downloadQr('asset-qr', a.assetCode, 'png')}>PNG</button>
            <button className="btn" onClick={() => downloadQr('asset-qr', a.assetCode, 'svg')}>SVG</button>
            <button className="btn" onClick={printArea}><Printer size={14} />Print sticker</button>
          </div>
        </Box>
      </div>
      {modal === 'edit' && <AssetForm asset={a} onClose={() => setModal(null)} />}
      {modal === 'reassign' && <ReassignModal asset={a} onClose={() => setModal(null)} />}
      {modal === 'status' && <StatusModal asset={a} onClose={() => setModal(null)} />}
      {modal === 'archive' && <Confirm title="Archive asset" danger confirmText="Archive" busy={archive.isPending} onYes={() => archive.mutate()} onClose={() => setModal(null)}
        text={<>Archive <b>{a.assetCode}</b>? It disappears from lists and can no longer be assigned. Its history is kept and you can restore it later.</>} />}
    </>
  );
}
