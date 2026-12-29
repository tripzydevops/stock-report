'use client';

import React from 'react';
import {
  Home,
  Radar,
  Crosshair,
  Activity,
  Bookmark,
  Briefcase,
  Droplets,
  TrendingUp,
  Landmark,
  Zap,
  GitCompareArrows,
  BarChart3,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import type { NavIconName } from '../config/navigation';

interface NavIconProps {
  name: NavIconName;
  className?: string;
  strokeWidth?: number;
}

export default function NavIcon({
  name,
  className = 'w-4 h-4 shrink-0',
  strokeWidth = 1.75,
}: NavIconProps) {
  switch (name) {
    case 'home':
      return <Home className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'radar':
      return <Radar className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'crosshair':
      return <Crosshair className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'activity':
      return <Activity className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'bookmark':
      return <Bookmark className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'briefcase':
      return <Briefcase className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'droplets':
      return <Droplets className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'trending-up':
      return <TrendingUp className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'landmark':
      return <Landmark className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'zap':
      return <Zap className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'git-compare':
      return <GitCompareArrows className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'bar-chart':
      return <BarChart3 className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'book-open':
      return <BookOpen className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
  }
}
