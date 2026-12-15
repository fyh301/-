import { Infinity as InfinityIcon, Upload } from 'lucide-react';
import type { NavTab } from '../types/photo';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onTriggerImport: () => void;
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
  onTriggerImport,
}: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 h-13 md:h-16 theme-header backdrop-blur-xl transition-colors">
      <div className="max-w-7xl mx-auto h-full px-4 md:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('organize')}
          className="inline-flex items-center gap-2 min-h-[40px] text-base md:text-lg font-bold tracking-tight text-[#101828] dark:text-[#F0F6FC] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] rounded-md"
        >
          <InfinityIcon className="w-5 h-5 text-[#1677FF] theme-brand-accent transition-colors" aria-hidden="true" />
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

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onTriggerImport}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 md:px-4 py-1.5 md:py-2 text-xs md:text-sm font-semibold text-white bg-[#1677FF] hover:bg-[#0E64DE] theme-primary-btn active:scale-[0.98] rounded-full md:rounded-xl transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF]"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>导入媒体</span>
          </button>
        </div>
      </div>
    </header>
  );
}
