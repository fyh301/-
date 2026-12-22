import { ArrowDownUp, Hand, Settings, Sparkles } from 'lucide-react';
import type { NavTab } from '../types/photo';

interface MobileBottomBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

const MOBILE_TABS: Array<{
  id: NavTab;
  label: string;
  Icon: typeof Hand;
}> = [
  { id: 'organize', label: '整理', Icon: Hand },
  { id: 'smart', label: '智能清理', Icon: Sparkles },
  { id: 'compress', label: '压缩', Icon: ArrowDownUp },
  { id: 'settings', label: '设置', Icon: Settings },
];

export function MobileBottomBar({
  activeTab,
  onSelectTab,
}: MobileBottomBarProps) {
  return (
    <div className="md:hidden fixed left-3 right-3 z-40 pointer-events-none bottom-[max(0.875rem,calc(env(safe-area-inset-bottom)+0.5rem))]">
      <nav
        aria-label="底部导航"
        className="pointer-events-auto max-w-md mx-auto h-14 px-1.5 rounded-full theme-bottom-bar backdrop-blur-xl transition-colors"
      >
        <div className="grid grid-cols-4 h-full items-center gap-1">
          {MOBILE_TABS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(id)}
                className={`flex flex-col items-center justify-center min-h-[44px] rounded-full transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] ${
                  isActive
                    ? 'bg-[#E9F2FF] dark:bg-[#1677FF]/20 text-[#1677FF] theme-tab-active'
                    : 'text-[#475467] dark:text-[#9AA6B2]'
                }`}
              >
                <Icon
                  className="w-[20px] h-[20px]"
                  strokeWidth={isActive ? 2.2 : 1.75}
                  aria-hidden="true"
                />
                <span className="text-[10px] font-semibold leading-tight mt-0.5 whitespace-nowrap">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
