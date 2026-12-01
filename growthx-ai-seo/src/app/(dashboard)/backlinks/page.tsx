import { Suspense } from 'react';
import { BacklinkWorkspace } from '@/components/backlinks/backlink-workspace';

export default function BacklinksPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-brand-500">Loading Backlink Intelligence…</p>}>
      <BacklinkWorkspace />
    </Suspense>
  );
}
