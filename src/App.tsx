import React, { useState } from 'react';
import { Layers, Sparkles, UserRound } from 'lucide-react';
import { DepthInspectorView } from './components/DepthInspectorView';
import { FlowCardView } from './components/FlowCardView';
import { Live2DPuppetView } from './components/Live2DPuppetView';

type StudioTab = 'preview' | 'flowcard' | 'live2d';

const TABS: Array<{
  id: StudioTab;
  cmd: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'preview', cmd: 'preview', label: '深度/法线验货台', icon: Layers },
  { id: 'flowcard', cmd: 'flowcard', label: '实体流麻收藏卡', icon: Sparkles },
  { id: 'live2d', cmd: 'live2d', label: 'Live2D 演出人偶', icon: UserRound },
];

function getInitialTab(): StudioTab {
  if (typeof window === 'undefined') return 'preview';
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param === 'flowcard' || param === 'live2d' || param === 'preview') return param;
  return 'preview';
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<StudioTab>(getInitialTab);

  return (
    <div className="min-h-[100svh] lg:h-[100svh] lg:overflow-hidden flex flex-col">
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-4 lg:px-6 py-2.5 border-b border-white/10 bg-[#10121acc] backdrop-blur-sm">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-3.5 h-3.5 rotate-45 border border-[#d9a679] bg-[#67404744] grid place-items-center shrink-0"
          >
            <span className="w-1 h-1 bg-[#eac7a8]" />
          </span>
          <span className="font-semibold tracking-wide text-sm text-[#ece8df]">
            layered-25d-studio
          </span>
          <span className="hidden sm:inline-block font-mono-tech text-[10px] px-2 py-0.5 rounded bg-[#d9a67928] text-[#d9a679] border border-[#d9a67944] uppercase tracking-widest">
            2.5D Pipeline Workbench
          </span>
        </div>

        <nav
          aria-label="2.5D 制作管线切换"
          role="tablist"
          className="w-full sm:w-auto grid grid-cols-3 sm:flex items-center gap-1.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs border transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  selected
                    ? 'bg-[#34261e] border-[#d9a679] text-[#ffe7cf] font-medium'
                    : 'bg-[#151720] border-white/10 text-[#cfd4e0] hover:border-[#d9a679]/70 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0 hidden xs:inline-block sm:inline-block" />
                <span className="truncate">{tab.label}</span>
                <span className="hidden md:inline font-mono-tech text-[10px] opacity-70">{tab.cmd}</span>
              </button>
            );
          })}
        </nav>
        <a
          href="./blender/"
          className="inline-flex items-center gap-1.5 rounded-md border border-[#d9a67955] bg-[#231d1a] px-3 py-1.5 text-xs text-[#f8ddc1] hover:border-[#d9a679] focus-visible:outline focus-visible:outline-[#d9a679]"
        >
          导入 Blender 角色
        </a>
      </header>

      <main className="flex-1 flex flex-col min-h-0 lg:overflow-hidden">
        {activeTab === 'preview' && <DepthInspectorView />}
        {activeTab === 'flowcard' && <FlowCardView />}
        {activeTab === 'live2d' && <Live2DPuppetView />}
      </main>

      <footer className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 lg:px-6 py-2 border-t border-white/10 bg-[#0d0f15] font-mono-tech text-[11px] text-[#9aa0b2]">
        <span>layered-25d-studio · 纯本地离线 2.5D 分层立绘工作台</span>
        <span>
          {activeTab === 'preview' && '快捷键: 1-5 切通道 · F 手电筒 · R 复位'}
          {activeTab === 'flowcard' && '快捷键: Space/F 翻面 · S 轻摇 · R 复位 · P 暂停 · 方向键倾斜'}
          {activeTab === 'live2d' && '120 Hz 发束阻尼求解 · 8-bit RGBA 分组 PSD 导出'}
        </span>
      </footer>
    </div>
  );
};

export default App;
