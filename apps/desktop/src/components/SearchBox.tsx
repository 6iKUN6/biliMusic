import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Clock, Search, Trash2, X } from 'lucide-react';
import { extractBvid } from '@bili-music/shared';
import { Button, Input } from '@bili-music/ui';
import { biliApi } from '../lib/tauri';

interface SearchBoxProps {
  value: string;
  loading?: boolean;
  onChange: (value: string) => void;
  onSearch: (keyword: string) => void;
  placeholder?: string;
  roundedButton?: boolean;
  className?: string;
}

export function SearchBox({
  value,
  loading = false,
  onChange,
  onSearch,
  placeholder = '搜歌名 / UP主，或粘贴 BV 号与链接...',
  roundedButton = false,
  className = '',
}: SearchBoxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const refreshHistory = async () => {
    try {
      const items = await biliApi.listSearchHistory();
      setHistory(items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshHistory();
  }, []);

  // Close popover when clicking outside
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Debounced Bilibili search suggestions
  useEffect(() => {
    const trimmed = value.trim();
    if (!open || !trimmed || extractBvid(trimmed)) {
      setSuggestions([]);
      setActiveIndex(-1);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const list = await biliApi.getSearchSuggestions(trimmed);
        setSuggestions(list);
        setActiveIndex(-1);
      } catch {
        setSuggestions([]);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [value, open]);

  const dismissKeyboard = () => {
    inputRef.current?.blur();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const commitSearch = async (raw: string) => {
    const keyword = raw.trim();
    if (!keyword) return;
    setOpen(false);
    dismissKeyboard();
    onChange(keyword);
    if (!extractBvid(keyword)) {
      try {
        await biliApi.addSearchHistory(keyword);
        void refreshHistory();
      } catch {
        // ignore
      }
    }
    onSearch(keyword);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (activeIndex >= 0 && suggestions[activeIndex]) {
      void commitSearch(suggestions[activeIndex]);
    } else {
      void commitSearch(value);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      }
    }
  };

  const handleRemoveHistory = async (kw: string) => {
    try {
      await biliApi.removeSearchHistory(kw);
      setHistory((prev) => prev.filter((item) => item !== kw));
    } catch {
      // ignore
    }
  };

  const handleClearHistory = async () => {
    try {
      await biliApi.clearSearchHistory();
      setHistory([]);
    } catch {
      // ignore
    }
  };

  const trimmed = value.trim();
  const showSuggestions = open && trimmed.length > 0 && suggestions.length > 0;
  const showHistory = open && trimmed.length === 0 && history.length > 0;

  return (
    <div ref={containerRef} className={`relative flex-1 ${className}`}>
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <Input
          inputRef={inputRef}
          type="text"
          enterKeyHint="search"
          value={value}
          onFocus={() => {
            setOpen(true);
            void refreshHistory();
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          leftIcon={<Search className="h-4 w-4" strokeWidth={1.9} />}
          rightSlot={
            value ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setSuggestions([]);
                  setOpen(true);
                }}
                aria-label="清空输入"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--bm-text-muted)] hover:bg-[var(--bm-bg-hover)] hover:text-[var(--bm-text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : undefined
          }
          className={`flex-1 ${roundedButton ? 'h-10' : ''}`}
        />
        <Button
          type="submit"
          size="md"
          loading={loading}
          className={roundedButton ? 'h-10 rounded-full px-4' : ''}
        >
          {extractBvid(value) ? '解析' : '搜索'}
        </Button>
      </form>

      {/* Dropdown Panel: Suggestions or Local History */}
      {(showSuggestions || showHistory) && (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] p-2 shadow-[var(--bm-shadow-md)]">
          {showSuggestions ? (
            <div className="space-y-0.5">
              <p className="px-2.5 py-1 text-[11px] font-semibold text-[var(--bm-text-muted)]">
                搜索提示
              </p>
              {suggestions.map((item, idx) => (
                <button
                  key={item}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void commitSearch(item);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors cursor-pointer ${
                    idx === activeIndex
                      ? 'bg-[var(--bm-brand-soft)] text-[var(--bm-brand)]'
                      : 'text-[var(--bm-text-primary)] hover:bg-[var(--bm-bg-hover)]'
                  }`}
                >
                  <Search className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  <span className="truncate">{item}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-2 p-1">
              <div className="flex items-center justify-between px-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--bm-text-muted)]">
                  <Clock className="h-3 w-3" />
                  <span>最近搜索</span>
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void handleClearHistory();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--bm-text-muted)] hover:text-[var(--bm-danger)] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>清空</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 px-1 pb-1">
                {history.map((kw) => (
                  <div
                    key={kw}
                    className="group inline-flex items-center gap-1 rounded-full border border-[var(--bm-border)] bg-[var(--bm-bg-subtle)] pl-3 pr-1.5 py-1 text-xs text-[var(--bm-text-primary)] transition-colors hover:border-[var(--bm-brand)]/50 hover:bg-[var(--bm-brand-soft)]"
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void commitSearch(kw);
                      }}
                      className="max-w-[160px] truncate cursor-pointer hover:text-[var(--bm-brand)]"
                    >
                      {kw}
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void handleRemoveHistory(kw);
                      }}
                      aria-label={`删除 ${kw}`}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--bm-text-muted)] hover:bg-black/10 hover:text-[var(--bm-text-primary)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
