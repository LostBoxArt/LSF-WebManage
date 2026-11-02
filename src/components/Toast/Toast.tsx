import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export interface ToastProps {
  id: string;
  title: string;
  description?: string;
  type: 'success' | 'error' | 'warning' | 'info';
  duration?: number;
  onClose: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({
  id,
  title,
  description,
  type,
  duration = 5000,
  onClose,
}) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose(id);
    }, duration);

    return () => clearTimeout(timer);
  }, [id, duration, onClose]);

  const icons = {
    success: '✓',
    error: '✕',
    warning: '⚠',
    info: 'ℹ',
  };

  const colors = {
    success: 'bg-status-success/10 border-status-success/20 text-status-success',
    error: 'bg-status-error/10 border-status-error/20 text-status-error',
    warning: 'bg-status-warning/10 border-status-warning/20 text-status-warning',
    info: 'bg-enterprise-500/10 border-enterprise-500/20 text-enterprise-500',
  };

  return (
    <div className={`toast ${colors[type]}`}>
      <span className="text-lg">{icons[type]}</span>
      <div className="flex-1">
        <h3 className="font-medium">{title}</h3>
        {description && <p className="text-sm opacity-80">{description}</p>}
      </div>
      <button
        onClick={() => onClose(id)}
        className="p-1 rounded-full hover:bg-enterprise-600/50 transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};