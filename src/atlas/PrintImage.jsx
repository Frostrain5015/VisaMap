import { useEffect, useRef, useState } from 'react';
import { Print } from './art.jsx';
import './prints.css';

const urls = import.meta.glob('./prints/*.svg', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

export function PrintImage({ entry, lazy = false, fallback = null }) {
  const [status, setStatus] = useState('pending');
  const holder = useRef(null);
  const [visible, setVisible] = useState(!lazy || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = holder.current;
    if (visible || !el) return;
    const observer = new IntersectionObserver(
      ([result]) => {
        if (result.isIntersecting) {
          observer.disconnect();
          setVisible(true);
        }
      },
      { rootMargin: '180px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);
  if (entry.key === 'tokyo') return <Print />;
  if (!visible) return <span ref={holder} className="print pending" aria-hidden="true" />;
  const src = urls['./prints/' + entry.key + '.svg'];
  if (status === 'failed' || !src)
    return fallback ?? <span className="printUnavailable">海报暂不可用</span>;
  return (
    <img
      className={'print printImage ' + status}
      src={src}
      alt=""
      draggable={false}
      fetchPriority={lazy ? 'low' : 'auto'}
      decoding="async"
      onLoad={() => setStatus('ready')}
      onError={() => setStatus('failed')}
    />
  );
}
