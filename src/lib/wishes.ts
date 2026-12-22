import type { Timestamp } from 'firebase/firestore';

export type WishColor = 'butter' | 'peach' | 'mint' | 'sky' | 'lavender' | 'cream';

export interface Wish {
  id: string;
  text: string;
  color: WishColor;
  author: string;
  tilt: number;
  likes: number;
  hidden?: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface WishColorConfig {
  id: WishColor;
  label: string;
  bgClass: string;
  swatchClass: string;
  borderClass: string;
  pinHead: string;
  pinHighlight: string;
  pinRim: string;
}

export interface LotteryState {
  active: boolean;
  winnerWishId: string;
  drawnIds: string[];
  drawToken: number;
}

// Synchronized with firebase-blueprint.json and firestore.rules
export const MAX_WISH_LENGTH = 20;
export const MAX_AUTHOR_LENGTH = 20;
export const DEFAULT_AUTHOR = '匿名同仁';
export const WISHES_LIST_LIMIT = 150;
export const WISHES_COLLECTION = 'wishes';
export const HIDDEN_WISHES_COLLECTION = 'hiddenWishes';
export const LOTTERY_COLLECTION = 'appState';
export const LOTTERY_DOC_ID = 'lottery';

export const WISH_COLORS: WishColorConfig[] = [
  {
    id: 'butter',
    label: '奶油黃',
    bgClass: 'bg-[#F6EDD9]',
    swatchClass: 'bg-[#F5DA55]',
    borderClass: 'border-[#1B1816]',
    pinHead: '#B93822',
    pinHighlight: '#E06C58',
    pinRim: '#1B1816',
  },
  {
    id: 'peach',
    label: '蜜桃粉',
    bgClass: 'bg-[#F8E5E1]',
    swatchClass: 'bg-[#F5A891]',
    borderClass: 'border-[#1B1816]',
    pinHead: '#B93822',
    pinHighlight: '#E06C58',
    pinRim: '#1B1816',
  },
  {
    id: 'mint',
    label: '薄荷綠',
    bgClass: 'bg-[#E4ECE5]',
    swatchClass: 'bg-[#90D4AA]',
    borderClass: 'border-[#1B1816]',
    pinHead: '#B93822',
    pinHighlight: '#E06C58',
    pinRim: '#1B1816',
  },
  {
    id: 'sky',
    label: '晴空藍',
    bgClass: 'bg-[#E2ECF2]',
    swatchClass: 'bg-[#8CC3E8]',
    borderClass: 'border-[#1B1816]',
    pinHead: '#B93822',
    pinHighlight: '#E06C58',
    pinRim: '#1B1816',
  },
  {
    id: 'lavender',
    label: '薰衣草',
    bgClass: 'bg-[#ECE7F2]',
    swatchClass: 'bg-[#BEA2EA]',
    borderClass: 'border-[#1B1816]',
    pinHead: '#B93822',
    pinHighlight: '#E06C58',
    pinRim: '#1B1816',
  },
  {
    id: 'cream',
    label: '暖米白',
    bgClass: 'bg-[#EFECE4]',
    swatchClass: 'bg-[#EAE0C5]',
    borderClass: 'border-[#1B1816]',
    pinHead: '#B93822',
    pinHighlight: '#E06C58',
    pinRim: '#1B1816',
  },
];

export const WISH_COLOR_MAP: Record<WishColor, WishColorConfig> = WISH_COLORS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<WishColor, WishColorConfig>
);

export function isWishColor(value: unknown): value is WishColor {
  return (
    value === 'butter' ||
    value === 'peach' ||
    value === 'mint' ||
    value === 'sky' ||
    value === 'lavender' ||
    value === 'cream'
  );
}

export function getRandomTilt(): number {
  const choices = [-3, -2, -1, 1, 2, 3];
  return choices[Math.floor(Math.random() * choices.length)];
}

export function getTiltClass(tilt: number): string {
  const rounded = Math.max(-3, Math.min(3, Math.round(tilt)));
  switch (rounded) {
    case -3:
      return 'sm:-rotate-[1deg]';
    case -2:
      return 'sm:-rotate-[0.7deg]';
    case -1:
      return 'sm:-rotate-[0.4deg]';
    case 1:
      return 'sm:rotate-[0.4deg]';
    case 2:
      return 'sm:rotate-[0.7deg]';
    case 3:
      return 'sm:rotate-[1deg]';
    default:
      return '';
  }
}

export function formatWishTime(ts: Timestamp | null, nowMs: number): string {
  if (!ts) {
    return '剛剛';
  }
  const date = ts.toDate();
  const diffSec = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  if (diffSec < 60) {
    return '剛剛';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} 分鐘前`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return `${diffHour} 小時前`;
  }
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${month}/${day}`;
}

const LIKED_STORAGE_KEY = 'wishing_wall_liked_ids_v1';

export function readLikedWishIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LIKED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

export function writeLikedWishIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
