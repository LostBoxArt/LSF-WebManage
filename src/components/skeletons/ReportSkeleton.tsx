import React from 'react';

export const ReportSkeleton: React.FC = () => {
  return (
    <div className="space-y-6">
      {/* Report header skeleton */}
      <div className="flex items-center justify-between mb-6">
        <div className="space-y-2">
          <div className="skeleton h-6 w-48" />
          <div className="skeleton h-4 w-32" />
        </div>
        <div className="skeleton h-10 w-24" />
      </div>

      {/* Summary stats skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-enterprise-800/50 light:bg-white/50 p-4 rounded-lg">
            <div className="flex items-center space-x-3">
              <div className="skeleton h-8 w-8 rounded" />
              <div className="space-y-1">
                <div className="skeleton h-4 w-16" />
                <div className="skeleton h-6 w-12" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Table skeleton */}
      <div className="bg-enterprise-800/50 light:bg-white/50 rounded-lg p-4">
        {/* Table header */}
        <div className="grid grid-cols-4 gap-4 pb-3 border-b border-enterprise-600/20 light:border-enterprise-light-600/30">
          <div className="skeleton h-4 w-20" />
          <div className="skeleton h-4 w-16" />
          <div className="skeleton h-4 w-18" />
          <div className="skeleton h-4 w-14" />
        </div>
        
        {/* Table rows */}
        <div className="space-y-3 mt-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="grid grid-cols-4 gap-4">
              <div className="skeleton h-4 w-24" />
              <div className="skeleton h-4 w-12" />
              <div className="skeleton h-4 w-16" />
              <div className="skeleton h-4 w-10" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};