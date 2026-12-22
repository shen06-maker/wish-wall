import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { PenLine, RefreshCw } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HostDashboard } from './components/HostDashboard';
import { ScreenWallView } from './components/ScreenWallView';
import { WishComposer } from './components/WishComposer';
import { WishNote } from './components/WishNote';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  DEFAULT_AUTHOR,
  getRandomTilt,
  isWishColor,
  MAX_AUTHOR_LENGTH,
  MAX_WISH_LENGTH,
  readLikedWishIds,
  WISH_COLORS,
  WISHES_COLLECTION,
  WISHES_LIST_LIMIT,
  writeLikedWishIds,
  type Wish,
  type WishColor,
} from './lib/wishes';

type SortMode = 'newest' | 'popular';

function WishingWallApp() {
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [colorFilter, setColorFilter] = useState<WishColor | 'all'>('all');
  const [likedIds, setLikedIds] = useState<Set<string>>(() => readLikedWishIds());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [retryToken, setRetryToken] = useState(0);

  const knownIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedInitialRef = useRef(false);
  const [recentIds, setRecentIds] = useState<Set<string>>(new Set());
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingLikeIdsRef = useRef<Set<string>>(new Set());

  const showToast = (msg: string) => {
    setToastError(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastError(null), 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Update relative timestamps quietly every minute
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Real-time Firestore listener shared across all workshop participants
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
        const arrivedIds: string[] = [];

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.hidden === true) {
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
            arrivedIds.push(docSnap.id);
          }
          knownIdsRef.current.add(docSnap.id);
        });

        hasLoadedInitialRef.current = true;
        setWishes(nextWishes);
        setIsLoading(false);
        setLoadError(null);

        if (arrivedIds.length > 0) {
          setRecentIds((prev) => {
            const updated = new Set(prev);
            arrivedIds.forEach((id) => updated.add(id));
            return updated;
          });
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
          // Structured error already logged by handleFirestoreError; UI renders retry card
        }
      }
    );

    return unsubscribe;
  }, [retryToken]);

  const handleAddWish = async ({
    text,
    author,
    color,
  }: {
    text: string;
    author: string;
    color: WishColor;
  }): Promise<boolean> => {
    const cleanText = text.trim().slice(0, MAX_WISH_LENGTH);
    const cleanAuthor = author.trim().slice(0, MAX_AUTHOR_LENGTH) || DEFAULT_AUTHOR;
    if (!cleanText) return false;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const wishRef = doc(collection(db, WISHES_COLLECTION));
      await setDoc(wishRef, {
        text: cleanText,
        color,
        author: cleanAuthor,
        tilt: getRandomTilt(),
        likes: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNowMs(Date.now());
      return true;
    } catch (error) {
      const msg =
        error instanceof Error && error.message.toLowerCase().includes('quota')
          ? '今日免費資料庫額度已用盡，暫時無法張貼新願望。'
          : '張貼失敗了，請確認網路連線後再試一次。';
      setSubmitError(msg);
      try {
        handleFirestoreError(error, OperationType.CREATE, WISHES_COLLECTION);
      } catch {
        // Logged via handleFirestoreError; inline message shown on composer
      }
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleLike = async (wish: Wish) => {
    if (pendingLikeIdsRef.current.has(wish.id)) return;
    pendingLikeIdsRef.current.add(wish.id);

    const alreadyLiked = likedIds.has(wish.id);
    const nextLiked = !alreadyLiked;
    const delta = nextLiked ? 1 : -1;

    if (delta === -1 && wish.likes <= 0) {
      pendingLikeIdsRef.current.delete(wish.id);
      return;
    }

    // Optimistic update
    const nextLikedSet = new Set(likedIds);
    if (nextLiked) {
      nextLikedSet.add(wish.id);
    } else {
      nextLikedSet.delete(wish.id);
    }
    setLikedIds(nextLikedSet);
    writeLikedWishIds(nextLikedSet);
    setWishes((prev) =>
      prev.map((item) =>
        item.id === wish.id ? { ...item, likes: Math.max(0, item.likes + delta) } : item
      )
    );

    const path = `${WISHES_COLLECTION}/${wish.id}`;
    try {
      await updateDoc(doc(db, WISHES_COLLECTION, wish.id), {
        likes: increment(delta),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      setLikedIds(likedIds);
      writeLikedWishIds(likedIds);
      setWishes((prev) =>
        prev.map((item) =>
          item.id === wish.id ? { ...item, likes: wish.likes } : item
        )
      );
      showToast('愛心送出失敗，請稍後再試一次。');
      try {
        handleFirestoreError(error, OperationType.UPDATE, path);
      } catch {
        // Logged via handleFirestoreError; toast shown to user
      }
    } finally {
      pendingLikeIdsRef.current.delete(wish.id);
    }
  };

  const totalLikes = useMemo(
    () => wishes.reduce((sum, item) => sum + item.likes, 0),
    [wishes]
  );

  // Assign stable sequential numbers based on chronological order (oldest = #001)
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

  const visibleWishes = useMemo(() => {
    const filtered =
      colorFilter === 'all' ? wishes : wishes.filter((item) => item.color === colorFilter);
    if (sortMode === 'popular') {
      return [...filtered].sort((a, b) => {
        if (b.likes !== a.likes) return b.likes - a.likes;
        const aTime = a.createdAt?.toMillis() ?? nowMs;
        const bTime = b.createdAt?.toMillis() ?? nowMs;
        return bTime - aTime;
      });
    }
    return [...filtered].sort((a, b) => {
      const aTime = a.createdAt?.toMillis() ?? nowMs;
      const bTime = b.createdAt?.toMillis() ?? nowMs;
      return bTime - aTime;
    });
  }, [wishes, sortMode, colorFilter, nowMs]);

  const scrollToComposer = () => {
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => composerRef.current?.focus(), 220);
  };

  return (
    <div className="min-h-screen bg-[#F5F2EB] text-[#1B1816] flex flex-col">
      {/* Structural Editorial Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1B1816] bg-[#FCFAF7]">
        <div className="mx-auto grid h-16 max-w-[1600px] grid-cols-[auto_auto] sm:grid-cols-[240px_1fr_auto] items-center justify-between gap-4 px-5 sm:px-8">
          <a
            href="#top"
            className="font-serif text-2xl sm:text-[26px] font-black tracking-tight text-[#B93822] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B93822]"
          >
            活動現場互動站
          </a>

          <div
            role="tablist"
            aria-label="排序方式"
            className="hidden sm:inline-flex justify-self-center border border-[#1B1816]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sortMode === 'newest'}
              onClick={() => setSortMode('newest')}
              className={`min-h-[38px] border-r border-[#1B1816] px-4 font-serif text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                sortMode === 'newest'
                  ? 'bg-[#1B1816] text-[#F5F2EB]'
                  : 'bg-transparent text-[#1B1816] hover:bg-[#EFECE4]'
              }`}
            >
              最新張貼
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortMode === 'popular'}
              onClick={() => setSortMode('popular')}
              className={`min-h-[38px] px-4 font-serif text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                sortMode === 'popular'
                  ? 'bg-[#1B1816] text-[#F5F2EB]'
                  : 'bg-transparent text-[#1B1816] hover:bg-[#EFECE4]'
              }`}
            >
              最多愛心
            </button>
          </div>

          <button
            type="button"
            onClick={scrollToComposer}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 border border-[#1B1816] bg-[#1B1816] px-5 py-2 font-serif text-xs sm:text-[13px] font-bold text-[#F5F2EB] transition-colors hover:bg-[#B93822] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B93822] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>寫願望</span>
          </button>
        </div>
      </header>

      {/* Main Split Editorial Frame */}
      <main
        id="top"
        className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 border-b border-[#1B1816] lg:grid-cols-[440px_1fr] xl:grid-cols-[460px_1fr]"
      >
        {/* Left Column: Intro & Sticky Draft Form */}
        <aside className="flex flex-col justify-between border-b border-[#1B1816] bg-[#FCFAF7] px-5 py-8 sm:px-8 sm:py-10 lg:border-b-0 lg:border-r lg:px-10 lg:py-12">
          <div>
            <p className="mb-3 text-xs font-bold tracking-[0.12em] text-[#B93822]">
              研習現場 · 共同許願板
            </p>
            <h1 className="font-serif text-[clamp(2.1rem,3.4vw,3.1rem)] font-black leading-[1.12] tracking-[-0.03em] text-[#1B1816] [text-wrap:balance]">
              把新年願望
              <br />
              貼上許願牆
            </h1>
            <p className="mt-4 mb-8 text-[14px] leading-[1.68] text-[#1B1816]/65">
              寫一句話、選一張便利貼顏色，所有人的願望都會即時出現在這面牆上。
            </p>

            <WishComposer
              textareaRef={composerRef}
              isSubmitting={isSubmitting}
              submitError={submitError}
              onSubmit={handleAddWish}
            />
          </div>

          <p className="mt-10 hidden border-t border-[#1B1816]/15 pt-4 text-xs text-[#1B1816]/55 lg:block">
            免登入共同編輯 · 所有同仁即時同步顯示
          </p>
        </aside>

        {/* Right Column: Wall Controls & Indexed Wish Grid */}
        <section
          aria-label="大家的願望便利貼"
          className="flex flex-col bg-[#F5F2EB] px-5 py-7 sm:px-8 sm:py-8 lg:px-10 lg:py-9"
        >
          {/* Wall Controls Bar */}
          <div className="mb-7 flex flex-col gap-4 border-b border-[#1B1816] pb-5 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums text-[#1B1816]">
              <span className="border border-[#1B1816] bg-[#FCFAF7] px-2.5 py-1">
                共 {wishes.length} 則願望
              </span>
              <span className="border border-[#1B1816] bg-[#FCFAF7] px-2.5 py-1">
                共 {totalLikes} 顆愛心
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
              {/* Mobile sort toggle */}
              <div
                role="tablist"
                aria-label="排序方式"
                className="inline-flex border border-[#1B1816] sm:hidden"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sortMode === 'newest'}
                  onClick={() => setSortMode('newest')}
                  className={`min-h-[36px] border-r border-[#1B1816] px-3 font-serif text-xs font-bold transition-colors whitespace-nowrap ${
                    sortMode === 'newest'
                      ? 'bg-[#1B1816] text-[#F5F2EB]'
                      : 'bg-[#FCFAF7] text-[#1B1816]'
                  }`}
                >
                  最新張貼
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sortMode === 'popular'}
                  onClick={() => setSortMode('popular')}
                  className={`min-h-[36px] px-3 font-serif text-xs font-bold transition-colors whitespace-nowrap ${
                    sortMode === 'popular'
                      ? 'bg-[#1B1816] text-[#F5F2EB]'
                      : 'bg-[#FCFAF7] text-[#1B1816]'
                  }`}
                >
                  最多愛心
                </button>
              </div>

              {wishes.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-2"
                  role="group"
                  aria-label="篩選便利貼顏色"
                >
                  <button
                    type="button"
                    onClick={() => setColorFilter('all')}
                    className={`min-h-[32px] border border-[#1B1816] px-2.5 font-serif text-[11px] font-bold transition-colors whitespace-nowrap ${
                      colorFilter === 'all'
                        ? 'bg-[#1B1816] text-[#F5F2EB]'
                        : 'bg-[#FCFAF7] text-[#1B1816] hover:bg-[#EFECE4]'
                    }`}
                  >
                    全部
                  </button>
                  {WISH_COLORS.map((item) => {
                    const active = colorFilter === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={`只看${item.label}`}
                        aria-pressed={active}
                        title={item.label}
                        onClick={() => setColorFilter(active ? 'all' : item.id)}
                        className={`relative flex h-7 w-7 sm:h-6 sm:w-6 items-center justify-center rounded-full border-[1.5px] border-[#1B1816] transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B93822] ${item.swatchClass} ${
                          active ? 'scale-110' : 'hover:scale-105'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-[#1B1816]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Notes Area */}
          {isLoading ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 2xl:grid-cols-3 sm:gap-7">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  aria-hidden="true"
                  className="editorial-card-shadow h-[210px] border border-[#1B1816] bg-[#FCFAF7] p-6 animate-pulse"
                >
                  <div className="h-4 w-3/4 bg-[#1B1816]/12 mb-3" />
                  <div className="h-4 w-1/2 bg-[#1B1816]/10" />
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="mx-auto my-8 w-full max-w-md">
              <div className="editorial-card-shadow border border-[#1B1816] bg-[#FCFAF7] p-8 text-center">
                <p className="font-serif text-lg font-black text-[#1B1816] mb-2">
                  讀取失敗
                </p>
                <p className="text-sm text-[#1B1816]/65 mb-5">{loadError}</p>
                <button
                  type="button"
                  onClick={() => setRetryToken((t) => t + 1)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 border border-[#1B1816] bg-[#1B1816] px-5 py-2.5 text-sm font-bold text-[#F5F2EB] hover:bg-[#B93822] transition-colors"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  重新連線
                </button>
              </div>
            </div>
          ) : visibleWishes.length === 0 ? (
            <div className="mx-auto my-8 w-full max-w-md">
              <div className="editorial-card-shadow border border-[#1B1816] bg-[#FCFAF7] px-7 py-10 text-center">
                <p className="font-serif text-xl font-black text-[#1B1816] mb-2">
                  {colorFilter === 'all'
                    ? '牆上還空空的'
                    : '這個顏色還沒有願望'}
                </p>
                <p className="text-sm leading-relaxed text-[#1B1816]/65">
                  {colorFilter === 'all'
                    ? '成為第一個貼上新年願望的同仁吧，寫好按下「貼上去」就會馬上出現。'
                    : '換個顏色看看，或是現在就貼上第一張吧。'}
                </p>
                {colorFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setColorFilter('all')}
                    className="mt-5 inline-flex min-h-[40px] items-center justify-center border border-[#1B1816] bg-[#F5F2EB] px-4 py-2 text-xs font-bold text-[#1B1816] hover:bg-[#1B1816] hover:text-[#F5F2EB] transition-colors"
                  >
                    顯示全部顏色
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid flex-1 content-start grid-cols-1 gap-6 sm:grid-cols-2 2xl:grid-cols-3 sm:gap-7 pb-4">
              {visibleWishes.map((wish) => (
                <WishNote
                  key={wish.id}
                  wish={wish}
                  indexNumber={wishIndexMap.get(wish.id) ?? 1}
                  liked={likedIds.has(wish.id)}
                  nowMs={nowMs}
                  isNew={recentIds.has(wish.id)}
                  onToggleLike={handleToggleLike}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="bg-[#FCFAF7] px-5 sm:px-8 py-3">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 text-xs text-[#1B1816]/65">
          <span>新年許願牆 · 願望即時共用，不需要登入</span>
          <span className="font-mono text-[11px] tabular-nums">
            共 {wishes.length} 則願望
          </span>
        </div>
      </footer>

      {toastError && (
        <div
          role="alert"
          className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 border border-[#1B1816] bg-[#B93822] px-5 py-3 text-sm font-bold text-white editorial-card-shadow whitespace-nowrap"
        >
          {toastError}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const viewMode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('view')
      : null;

  return (
    <ErrorBoundary>
      {viewMode === 'screen' ? (
        <ScreenWallView />
      ) : viewMode === 'host' ? (
        <HostDashboard />
      ) : (
        <WishingWallApp />
      )}
    </ErrorBoundary>
  );
}
