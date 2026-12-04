'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

export default function SystemStatusBanner() {
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/system/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setMaintenanceMode(Boolean(data.maintenance_mode));
        setMaintenanceMessage(String(data.maintenance_message || '').trim());
      })
      .catch(() => {
        // Non-fatal: default to no banner
      });
    return () => {
      active = false;
    };
  }, []);

  if (!maintenanceMode) return null;

  return (
    <div
      data-testid="system-maintenance-banner"
      role="status"
      className="bg-amber-500/15 border-b border-amber-500/35 px-4 py-2 text-xs text-amber-200 flex items-center justify-center gap-2 text-center"
    >
      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>
        {maintenanceMessage ||
          'Scheduled maintenance is currently in progress. Some live sync or AI actions may be temporarily limited.'}
      </span>
    </div>
  );
}
