import { useQuery } from '@tanstack/react-query';
import { api } from '../api';

export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api.get<Record<string, string>>('/settings'), staleTime: 60_000 });

/** URL stored in an asset QR. Base can be set in Settings so printed stickers keep working after a domain move. */
export const scanUrl = (settings: Record<string, string> | undefined, kind: 'scan' | 'e', token: string) =>
  `${(settings?.qr_base_url || window.location.origin).replace(/\/$/, '')}/${kind}/${token}`;

export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const money = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
