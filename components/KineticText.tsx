import type { CSSProperties, HTMLAttributes } from 'react';

type KineticTag = 'span' | 'h1' | 'h2' | 'h3' | 'p';

interface KineticTextProps extends HTMLAttributes<HTMLElement> {
  text: string;
  as?: KineticTag;
  style?: CSSProperties;
}

export default function KineticText({ text, as: Tag = 'span', className = '', style, ...rest }: KineticTextProps) {
  return (
    <Tag {...rest} className={`kinetic-text ${className}`.trim()} style={style}>
      {text.split('').map((letter, index) => (
        <span key={index} aria-hidden="true" className="kinetic-letter">
          {letter === ' ' ? '\u00A0' : letter}
        </span>
      ))}
      <span className="sr-only">{text}</span>
    </Tag>
  );
}
