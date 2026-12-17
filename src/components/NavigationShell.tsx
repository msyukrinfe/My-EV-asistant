import React from 'react';
import {
  BookOpen,
  Car,
  History,
  MessageSquare,
  Settings,
} from 'lucide-react';
import type { NavTab } from '../types';

interface NavigationShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'AI Chat', shortLabel: 'แชท EVO', icon: MessageSquare },
  { id: 'car', label: 'My Car', shortLabel: 'รถของฉัน', icon: Car },
  { id: 'knowledge', label: 'Knowledge Base', shortLabel: 'คู่มือรถ', icon: BookOpen },
  { id: 'history', label: 'History', shortLabel: 'ประวัติ', icon: History },
  { id: 'settings', label: 'Settings', shortLabel: 'ตั้งค่า', icon: Settings },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  onSelectTab,
  children,
}) => {
  return (
    <div className="relative z-10 flex h-dvh w-full overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#00E5FF]/15 bg-[#050B28]/90 backdrop-blur-xl lg:flex">
        <div className="flex items-center gap-3 border-b border-[#00E5FF]/15 px-5 py-4">
          <img
            src="/icon-192.png"
            alt="My EV Assistant"
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-xl border border-[#00E5FF]/30 object-cover"
          />
          <div className="min-w-0">
            <p className="font-display truncate text-sm font-bold text-[#F1F6FF]">
              My EV Assistant
            </p>
            <p className="truncate text-[11px] text-[#00E5FF]">EVO Command</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1.5 p-3" aria-label="เมนูหลัก">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'border border-[#00E5FF]/35 bg-[#0B2474]/60 text-[#00E5FF]'
                    : 'text-[#F1F6FF]/75 hover:bg-[#F1F6FF]/5 hover:text-[#F1F6FF]'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#00E5FF]/10 px-5 py-3 text-[11px] text-[#F1F6FF]/45">
          EVO Intelligent Companion · v1.0
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden pb-[calc(64px+env(safe-area-inset-bottom,0px))] lg:pb-0">
        {children}
      </main>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-[#00E5FF]/20 bg-[#050B28]/95 backdrop-blur-lg lg:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  active ? 'text-[#00E5FF]' : 'text-[#F1F6FF]/60 hover:text-[#F1F6FF]'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="max-w-full truncate text-[10px] font-medium tracking-tight">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
