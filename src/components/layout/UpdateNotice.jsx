import React, { useEffect } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { FullScreenLoader } from '../ui/MeridianLoader';
import { useToast } from '../ui/Toast';
import { applyUpdate, justUpdated, useAppUpdate, watchForUpdates } from '../../lib/appUpdate';

/** Mounted once in App: looks for new versions and shows the themed screen while one loads. */
export function AppUpdates() {
  const { phase } = useAppUpdate();
  const addToast = useToast();

  useEffect(() => {
    if (justUpdated()) addToast({ title: 'Update complete', message: 'You’re using the latest version of Meridian.' }, 'success');
    return watchForUpdates();
  }, [addToast]);

  return phase === 'updating' ? <FullScreenLoader text="Updating Meridian" /> : null;
}

/**
 * "Update available" bar. It can't be closed, only updated, so it takes its own
 * space at the top of the layout instead of covering part of the page.
 */
export default function UpdateNotice() {
  const { available, phase } = useAppUpdate();
  if (!available) return null;
  return (
    <div className="relative z-10 shrink-0 flex items-center gap-3 px-4 lg:px-6 pt-2.5 pb-3 text-white animate-fade-in" style={{ background: 'var(--gradient-hero)' }}>
      <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: 'var(--gradient-underline)' }} aria-hidden="true" />
      <span className="grid place-items-center w-9 h-9 rounded-xl bg-primrose text-primary-ink shrink-0"><RefreshCw size={17} aria-hidden="true" /></span>
      <p role="alert" className="min-w-0 flex-1 text-[12.5px] leading-snug text-white/80">
        <strong className="block text-[13.5px] font-bold text-white">Update available</strong>
        Finish what you’re doing, then click Update now.
      </p>
      <button
        type="button"
        onClick={applyUpdate}
        disabled={phase !== 'idle'}
        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primrose text-primary-ink text-[13px] font-bold hover:brightness-105 active:scale-95 transition disabled:opacity-70"
      >
        {phase === 'idle' ? 'Update now' : <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving…</>}
      </button>
    </div>
  );
}
