import React from 'react';

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton-shimmer rounded-control ${className}`} />;
}

export function DashboardContentSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Skeleton className="h-9 w-full sm:max-w-sm" />
        <Skeleton className="h-9 w-56" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="bg-fill-subtle border border-border-alpha-14 rounded-item p-4 space-y-3"
          >
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-3 w-32 mt-4" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ServerWorkspaceSkeleton() {
  return (
    <div className="space-y-5 sm:space-y-6" aria-busy="true">
      <div className="pb-4 border-b border-border-alpha-14 space-y-2">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-6 w-56" />
      </div>
      <div className="max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-[420px] w-full" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      </div>
    </div>
  );
}
