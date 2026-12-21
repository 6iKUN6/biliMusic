import type { ReactNode } from 'react';
import { Copy, ExternalLink, ListPlus, Play, Plus, Trash2 } from 'lucide-react';
import type { Track } from '@bili-music/shared';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@bili-music/ui';
import { biliApi } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

interface TrackContextMenuProps {
  /** Either a resolved Track or a raw bvid (e.g., from search/favorites) */
  track?: Track;
  bvid?: string;
  playlistId?: string;
  children: ReactNode;
}

export function TrackContextMenu({
  track,
  bvid,
  playlistId,
  children,
}: TrackContextMenuProps) {
  const {
    playlists,
    addTracks,
    playNext,
    playVideoByBvid,
    addTrackToPlaylist,
    addVideoToPlaylistByBvid,
    removeTrackFromPlaylist,
  } = usePlayerStore();

  const effectiveBvid = track?.bvid ?? bvid ?? '';

  const handlePlayNow = () => {
    if (track) {
      void addTracks([track], true);
    } else if (effectiveBvid) {
      void playVideoByBvid(effectiveBvid);
    }
  };

  const handleAddToPlaylist = (targetPlaylistId: string) => {
    if (track) {
      void addTrackToPlaylist(targetPlaylistId, track);
    } else if (effectiveBvid) {
      void addVideoToPlaylistByBvid(targetPlaylistId, effectiveBvid);
    }
  };

  const handleCopyBvid = () => {
    if (effectiveBvid && navigator.clipboard) {
      void navigator.clipboard.writeText(effectiveBvid);
    }
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={handlePlayNow}>
          <Play className="h-3.5 w-3.5 fill-current" />
          立即播放
        </ContextMenuItem>

        {track && (
          <ContextMenuItem onSelect={() => playNext(track)}>
            <ListPlus className="h-3.5 w-3.5" />
            下一首播放
          </ContextMenuItem>
        )}

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Plus className="h-3.5 w-3.5" />
            添加到歌单
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {playlists.map((pl) => (
              <ContextMenuItem key={pl.id} onSelect={() => handleAddToPlaylist(pl.id)}>
                <span className="truncate">{pl.name}</span>
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />

        <ContextMenuItem onSelect={handleCopyBvid}>
          <Copy className="h-3.5 w-3.5" />
          复制 BV 号 ({effectiveBvid})
        </ContextMenuItem>

        {effectiveBvid && (
          <ContextMenuItem
            onSelect={() => void biliApi.openBiliVideo(effectiveBvid, track?.page)}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            去 B站看原视频
          </ContextMenuItem>
        )}

        {playlistId && track && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              destructive
              onSelect={() => void removeTrackFromPlaylist(playlistId, track.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              从当前歌单移除
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
