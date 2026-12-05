import {
  Briefcase,
  Gamepad2,
  Gift,
  HeartPulse,
  Home,
  Laptop,
  MoreHorizontal,
  Receipt,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  TrainFront,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';
import { CATEGORY_MAP } from '../core/categories';

const ICON_MAP: Record<string, typeof Utensils> = {
  Utensils,
  ShoppingBasket,
  TrainFront,
  ShoppingBag,
  Home,
  HeartPulse,
  Gamepad2,
  Shirt,
  Laptop,
  Gift,
  MoreHorizontal,
  Briefcase,
  Receipt,
  TrendingUp,
  Wallet,
};

export function CategoryBadge({
  categoryId,
  size = 'md',
}: {
  categoryId: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const cat = CATEGORY_MAP[categoryId] ?? CATEGORY_MAP.other_expense;
  const Icon = ICON_MAP[cat.icon] ?? MoreHorizontal;
  const boxCls =
    size === 'sm' ? 'w-7 h-7 rounded-xl' : size === 'lg' ? 'w-11 h-11 rounded-2xl' : 'w-10 h-10 rounded-2xl';
  const iconSize = size === 'sm' ? 14 : size === 'lg' ? 20 : 18;

  return (
    <div
      className={`${boxCls} flex items-center justify-center shrink-0 ring-1 ring-inset ring-black/5`}
      style={{ backgroundColor: `${cat.color}16`, color: cat.color }}
    >
      <Icon size={iconSize} strokeWidth={2.1} />
    </div>
  );
}
