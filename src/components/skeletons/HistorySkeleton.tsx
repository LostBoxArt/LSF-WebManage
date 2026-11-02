import React from 'react';

export const HistorySkeleton: React.FC = () => {
  return (
    <div className="space-y-3">
      {/* History header skeleton */}
      <div className="flex items-center justify-between mb-4">
        <div className="skeleton h-5 w-32" />
        <div className="skeleton h-4 w-24" />
      </div>

      {/* History entries skeleton */}
      <div className="space-y-2">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="bg-enterprise-700/30 light:bg-enterprise-light-700/30 p-3 rounded-lg">
            <div className="flex items-start justify-between">
              <div className="space-y-2 flex-1">
                <div className="flex items-center space-x-2">
                  <div className="skeleton h-4 w-16" />
                  <div className="skeleton h-4 w-20" />
                </div>
                <div className="skeleton h-4 w-48" />
                <div className="skeleton h-3 w-32" />
              </div>
              <div className="skeleton h-6 w-16 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};