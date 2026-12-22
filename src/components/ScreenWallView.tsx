import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  type Timestamp,
} from 'firebase/firestore';
import { Heart, RefreshCw, Trophy } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_AUTHOR,
  formatWishTime,
  isWishColor,
  LOTTERY_COLLECTION,
  LOTTERY_DOC_ID,
  WISH_COLOR_MAP,
  WISHES_COLLECTION,
  WISHES_LIST_LIMIT,
  type LotteryState,
  type Wish,
} from '../lib/wishes';

const SPOTLIGHT_DURATION_MS = 3000;
const LOTTERY_SPIN_DURATION_MS = 3000;
const LOTTERY_SPIN_INTERVAL_MS = 90;

const CONFETTI_PIECES = Array.from({ length: 36 }, (_, idx) => {
  const colorClasses = [
    'bg-[#B93822]',
    'bg-[#F5DA55]',
    'bg-[#90D4AA]',
    'bg-[#8CC3E8]',
    'bg-[#F5A891]',
    'bg-[#BEA2EA]',
  ];
  const leftClasses = [
    'left-[3%]', 'left-[7%]', 'left-[11%]', 'left-[15%]', 'left-[19%]', 'left-[23%]',
    'left-[27%]', 'left-[31%]', 'left-[35%]', 'left-[39%]', 'left-[43%]', 'left-[47%]',
    'left-[51%]', 'left-[55%]', 'left-[59%]', 'left-[63%]', 'left-[67%]', 'left-[71%]',
    'left-[75%]', 'left-[79%]', 'left-[83%]', 'left-[87%]', 'left-[91%]', 'left-[95%]',
  ];
  const swayClasses = [
    'confetti-sway-a',
    'confetti-sway-b',
    'confetti-sway-c',
    'confetti-sway-d',
    'confetti-sway-e',
    'confetti-sway-f',
  ];
  const sizeClasses = ['w-3 h-3', 'w-2.5 h-4', 'w-3.5 h-2.5'];
  return {
    id: idx,
    color: colorClasses[idx % colorClasses.length],
    left: leftClasses[(idx * 5) % leftClasses.length],
    sway: swayClasses[idx % swayClasses.length],
    size: sizeClasses[idx % sizeClasses.length],
  };
});

export function ScreenWallView() {
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [retryToken, setRetryToken] = useState(0);

  const [spotlightWish, setSpotlightWish] = useState<Wish | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedInitialRef = useRef(false);
  const queueRef = useRef<Wish[]>([]);
  const isShowingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const [lottery, setLottery] = useState<LotteryState>({
    active: false,
    winnerWishId: '',
    drawnIds: [],
    drawToken: 0,
  });
  const [lotteryPhase, setLotteryPhase] = useState<'idle' | 'spinning' | 'winner'>('idle');
  const [spinningWish, setSpinningWish] = useState<Wish | null>(null);
  const wishesRef = useRef<Wish[]>([]);
  const hasLoadedLotteryRef = useRef(false);
  const lastAnimatedTokenRef = useRef<number>(0);
  const spinIntervalRef = useRef<number | null>(null);
  const spinTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    wishesRef.current = wishes;
  }, [wishes]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
      if (spinIntervalRef.current) {
        window.clearInterval(spinIntervalRef.current);
      }
      if (spinTimeoutRef.current) {
        window.clearTimeout(spinTimeoutRef.current);
      }
    };
  }, []);

  const showNextSpotlight = () => {
    const next = queueRef.current.shift();
    if (!next) {
      isShowingRef.current = false;
      setSpotlightWish(null);
      setHighlightedId(null);
      return;
    }

    isShowingRef.current = true;
    setSpotlightWish(next);
    setHighlightedId(next.id);

    timerRef.current = window.setTimeout(() => {
      setSpotlightWish(null);
      setHighlightedId(null);
      isShowingRef.current = false;
      showNextSpotlight();
    }, SPOTLIGHT_DURATION_MS);
  };

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    hasLoadedInitialRef.current = false;

    const liveQuery = query(
      collection(db, WISHES_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(WISHES_LIST_LIMIT)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const nextWishes: Wish[] = [];
        const arrivedWishes: Wish[] = [];

        const hiddenIds = new Set<string>();

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.hidden === true) {
            hiddenIds.add(docSnap.id);
            knownIdsRef.current.add(docSnap.id);
            return;
          }
          const wish: Wish = {
            id: docSnap.id,
            text: typeof data.text === 'string' ? data.text : '',
            color: isWishColor(data.color) ? data.color : 'butter',
            author: typeof data.author === 'string' ? data.author : DEFAULT_AUTHOR,
            tilt: typeof data.tilt === 'number' ? data.tilt : 1,
            likes: typeof data.likes === 'number' && data.likes >= 0 ? data.likes : 0,
            hidden: false,
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
          nextWishes.push(wish);

          if (hasLoadedInitialRef.current && !knownIdsRef.current.has(docSnap.id)) {
            arrivedWishes.push(wish);
          }
          knownIdsRef.current.add(docSnap.id);
        });

        hasLoadedInitialRef.current = true;
        setWishes(nextWishes);
        setIsLoading(false);
        setLoadError(null);

        if (hiddenIds.size > 0) {
          queueRef.current = queueRef.current.filter((item) => !hiddenIds.has(item.id));
          setSpotlightWish((current) =>
            current && hiddenIds.has(current.id) ? null : current
          );
          setHighlightedId((current) =>
            current && hiddenIds.has(current) ? null : current
          );
        }

        if (arrivedWishes.length > 0) {
          queueRef.current.push(...arrivedWishes);
          if (!isShowingRef.current) {
            showNextSpotlight();
          }
        }
      },
      (error) => {
        setIsLoading(false);
        const msg =
          error.message?.toLowerCase().includes('quota')
            ? '今日免費資料庫額度已用盡，請稍後或明日再試。'
            : '暫時無法讀取許願牆，請檢查網路後再重試。';
        setLoadError(msg);
        try {
          handleFirestoreError(error, OperationType.LIST, WISHES_COLLECTION);
        } catch {
          // Structured error logged via handleFirestoreError; retry UI shown below
        }
      }
    );

    return unsubscribe;
  }, [retryToken]);

  // Listen to host-controlled lottery state on /appState/lottery
  useEffect(() => {
    const lotteryRef = doc(db, LOTTERY_COLLECTION, LOTTERY_DOC_ID);
    const unsubscribe = onSnapshot(
      lotteryRef,
      (docSnap) => {
        if (!docSnap.exists()) {
          hasLoadedLotteryRef.current = true;
          setLottery({
            active: false,
            winnerWishId: '',
            drawnIds: [],
            drawToken: 0,
          });
          return;
        }
        const data = docSnap.data();
        const nextState: LotteryState = {
          active: data.active === true,
          winnerWishId: typeof data.winnerWishId === 'string' ? data.winnerWishId : '',
          drawnIds: Array.isArray(data.drawnIds)
            ? data.drawnIds.filter((item): item is string => typeof item === 'string')
            : [],
          drawToken: typeof data.drawToken === 'number' ? data.drawToken : 0,
        };
        setLottery(nextState);
      },
      (error) => {
        try {
          handleFirestoreError(
            error,
            OperationType.GET,
            `${LOTTERY_COLLECTION}/${LOTTERY_DOC_ID}`
          );
        } catch {
          // Logged via handleFirestoreError
        }
      }
    );

    return unsubscribe;
  }, []);

  // Coordinate 3-second shuffle animation + winner reveal on the big screen
  useEffect(() => {
    const clearSpinTimers = () => {
      if (spinIntervalRef.current) {
        window.clearInterval(spinIntervalRef.current);
        spinIntervalRef.current = null;
      }
      if (spinTimeoutRef.current) {
        window.clearTimeout(spinTimeoutRef.current);
        spinTimeoutRef.current = null;
      }
    };

    if (!lottery.active || !lottery.winnerWishId) {
      clearSpinTimers();
      setLotteryPhase('idle');
      setSpinningWish(null);
      hasLoadedLotteryRef.current = true;
      lastAnimatedTokenRef.current = lottery.drawToken;
      return;
    }

    // If the screen was opened mid-draw, show the winner card directly
    if (!hasLoadedLotteryRef.current) {
      hasLoadedLotteryRef.current = true;
      lastAnimatedTokenRef.current = lottery.drawToken;
      setLotteryPhase('winner');
      return;
    }

    if (lottery.drawToken === lastAnimatedTokenRef.current) {
      return;
    }

    lastAnimatedTokenRef.current = lottery.drawToken;
    clearSpinTimers();
    setSpotlightWish(null);
    setLotteryPhase('spinning');

    const pool = wishesRef.current;
    let cursor = 0;
    if (pool.length > 0) {
      setSpinningWish(pool[0]);
      spinIntervalRef.current = window.setInterval(() => {
        const currentPool = wishesRef.current;
        if (currentPool.length === 0) return;
        cursor = (cursor + 1 + Math.floor(Math.random() * Math.max(1, currentPool.length - 1))) % currentPool.length;
        setSpinningWish(currentPool[cursor]);
      }, LOTTERY_SPIN_INTERVAL_MS);
    }

    spinTimeoutRef.current = window.setTimeout(() => {
      clearSpinTimers();
      setSpinningWish(null);
      setLotteryPhase('winner');
    }, LOTTERY_SPIN_DURATION_MS);
  }, [lottery.active, lottery.drawToken, lottery.winnerWishId]);

  const winnerWish = useMemo(
    () =>
      lottery.winnerWishId
        ? wishes.find((item) => item.id === lottery.winnerWishId) ?? null
        : null,
    [wishes, lottery.winnerWishId]
  );

  const totalLikes = useMemo(
    () => wishes.reduce((sum, item) => sum + item.likes, 0),
    [wishes]
  );

  const wishIndexMap = useMemo(() => {
    const sortedAsc = [...wishes].sort((a, b) => {
      const aTime = a.createdAt?.toMillis() ?? nowMs;
      const bTime = b.createdAt?.toMillis() ?? nowMs;
      if (aTime !== bTime) return aTime - bTime;
      return a.id.localeCompare(b.id);
    });
    const map = new Map<string, number>();
    sortedAsc.forEach((item, idx) => map.set(item.id, idx + 1));
    return map;
  }, [wishes, nowMs]);

  const topThree = useMemo(() => {
    return [...wishes]
      .sort((a, b) => {
        if (b.likes !== a.likes) return b.likes - a.likes;
        const aTime = a.createdAt?.toMillis() ?? nowMs;
        const bTime = b.createdAt?.toMillis() ?? nowMs;
        return bTime - aTime;
      })
      .slice(0, 3);
  }, [wishes, nowMs]);

  return (
    <div className="min-h-screen bg-[#F5F2EB] text-[#1B1816] flex flex-col">
      {/* Bold Projector Header — no input controls */}
      <header className="border-b-2 border-[#1B1816] bg-[#FCFAF7] px-6 py-4 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-serif text-3xl lg:text-4xl font-black tracking-tight text-[#B93822]">
            活動現場互動站
          </h1>

          <div className="flex items-center gap-3 font-mono text-base lg:text-lg font-bold tabular-nums text-[#1B1816]">
            <span className="border-2 border-[#1B1816] bg-[#F5F2EB] px-4 py-1.5">
              共 {wishes.length} 則願望
            </span>
            <span className="border-2 border-[#1B1816] bg-[#F5F2EB] px-4 py-1.5">
              共 {totalLikes} 顆愛心
            </span>
          </div>
        </div>
      </header>

      {/* Main Projector Split: Enlarged Wall Left + Top 3 Leaderboard Right */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_420px]">
        {/* Enlarged Wishes Wall */}
        <section
          aria-label="即時許願牆"
          className="p-6 lg:p-8 xl:p-10 bg-[#F5F2EB]"
        >
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-7">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  aria-hidden="true"
                  className="h-[240px] border-2 border-[#1B1816] bg-[#FCFAF7] p-7 animate-pulse"
                />
              ))}
            </div>
          ) : loadError ? (
            <div className="flex h-full items-center justify-center py-16">
              <div className="max-w-lg border-2 border-[#1B1816] bg-[#FCFAF7] p-10 text-center">
                <p className="font-serif text-2xl font-black text-[#1B1816] mb-3">
                  讀取失敗
                </p>
                <p className="text-lg text-[#1B1816]/70 mb-6">{loadError}</p>
                <button
                  type="button"
                  onClick={() => setRetryToken((t) => t + 1)}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 border-2 border-[#1B1816] bg-[#1B1816] px-6 py-3 text-base font-bold text-[#F5F2EB] hover:bg-[#B93822] transition-colors"
                >
                  <RefreshCw className="h-5 w-5" aria-hidden="true" />
                  重新連線
                </button>
              </div>
            </div>
          ) : wishes.length === 0 ? (
            <div className="flex h-full items-center justify-center py-16">
              <div className="max-w-lg border-2 border-[#1B1816] bg-[#FCFAF7] px-10 py-14 text-center">
                <p className="font-serif text-3xl font-black text-[#1B1816] mb-3">
                  等待第一則願望登場
                </p>
                <p className="text-lg text-[#1B1816]/65">
                  大家送出新年願望後，便利貼會即時飛進這個大螢幕。
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 xl:gap-8 content-start">
              {wishes.map((wish) => {
                const theme = WISH_COLOR_MAP[wish.color] ?? WISH_COLOR_MAP.butter;
                const indexNumber = wishIndexMap.get(wish.id) ?? 1;
                const isHighlighted = highlightedId === wish.id;
                return (
                  <article key={wish.id} className="relative isolate">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 translate-x-[5px] translate-y-[5px] bg-[#1B1816]"
                    />
                    <div
                      className={`relative flex min-h-[235px] flex-col justify-between border-2 border-[#1B1816] p-7 xl:p-8 ${theme.bgClass} ${
                        isHighlighted ? 'animate-screen-glow z-10' : ''
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute top-3.5 right-4 font-mono text-sm font-bold tabular-nums text-[#1B1816]/55"
                      >
                        #{String(indexNumber).padStart(3, '0')}
                      </span>

                      <p className="mt-3 font-serif text-2xl xl:text-[28px] 2xl:text-[32px] font-black leading-[1.45] text-[#1B1816] whitespace-pre-wrap break-words">
                        {wish.text}
                      </p>

                      <footer className="mt-6 flex items-center justify-between gap-3 border-t-2 border-[#1B1816] pt-3.5">
                        <div className="min-w-0 flex items-center gap-2 font-mono text-sm text-[#1B1816]/70">
                          <span className="truncate font-serif font-bold text-[#1B1816]">
                            {wish.author}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 whitespace-nowrap tabular-nums">
                            {formatWishTime(wish.createdAt, nowMs)}
                          </span>
                        </div>

                        <div className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xl font-bold tabular-nums text-[#B93822]">
                          <Heart
                            className="h-5 w-5 fill-[#B93822] stroke-[#B93822]"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span>{wish.likes}</span>
                        </div>
                      </footer>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Sidebar: Top 3 Hearts Leaderboard */}
        <aside
          aria-label="愛心前三名排行"
          className="border-t-2 lg:border-t-0 lg:border-l-2 border-[#1B1816] bg-[#FCFAF7] p-6 lg:p-7 xl:p-8 flex flex-col"
        >
          <div className="flex items-center gap-3 border-b-2 border-[#1B1816] pb-4 mb-6">
            <Trophy className="h-7 w-7 text-[#B93822] shrink-0" strokeWidth={2.2} aria-hidden="true" />
            <h2 className="font-serif text-2xl xl:text-[28px] font-black tracking-tight text-[#1B1816]">
              愛心前三名
            </h2>
          </div>

          {topThree.length === 0 ? (
            <p className="py-10 text-center font-serif text-lg text-[#1B1816]/55">
              目前還沒有排行資料
            </p>
          ) : (
            <ol className="flex flex-col gap-5">
              {topThree.map((wish, idx) => {
                const rank = idx + 1;
                const theme = WISH_COLOR_MAP[wish.color] ?? WISH_COLOR_MAP.butter;
                const isFirst = rank === 1;
                return (
                  <li key={wish.id} className="relative isolate">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 translate-x-[4px] translate-y-[4px] bg-[#1B1816]"
                    />
                    <div
                      className={`relative border-2 border-[#1B1816] p-5 ${theme.bgClass}`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span
                          className={`inline-flex items-center justify-center border-2 border-[#1B1816] px-2.5 py-0.5 font-mono text-base font-bold tabular-nums ${
                            isFirst
                              ? 'bg-[#B93822] text-[#FCFAF7]'
                              : 'bg-[#1B1816] text-[#F5F2EB]'
                          }`}
                        >
                          NO.{rank}
                        </span>

                        <div className="inline-flex items-center gap-1.5 font-mono text-2xl font-bold tabular-nums text-[#B93822]">
                          <Heart
                            className="h-6 w-6 fill-[#B93822] stroke-[#B93822]"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span>{wish.likes}</span>
                        </div>
                      </div>

                      <p className="font-serif text-xl xl:text-2xl font-black leading-[1.45] text-[#1B1816] break-words">
                        {wish.text}
                      </p>

                      <p className="mt-3 pt-2.5 border-t border-[#1B1816]/40 font-serif text-sm font-bold text-[#1B1816]/75 truncate">
                        {wish.author}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </main>

      {/* Flying Spotlight Overlay when a new wish arrives (3s glow then settles) */}
      {spotlightWish && lotteryPhase === 'idle' && (
        <div
          key={spotlightWish.id}
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-1/2 z-50 w-[min(90vw,680px)] animate-screen-fly-in"
        >
          <div className="relative isolate">
            <div
              aria-hidden="true"
              className="absolute inset-0 translate-x-[10px] translate-y-[10px] bg-[#1B1816]"
            />
            <div
              className={`relative border-4 border-[#B93822] px-10 py-10 sm:px-12 sm:py-12 ${
                (WISH_COLOR_MAP[spotlightWish.color] ?? WISH_COLOR_MAP.butter).bgClass
              }`}
            >
              <span className="inline-block bg-[#B93822] px-3 py-1 font-mono text-xs font-bold tracking-[0.12em] text-[#FCFAF7] mb-5">
                新願望登場
              </span>
              <p className="font-serif text-4xl sm:text-5xl font-black leading-[1.35] text-[#1B1816] break-words">
                {spotlightWish.text}
              </p>
              <p className="mt-6 pt-4 border-t-2 border-[#1B1816] font-serif text-xl font-bold text-[#1B1816]/80">
                {spotlightWish.author}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Synchronized Lottery Draw Overlay (3s shuffle + enlarged winner + confetti) */}
      {lotteryPhase !== 'idle' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="現場抽獎結果"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1816]/80 backdrop-blur-sm p-6 overflow-hidden"
        >
          {lotteryPhase === 'winner' && (
            <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
              {CONFETTI_PIECES.map((piece) => (
                <span
                  key={piece.id}
                  className={`absolute -top-6 rounded-[2px] animate-confetti-piece ${piece.color} ${piece.left} ${piece.sway} ${piece.size}`}
                />
              ))}
            </div>
          )}

          {lotteryPhase === 'spinning' ? (
            <div className="relative isolate w-[min(92vw,760px)]">
              <div
                aria-hidden="true"
                className="absolute inset-0 translate-x-[10px] translate-y-[10px] bg-[#1B1816]"
              />
              <div
                className={`relative border-4 border-[#1B1816] px-10 py-12 sm:px-14 sm:py-14 text-center transition-colors duration-75 ${
                  (WISH_COLOR_MAP[spinningWish?.color ?? 'butter'] ?? WISH_COLOR_MAP.butter).bgClass
                }`}
              >
                <span className="inline-block bg-[#1B1816] px-4 py-1.5 font-serif text-sm font-bold tracking-[0.14em] text-[#F5DA55] mb-6">
                  正在抽出得獎人…
                </span>
                <p className="min-h-[120px] flex items-center justify-center font-serif text-4xl sm:text-5xl lg:text-6xl font-black leading-[1.35] text-[#1B1816] break-words">
                  {spinningWish?.text ?? '準備揭曉…'}
                </p>
                <p className="mt-6 pt-4 border-t-2 border-[#1B1816]/60 font-serif text-2xl font-bold text-[#1B1816]/75">
                  {spinningWish?.author ?? ''}
                </p>
              </div>
            </div>
          ) : (
            <div className="relative isolate w-[min(92vw,820px)] animate-winner-pop">
              <div
                aria-hidden="true"
                className="absolute inset-0 translate-x-[12px] translate-y-[12px] bg-[#1B1816]"
              />
              <div
                className={`relative border-[6px] border-[#B93822] px-10 py-12 sm:px-14 sm:py-16 text-center ${
                  (WISH_COLOR_MAP[winnerWish?.color ?? 'butter'] ?? WISH_COLOR_MAP.butter).bgClass
                }`}
              >
                <span className="inline-block bg-[#B93822] px-5 py-1.5 font-serif text-base font-black tracking-[0.14em] text-[#FCFAF7] mb-7">
                  恭喜得獎
                </span>
                <p className="font-serif text-4xl sm:text-6xl lg:text-7xl font-black leading-[1.3] text-[#1B1816] break-words">
                  {winnerWish ? winnerWish.text : '得獎願望已更新'}
                </p>
                {winnerWish && (
                  <p className="mt-8 pt-5 border-t-2 border-[#1B1816] font-serif text-2xl sm:text-3xl font-bold text-[#1B1816]/85">
                    {winnerWish.author}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
