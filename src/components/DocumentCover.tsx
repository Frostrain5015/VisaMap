import { useState } from 'react';
import type { PassportType } from '../domain';
import { Presence } from './Motion';

const covers: Record<PassportType, { src: string; label: string }> = {
  ordinary: { src: '/document-covers/ordinary.webp', label: '中国护照' },
  hksar: { src: '/document-covers/hksar.webp', label: '香港特区护照' },
  hkmo: { src: '/document-covers/hkmo.webp', label: '港澳通行证' },
};

export function DocumentCover({ type, residence }: { type: PassportType; residence: boolean }) {
  return <CoverImage key={type} type={type} residence={residence} />;
}

function CoverImage({ type, residence }: { type: PassportType; residence: boolean }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const cover = covers[type];
  return (
    <span className="document-cover-stage" data-state={state} data-type={type}>
      {state !== 'failed' && (
        <img
          src={cover.src}
          alt=""
          decoding="async"
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
        />
      )}
      {state !== 'ready' && (
        <span className="document-cover-placeholder">{state === 'failed' ? cover.label : ''}</span>
      )}
      <Presence show={residence} className="residence-ribbon-presence">
        <span className="residence-ribbon">常驻地</span>
      </Presence>
    </span>
  );
}
