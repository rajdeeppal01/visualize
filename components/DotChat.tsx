'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { FeedItem, ProfileSummary } from '@/lib/feed/types';
import { DOT_QUESTIONS, dotAnswer } from '@/lib/agent/dot';
import DotFace from './DotFace';
import { ArrowDownIcon } from './icons';

interface Message {
  role: 'you' | 'dot';
  text: string;
}

interface DotChatProps {
  item: FeedItem;
  profile: ProfileSummary | null;
  variant?: 'inline' | 'panel' | 'sheet';
}

const TYPE_SPEED = 14;

export default function DotChat({ item, profile, variant = 'inline' }: DotChatProps) {
  const [thread, setThread] = useState<Message[]>([]);
  const [typing, setTyping] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const timerRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const stopTyping = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => stopTyping, [stopTyping]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [thread, typing]);

  const ask = useCallback(
    (raw: string) => {
      const question = raw.trim();
      if (!question || typing !== null) return;
      setValue('');
      setThread((current) => [...current, { role: 'you', text: question }]);
      const answer = dotAnswer(question, item, profile);
      const reduce =
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) {
        setThread((current) => [...current, { role: 'dot', text: answer }]);
        return;
      }
      stopTyping();
      setTyping('');
      let index = 0;
      timerRef.current = window.setInterval(() => {
        index = Math.min(answer.length, index + 2);
        setTyping(answer.slice(0, index));
        if (index >= answer.length) {
          stopTyping();
          setTyping(null);
          setThread((current) => [...current, { role: 'dot', text: answer }]);
        }
      }, TYPE_SPEED);
    },
    [item, profile, stopTyping, typing]
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    ask(value);
  };

  const thinking = typing !== null;
  const isSheet = variant === 'sheet';
  const isEmpty = thread.length === 0 && !thinking;

  const askForm = (
    <form className="dot-ask" onSubmit={onSubmit}>
      <DotFace size={26} mood={thinking ? 'thinking' : 'idle'} delay="1.6s" />
      <label className="sr-only" htmlFor={`dot-q-${item.pin.id}-${variant}`}>
        Ask Dot about {item.pin.title}
      </label>
      <input
        id={`dot-q-${item.pin.id}-${variant}`}
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={isSheet ? 'ask about this pin…' : 'ask dot about this image…'}
        autoComplete="off"
        enterKeyHint="send"
      />
      <button type="submit" className="dot-send" aria-label="Ask Dot" disabled={!value.trim() || thinking}>
        <ArrowDownIcon size={14} />
      </button>
    </form>
  );

  const chips = isEmpty ? (
    <div className="dot-chips" aria-label="Suggested questions">
      {DOT_QUESTIONS.map((entry) => (
        <button type="button" key={entry.label} className="dot-chip" onClick={() => ask(entry.question)}>
          {entry.label}
        </button>
      ))}
    </div>
  ) : null;

  const threadBlock = isEmpty ? null : (
    <div className="dot-thread" ref={scrollRef} role="log" aria-live="polite">
      {thread.map((message, index) => (
        <p className={`dot-msg dot-msg-${message.role}`} key={index}>
          {message.text}
        </p>
      ))}
      {thinking && (
        <p className="dot-msg dot-msg-dot is-typing">
          {typing ? typing : <span className="dot-typing"><i /><i /><i /></span>}
          {typing && <span className="dot-caret" aria-hidden="true" />}
        </p>
      )}
    </div>
  );

  const note = <p className="dot-note">reads this pin’s pixels and the feed’s reason · on-device</p>;

  if (isSheet) {
    return (
      <div className="dot-chat dot-chat-sheet">
        {threadBlock}
        {isEmpty && (
          <p className="dot-sheet-intro">
            I read this pin’s pixels and the reason the ranker gave it. Ask about the light, the palette, who
            made it, or why it landed in your feed.
          </p>
        )}
        {chips}
        {askForm}
        {note}
      </div>
    );
  }

  return (
    <div className={`dot-chat dot-chat-${variant}`}>
      {askForm}
      {chips}
      {threadBlock}
      {note}
    </div>
  );
}
