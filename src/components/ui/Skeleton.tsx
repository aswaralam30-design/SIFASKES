import React from 'react';

export const WorkspaceSkeleton: React.FC = () => {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Memuat data ruang kerja">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-72 bg-slate-200/70 dark:bg-white/10 rounded-lg" />
          <div className="h-4 w-96 max-w-full bg-slate-200/50 dark:bg-white/[0.06] rounded-md" />
        </div>
        <div className="h-10 w-44 bg-slate-200/70 dark:bg-white/10 rounded-xl" />
      </div>

      <div className="glass-panel p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <div className="h-3 w-24 bg-slate-200/60 dark:bg-white/10 rounded" />
            <div className="h-9 bg-slate-100/70 dark:bg-white/[0.05] rounded-xl border border-slate-200/60 dark:border-white/10" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="glass-stat-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-3 w-20 bg-slate-200/60 dark:bg-white/10 rounded" />
              <div className="w-8 h-8 rounded-lg bg-slate-200/60 dark:bg-white/[0.08]" />
            </div>
            <div className="h-7 w-14 bg-slate-200/70 dark:bg-white/10 rounded" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 glass-panel p-5 h-72" />
        <div className="lg:col-span-5 glass-panel p-5 h-72" />
      </div>
    </div>
  );
};
