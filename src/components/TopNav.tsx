import { Infinity as InfinityIcon, RefreshCw } from 'lucide-react';
import type { NavTab } from '../types/photo';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isNativeAndroid?: boolean;
  isScanning?: boolean;
  onRescanGallery?: () => void;
  hideOnMobile?: boolean;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'organize', label: '整理' },
  { id: 'smart', label: '智能清理' },
  { id: 'compress', label: '压缩' },
  { id: 'settings', label: '设置' },
];

export function TopNav({
  activeTab,
  onSelectTab,
  isNativeAndroid = false,
  isScanning = false,
  onRescanGallery,
  hideOnMobile = false,
}: TopNavProps) {
  return (
    <header
      className={`sticky top-0 z-30 pt-safe theme-header backdrop-blur-xl transition-colors ${
        hideOnMobile ? 'hidden md:block' : ''
      }`}
    >
      <div className="max-w-7xl mx-auto h-12 md:h-16 px-4 md:px-8 flex items-center justify-between gap-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('organize')}
          className="inline-flex items-center gap-2 min-h-[40px] text-base md:text-lg font-bold tracking-tight text-[#101828] dark:text-[#F0F6FC] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] rounded-md"
        >
          <InfinityIcon
            className="w-5 h-5 text-[#1677FF] theme-brand-accent transition-colors"
            aria-hidden="true"
          />
          <span>永恒相册</span>
        </button>

        {/* Zone 2: 4 concise single-line navigation links (Desktop) */}
        <nav
          aria-label="主导航"
          className="hidden md:flex items-center gap-8 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1677FF] rounded-sm ${
                  isActive
                    ? 'text-[#1677FF] theme-nav-active font-semibold'
                    : 'text-[#526071] dark:text-[#9AA6B2] hover:text-[#101828] dark:hover:text-[#F0F6FC]'
                }`}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#1677FF] theme-nav-underline"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Quiet native gallery sync button on Android only (no manual import button) */}
        <div className="flex items-center shrink-0">
          {isNativeAndroid && onRescanGallery && (
            <button
              type="button"
              onClick={onRescanGallery}
              disabled={isScanning}
              aria-label="刷新本机相册"
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-[#526071] dark:text-[#9AA6B2] hover:text-[#101828] dark:hover:text-white bg-black/[0.04] dark:bg-white/10 rounded-full transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isScanning ? '同步中' : '同步相册'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
