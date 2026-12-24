import { useEffect, useState } from 'react';
import { api } from '../api';

/** Uploaded files are behind login, so they are fetched with the token and shown from a blob URL. */
export function SecureImage({ name, alt, style }: { name?: string | null; alt: string; style?: React.CSSProperties }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!name) return;
    let url: string;
    api.blobUrl(`/files/${name}`).then((u) => { url = u; setSrc(u); }).catch(() => setSrc(undefined));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [name]);
  if (!name || !src) return null;
  return <img src={src} alt={alt} style={{ maxWidth: '100%', borderRadius: 3, ...style }} />;
}
