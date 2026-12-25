import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Heart,
  Link2,
  ListMusic,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { RepeatMode, SongFull } from '../types';
import {
  copyToClipboard,
  formatBytes,
  formatDuration,
  getDownloadUrl,
  getFormatLabel,
  isVideoSong,
} from '../utils/audio';

interface MusicControlDeckProps {
  activeSong: SongFull | null;
  songs: SongFull[];
  queue: SongFull[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  hasPrev: boolean;
  hasNext: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleFavorite: (song: SongFull) => void;
  onPlaySong: (song: SongFull) => void;
  onPlayAll: () => void;
  onShuffleAll: () => void;
  onMoveQueueItem: (index: number, direction: 'up' | 'down') => void;
  onRemoveQueueItem: (songId: string) => void;
  onClearQueue: () => void;
  onExpandVideo: () => void;
  onGoImport: () => void;
  onGoUpload: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

const BAR_HEIGHTS = [
  32, 54, 72, 46, 86, 60, 40, 92, 68, 50, 78, 38, 64, 96, 56, 42, 74, 88, 48, 62, 34, 76, 58, 44,
];

export function MusicControlDeck({
  activeSong,
  songs,
  queue,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  isShuffle,
  repeatMode,
  playbackRate,
  hasPrev,
  hasNext,
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onPlaybackRateChange,
  onToggleFavorite,
  onPlaySong,
  onPlayAll,
  onShuffleAll,
  onMoveQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onExpandVideo,
  onGoImport,
  onGoUpload,
  onNotify,
}: MusicControlDeckProps) {
  const [copiedActive, setCopiedActive] = useState(false);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const pct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const effectiveVolume = isMuted ? 0 : volume;

  const handleCopyActiveUrl = async () => {
    if (!activeSong) return;
    const ok = await copyToClipboard(activeSong.url);
    if (ok) {
      setCopiedActive(true);
      onNotify(`تم نسخ رابط "${activeSong.title}"`);
      window.setTimeout(() => setCopiedActive(false), 1800);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-stretch">
      {/* Main Now-Playing Studio Deck */}
      <section
        aria-label="وحدة التحكم الرئيسية في الموسيقى"
        className="flex flex-col justify-between rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6 xl:col-span-7"
      >
        {activeSong ? (
          <>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#2DD4BF]">
                  {isPlaying ? 'قيد التشغيل الآن' : 'متوقف مؤقتاً'}
                </div>
                <h2 className="mt-1.5 font-display text-2xl font-bold leading-snug text-[#F8FAFC] break-words sm:text-[26px]">
                  {activeSong.title}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94A3B8]">
                  <span className={isVideoSong(activeSong) ? 'text-[#7DD3FC]' : undefined}>
                    {isVideoSong(activeSong) ? 'فيديو' : 'صوت'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px]">
                    {getFormatLabel(activeSong.originalName, activeSong.mimeType)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatBytes(activeSong.size)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeSong.source === 'url' ? 'تم تنزيله من رابط' : 'مرفوع محلياً'}</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isVideoSong(activeSong) && (
                  <button
                    type="button"
                    onClick={onExpandVideo}
                    aria-label="عرض شاشة الفيديو الكاملة"
                    title="تكبير شاشة الفيديو"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#0C2538] px-3 text-xs font-medium text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/20 whitespace-nowrap cursor-pointer"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">عرض الفيديو</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleFavorite(activeSong)}
                  aria-label={activeSong.favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                  title={activeSong.favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    activeSong.favorite
                      ? 'border-[#F43F5E]/40 bg-[#F43F5E]/15 text-[#FB7185]'
                      : 'border-[#273244] bg-[#0A0E14] text-[#94A3B8] hover:text-[#FB7185]'
                  }`}
                >
                  <Heart
                    className={`h-4 w-4 ${activeSong.favorite ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyActiveUrl()}
                  aria-label="نسخ رابط البث المباشر"
                  title="نسخ رابط البث المباشر"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#273244] bg-[#0A0E14] text-[#94A3B8] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
                >
                  {copiedActive ? (
                    <Check className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>

                <a
                  href={getDownloadUrl(activeSong)}
                  download
                  aria-label={`تنزيل ${activeSong.title}`}
                  title="تنزيل الملف على جهازك"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#273244] bg-[#0A0E14] text-[#94A3B8] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Clean acoustic bar visualizer (responds strictly to playback state) */}
            <div
              aria-hidden="true"
              className="my-6 flex h-16 items-end justify-between gap-1 rounded-lg bg-[#0A0E14] px-4 py-3"
              dir="ltr"
            >
              {BAR_HEIGHTS.map((height, idx) => {
                const barProgress = ((idx + 1) / BAR_HEIGHTS.length) * 100;
                const passed = barProgress <= pct;
                return (
                  <span
                    key={idx}
                    className={`flex-1 rounded-sm transition-colors ${
                      passed ? 'bg-[#2DD4BF]' : 'bg-[#243041]'
                    } ${isPlaying ? 'eq-bar' : 'eq-bar-paused'}`}
                    style={{
                      height: `${height}%`,
                      animationDelay: `${(idx % 6) * 0.11}s`,
                      animationDuration: `${0.75 + (idx % 5) * 0.12}s`,
                    }}
                  />
                );
              })}
            </div>

            {/* Scrubber & Timestamps */}
            <div className="space-y-2">
              <div className="relative flex h-5 items-center" dir="ltr">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1E293B]">
                  <div className="h-full rounded-full bg-[#2DD4BF]" style={{ width: `${pct}%` }} />
                </div>
                <input
                  type="range"
                  min={0}
                  max={safeDuration || 1}
                  step={0.1}
                  value={safeDuration ? Math.min(currentTime, safeDuration) : 0}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="تقديم أو تأخير المقطع"
                  className="audio-range absolute inset-0 h-5 w-full"
                />
              </div>

              <div className="flex items-center justify-between font-mono text-xs text-[#94A3B8] tabular-nums" dir="ltr">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(safeDuration)}</span>
              </div>
            </div>

            {/* Transport controls row */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#1E2633] pt-5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-pressed={isShuffle}
                  aria-label="التبديل العشوائي"
                  title="تشغيل عشوائي"
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    isShuffle
                      ? 'bg-[#14B8A6]/18 text-[#2DD4BF]'
                      : 'text-[#94A3B8] hover:bg-[#1A2230] hover:text-[#F1F5F9]'
                  }`}
                >
                  <Shuffle className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!hasPrev}
                  aria-label="المقطع السابق"
                  title="المقطع السابق"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#E2E8F0] transition-colors hover:bg-[#1A2230] disabled:opacity-35 cursor-pointer"
                >
                  <SkipForward className="h-5 w-5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[#2DD4BF] text-[#042F2E] transition-colors hover:bg-[#5EEAD4] cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-5 w-5 fill-current -translate-x-[1px]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  disabled={!hasNext}
                  aria-label="المقطع التالي"
                  title="المقطع التالي"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#E2E8F0] transition-colors hover:bg-[#1A2230] disabled:opacity-35 cursor-pointer"
                >
                  <SkipBack className="h-5 w-5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label={
                    repeatMode === 'one'
                      ? 'تكرار الأغنية الحالية'
                      : repeatMode === 'all'
                        ? 'تكرار القائمة بالكامل'
                        : 'إيقاف التكرار'
                  }
                  title={
                    repeatMode === 'one'
                      ? 'تكرار الأغنية'
                      : repeatMode === 'all'
                        ? 'تكرار القائمة'
                        : 'التكرار متوقف'
                  }
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    repeatMode !== 'off'
                      ? 'bg-[#14B8A6]/18 text-[#2DD4BF]'
                      : 'text-[#94A3B8] hover:bg-[#1A2230] hover:text-[#F1F5F9]'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Repeat className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Speed selector */}
                <label htmlFor="deck-speed" className="sr-only">
                  سرعة التشغيل
                </label>
                <select
                  id="deck-speed"
                  value={playbackRate}
                  onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
                  dir="ltr"
                  className="min-h-[38px] rounded-lg border border-[#273244] bg-[#0A0E14] px-2.5 font-mono text-xs text-[#E2E8F0] focus:border-[#2DD4BF] cursor-pointer"
                >
                  {SPEEDS.map((speed) => (
                    <option key={speed} value={speed}>
                      {speed}x
                    </option>
                  ))}
                </select>

                {/* Volume control */}
                <div className="flex items-center gap-2" dir="ltr">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={isMuted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1A2230] hover:text-[#F1F5F9] cursor-pointer"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={effectiveVolume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    aria-label="مستوى الصوت"
                    className="volume-range w-24"
                  />
                  <span className="w-8 text-right font-mono text-[11px] text-[#94A3B8] tabular-nums">
                    {Math.round(effectiveVolume * 100)}%
                  </span>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col justify-between gap-6 py-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F8FAFC]">
                لوحة التحكم في الموسيقى جاهزة
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#94A3B8]">
                {songs.length > 0
                  ? `لديك ${songs.length} ملف صوتي جاهز للتشغيل الفوري أو البث المباشر على قطعة ESP32. اضغط تشغيل الكل أو اختر مقطعاً من قائمة التشغيل.`
                  : 'ابدأ برفع ملفات MP3 من جهازك أو تنزيل الموسيقى مباشرةً عبر رابط تحميل لتظهر هنا وتتحكم فيها بالكامل.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {songs.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={onPlayAll}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>تشغيل الكل</span>
                  </button>
                  <button
                    type="button"
                    onClick={onShuffleAll}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-5 text-sm font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                  >
                    <Shuffle className="h-4 w-4" aria-hidden="true" />
                    <span>تشغيل عشوائي</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onGoImport}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    <span>تحميل من رابط</span>
                  </button>
                  <button
                    type="button"
                    onClick={onGoUpload}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-5 text-sm font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span>رفع ملفات MP3</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Up-Next Queue Panel */}
      <section
        aria-label="قائمة التشغيل الحالية"
        className="flex flex-col rounded-xl border border-[#1E2633] bg-[#10151E] xl:col-span-5"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#1E2633] px-5 py-4">
          <div className="flex items-center gap-2">
            <ListMusic className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">قائمة التشغيل القادمة</h2>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">({queue.length})</span>
          </div>
          {queue.length > 0 && (
            <button
              type="button"
              onClick={onClearQueue}
              className="text-xs font-medium text-[#94A3B8] transition-colors hover:text-[#FCA5A5] whitespace-nowrap cursor-pointer"
            >
              إعادة تعيين
            </button>
          )}
        </div>

        {queue.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
            <p className="text-sm text-[#94A3B8]">قائمة التشغيل فارغة حالياً</p>
            <p className="mt-1 text-xs text-[#64748B]">
              أضف مقاطع من المكتبة أو اضغط «تشغيل الكل» للبدء.
            </p>
          </div>
        ) : (
          <ul className="max-h-[340px] divide-y divide-[#1E2633] overflow-y-auto">
            {queue.map((song, idx) => {
              const isCurrent = activeSong?.id === song.id;
              return (
                <li
                  key={song.id}
                  className={`flex items-center gap-2.5 px-4 py-2.5 transition-colors ${
                    isCurrent ? 'bg-[#14B8A6]/[0.08]' : 'hover:bg-[#151C28]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlaySong(song)}
                    aria-label={isCurrent && isPlaying ? `إيقاف ${song.title}` : `تشغيل ${song.title}`}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#2DD4BF] text-[#042F2E]'
                        : 'bg-[#192230] text-[#CBD5E1] hover:bg-[#2DD4BF] hover:text-[#042F2E]'
                    }`}
                  >
                    {isCurrent && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current -translate-x-[1px]" aria-hidden="true" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onPlaySong(song)}
                      className={`block w-full truncate text-right text-sm font-medium cursor-pointer ${
                        isCurrent ? 'text-[#2DD4BF]' : 'text-[#F1F5F9]'
                      }`}
                    >
                      {song.title}
                    </button>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] tabular-nums">
                      <span>{getFormatLabel(song.originalName, song.mimeType)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {song.duration ? formatDuration(song.duration) : formatBytes(song.size)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveQueueItem(idx, 'up')}
                      aria-label={`رفع ${song.title} لأعلى`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#1F2937] hover:text-[#E2E8F0] disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === queue.length - 1}
                      onClick={() => onMoveQueueItem(idx, 'down')}
                      aria-label={`إنزال ${song.title} لأسفل`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#1F2937] hover:text-[#E2E8F0] disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveQueueItem(song.id)}
                      aria-label={`إزالة ${song.title} من القائمة`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#7F1D1D]/40 hover:text-[#FCA5A5] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
