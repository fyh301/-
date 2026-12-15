import {
  Check,
  Flower2,
  HardDrive,
  Moon,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppPreferences,
  CleanupStats,
  CompressionPreset,
  ThemeMode,
} from '../types/photo';
import { COMPRESSION_PRESET_META, formatBytes } from '../utils/photoEngine';
import { PWAInstallCard } from './PWAInstallCard';

interface SettingsViewProps {
  preferences: AppPreferences;
  stats: CleanupStats;
  isNativeAndroid: boolean;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeDefaultPreset: (preset: CompressionPreset) => void;
  onScanNativeGallery: () => void;
  onTriggerImport: () => void;
  onOpenTrash: () => void;
  onResetDemo: () => void;
}

const PRESET_OPTIONS: CompressionPreset[] = ['high', 'balanced', 'low'];

export function SettingsView({
  preferences,
  stats,
  isNativeAndroid,
  onChangeTheme,
  onChangeDefaultPreset,
  onScanNativeGallery,
  onTriggerImport,
  onOpenTrash,
  onResetDemo,
}: SettingsViewProps) {
  const totalSavedBytes =
    stats.permanentlyFreedBytes + stats.totalCompressedSavedBytes;

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-28 md:pb-12 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-[#101828] dark:text-[#F0F6FC] tracking-tight">
            设置
          </h1>
          <p className="text-xs md:text-sm text-[#526071] dark:text-[#9AA6B2] mt-0.5">
            自定义界面外观、批量压缩默认档位与本地相册数据
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenTrash}
          aria-label={`查看回收站，当前 ${stats.trashedCount} 项`}
          className="frost-card min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-[#F0F6FC] hover:bg-white/95 dark:hover:bg-[#1E2530] transition-colors shrink-0"
        >
          <Trash2
            className={`w-4 h-4 ${
              stats.trashedCount > 0 ? 'text-[#D93848]' : 'text-[#526071] dark:text-[#9AA6B2]'
            }`}
            aria-hidden="true"
          />
          <span className="font-mono-num">{stats.trashedCount}</span>
        </button>
      </div>

      {/* Savings Overview */}
      <section className="frost-card rounded-3xl p-5 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F2FF] dark:bg-[#1677FF]/20 text-[#1677FF] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#101828] dark:text-[#F0F6FC]">
                累计节省空间
              </h2>
              <p className="text-xs text-[#526071] dark:text-[#9AA6B2] mt-0.5">
                包含彻底清理回收站与批量压缩所节省的容量
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <p
              data-testid="settings-total-saved"
              className="text-2xl md:text-3xl font-bold font-mono-num text-[#16A34A] dark:text-[#34D399]"
            >
              {formatBytes(totalSavedBytes)}
            </p>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2] font-mono-num mt-0.5">
              清理 {formatBytes(stats.permanentlyFreedBytes)} · 压缩{' '}
              {formatBytes(stats.totalCompressedSavedBytes)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t border-[#DCE6F2]/70 dark:border-white/10">
          <div>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">当前媒体数</p>
            <p className="text-lg font-bold font-mono-num text-[#101828] dark:text-[#F0F6FC] mt-0.5">
              {stats.activeCount} 项
            </p>
          </div>
          <div>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">已压缩文件</p>
            <p className="text-lg font-bold font-mono-num text-[#101828] dark:text-[#F0F6FC] mt-0.5">
              {stats.compressedItemCount} 项
            </p>
          </div>
          <div>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">整理进度</p>
            <p className="text-lg font-bold font-mono-num text-[#1677FF] mt-0.5">
              {stats.reviewedPercent.toFixed(1)}%
            </p>
          </div>
        </div>
      </section>

      {/* Install to Android / Phone Home Screen */}
      <PWAInstallCard />

      {/* Theme Switch */}
      <section className="frost-card rounded-3xl p-5 md:p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#101828] dark:text-[#F0F6FC]">
            外观主题
          </h2>
          <p className="text-xs text-[#526071] dark:text-[#9AA6B2] mt-0.5">
            支持纯净雪白、浅粉樱花、浅色冰霜与深色暗黑四种外观即时切换
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="选择界面主题">
          {/* 1. Pure White (Default) */}
          <button
            type="button"
            role="radio"
            aria-checked={preferences.theme === 'white'}
            data-testid="theme-white-btn"
            onClick={() => onChangeTheme('white')}
            className={`p-3.5 sm:p-4 rounded-2xl border text-left flex flex-col justify-between gap-2.5 transition-all ${
              preferences.theme === 'white'
                ? 'bg-[#F8FAFC] border-[#1677FF] text-[#101828] shadow-xs'
                : 'bg-white/70 dark:bg-white/5 border-[#EAECF0] dark:border-white/10 text-[#344054] dark:text-[#D0D7DE] hover:bg-white dark:hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-9 h-9 rounded-xl bg-white border border-[#E4E7EC] shadow-xs text-[#101828] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF2F6] dark:bg-white/10 text-[#475467] dark:text-[#D0D7DE] leading-none">
                  默认
                </span>
                {preferences.theme === 'white' && (
                  <span className="w-5 h-5 rounded-full bg-[#1677FF] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                )}
              </div>
            </div>
            <div>
              <p className="text-sm font-bold leading-snug">纯净雪白</p>
              <p className="text-[11px] text-[#526071] dark:text-[#9AA6B2] mt-0.5 leading-snug">
                极简纯白高对比
              </p>
            </div>
          </button>

          {/* 2. Soft Sakura Pink */}
          <button
            type="button"
            role="radio"
            aria-checked={preferences.theme === 'pink'}
            data-testid="theme-pink-btn"
            onClick={() => onChangeTheme('pink')}
            className={`p-3.5 sm:p-4 rounded-2xl border text-left flex flex-col justify-between gap-2.5 transition-all ${
              preferences.theme === 'pink'
                ? 'bg-[#FFF0F6] border-[#EC4899] text-[#2D1822] shadow-xs'
                : 'bg-white/70 dark:bg-white/5 border-[#EAECF0] dark:border-white/10 text-[#344054] dark:text-[#D0D7DE] hover:bg-[#FFF5F9] dark:hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FFE0EE] to-[#FFF4F8] border border-[#FBCFE8] text-[#EC4899] flex items-center justify-center shrink-0">
                <Flower2 className="w-4 h-4" aria-hidden="true" />
              </div>
              {preferences.theme === 'pink' && (
                <span className="w-5 h-5 rounded-full bg-[#EC4899] text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              )}
            </div>
            <div>
              <p className="text-sm font-bold leading-snug">浅粉樱花</p>
              <p className="text-[11px] text-[#7A4B61] dark:text-[#9AA6B2] mt-0.5 leading-snug">
                柔和浅粉治愈感
              </p>
            </div>
          </button>

          {/* 3. Original Ice-Blue Frost */}
          <button
            type="button"
            role="radio"
            aria-checked={preferences.theme === 'light'}
            data-testid="theme-light-btn"
            onClick={() => onChangeTheme('light')}
            className={`p-3.5 sm:p-4 rounded-2xl border text-left flex flex-col justify-between gap-2.5 transition-all ${
              preferences.theme === 'light'
                ? 'bg-[#EAF3FF] border-[#1677FF] text-[#101828] shadow-xs'
                : 'bg-white/70 dark:bg-white/5 border-[#EAECF0] dark:border-white/10 text-[#344054] dark:text-[#D0D7DE] hover:bg-white dark:hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#E2EEFC] to-[#F5F9FF] border border-[#CFE0F5] text-[#1677FF] flex items-center justify-center shrink-0">
                <Sun className="w-4 h-4" aria-hidden="true" />
              </div>
              {preferences.theme === 'light' && (
                <span className="w-5 h-5 rounded-full bg-[#1677FF] text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              )}
            </div>
            <div>
              <p className="text-sm font-bold leading-snug">浅色冰霜</p>
              <p className="text-[11px] text-[#526071] dark:text-[#9AA6B2] mt-0.5 leading-snug">
                清爽通透毛玻璃
              </p>
            </div>
          </button>

          {/* 4. Original Dark Mode */}
          <button
            type="button"
            role="radio"
            aria-checked={preferences.theme === 'dark'}
            data-testid="theme-dark-btn"
            onClick={() => onChangeTheme('dark')}
            className={`p-3.5 sm:p-4 rounded-2xl border text-left flex flex-col justify-between gap-2.5 transition-all ${
              preferences.theme === 'dark'
                ? 'bg-[#1677FF]/20 border-[#1677FF] text-[#F0F6FC] shadow-xs'
                : 'bg-white/70 dark:bg-white/5 border-[#EAECF0] dark:border-white/10 text-[#344054] dark:text-[#D0D7DE] hover:bg-white dark:hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="w-9 h-9 rounded-xl bg-[#0D1117] text-[#60A5FA] flex items-center justify-center shrink-0">
                <Moon className="w-4 h-4" aria-hidden="true" />
              </div>
              {preferences.theme === 'dark' && (
                <span className="w-5 h-5 rounded-full bg-[#1677FF] text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              )}
            </div>
            <div>
              <p className="text-sm font-bold leading-snug">深色暗黑</p>
              <p className="text-[11px] text-[#526071] dark:text-[#9AA6B2] mt-0.5 leading-snug">
                夜间沉浸式护眼
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Default Compression Preset */}
      <section className="frost-card rounded-3xl p-5 md:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal
            className="w-4 h-4 text-[#1677FF]"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-bold text-[#101828] dark:text-[#F0F6FC]">
              默认批量压缩档位
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2] mt-0.5">
              进入批量压缩图片或视频工作台时自动应用该档位
            </p>
          </div>
        </div>

        <div
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          role="radiogroup"
          aria-label="选择默认压缩档位"
        >
          {PRESET_OPTIONS.map((preset) => {
            const meta = COMPRESSION_PRESET_META[preset];
            const active = preferences.defaultCompressionPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeDefaultPreset(preset)}
                className={`min-h-[76px] p-4 rounded-2xl border text-left transition-all flex flex-col justify-between gap-1.5 ${
                  active
                    ? 'bg-[#EAF3FF] dark:bg-[#1677FF]/20 border-[#1677FF] text-[#101828] dark:text-[#F0F6FC]'
                    : 'bg-white/60 dark:bg-white/5 border-[#DCE6F2] dark:border-white/10 text-[#344054] dark:text-[#D0D7DE] hover:bg-white/90 dark:hover:bg-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">{meta.label}</span>
                  {active && (
                    <span className="w-4 h-4 rounded-full bg-[#1677FF] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" aria-hidden="true" />
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">
                  {meta.shortDesc}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Media & Data Actions */}
      <section className="frost-card rounded-3xl p-5 md:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#101828] dark:text-[#F0F6FC]">
              相册扫描与数据管理
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA6B2] mt-0.5">
              {isNativeAndroid
                ? '当前处于安卓原生 APK 模式（com.yongheng.album），已接入系统 MediaStore 自动扫描与最近删除。'
                : '当前为网页 / PWA 预览模式；打包安卓 APK 后将自动申请相册权限全盘扫描。'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={isNativeAndroid ? onScanNativeGallery : onTriggerImport}
            className="min-h-[48px] px-4 py-3 rounded-2xl bg-[#1677FF] hover:bg-[#0E64DE] theme-primary-btn text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>{isNativeAndroid ? '重新扫描手机相册' : '导入照片或视频'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenTrash}
            className="min-h-[48px] px-4 py-3 rounded-2xl bg-[#EEF3F9] dark:bg-white/10 hover:bg-[#E2EBF5] dark:hover:bg-white/15 text-[#101828] dark:text-[#F0F6FC] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Trash2 className="w-4 h-4 text-[#D93848]" aria-hidden="true" />
            <span>打开回收站 ({stats.trashedCount})</span>
          </button>

          <button
            type="button"
            onClick={onResetDemo}
            className="min-h-[48px] px-4 py-3 rounded-2xl border border-[#DCE6F2] dark:border-white/10 bg-white/70 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-[#344054] dark:text-[#D0D7DE] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>重置样例相册</span>
          </button>
        </div>
      </section>

      {/* Local Privacy Note */}
      <section className="frost-card rounded-3xl p-5 flex items-start gap-3.5">
        <div className="w-10 h-10 rounded-2xl bg-[#E8F8EE] dark:bg-[#16A34A]/20 text-[#16A34A] dark:text-[#34D399] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-[#101828] dark:text-[#F0F6FC]">
            隐私与本地安全
          </h2>
          <p className="text-xs text-[#526071] dark:text-[#9AA6B2] leading-relaxed">
            所有照片与视频的相似检测、整理进度与批量压缩均在您的设备本地浏览器内完成，绝不向外部服务器上传或存储任何个人影像。
          </p>
        </div>
      </section>
    </div>
  );
}
