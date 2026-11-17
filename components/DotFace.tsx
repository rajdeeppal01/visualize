'use client';

import { useEffect, useId, useRef } from 'react';
import type { CSSProperties } from 'react';

type Mood = 'idle' | 'thinking' | 'pleased' | 'asleep';

interface DotFaceProps {
  size?: number;
  mood?: Mood;
  delay?: string;
  className?: string;
}

export default function DotFace({ size = 44, mood = 'idle', delay = '0s', className = '' }: DotFaceProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const gradient = `dot-body-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const rect = node.getBoundingClientRect();
        const dx = (event.clientX - (rect.left + rect.width / 2)) / Math.max(160, window.innerWidth * 0.4);
        const dy = (event.clientY - (rect.top + rect.height / 2)) / Math.max(160, window.innerHeight * 0.4);
        node.style.setProperty('--dot-eye-x', `${Math.max(-1.5, Math.min(1.5, dx * 1.6)).toFixed(2)}px`);
        node.style.setProperty('--dot-eye-y', `${Math.max(-1.1, Math.min(1.1, dy * 1.3)).toFixed(2)}px`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <span
      ref={ref}
      className={`dot-face dot-face-${mood}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size, '--blink-delay': delay } as CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 44 44" role="presentation" focusable="false">
        <defs>
          <radialGradient id={gradient} cx="34%" cy="26%" r="82%">
            <stop offset="0%" stopColor="#dd7e52" />
            <stop offset="58%" stopColor="#bd5830" />
            <stop offset="100%" stopColor="#8f3b1c" />
          </radialGradient>
        </defs>
        <circle className="dot-body" cx="22" cy="23.2" r="16.4" fill={`url(#${gradient})`} />
        <ellipse className="dot-gloss" cx="15.6" cy="15.8" rx="5.3" ry="3.2" transform="rotate(-27 15.6 15.8)" />
        <g className="dot-eyes">
          <ellipse className="dot-eye" cx="16.5" cy="23.4" rx="2.35" ry="2.95" />
          <ellipse className="dot-eye" cx="27.5" cy="23.4" rx="2.35" ry="2.95" />
        </g>
        <path
          className="dot-mouth"
          d={mood === 'pleased' ? 'M18.8 28.6c1.9 2 4.5 2 6.4 0' : 'M19.7 28.9c1.5 1.2 3.1 1.2 4.6 0'}
        />
      </svg>
      {mood === 'thinking' && (
        <span className="dot-think">
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}
