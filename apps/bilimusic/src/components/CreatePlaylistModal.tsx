import { useState, type FormEvent } from 'react';
import { Button, Input, Modal } from '@bili-music/ui';
import { usePlayerStore } from '../store/playerStore';

interface CreatePlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (playlistId: string) => void;
}

export function CreatePlaylistModal({ open, onClose, onCreated }: CreatePlaylistModalProps) {
  const createPlaylist = usePlayerStore((s) => s.createPlaylist);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    const created = await createPlaylist(name.trim(), desc.trim() || undefined);
    setSubmitting(false);
    if (created) {
      setName('');
      setDesc('');
      onCreated?.(created.id);
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="新建本地歌单">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--bm-text-secondary)]">歌单名称</label>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：深夜循环、日系摇滚、纯音乐..."
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--bm-text-secondary)]">
            简介（可选）
          </label>
          <Input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="写一句描述吧"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" size="sm" loading={submitting} disabled={!name.trim()}>
            创建歌单
          </Button>
        </div>
      </form>
    </Modal>
  );
}
