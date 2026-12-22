import { type FormEvent, type KeyboardEvent, type RefObject, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import {
  DEFAULT_AUTHOR,
  MAX_AUTHOR_LENGTH,
  MAX_WISH_LENGTH,
  WISH_COLOR_MAP,
  WISH_COLORS,
  type WishColor,
} from '../lib/wishes';

interface WishComposerProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmit: (payload: { text: string; author: string; color: WishColor }) => Promise<boolean>;
}

export function WishComposer({
  textareaRef,
  isSubmitting,
  submitError,
  onSubmit,
}: WishComposerProps) {
  const [text, setText] = useState('');
  const [author, setAuthor] = useState('');
  const [color, setColor] = useState<WishColor>('butter');
  const [localError, setLocalError] = useState<string | null>(null);
  const [justPosted, setJustPosted] = useState(false);
  const submittingRef = useRef(false);

  const selectedTheme = WISH_COLOR_MAP[color];
  const trimmedLength = text.trim().length;
  const remainingChars = Math.max(0, MAX_WISH_LENGTH - text.length);
  const displayError = localError || submitError;

  const submitWish = async () => {
    if (submittingRef.current || isSubmitting) return;
    const cleanText = text.trim();
    if (!cleanText) {
      setLocalError('請先寫下一句新年願望再貼上去喔。');
      textareaRef.current?.focus();
      return;
    }
    if (cleanText.length > MAX_WISH_LENGTH) {
      setLocalError(`願望最多 ${MAX_WISH_LENGTH} 個字。`);
      return;
    }

    const cleanAuthor = author.trim().slice(0, MAX_AUTHOR_LENGTH) || DEFAULT_AUTHOR;
    setLocalError(null);
    submittingRef.current = true;

    let ok = false;
    try {
      ok = await onSubmit({
        text: cleanText,
        author: cleanAuthor,
        color,
      });
    } finally {
      submittingRef.current = false;
    }

    if (ok) {
      setText('');
      setJustPosted(true);
      const currentIdx = WISH_COLORS.findIndex((c) => c.id === color);
      const nextColor = WISH_COLORS[(currentIdx + 1) % WISH_COLORS.length].id;
      setColor(nextColor);
      window.setTimeout(() => setJustPosted(false), 1800);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isSubmitting) {
      void submitWish();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isSubmitting) {
      e.preventDefault();
      void submitWish();
    }
  };

  return (
    <section aria-label="寫下新年願望" className="w-full pt-2">
      <form
        onSubmit={handleFormSubmit}
        className={`relative editorial-composer-shadow border border-[#1B1816] p-6 sm:p-7 transition-colors duration-200 ${selectedTheme.bgClass}`}
      >
        <span className="pointer-events-none absolute -top-2.5 left-5 bg-[#1B1816] px-2 py-0.5 font-mono text-[10px] tracking-[0.12em] text-[#FCFAF7]">
          寫張便利貼
        </span>

        <label htmlFor="wish-text-input" className="sr-only">
          新年願望
        </label>
        <div className="flex items-start justify-between gap-3">
          <textarea
            ref={textareaRef}
            id="wish-text-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (localError) setLocalError(null);
            }}
            onKeyDown={handleKeyDown}
            maxLength={MAX_WISH_LENGTH}
            rows={3}
            placeholder="寫下一句你的新年願望……"
            className="min-w-0 flex-1 min-h-[96px] resize-none bg-transparent font-serif text-[17px] leading-[1.6] text-[#1B1816] placeholder:text-[#1B1816]/40 focus:outline-none"
          />
          <span
            aria-live="polite"
            className={`shrink-0 pt-1 font-mono text-[11px] font-bold tabular-nums whitespace-nowrap ${
              remainingChars === 0 ? 'text-[#B93822]' : 'text-[#1B1816]/65'
            }`}
          >
            還能打 {remainingChars} 字
          </span>
        </div>

        <div className="my-2 flex items-center justify-between gap-3 border-y border-dashed border-[#1B1816]/20 py-3">
          <input
            type="text"
            aria-label="暱稱（選填）"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            maxLength={MAX_AUTHOR_LENGTH}
            placeholder="你的名字（選填）"
            className="min-w-0 flex-1 bg-transparent font-serif text-[13px] text-[#1B1816] placeholder:text-[#1B1816]/45 focus:outline-none"
          />
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#1B1816]/65">
            {text.length} / {MAX_WISH_LENGTH}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div
            role="radiogroup"
            aria-label="選擇便利貼顏色"
            className="flex flex-wrap items-center gap-2"
          >
            {WISH_COLORS.map((item) => {
              const active = item.id === color;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setColor(item.id)}
                  className={`relative flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-full border-[1.5px] border-[#1B1816] transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B93822] focus-visible:ring-offset-2 ${item.swatchClass} ${
                    active ? 'scale-110' : 'hover:scale-105'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 sm:h-2 sm:w-2 rounded-full bg-[#1B1816]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={isSubmitting || trimmedLength === 0}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 border border-[#1B1816] px-5 py-2.5 font-serif text-[13px] font-bold text-white transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B1816] focus-visible:ring-offset-2 whitespace-nowrap shrink-0 ${
              isSubmitting
                ? 'bg-[#8C8680] cursor-not-allowed'
                : 'bg-[#B93822] hover:bg-[#9D2E1B] active:translate-x-0.5 active:translate-y-0.5 disabled:bg-[#9C9690] disabled:cursor-not-allowed'
            }`}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {isSubmitting ? '貼上中…' : '貼上去'}
          </button>
        </div>

        {displayError && (
          <p role="alert" className="mt-3 text-xs font-bold text-[#B93822]">
            {displayError}
          </p>
        )}

        {justPosted && !displayError && (
          <p role="status" className="mt-3 text-xs font-bold text-[#1B1816]">
            已貼上許願牆，大家都看得到囉。
          </p>
        )}
      </form>
    </section>
  );
}
