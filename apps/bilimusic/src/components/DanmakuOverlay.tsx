import { useEffect, useRef, useState } from 'react';
import type { DanmakuItem } from '@bili-music/shared';
import { biliApi } from '../lib/tauri';

interface ActiveBullet {
  uid: string;
  text: string;
  lane: number;
  durationSec: number;
}

interface DanmakuOverlayProps {
  cid: number;
  currentTime: number;
  playing: boolean;
  enabled: boolean;
}

const LANE_TOPS = ['76px', '118px', '160px', '202px'];

export function DanmakuOverlay({
  cid,
  currentTime,
  playing,
  enabled,
}: DanmakuOverlayProps) {
  const [pool, setPool] = useState<DanmakuItem[]>([]);
  const [active, setActive] = useState<ActiveBullet[]>([]);
  const cursorRef = useRef(0);
  const lastTimeRef = useRef(0);
  const laneRef = useRef(0);

  useEffect(() => {
    if (!enabled || !cid) {
      setPool([]);
      setActive([]);
      return;
    }

    let cancelled = false;
    setActive([]);
    cursorRef.current = 0;
    lastTimeRef.current = 0;

    void biliApi
      .getDanmaku(cid)
      .then((items) => {
        if (cancelled) return;
        setPool(items);
        const idx = items.findIndex((it) => it.time >= currentTime);
        cursorRef.current = idx >= 0 ? idx : items.length;
        lastTimeRef.current = currentTime;
      })
      .catch(() => {
        if (!cancelled) setPool([]);
      });

    return () => {
      cancelled = true;
    };
  }, [cid, enabled]);

  useEffect(() => {
    if (!enabled || pool.length === 0) return;

    if (Math.abs(currentTime - lastTimeRef.current) > 2.5) {
      const idx = pool.findIndex((it) => it.time >= currentTime);
      cursorRef.current = idx >= 0 ? idx : pool.length;
      lastTimeRef.current = currentTime;
      setActive([]);
      return;
    }

    lastTimeRef.current = currentTime;

    const toSpawn: ActiveBullet[] = [];
    while (cursorRef.current < pool.length && pool[cursorRef.current].time <= currentTime + 0.25) {
      const item = pool[cursorRef.current];
      cursorRef.current += 1;
      if (currentTime - item.time > 2.0) continue;

      const lane = laneRef.current % LANE_TOPS.length;
      laneRef.current += 1;
      // Gentle, unhurried ambient speed (16s ~ 21s)
      const durationSec = 16 + (item.text.length % 6);
      toSpawn.push({
        uid: `${cid}_${cursorRef.current}_${item.time}`,
        text: item.text,
        lane,
        durationSec,
      });

      if (toSpawn.length >= 1) break;
    }

    if (toSpawn.length > 0) {
      setActive((prev) => [...prev.slice(-8), ...toSpawn]);
    }
  }, [currentTime, enabled, pool, cid]);

  if (!enabled || active.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none"
      style={{
        WebkitMaskImage:
          'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)',
        maskImage:
          'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)',
      }}
    >
      {active.map((b) => (
        <span
          key={b.uid}
          onAnimationEnd={() =>
            setActive((prev) => prev.filter((item) => item.uid !== b.uid))
          }
          className={`bm-danmaku-item absolute left-0 whitespace-nowrap text-[13px] font-medium tracking-wide text-[var(--bm-text-primary)]/60 drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)] ${
            !playing ? 'bm-danmaku-paused' : ''
          }`}
          style={{
            top: LANE_TOPS[b.lane],
            animationDuration: `${b.durationSec}s`,
            textShadow: '0 1px 8px rgba(0, 0, 0, 0.08)',
          }}
        >
          {b.text}
        </span>
      ))}
    </div>
  );
}
