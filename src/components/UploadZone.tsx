import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { FileAudio, Film, Upload, X } from 'lucide-react';
import type { PendingUploadItem, SongFull } from '../types';
import {
  extractCleanTitle,
  formatBytes,
  getMediaTypeFromFile,
} from '../utils/audio';

interface UploadZoneProps {
  pending: PendingUploadItem[];
  onOpenPicker: () => void;
  onFilesDropped: (files: FileList) => void;
  onUpdateTitle: (localId: string, newTitle: string) => void;
  onRemoveItem: (localId: string) => void;
  onClearPending: () => void;
  onUploadComplete: (uploaded: SongFull[]) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function UploadZone({
  pending,
  onOpenPicker,
  onFilesDropped,
  onUpdateTitle,
  onRemoveItem,
  onClearPending,
  onUploadComplete,
  onNotify,
}: UploadZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const currentUploadIdRef = useRef<string | null>(null);
  const activeXhrRef = useRef<XMLHttpRequest | null>(null);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUploading) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;
    if (e.dataTransfer.files?.length) {
      setUploadError(null);
      onFilesDropped(e.dataTransfer.files);
    }
  };

  const cancelUpload = () => {
    cancelledRef.current = true;
    activeXhrRef.current?.abort();
    activeXhrRef.current = null;
    const activeId = currentUploadIdRef.current;
    currentUploadIdRef.current = null;
    if (activeId) {
      void fetch(`/api/upload/${encodeURIComponent(activeId)}`, { method: 'DELETE' }).catch(() => {});
    }
    setIsUploading(false);
    setActiveFileName(null);
    setProgressPercent(0);
    setLoadedBytes(0);
    setTotalBytes(0);
    onNotify('تم إلغاء عملية الرفع');
  };

  const sendChunk = (
    uploadId: string,
    chunkIndex: number,
    chunkBlob: Blob,
    onProgress: (loadedInChunk: number) => void
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      activeXhrRef.current = xhr;
      xhr.open('POST', '/api/upload/chunk', true);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Upload-Id', uploadId);
      xhr.setRequestHeader('X-Chunk-Index', String(chunkIndex));

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(event.loaded);
        }
      };

      xhr.onload = () => {
        activeXhrRef.current = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
          return;
        }
        let message = `تعذر رفع جزء من الملف (HTTP ${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as { error?: string };
          if (parsed.error) message = parsed.error;
        } catch {
          // Keep HTTP status message
        }
        reject(new Error(message));
      };

      xhr.onerror = () => {
        activeXhrRef.current = null;
        reject(new Error('انقطع الاتصال أثناء رفع الملف، تحقق من الإنترنت ثم أعد المحاولة'));
      };

      xhr.onabort = () => {
        activeXhrRef.current = null;
        reject(new Error('ABORTED'));
      };

      xhr.send(chunkBlob);
    });

  const uploadSingleFileChunked = async (
    item: PendingUploadItem,
    baseLoaded: number,
    batchTotal: number
  ): Promise<SongFull> => {
    const title = item.title.trim() || extractCleanTitle(item.file.name);
    setActiveFileName(title);

    const initRes = await fetch('/api/upload/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: item.file.name,
        size: item.file.size,
        mimeType: item.file.type || '',
        title,
      }),
    });

    const initBody = (await initRes.json().catch(() => ({}))) as {
      uploadId?: string;
      chunkSize?: number;
      error?: string;
    };

    if (!initRes.ok || !initBody.uploadId || !initBody.chunkSize) {
      throw new Error(initBody.error || 'تعذر تهيئة رفع الملف على الخادم');
    }

    const uploadId = initBody.uploadId;
    const chunkSize = initBody.chunkSize;
    currentUploadIdRef.current = uploadId;

    const totalChunks = Math.ceil(item.file.size / chunkSize);

    try {
      for (let i = 0; i < totalChunks; i++) {
        if (cancelledRef.current) throw new Error('ABORTED');
        const start = i * chunkSize;
        const end = Math.min(item.file.size, start + chunkSize);
        const chunkBlob = item.file.slice(start, end);

        await sendChunk(uploadId, i, chunkBlob, (loadedInChunk) => {
          const uploadedSoFar = Math.min(batchTotal, baseLoaded + start + loadedInChunk);
          setLoadedBytes(uploadedSoFar);
          setProgressPercent(
            batchTotal > 0 ? Math.min(99, Math.round((uploadedSoFar / batchTotal) * 100)) : 0
          );
        });
      }

      if (cancelledRef.current) throw new Error('ABORTED');

      const completeRes = await fetch('/api/upload/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });

      const completeBody = (await completeRes.json().catch(() => ({}))) as {
        song?: SongFull;
        error?: string;
      };
      if (!completeRes.ok || !completeBody.song) {
        throw new Error(completeBody.error || 'تعذر إتمام حفظ الملف على الخادم');
      }

      currentUploadIdRef.current = null;
      return completeBody.song;
    } catch (err) {
      currentUploadIdRef.current = null;
      void fetch(`/api/upload/${encodeURIComponent(uploadId)}`, { method: 'DELETE' }).catch(() => {});
      throw err;
    }
  };

  const startUpload = async () => {
    if (pending.length === 0 || isUploading) return;

    const batchSize = pending.reduce((sum, item) => sum + item.file.size, 0);
    cancelledRef.current = false;
    setIsUploading(true);
    setUploadError(null);
    setProgressPercent(0);
    setLoadedBytes(0);
    setTotalBytes(batchSize);

    const uploaded: SongFull[] = [];
    let completedBytes = 0;

    try {
      for (const item of pending) {
        if (cancelledRef.current) break;
        const saved = await uploadSingleFileChunked(item, completedBytes, batchSize);
        uploaded.push(saved);
        completedBytes += item.file.size;
        setLoadedBytes(completedBytes);
        setProgressPercent(batchSize > 0 ? Math.round((completedBytes / batchSize) * 100) : 100);
      }

      if (!cancelledRef.current && uploaded.length > 0) {
        onClearPending();
        setProgressPercent(100);
        onUploadComplete(uploaded);
        onNotify(
          uploaded.length === 1
            ? `تم رفع وحفظ "${uploaded[0].title}" بنجاح`
            : `تم رفع وحفظ ${uploaded.length} ملفات بنجاح`
        );
        window.setTimeout(() => {
          setProgressPercent(0);
          setLoadedBytes(0);
          setTotalBytes(0);
          setActiveFileName(null);
        }, 1200);
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'ABORTED') {
        return;
      }
      if (uploaded.length > 0) {
        onUploadComplete(uploaded);
      }
      const msg =
        err instanceof Error ? err.message : 'تعذر رفع الملفات، يرجى المحاولة مرة أخرى';
      setUploadError(msg);
      onNotify(msg, 'error');
    } finally {
      setIsUploading(false);
      setActiveFileName(null);
    }
  };

  const pendingTotalBytes = pending.reduce((sum, item) => sum + item.file.size, 0);

  return (
    <section
      id="upload"
      aria-labelledby="upload-heading"
      className="rounded-xl border border-[#1E2633] bg-[#10151E]"
    >
      <div className="border-b border-[#1E2633] px-5 py-4 sm:px-6">
        <h2 id="upload-heading" className="text-base font-semibold text-[#F1F5F9]">
          رفع الملفات الصوتية والفيديوهات
        </h2>
        <p className="mt-1 text-sm text-[#94A3B8]">
          يتم الرفع بتقسيم الملفات إلى أجزاء صغيرة (4 م.ب) لضمان استقرار رفع الصوتيات والفيديوهات الكبيرة دون انقطاع.
        </p>
      </div>

      <div className="p-5 sm:p-6">
        <div
          role="button"
          tabIndex={0}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => {
            if (!isUploading) onOpenPicker();
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
              e.preventDefault();
              onOpenPicker();
            }
          }}
          className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-10 text-center transition-colors cursor-pointer ${
            isDragging
              ? 'border-[#2DD4BF] bg-[#14B8A6]/10'
              : 'border-[#2B3748] bg-[#0A0E14] hover:border-[#2DD4BF]/60'
          }`}
        >
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-[#14B8A6]/12 text-[#2DD4BF]">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-[#F1F5F9]">
            اسحب الصوتيات أو الفيديوهات أو الصور أو الملفات وأفلتها هنا، أو اضغط للاختيار
          </p>
          <p className="mt-1.5 text-xs text-[#94A3B8]">
            صوت: MP3 · WAV · M4A · FLAC — فيديو: MP4 · WEBM · MOV · MKV — صور وملفات: JPG · PNG · WEBP · PDF · TXT · JSON · ZIP
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            حتى 20 ملفاً في الدفعة الواحدة (250 م.ب كحد أقصى لكل ملف)
          </p>
        </div>

        {pending.length > 0 && (
          <div className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
              <span>
                جاهز للرفع: <strong className="font-mono text-[#E6EDF3] tabular-nums">{pending.length}</strong>{' '}
                ملف · <span className="tabular-nums">{formatBytes(pendingTotalBytes)}</span>
              </span>
              {!isUploading && (
                <button
                  type="button"
                  onClick={onClearPending}
                  className="text-xs font-medium text-[#94A3B8] transition-colors hover:text-[#F87171] cursor-pointer"
                >
                  مسح القائمة
                </button>
              )}
            </div>

            <div className="divide-y divide-[#1E2633] rounded-lg border border-[#1E2633] bg-[#0A0E14]">
              {pending.map((item) => {
                const isVideo = getMediaTypeFromFile(item.file) === 'video';
                return (
                  <div
                    key={item.localId}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {isVideo ? (
                        <Film className="h-4 w-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                      ) : (
                        <FileAudio className="h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1">
                        <label htmlFor={`title-${item.localId}`} className="sr-only">
                          الاسم الصوتي للملف {item.file.name}
                        </label>
                        <input
                          id={`title-${item.localId}`}
                          type="text"
                          value={item.title}
                          disabled={isUploading}
                          onChange={(e) => onUpdateTitle(item.localId, e.target.value)}
                          placeholder="الاسم الصوتي للمقطع"
                          className="w-full rounded-md border border-[#273244] bg-[#10151E] px-3 py-2 text-sm text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF] disabled:opacity-60"
                        />
                        <div className="mt-1 flex items-center gap-2 text-xs text-[#64748B]">
                          <span>{isVideo ? 'فيديو' : 'صوت'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate" dir="ltr">
                            {item.file.name}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 tabular-nums">{formatBytes(item.file.size)}</span>
                        </div>
                      </div>
                    </div>

                    {!isUploading && (
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.localId)}
                        aria-label={`إزالة ${item.file.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center self-end rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#F87171] sm:self-center shrink-0 cursor-pointer"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {isUploading && (
              <div className="mt-4 space-y-2" role="status" aria-live="polite">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#CBD5E1]">
                  <span className="truncate">
                    {activeFileName ? `جارٍ رفع "${activeFileName}"...` : 'جارٍ رفع الملفات...'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {progressPercent}% · {formatBytes(loadedBytes)} / {formatBytes(totalBytes)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#1E293B]">
                  <div
                    className="h-full rounded-full bg-[#2DD4BF] transition-[width] duration-150"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}

            {uploadError && (
              <p role="alert" className="mt-3 text-xs font-medium text-[#FCA5A5]">
                {uploadError}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              {isUploading ? (
                <button
                  type="button"
                  onClick={cancelUpload}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-[#334155] bg-[#0A0E14] px-5 py-2 text-sm font-medium text-[#E2E8F0] transition-colors hover:border-[#F87171] hover:text-[#FCA5A5] whitespace-nowrap cursor-pointer"
                >
                  إلغاء الرفع
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startUpload()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-5 py-2 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>رفع {pending.length === 1 ? 'الملف الآن' : `${pending.length} ملفات الآن`}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
