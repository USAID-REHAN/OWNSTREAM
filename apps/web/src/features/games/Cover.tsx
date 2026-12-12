import { useState } from 'react';
import { Icon } from '@/ui/Icon';

/** The cover picture, or a plain tile when there is none or it does not load. */
export function Cover({ url, title }: { url: string | null; title: string }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) {
    return (
      <div className="grid aspect-video w-full place-items-center bg-field text-muted" role="img" aria-label={`No cover for ${title}`}>
        <Icon name="games" size={40} />
      </div>
    );
  }
  return <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="aspect-video w-full object-cover" />;
}
