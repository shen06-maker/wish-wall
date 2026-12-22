import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { Eye, EyeOff, Gift, Heart, LogOut, X } from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_AUTHOR,
  formatWishTime,
  HIDDEN_WISHES_COLLECTION,
  isWishColor,
  LOTTERY_COLLECTION,
  LOTTERY_DOC_ID,
  WISH_COLOR_MAP,
  WISHES_COLLECTION,
  WISHES_LIST_LIMIT,
  type LotteryState,
  type Wish,
} from '../lib/wishes';

type AccessStatus = 'checking-auth' | 'signed-out' | 'verifying-host' | 'denied' | 'authorized';

export function HostDashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [accessStatus, setAccessStatus] = useState<AccessStatus>('checking-auth');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [visibleWishes, setVisibleWishes] = useState<Wish[]>([]);
  const [hiddenWishes, setHiddenWishes] = useState<Wish[]>([]);
  const [isLoadingWishes, setIsLoadingWishes] = useState(false);
  const [wishError, setWishError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const migratedLegacyRef = useRef(false);
  const [lottery, setLottery] = useState<LotteryState>({
    active: false,
    winnerWishId: '',
    drawnIds: [],
    drawToken: 0,
  });
  const [isUpdatingLottery, setIsUpdatingLottery] = useState(false);
  const [lotteryError, setLotteryError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthError(null);

      if (!nextUser) {
        setVisibleWishes([]);
        setHiddenWishes([]);
        setAccessStatus('signed-out');
        return;
      }

      setAccessStatus('verifying-host');
      try {
        // Verified strictly by Firestore security rules (hostAccess allow get: if isHost())
        await getDocFromServer(doc(db, 'hostAccess', 'check'));
        if (!active) return;
        setAccessStatus('authorized');
      } catch (error) {
        if (!active) return;
        const message = error instanceof Error ? error.message.toLowerCase() : '';
        if (message.includes('permission') || message.includes('insufficient')) {
          setAccessStatus('denied');
        } else {
          setAccessStatus('denied');
          try {
            handleFirestoreError(error, OperationType.GET, 'hostAccess/check');
          } catch {
            // Logged via handleFirestoreError
          }
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // One-time atomic migration of any legacy docs marked hidden:true inside /wishes into /hiddenWishes
  useEffect(() => {
    if (accessStatus !== 'authorized' || migratedLegacyRef.current) return;
    migratedLegacyRef.current = true;

    const migrateLegacyHidden = async () => {
      try {
        const legacyQuery = query(
          collection(db, WISHES_COLLECTION),
          where('hidden', '==', true),
          limit(WISHES_LIST_LIMIT)
        );
        const snap = await getDocs(legacyQuery);
        if (snap.empty) return;
        const batch = writeBatch(db);
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          batch.set(doc(db, HIDDEN_WISHES_COLLECTION, docSnap.id), {
            text: typeof data.text === 'string' ? data.text : '',
            color: isWishColor(data.color) ? data.color : 'butter',
            author: typeof data.author === 'string' ? data.author : DEFAULT_AUTHOR,
            tilt: typeof data.tilt === 'number' ? data.tilt : 1,
            likes: typeof data.likes === 'number' && data.likes >= 0 ? data.likes : 0,
            hidden: true,
            createdAt: data.createdAt ?? serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.delete(doc(db, WISHES_COLLECTION, docSnap.id));
        });
        await batch.commit();
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.WRITE, HIDDEN_WISHES_COLLECTION);
        } catch {
          // Logged via handleFirestoreError
        }
      }
    };

    void migrateLegacyHidden();
  }, [accessStatus]);

  useEffect(() => {
    if (accessStatus !== 'authorized') return;
    setIsLoadingWishes(true);
    setWishError(null);

    const visibleQuery = query(
      collection(db, WISHES_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(WISHES_LIST_LIMIT)
    );
    const hiddenQuery = query(
      collection(db, HIDDEN_WISHES_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(WISHES_LIST_LIMIT)
    );

    const unsubVisible = onSnapshot(
      visibleQuery,
      (snapshot) => {
        const nextWishes: Wish[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          nextWishes.push({
            id: docSnap.id,
            text: typeof data.text === 'string' ? data.text : '',
            color: isWishColor(data.color) ? data.color : 'butter',
            author: typeof data.author === 'string' ? data.author : DEFAULT_AUTHOR,
            tilt: typeof data.tilt === 'number' ? data.tilt : 1,
            likes: typeof data.likes === 'number' && data.likes >= 0 ? data.likes : 0,
            hidden: data.hidden === true,
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          });
        });
        setVisibleWishes(nextWishes);
        setIsLoadingWishes(false);
        setWishError(null);
      },
      (error) => {
        setIsLoadingWishes(false);
        setWishError('暫時無法讀取願望資料，請稍後再試。');
        try {
          handleFirestoreError(error, OperationType.LIST, WISHES_COLLECTION);
        } catch {
          // Logged via handleFirestoreError
        }
      }
    );

    const unsubHidden = onSnapshot(
      hiddenQuery,
      (snapshot) => {
        const nextHidden: Wish[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          nextHidden.push({
            id: docSnap.id,
            text: typeof data.text === 'string' ? data.text : '',
            color: isWishColor(data.color) ? data.color : 'butter',
            author: typeof data.author === 'string' ? data.author : DEFAULT_AUTHOR,
            tilt: typeof data.tilt === 'number' ? data.tilt : 1,
            likes: typeof data.likes === 'number' && data.likes >= 0 ? data.likes : 0,
            hidden: true,
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          });
        });
        setHiddenWishes(nextHidden);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, HIDDEN_WISHES_COLLECTION);
        } catch {
          // Logged via handleFirestoreError
        }
      }
    );

    return () => {
      unsubVisible();
      unsubHidden();
    };
  }, [accessStatus]);

  const wishes = useMemo(() => {
    const byId = new Map<string, Wish>();
    visibleWishes.forEach((item) => byId.set(item.id, item));
    hiddenWishes.forEach((item) => byId.set(item.id, { ...item, hidden: true }));
    return Array.from(byId.values()).sort((a, b) => {
      const aTime = a.createdAt?.toMillis() ?? nowMs;
      const bTime = b.createdAt?.toMillis() ?? nowMs;
      return bTime - aTime;
    });
  }, [visibleWishes, hiddenWishes, nowMs]);

  useEffect(() => {
    if (accessStatus !== 'authorized') return;
    const lotteryRef = doc(db, LOTTERY_COLLECTION, LOTTERY_DOC_ID);
    const unsubscribe = onSnapshot(
      lotteryRef,
      (docSnap) => {
        if (!docSnap.exists()) {
          setLottery({
            active: false,
            winnerWishId: '',
            drawnIds: [],
            drawToken: 0,
          });
          return;
        }
        const data = docSnap.data();
        setLottery({
          active: data.active === true,
          winnerWishId: typeof data.winnerWishId === 'string' ? data.winnerWishId : '',
          drawnIds: Array.isArray(data.drawnIds)
            ? data.drawnIds.filter((item): item is string => typeof item === 'string')
            : [],
          drawToken: typeof data.drawToken === 'number' ? data.drawToken : 0,
        });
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
  }, [accessStatus]);

  const handleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
      if (code !== 'auth/popup-closed-by-user') {
        setAuthError('Google 登入失敗，請稍後再試一次。');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setVisibleWishes([]);
    setHiddenWishes([]);
    await signOut(auth);
  };

  const handleToggleHidden = async (wish: Wish) => {
    if (updatingId) return;
    setUpdatingId(wish.id);
    setWishError(null);
    const nextHidden = !wish.hidden;
    const path = nextHidden
      ? `${HIDDEN_WISHES_COLLECTION}/${wish.id}`
      : `${WISHES_COLLECTION}/${wish.id}`;

    const payload = {
      text: wish.text,
      color: wish.color,
      author: wish.author,
      tilt: wish.tilt,
      likes: wish.likes,
      hidden: nextHidden,
      createdAt: wish.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      if (nextHidden) {
        // Atomically move wish out of public /wishes into host-only /hiddenWishes
        batch.set(doc(db, HIDDEN_WISHES_COLLECTION, wish.id), payload);
        batch.delete(doc(db, WISHES_COLLECTION, wish.id));
      } else {
        // Atomically restore wish from /hiddenWishes back to public /wishes
        batch.set(doc(db, WISHES_COLLECTION, wish.id), payload);
        batch.delete(doc(db, HIDDEN_WISHES_COLLECTION, wish.id));
      }
      await batch.commit();
    } catch (error) {
      setWishError(
        nextHidden
          ? '隱藏失敗，請確認你仍是主持人後再試。'
          : '恢復失敗，請確認你仍是主持人後再試。'
      );
      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const totalLikes = useMemo(
    () => wishes.reduce((sum, item) => sum + item.likes, 0),
    [wishes]
  );

  const drawnIdSet = useMemo(() => new Set(lottery.drawnIds), [lottery.drawnIds]);

  const eligibleWishes = useMemo(
    () => wishes.filter((item) => item.hidden !== true && !drawnIdSet.has(item.id)),
    [wishes, drawnIdSet]
  );

  const currentWinner = useMemo(
    () =>
      lottery.active && lottery.winnerWishId
        ? wishes.find((item) => item.id === lottery.winnerWishId) ?? null
        : null,
    [wishes, lottery.active, lottery.winnerWishId]
  );

  const handleDrawWinner = async () => {
    if (isUpdatingLottery || eligibleWishes.length === 0) return;
    setIsUpdatingLottery(true);
    setLotteryError(null);

    const winner = eligibleWishes[Math.floor(Math.random() * eligibleWishes.length)];
    const nextDrawnIds = Array.from(new Set([...lottery.drawnIds, winner.id])).slice(0, 150);
    const nextToken = lottery.drawToken + 1;
    const path = `${LOTTERY_COLLECTION}/${LOTTERY_DOC_ID}`;

    try {
      await setDoc(doc(db, LOTTERY_COLLECTION, LOTTERY_DOC_ID), {
        active: true,
        winnerWishId: winner.id,
        drawnIds: nextDrawnIds,
        drawToken: nextToken,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      setLotteryError('抽獎失敗，請確認你仍是主持人後再試。');
      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setIsUpdatingLottery(false);
    }
  };

  const handleEndDraw = async () => {
    if (isUpdatingLottery || !lottery.active) return;
    setIsUpdatingLottery(true);
    setLotteryError(null);
    const path = `${LOTTERY_COLLECTION}/${LOTTERY_DOC_ID}`;

    try {
      await setDoc(doc(db, LOTTERY_COLLECTION, LOTTERY_DOC_ID), {
        active: false,
        winnerWishId: '',
        drawnIds: lottery.drawnIds.slice(0, 150),
        drawToken: lottery.drawToken,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      setLotteryError('結束抽獎失敗，請稍後再試。');
      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setIsUpdatingLottery(false);
    }
  };

  const hiddenCount = useMemo(
    () => wishes.filter((item) => item.hidden === true).length,
    [wishes]
  );

  // Loading / verifying gate
  if (accessStatus === 'checking-auth' || accessStatus === 'verifying-host') {
    return (
      <div className="min-h-screen bg-[#F5F2EB] text-[#1B1816] flex items-center justify-center p-6">
        <div className="editorial-card-shadow border border-[#1B1816] bg-[#FCFAF7] px-8 py-7 text-center">
          <p className="font-serif text-lg font-bold">驗證身分中…</p>
        </div>
      </div>
    );
  }

  // Not signed in — Google sign-in gate
  if (accessStatus === 'signed-out') {
    return (
      <div className="min-h-screen bg-[#F5F2EB] text-[#1B1816] flex items-center justify-center p-6">
        <div className="editorial-composer-shadow max-w-md w-full border border-[#1B1816] bg-[#FCFAF7] p-8 text-center">
          <p className="mb-2 text-xs font-bold tracking-[0.12em] text-[#B93822]">
            主持人後台
          </p>
          <h1 className="font-serif text-2xl font-black text-[#1B1816] mb-3">
            活動現場互動站
          </h1>
          <p className="text-sm leading-relaxed text-[#1B1816]/65 mb-6">
            請先使用 Google 帳號登入，只有主持人信箱可以進入管理後台。
          </p>

          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className="inline-flex min-h-[46px] w-full items-center justify-center border border-[#1B1816] bg-[#1B1816] px-6 py-3 font-serif text-sm font-bold text-[#F5F2EB] transition-colors hover:bg-[#B93822] disabled:bg-[#8C8680] disabled:cursor-not-allowed"
          >
            {signingIn ? '登入中…' : '使用 Google 帳號登入'}
          </button>

          {authError && (
            <p role="alert" className="mt-4 text-xs font-bold text-[#B93822]">
              {authError}
            </p>
          )}
        </div>
      </div>
    );
  }

  // Non-host account — show ONLY 「你不是主持人」 and logout button
  if (accessStatus === 'denied') {
    return (
      <div className="min-h-screen bg-[#F5F2EB] text-[#1B1816] flex flex-col items-center justify-center gap-6 p-6">
        <p className="font-serif text-2xl font-black text-[#1B1816]">
          你不是主持人
        </p>
        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 border border-[#1B1816] bg-[#1B1816] px-6 py-2.5 font-serif text-sm font-bold text-[#F5F2EB] transition-colors hover:bg-[#B93822]"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          登出
        </button>
      </div>
    );
  }

  // Verified Host Dashboard
  return (
    <div className="min-h-screen bg-[#F5F2EB] text-[#1B1816] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-[#1B1816] bg-[#FCFAF7]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-serif text-xl sm:text-2xl font-black tracking-tight text-[#B93822] whitespace-nowrap">
              活動現場互動站
            </h1>
            <span className="hidden sm:inline-block border border-[#1B1816] bg-[#F5F2EB] px-2 py-0.5 font-serif text-xs font-bold whitespace-nowrap">
              主持人後台
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user?.email && (
              <span className="hidden md:inline-block font-mono text-xs text-[#1B1816]/65">
                {user.email}
              </span>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 border border-[#1B1816] bg-[#1B1816] px-4 py-2 font-serif text-xs font-bold text-[#F5F2EB] transition-colors hover:bg-[#B93822] whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              登出
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8">
        {/* Host-only Lottery Controls */}
        <section
          aria-label="現場抽獎控制"
          className="mb-6 border border-[#1B1816] bg-[#FCFAF7] p-5 editorial-card-shadow"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-serif text-base font-black text-[#1B1816]">
                現場隨機抽獎
              </p>
              <p className="mt-1 font-mono text-xs tabular-nums text-[#1B1816]/65">
                可抽 {eligibleWishes.length} 則（不含已隱藏與已抽過） · 已抽 {lottery.drawnIds.length} 則
              </p>
              {currentWinner && (
                <p className="mt-2 font-serif text-sm font-bold text-[#B93822]">
                  本次得獎：「{currentWinner.text}」（{currentWinner.author}）
                </p>
              )}
              {!currentWinner && lottery.active && (
                <p className="mt-2 font-serif text-sm font-bold text-[#B93822]">
                  大螢幕正在顯示抽獎畫面
                </p>
              )}
              {lotteryError && (
                <p role="alert" className="mt-2 text-xs font-bold text-[#B93822]">
                  {lotteryError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isUpdatingLottery || eligibleWishes.length === 0}
                onClick={() => void handleDrawWinner()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 border border-[#1B1816] bg-[#B93822] px-5 py-2.5 font-serif text-sm font-bold text-white transition-colors hover:bg-[#9D2E1B] disabled:bg-[#9C9690] disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Gift className="h-4 w-4" aria-hidden="true" />
                {isUpdatingLottery ? '抽獎中…' : '抽一位得獎人'}
              </button>

              {lottery.active && (
                <button
                  type="button"
                  disabled={isUpdatingLottery}
                  onClick={() => void handleEndDraw()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-[#1B1816] bg-[#1B1816] px-4 py-2.5 font-serif text-sm font-bold text-[#F5F2EB] transition-colors hover:bg-[#3A322C] disabled:bg-[#8C8680] disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  結束抽獎
                </button>
              )}
            </div>
          </div>
        </section>

        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#1B1816] pb-4">
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
            <span className="border border-[#1B1816] bg-[#FCFAF7] px-3 py-1.5">
              共 {wishes.length} 則願望
            </span>
            <span className="border border-[#1B1816] bg-[#FCFAF7] px-3 py-1.5">
              共 {totalLikes} 顆愛心
            </span>
            {hiddenCount > 0 && (
              <span className="border border-[#1B1816] bg-[#EFECE4] px-3 py-1.5 text-[#1B1816]/75">
                已隱藏 {hiddenCount} 則
              </span>
            )}
          </div>
          {wishError && (
            <p role="alert" className="text-xs font-bold text-[#B93822]">
              {wishError}
            </p>
          )}
        </div>

        {isLoadingWishes ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                aria-hidden="true"
                className="h-20 border border-[#1B1816] bg-[#FCFAF7] animate-pulse"
              />
            ))}
          </div>
        ) : wishes.length === 0 ? (
          <div className="editorial-card-shadow border border-[#1B1816] bg-[#FCFAF7] p-10 text-center">
            <p className="font-serif text-lg font-bold text-[#1B1816]/75">
              目前還沒有任何願望
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {wishes.map((wish) => {
              const theme = WISH_COLOR_MAP[wish.color] ?? WISH_COLOR_MAP.butter;
              const isHidden = wish.hidden === true;
              const isUpdating = updatingId === wish.id;

              return (
                <article
                  key={wish.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#1B1816] px-5 py-4 transition-opacity ${
                    isHidden ? 'bg-[#EAE6DE] opacity-70' : theme.bgClass
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`font-serif text-lg font-bold break-words ${
                        isHidden ? 'line-through text-[#1B1816]/60' : 'text-[#1B1816]'
                      }`}
                    >
                      {wish.text}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[#1B1816]/65">
                      <span className="font-serif font-medium">{wish.author}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatWishTime(wish.createdAt, nowMs)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums text-[#B93822] font-bold">
                        <Heart className="h-3.5 w-3.5 fill-[#B93822] stroke-[#B93822]" aria-hidden="true" />
                        {wish.likes}
                      </span>
                      {isHidden && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-serif font-bold text-[#1B1816]/75">已隱藏</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => void handleToggleHidden(wish)}
                      className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 border border-[#1B1816] px-4 py-1.5 font-serif text-xs font-bold transition-colors disabled:bg-[#8C8680] disabled:text-[#FCFAF7] disabled:cursor-not-allowed whitespace-nowrap ${
                        isHidden
                          ? 'bg-[#1B1816] text-[#F5F2EB] hover:bg-[#B93822]'
                          : 'bg-[#FCFAF7] text-[#1B1816] hover:bg-[#B93822] hover:text-white'
                      }`}
                    >
                      {isHidden ? (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          {isUpdating ? '恢復中…' : '恢復'}
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          {isUpdating ? '隱藏中…' : '隱藏'}
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
