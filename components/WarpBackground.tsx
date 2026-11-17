import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';

interface WarpBackgroundProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
  perspective?: number;
  beamsPerSide?: number;
  beamSize?: number;
  beamDelayMax?: number;
  beamDelayMin?: number;
  beamDuration?: number;
  gridColor?: string;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const HUES = [16, 32, 45, 154];

function noise(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

export default function WarpBackground({
  children,
  className = '',
  perspective = 100,
  beamsPerSide = 3,
  beamSize = 5,
  beamDelayMax = 3,
  beamDelayMin = 0,
  beamDuration = 3,
  gridColor = 'rgba(243, 239, 231, 0.14)',
  ...rest
}: WarpBackgroundProps) {
  const cellsPerSide = Math.floor(100 / beamSize);
  const step = cellsPerSide / beamsPerSide;

  return (
    <div className={`warp-background ${className}`.trim()} aria-hidden="true" {...rest}>
      <div
        className="warp-canvas"
        style={
          {
            '--warp-perspective': `${perspective}px`,
            '--warp-grid': gridColor,
            '--warp-beam-size': `${beamSize}%`,
            '--warp-depth': '100cqmax'
          } as CSSProperties
        }
      >
        {SIDES.map((side, sideIndex) => (
          <div className={`warp-side warp-side-${side}`} key={side}>
            {Array.from({ length: beamsPerSide }, (_, index) => {
              const seed = (sideIndex + 1) * 31.7 + (index + 1) * 17.3;
              return (
                <span
                  className="warp-beam"
                  key={index}
                  style={
                    {
                      '--beam-x': `${Math.floor(index * step) * beamSize}%`,
                      '--beam-width': `${beamSize}%`,
                      '--beam-ratio': `${1 + Math.floor(noise(seed) * 8)}`,
                      '--beam-hue': HUES[Math.floor(noise(seed + 0.5) * HUES.length) % HUES.length],
                      '--beam-delay': `${beamDelayMin + noise(seed + 1) * (beamDelayMax - beamDelayMin)}s`,
                      '--beam-duration': `${beamDuration}s`
                    } as CSSProperties
                  }
                />
              );
            })}
          </div>
        ))}
      </div>
      {children ? <div className="warp-content">{children}</div> : null}
    </div>
  );
}
