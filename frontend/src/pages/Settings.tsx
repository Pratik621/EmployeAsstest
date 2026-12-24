import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../api';
import { Box, Field } from '../components/ui';
import { useSettings } from '../lib/settings';

export default function Settings() {
  const qc = useQueryClient();
  const { data } = useSettings();
  const [v, setV] = useState<Record<string, string>>({});
  useEffect(() => { if (data) setV(data); }, [data]);
  const save = useMutation({
    mutationFn: () => api.put('/settings', { company_name: v.company_name, qr_base_url: v.qr_base_url ?? '', handover_terms: v.handover_terms }),
    onSuccess: () => { toast.success('Settings saved'); qc.invalidateQueries({ queryKey: ['settings'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
  const set = (k: string) => (e: React.ChangeEvent<any>) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <>
      <div className="page-head"><h1>Settings</h1></div>
      <div className="two-col">
        <Box>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Company name (shown on PDFs)"><input value={v.company_name ?? ''} onChange={set('company_name')} /></Field>
            <Field label="Public base URL used inside QR codes"><input value={v.qr_base_url ?? ''} onChange={set('qr_base_url')} placeholder="https://assets.yourcompany.com" /></Field>
            <p className="muted small">Leave empty to use the address you opened this app from. Set it before printing stickers, so they keep working on your real domain.</p>
            <Field label="Handover receipt terms and conditions"><textarea style={{ minHeight: 160 }} value={v.handover_terms ?? ''} onChange={set('handover_terms')} /></Field>
            <button className="btn primary" disabled={save.isPending}>Save settings</button>
          </form>
        </Box>
        <Box color="orange">
          <h2>Before printing stickers</h2>
          <p className="small">A QR code contains only the address + a random token. If the base URL later changes, old stickers stop opening. Decide the final address first.</p>
        </Box>
      </div>
    </>
  );
}
