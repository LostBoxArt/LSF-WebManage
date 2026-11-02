import React from 'react';

export const GpuTableSkeleton: React.FC = () => {
  return (
    <div className="space-y-3">
      {/* Table header skeleton */}
      <div className="grid grid-cols-6 gap-4 p-4 bg-enterprise-700/50 light:bg-enterprise-light-700/50 rounded-t-lg">
        <div className="skeleton h-4 w-16" />
        <div className="skeleton h-4 w-12" />
        <div className="skeleton h-4 w-20" />
        <div className="skeleton h-4 w-16" />
        <div className="skeleton h-4 w-16" />
        <div className="skeleton h-4 w-14" />
      </div>
      
      {/* Table rows skeleton */}
      <div className="space-y-2">
        {[...Array(8)].map((_, i) => (
          <div key={i} className="grid grid-cols-6 gap-4 p-4 bg-enterprise-800/30 light:bg-white/50 rounded">
            <div className="skeleton h-4 w-20" />
            <div className="skeleton h-4 w-8" />
            <div className="skeleton h-4 w-12" />
            <div className="skeleton h-4 w-16" />
            <div className="skeleton h-4 w-16" />
            <div className="skeleton h-4 w-10" />
          </div>
        ))}
      </div>
    </div>
  );
};