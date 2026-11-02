import React from 'react';

export const JobsTableSkeleton: React.FC = () => {
  return (
    <div className="space-y-3">
      {/* Jobs table header skeleton */}
      <div className="grid grid-cols-5 gap-4 p-4 bg-enterprise-700/50 light:bg-enterprise-light-700/50 rounded-t-lg">
        <div className="skeleton h-4 w-16" />
        <div className="skeleton h-4 w-20" />
        <div className="skeleton h-4 w-14" />
        <div className="skeleton h-4 w-18" />
        <div className="skeleton h-4 w-16" />
      </div>
      
      {/* Jobs table rows skeleton */}
      <div className="space-y-2">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="grid grid-cols-5 gap-4 p-4 bg-enterprise-800/30 light:bg-white/50 rounded">
            <div className="skeleton h-4 w-12" />
            <div className="skeleton h-4 w-24" />
            <div className="skeleton h-4 w-16" />
            <div className="skeleton h-4 w-20" />
            <div className="skeleton h-4 w-14" />
          </div>
        ))}
      </div>
      
      {/* Summary footer skeleton */}
      <div className="mt-4 p-3 bg-enterprise-700/30 light:bg-enterprise-light-700/30 rounded-b-lg">
        <div className="flex justify-between items-center">
          <div className="skeleton h-4 w-32" />
          <div className="skeleton h-4 w-24" />
        </div>
      </div>
    </div>
  );
};