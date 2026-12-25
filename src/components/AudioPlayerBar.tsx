import {
  Heart,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RepeatMode, SongFull } from '../types';
import { formatDuration, isVideoSong } from '../utils/audio';

interface AudioPlayerBarProps {
  song: SongFull;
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
  onCycleSpeed: () => void;
  onToggleFavorite: (song: SongFull) => void;
  onExpandVideo: () => void;
  onClose: () => void;
}

export function AudioPlayerBar({
  song,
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
  onCycleSpeed,
  onToggleFavorite,
  onExpandVideo,
  onClose,
}: AudioPlayerBarProps) {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const pct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const effectiveVolume = isMuted ? 0 : volume;

  return (
    <div
      role="region"
      aria-label="المشغل الصوتي السفلي"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#1E2633] bg-[#0B0F16]/95 backdrop-blur-md"
    >
      {/* Interactive top scrubber */}
      <div className="relative h-1.5 w-full bg-[#1E293B]" dir="ltr">
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-[#2DD4BF]"
          style={{ width: `${pct}%` }}
        />
        <input
          type="range"
          min={0}
          max={safeDuration || 1}
          step={0.1}
          value={safeDuration ? Math.min(currentTime, safeDuration) : 0}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="شريط تقديم الصوت"
          className="audio-range absolute inset-0 -top-1.5 h-4 w-full"
        />
      </div>

      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        {/* Track Info + Favorite */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:max-w-[320px]">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-[#F1F5F9]">{song.title}</div>
            <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums" dir="ltr">
              {formatDuration(currentTime)} / {formatDuration(safeDuration)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleFavorite(song)}
            aria-label={song.favorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
            className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors sm:inline-flex cursor-pointer ${
              song.favorite ? 'text-[#FB7185]' : 'text-[#64748B] hover:text-[#FB7185]'
            }`}
          >
            <Heart className={`h-4 w-4 ${song.favorite ? 'fill-current' : ''}`} aria-hidden="true" />
          </button>
        </div>

        {/* Center Transport Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-pressed={isShuffle}
            aria-label="تشغيل عشوائي"
            className={`hidden h-9 w-9 items-center justify-center rounded-lg transition-colors md:inline-flex cursor-pointer ${
              isShuffle ? 'text-[#2DD4BF]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            disabled={!hasPrev}
            aria-label="المقطع السابق"
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#CBD5E1] transition-colors hover:bg-[#1F2937] disabled:opacity-30 sm:inline-flex cursor-pointer"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#2DD4BF] text-[#042F2E] transition-colors hover:bg-[#5EEAD4] cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 fill-current -translate-x-[1px]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!hasNext}
            aria-label="المقطع التالي"
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#CBD5E1] transition-colors hover:bg-[#1F2937] disabled:opacity-30 sm:inline-flex cursor-pointer"
          >
            <SkipBack className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label="تبديل وضع التكرار"
            className={`hidden h-9 w-9 items-center justify-center rounded-lg transition-colors md:inline-flex cursor-pointer ${
              repeatMode !== 'off' ? 'text-[#2DD4BF]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Repeat className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Speed, Video Expand, Volume & Close */}
        <div className="flex items-center justify-end gap-1.5 shrink-0 sm:flex-1 sm:max-w-[340px]">
          {isVideoSong(song) && (
            <button
              type="button"
              onClick={onExpandVideo}
              title="تكبير شاشة الفيديو"
              aria-label="تكبير شاشة الفيديو"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#38BDF8]/40 bg-[#0C2538] text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/20 cursor-pointer"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onCycleSpeed}
            title="تغيير سرعة التشغيل"
            dir="ltr"
            className="hidden h-8 items-center rounded-md border border-[#273244] px-2 font-mono text-[11px] text-[#CBD5E1] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] md:inline-flex tabular-nums cursor-pointer"
          >
            {playbackRate}x
          </button>

          <div className="hidden items-center gap-1.5 lg:flex" dir="ltr">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#F1F5F9] cursor-pointer"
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
              className="volume-range w-20"
            />
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#F1F5F9] lg:hidden cursor-pointer"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المشغل"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#F1F5F9] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
