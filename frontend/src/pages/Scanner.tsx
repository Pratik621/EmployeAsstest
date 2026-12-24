import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api';
import { AssetPicker, Box, ErrorState, Loading } from '../components/ui';

/** Pulls the token out of a scanned URL like https://host/scan/TOKEN or /e/TOKEN. */
function route(text: string) {
  const m = text.match(/\/(scan|e)\/([A-Za-z0-9_-]{20,})/);
  return m ? `/${m[1]}/${m[2]}` : null;
}

export default function Scanner() {
  const nav = useNavigate();
  const scanner = useRef<Html5Qrcode | null>(null);
  const [running, setRunning] = useState(false);
  const [denied, setDenied] = useState('');
  const [manual, setManual] = useState<any>(null);

  const stop = async () => {
    const s = scanner.current;
    scanner.current = null;
    if (s) { try { await s.stop(); s.clear(); } catch { /* already stopped */ } }
    setRunning(false);
  };

  const start = async () => {
    setDenied('');
    try {
      const s = new Html5Qrcode('qr-reader');
      scanner.current = s;
      await s.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (text) => {
          const to = route(text);
          if (!to) return toast.error('This QR code does not belong to this system');
          stop().then(() => nav(to));
        },
        () => {},
      );
      setRunning(true);
    } catch (e) {
      scanner.current = null;
      setDenied('Camera is not available or permission was denied. Use the search box below instead.');
    }
  };

  useEffect(() => () => { void stop(); }, []);
  useEffect(() => { if (manual) nav(`/assets/${manual.id}`); }, [manual]);

  return (
    <>
      <div className="page-head"><h1>QR scanner</h1></div>
      <div className="two-col">
        <Box>
          <h2>Scan with camera</h2>
          <div id="qr-reader" />
          {!running && <p className="muted" style={{ textAlign: 'center' }}>Point the camera at an asset sticker. Works on phones and laptops.</p>}
          <div style={{ textAlign: 'center', marginTop: 10 }}>
            {running
              ? <button className="btn" onClick={stop}><CameraOff size={15} />Stop camera</button>
              : <button className="btn primary" onClick={start}><Camera size={15} />Start camera</button>}
          </div>
          {denied && <div className="box orange alert" style={{ marginTop: 12 }}>{denied}</div>}
        </Box>
        <Box color="green">
          <h2>Find by Asset ID</h2>
          <p className="muted small">Fallback when the camera is unavailable or the sticker is damaged. Search by Asset ID (LAP-0001), serial number or name.</p>
          <AssetPicker value={null} onPick={setManual} />
        </Box>
      </div>
    </>
  );
}

/** Target of an asset QR: /scan/:token  → resolves token server-side (login required) and opens the asset page. */
export function AssetScan() {
  const { token } = useParams();
  const nav = useNavigate();
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    api.get(`/assets/scan/${token}`).then((a) => nav(`/assets/${a.id}`, { replace: true })).catch(setErr);
  }, [token]);
  return err ? <ErrorState error={err} /> : <Loading />;
}

/** Target of an employee QR: /e/:token (HR / IT only). */
export function EmployeeScan() {
  const { token } = useParams();
  const nav = useNavigate();
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    api.get(`/employees/scan/${token}`).then((e) => nav(`/employees/${e.id}`, { replace: true })).catch(setErr);
  }, [token]);
  return err ? <ErrorState error={err} /> : <Loading />;
}
