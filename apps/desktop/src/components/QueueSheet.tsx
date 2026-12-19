import { ListMusic, Sparkles, Trash2 } from 'lucide-react';
import { formatDuration } from '@bili-music/shared';
import {
  Badge,
  Button,
  CoverArt,
  EmptyState,
  IconButton,
  Sheet,
  TrackListSkeleton,
} from '@bili-music/ui';
import { usePlayerStore } from '../store/playerStore';

export function QueueSheet() {
  const {
    queue,
    currentIndex,
    isPlaying,
    queueSheetOpen,
    autoContinueBili,
    relatedTracks,
    loadingRelated,
    setQueueSheetOpen,
    addTracks,
    playTrackAt,
    removeTrackAt,
    clearQueue,
  } = usePlayerStore();

  const queuedBvids = new Set(queue.map((t) => t.bvid));
  const filteredRelated = relatedTracks.filter((t) => !queuedBvids.has(t.bvid)).slice(0, 8);

  return (
    <Sheet
      open={queueSheetOpen}
      onOpenChange={setQueueSheetOpen}
      title="当前播放队列"
      description={`共 ${queue.length} 首曲目${autoContinueBili ? ' · 已开启 B站推荐续播' : ''}`}
      headerAction={
        queue.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={clearQueue}>
            清空
          </Button>
        ) : undefined
      }
    >
      {queue.length === 0 ? (
        <EmptyState
          icon={<ListMusic className="h-6 w-6" />}
          title="播放队列是空的"
          description="去搜索音乐、同步收藏夹或粘贴 BV 号开始听歌吧。"
        />
      ) : (
        <div className="space-y-5">
          <div className="space-y-1">
            {queue.map((track, idx) => {
              const active = idx === currentIndex;
              return (
                <div
                  key={track.id}
                  onClick={() => void playTrackAt(idx)}
                  className={`group flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                      : 'hover:bg-[var(--bm-bg-hover)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CoverArt
                      src={track.cover}
                      alt={track.title}
                      size="sm"
                      playing={active && isPlaying}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{track.title}</p>
                      <p className="truncate text-[11px] text-[var(--bm-text-muted)]">
                        {track.author}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                      {formatDuration(track.duration)}
                    </span>
                    <IconButton
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeTrackAt(idx);
                      }}
                      className="opacity-0 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bilibili Related Recommendations Preview */}
          {(loadingRelated || filteredRelated.length > 0) && (
            <div className="border-t border-[var(--bm-border)] pt-4 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--bm-text-secondary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--bm-brand)]" />
                  <span>B站相似推荐</span>
                </span>
                {autoContinueBili && <Badge>队尾自动续播</Badge>}
              </div>

              {loadingRelated && filteredRelated.length === 0 ? (
                <TrackListSkeleton rows={4} compact />
              ) : (
                <div className="space-y-1">
                  {filteredRelated.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => void addTracks([item], true)}
                      className="flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-colors hover:bg-[var(--bm-bg-hover)] cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CoverArt src={item.cover} alt={item.title} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[var(--bm-text-primary)]">
                            {item.title}
                          </p>
                          <p className="truncate text-[11px] text-[var(--bm-text-muted)]">
                            {item.author}
                            {item.subtitle ? ` · ${item.subtitle}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--bm-text-muted)]">
                        {formatDuration(item.duration)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
