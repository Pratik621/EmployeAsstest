import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, Pencil, QrCode, PackagePlus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Box, Empty, ErrorState, Loading, Table } from '../components/ui';
import { SecureImage } from '../components/SecureImage';
import { fmtDate, scanUrl, useSettings } from '../lib/settings';
import { downloadQr, printArea } from '../lib/qr';
import { EmployeeForm } from './Employees';

export default function EmployeeDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const settings = useSettings();
  const [tab, setTab] = useState<'assets' | 'history'>('assets');
  const [editing, setEditing] = useState(false);
  const emp = useQuery({ queryKey: ['employee', id], queryFn: () => api.get(`/employees/${id}`) });
  const assets = useQuery({ queryKey: ['employee-assets', id], queryFn: () => api.get(`/employees/${id}/assets`) });
  const hist = useQuery({ queryKey: ['employee-history', id], queryFn: () => api.get(`/employees/${id}/history`), enabled: tab === 'history' });
  if (emp.isLoading) return <Loading />;
  if (emp.error) return <ErrorState error={emp.error} />;
  const e = emp.data;
  const url = e.qrToken ? scanUrl(settings.data, 'e', e.qrToken) : '';

  return (
    <>
      <div className="page-head">
        <h1>{e.name} <span className="muted">· {e.empCode}</span></h1>
        <div className="actions">
          {e.clearance && can('clearance:read') && <Link className="btn" to={`/clearance/${e.id}`}>Exit clearance</Link>}
          {can('assignments:write') && e.status === 'ACTIVE' && <Link className="btn primary" to={`/assign?employeeId=${e.id}`}><PackagePlus size={15} />Assign assets</Link>}
          {can('employees:write') && <button className="btn" onClick={() => setEditing(true)}><Pencil size={15} />Edit</button>}
        </div>
      </div>
      <div className="stats">
        <Box className="stat"><div className="num">{e.stats.current}</div><div className="lbl">Currently assigned</div></Box>
        <Box className="stat"><div className="num">{e.stats.totalAssigned}</div><div className="lbl">Total ever assigned</div></Box>
        <Box color="green" className="stat"><div className="num">{e.stats.returned}</div><div className="lbl">Returned</div></Box>
        <Box color={e.stats.pending ? 'orange' : 'grey'} className="stat"><div className="num">{e.stats.pending}</div><div className="lbl">Pending returns</div></Box>
      </div>
      <div className="two-col">
        <div className="stack">
          <Box>
            <h2>Employee information</h2>
            {e.profileImage && <div style={{ marginBottom: 10, maxWidth: 110 }}><SecureImage name={e.profileImage} alt={e.name} /></div>}
            <dl className="kv">
              <dt>Status</dt><dd><Badge value={e.status} /></dd>
              <dt>Email</dt><dd>{e.email}</dd>
              <dt>Phone</dt><dd>{e.phone || '—'}</dd>
              <dt>Department</dt><dd>{e.department.name}</dd>
              <dt>Designation</dt><dd>{e.designation || '—'}</dd>
              <dt>Joining date</dt><dd>{fmtDate(e.joiningDate)}</dd>
              <dt>Reporting manager</dt><dd>{e.manager ? <Link to={`/employees/${e.manager.id}`}>{e.manager.name}</Link> : '—'}</dd>
            </dl>
          </Box>
          <div>
            <div className="tabs"><button className={tab === 'assets' ? 'on' : ''} onClick={() => setTab('assets')}>Current assets</button><button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Assignment history</button></div>
            <Box className="flush">
              {tab === 'assets' ? (
                <Table rows={assets.data} loading={assets.isLoading} emptyText="No assets assigned" cols={[
                  { key: 'assetCode', label: 'Asset ID', render: (r: any) => <Link className="mono" to={`/assets/${r.asset.id}`}>{r.asset.assetCode}</Link> },
                  { key: 'name', label: 'Asset', render: (r: any) => r.asset.name },
                  { key: 'serial', label: 'Serial', render: (r: any) => r.asset.serialNumber ?? '—' },
                  { key: 'assignedAt', label: 'Assigned', render: (r: any) => fmtDate(r.assignedAt) },
                  { key: 'expectedReturn', label: 'Expected return', render: (r: any) => fmtDate(r.expectedReturn) },
                  { key: 'x', label: '', render: (r: any) => can('returns:write') ? <Link className="btn" to={`/return?assignmentId=${r.id}`}>Return</Link> : null },
                ]} />
              ) : (
                <Table rows={hist.data} loading={hist.isLoading} error={hist.error} emptyText="No history yet" cols={[
                  { key: 'assetCode', label: 'Asset ID', render: (r: any) => <Link className="mono" to={`/assets/${r.asset.id}`}>{r.asset.assetCode}</Link> },
                  { key: 'name', label: 'Asset', render: (r: any) => r.asset.name },
                  { key: 'assignedAt', label: 'Assigned', render: (r: any) => fmtDate(r.assignedAt) },
                  { key: 'returnedAt', label: 'Returned', render: (r: any) => fmtDate(r.returnedAt) },
                  { key: 'condition', label: 'Return outcome', render: (r: any) => (r.return ? <Badge value={r.return.outcome} /> : <Badge value="ACTIVE" />) },
                  { key: 'by', label: 'Assigned by', render: (r: any) => r.assignedBy.name },
                ]} />
              )}
            </Box>
          </div>
        </div>
        <div>
          {url ? (
            <Box color="purple" className="qr-box print-area">
              <h2><QrCode size={15} /> Employee QR</h2>
              <QRCodeSVG id="emp-qr" value={url} size={170} marginSize={2} />
              <p className="mono">{e.empCode}</p>
              <p className="muted small">Shows this profile and current assets after sign-in. No data is stored in the QR.</p>
              <div className="actions no-print" style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button className="btn" onClick={() => downloadQr('emp-qr', `employee-${e.empCode}`, 'png')}>PNG</button>
                <button className="btn" onClick={() => downloadQr('emp-qr', `employee-${e.empCode}`, 'svg')}>SVG</button>
                <button className="btn" onClick={printArea}><Printer size={14} />Print</button>
              </div>
            </Box>
          ) : <Box color="grey"><Empty text="Employee QR is available to HR and IT only" /></Box>}
        </div>
      </div>
      {editing && <EmployeeForm employee={e} onClose={() => setEditing(false)} />}
    </>
  );
}
