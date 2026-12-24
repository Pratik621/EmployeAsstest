import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Download, Printer } from 'lucide-react';
import { api } from '../api';
import { Box, ErrorState, Loading } from '../components/ui';
import { scanUrl, useSettings } from '../lib/settings';
import { stickerSheet } from '../lib/pdf';

export default function Stickers() {
  const [sp] = useSearchParams();
  const ids = sp.get('ids') ?? '';
  const settings = useSettings();
  const q = useQuery({ queryKey: ['stickers', ids], queryFn: () => api.get(`/assets?ids=${ids}&pageSize=200`), enabled: !!ids });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} />;
  const items = (q.data?.data ?? []).map((a: any) => ({ assetCode: a.assetCode, name: a.name, url: scanUrl(settings.data, 'scan', a.qrToken) }));
  return (
    <>
      <div className="page-head">
        <h1>QR stickers ({items.length})</h1>
        <div className="actions">
          <button className="btn" onClick={() => stickerSheet(items)}><Download size={15} />Download PDF sheet</button>
          <button className="btn primary" onClick={() => window.print()}><Printer size={15} />Print</button>
        </div>
      </div>
      <Box color="grey" className="no-print alert"><span className="small">PDF sheet: A4, 3 × 8 stickers per page. Each QR opens the asset after sign-in and never changes.</span></Box>
      <div className="stickers">
        {items.map((s: any) => (
          <div className="sticker" key={s.assetCode}>
            <QRCodeSVG value={s.url} size={120} marginSize={1} />
            <div className="code">{s.assetCode}</div><div className="nm">{s.name}</div>
          </div>
        ))}
      </div>
    </>
  );
}
