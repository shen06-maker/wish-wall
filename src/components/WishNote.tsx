import { useState } from 'react';
import { Heart } from 'lucide-react';
import {
  formatWishTime,
  getTiltClass,
  WISH_COLOR_MAP,
  type Wish,
} from '../lib/wishes';

interface WishNoteProps {
  wish: Wish;
  indexNumber: number;
  liked: boolean;
  nowMs: number;
  isNew?: boolean;
  onToggleLike: (wish: Wish) => void;
}

export function WishNote({
  wish,
  indexNumber,
  liked,
  nowMs,
  isNew = false,
  onToggleLike,
}: WishNoteProps) {
  const [popping, setPopping] = useState(false);
  const theme = WISH_COLOR_MAP[wish.color] ?? WISH_COLOR_MAP.butter;
  const tiltClass = getTiltClass(wish.tilt);
  const formattedIndex = `#${String(indexNumber).padStart(3, '0')}`;

  const handleHeartClick = () => {
    setPopping(false);
    window.requestAnimationFrame(() => setPopping(true));
    onToggleLike(wish);
  };

  return (
    <article className={`relative ${isNew ? 'animate-card-enter' : ''}`}>
      <div
        className={`editorial-card-shadow relative flex min-h-[210px] flex-col justify-between border border-[#1B1816] p-6 sm:p-7 transition-all duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:rotate-0 ${theme.bgClass} ${tiltClass}`}
      >
        <span
          aria-hidden="true"
          className="absolute top-3 right-3.5 font-mono text-[10px] tabular-nums text-[#1B1816]/60"
        >
          {formattedIndex}
        </span>

        <p className="mt-2 font-serif text-[19px] font-bold leading-[1.6] text-[#1B1816] whitespace-pre-wrap break-words">
          {wish.text}
        </p>

        <footer className="mt-6 flex items-center justify-between gap-2 border-t border-[#1B1816] pt-3">
          <div className="min-w-0 flex items-center gap-1.5 font-mono text-[11px] text-[#1B1816]/65">
            <span className="truncate font-sans">{wish.author}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0 whitespace-nowrap tabular-nums">
              {formatWishTime(wish.createdAt, nowMs)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleHeartClick}
            aria-pressed={liked}
            aria-label={
              liked
                ? `收回愛心，目前 ${wish.likes} 個喜歡`
                : `按愛心喜歡這則願望，目前 ${wish.likes} 個喜歡`
            }
            className={`-mr-2 -my-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 px-2 font-mono text-xs font-bold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B93822] ${
              liked ? 'text-[#B93822]' : 'text-[#1B1816] hover:text-[#B93822]'
            }`}
          >
            <Heart
              className={`h-4 w-4 transition-transform duration-150 ${popping ? 'animate-heart-pop' : ''} ${
                liked ? 'fill-[#B93822] stroke-[#B93822]' : 'stroke-current'
              }`}
              onAnimationEnd={() => setPopping(false)}
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>{wish.likes}</span>
          </button>
        </footer>
      </div>
    </article>
  );
}
