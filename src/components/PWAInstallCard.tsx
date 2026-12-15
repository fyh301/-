import { useState } from 'react';
import { CheckCircle2, Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallCard() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return (
      <section className="frost-card rounded-3xl p-5 flex items-center gap-3.5">
        <div className="w-10 h-10 rounded-2xl bg-[#E8F8EE] dark:bg-[#16A34A]/20 text-[#16A34A] dark:text-[#34D399] flex items-center justify-center shrink-0">
          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-0.5">
          <h2 className="text-sm font-bold text-[#101828] dark:text-[#F0F6FC]">
            已安装「永恒相册」到主屏幕
          </h2>
          <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">
            当前正以独立全屏 App 模式运行，支持离线打开与本地导入整理。
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="frost-card rounded-3xl p-5 md:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#E8F2FF] dark:bg-[#1677FF]/20 text-[#1677FF] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#101828] dark:text-[#F0F6FC]">
              安装「永恒相册」到安卓手机
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2] leading-relaxed">
              支持以独立全屏 App 形态安装到手机桌面，无需应用商店即可离线启动并导入相册照片测试。
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {isInstallable ? (
            <button
              type="button"
              onClick={() => {
                void install();
              }}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#1677FF] hover:bg-[#0E64DE] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>一键安装到桌面</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowGuide((prev) => !prev)}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#EEF3F9] dark:bg-white/10 hover:bg-[#E2EBF5] dark:hover:bg-white/15 text-[#101828] dark:text-[#F0F6FC] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#1677FF]" aria-hidden="true" />
              <span>{showGuide ? '收起安装步骤' : '查看安装步骤'}</span>
            </button>
          )}
        </div>
      </div>

      {showGuide && (
        <div className="rounded-2xl bg-white/75 dark:bg-white/5 border border-[#DCE6F2] dark:border-white/10 p-4 text-xs text-[#344054] dark:text-[#D0D7DE] space-y-2 leading-relaxed">
          {isIOS ? (
            <>
              <p className="font-semibold text-[#101828] dark:text-white">
                iPhone / iPad (Safari)：
              </p>
              <p>1. 点击底部工具栏的「分享」图标。</p>
              <p>2. 向下滑动并选择「添加到主屏幕」，点击「添加」即可。</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-[#101828] dark:text-white">
                安卓手机（推荐 Chrome 或 Edge 浏览器）：
              </p>
              <p>1. 在安卓手机浏览器中打开本应用链接。</p>
              <p>
                2. 点击右上角「⋮」菜单，选择「安装应用」或「添加到主屏幕」。
              </p>
              <p>
                3. 安装后桌面会出现「永恒相册」图标，点击即可全屏独立运行，并可点击右上角「导入媒体」测试整理与批量压缩本机照片/视频。
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
