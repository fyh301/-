import { Download, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { UpdateDownloadProgressEvent } from '../native/androidAlbumBridge';
import type { UpdateDecision } from '../utils/updateEngine';
import { formatBytes } from '../utils/photoEngine';

interface UpdatePromptModalProps {
  decision: Extract<UpdateDecision, { kind: 'ota' | 'apk' }>;
  isNativeAndroid: boolean;
  isApplying: boolean;
  progress: UpdateDownloadProgressEvent | null;
  errorMessage: string | null;
  onApply: () => void;
  onClose: () => void;
}

export function UpdatePromptModal({
  decision,
  isNativeAndroid,
  isApplying,
  progress,
  errorMessage,
  onApply,
  onClose,
}: UpdatePromptModalProps) {
  const isOta = decision.kind === 'ota';
  const { manifest, sizeBytes } = decision;
  const percent = progress ? Math.max(0, Math.min(100, progress.percent)) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
      data-testid="update-prompt-modal"
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-5"
      onClick={() => {
        if (!isApplying) onClose();
      }}
    >
      <div
        className="w-full max-w-[360px] rounded-[28px] bg-white/95 dark:bg-[#1B222C]/96 backdrop-blur-2xl border border-white/85 dark:border-white/12 shadow-[0_22px_54px_rgba(16,24,40,0.24)] p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                isOta
                  ? 'bg-[#E8F2FF] dark:bg-[#1677FF]/20 text-[#1677FF]'
                  : 'bg-[#FFF1E6] dark:bg-[#F97316]/20 text-[#EA580C]'
              }`}
            >
              {isOta ? (
                <Sparkles className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Download className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-wide text-[#1677FF] dark:text-[#60A5FA]">
                {isOta ? '在线热更新 · 免重装' : '底层能力升级 · 覆盖安装'}
              </p>
              <h2
                id="update-modal-title"
                className="text-lg font-bold text-[#101828] dark:text-white truncate mt-0.5"
              >
                发现新版本 v{manifest.versionName}
              </h2>
            </div>
          </div>

          {!isApplying && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭更新弹窗"
              className="w-8 h-8 rounded-full bg-black/[0.04] dark:bg-white/10 text-[#526071] dark:text-[#9AA6B2] flex items-center justify-center shrink-0 hover:bg-black/[0.08]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <p className="text-xs leading-relaxed text-[#526071] dark:text-[#9AA6B2]">
          {isOta
            ? `本次仅更新前端功能与界面（约 ${sizeBytes > 0 ? formatBytes(sizeBytes) : '几百 KB'}），在线几秒即可生效，无需重新安装 APK。`
            : `本次包含安卓原生底层优化（约 ${sizeBytes > 0 ? formatBytes(sizeBytes) : '20 MB'}），下载完成后自动清理旧安装包缓存并直接覆盖安装，整理记录不会丢失。`}
        </p>

        <div className="rounded-2xl bg-[#F4F7FB] dark:bg-white/[0.06] border border-[#E4ECF5] dark:border-white/10 p-3.5 space-y-1">
          <p className="text-[11px] font-semibold text-[#475467] dark:text-[#9AA6B2]">
            更新内容
          </p>
          <p
            data-testid="update-release-notes"
            className="text-xs text-[#101828] dark:text-[#F0F6FC] leading-relaxed break-words"
          >
            {manifest.releaseNotes}
          </p>
        </div>

        {isApplying && (
          <div data-testid="update-progress-box" className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#1677FF]">
              <span>{isOta ? '正在下载并校验更新包…' : '正在下载最新安装包…'}</span>
              <span className="font-mono-num">{percent}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#DCE9F8] dark:bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#1677FF] transition-all duration-150"
                style={{ width: `${Math.max(6, percent)}%` }}
              />
            </div>
          </div>
        )}

        {errorMessage && (
          <p
            data-testid="update-error-msg"
            className="text-xs text-[#D93848] bg-[#FFF1F2] dark:bg-[#E53945]/15 rounded-xl px-3 py-2"
          >
            {errorMessage}
          </p>
        )}

        <div className="flex items-center gap-2 text-[11px] text-[#667085] dark:text-[#9AA6B2]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
          <span>
            {isOta
              ? '完整校验通过后才切换，异常自动回退内置稳定版'
              : manifest.signedRelease
                ? '已使用固定正式签名，支持直接覆盖安装'
                : '安装完成后自动清理缓存安装包，不重复占用空间'}
          </span>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            data-testid="update-dismiss-btn"
            disabled={isApplying}
            onClick={onClose}
            className="flex-1 min-h-[46px] rounded-full bg-[#EEF2F7] dark:bg-white/10 disabled:opacity-40 text-[#344054] dark:text-[#E2E8F0] text-sm font-semibold transition-colors"
          >
            稍后再说
          </button>
          <button
            type="button"
            data-testid="update-apply-btn"
            disabled={isApplying}
            onClick={onApply}
            className="flex-[1.35] min-h-[46px] rounded-full bg-[#1677FF] hover:bg-[#0E64DE] disabled:opacity-60 theme-primary-btn text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-[0.98]"
          >
            {isApplying ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>更新中…</span>
              </>
            ) : (
              <span>
                {!isNativeAndroid
                  ? '查看发布页'
                  : isOta
                    ? '立即在线更新'
                    : '下载并覆盖安装'}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
