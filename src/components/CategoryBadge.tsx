import {
  Apple,
  Baby,
  Beer,
  Bike,
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  Dumbbell,
  Film,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartHandshake,
  HeartPulse,
  Home,
  Laptop,
  MoreHorizontal,
  Music,
  PawPrint,
  PiggyBank,
  Plane,
  Receipt,
  Scissors,
  Shield,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sofa,
  Sparkles,
  TrainFront,
  TrendingUp,
  Utensils,
  Wallet,
  Wrench,
} from 'lucide-react';
import { getCategoryDef } from '../core/categories';
import type { CategoryDef } from '../core/types';

export const ICON_MAP: Record<string, typeof Utensils> = {
  Utensils,
  Coffee,
  Beer,
  Apple,
  ShoppingBasket,
  TrainFront,
  Car,
  Plane,
  Bike,
  ShoppingBag,
  Home,
  Sofa,
  Wrench,
  HeartPulse,
  Gamepad2,
  Film,
  Music,
  BookOpen,
  GraduationCap,
  Dumbbell,
  PawPrint,
  Baby,
  Shirt,
  Sparkles,
  Scissors,
  Laptop,
  Smartphone,
  Gift,
  HeartHandshake,
  Shield,
  Briefcase,
  Receipt,
  TrendingUp,
  PiggyBank,
  Wallet,
  MoreHorizontal,
};

export function CategoryBadge({
  categoryId,
  customCategories = [],
  icon,
  color,
  size = 'md',
}: {
  categoryId?: string;
  customCategories?: CategoryDef[];
  icon?: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const def = categoryId ? getCategoryDef(categoryId, customCategories) : undefined;
  const resolvedIcon = icon ?? def?.icon ?? 'MoreHorizontal';
  const resolvedColor = color ?? def?.color ?? '#64748b';
  const Icon = ICON_MAP[resolvedIcon] ?? MoreHorizontal;
  const boxCls =
    size === 'sm'
      ? 'w-7 h-7 rounded-xl'
      : size === 'lg'
        ? 'w-11 h-11 rounded-2xl'
        : 'w-10 h-10 rounded-2xl';
  const iconSize = size === 'sm' ? 14 : size === 'lg' ? 20 : 18;

  return (
    <div
      className={`${boxCls} flex items-center justify-center shrink-0 ring-1 ring-inset ring-black/5 dark:ring-white/10`}
      style={{ backgroundColor: `${resolvedColor}1a`, color: resolvedColor }}
    >
      <Icon size={iconSize} strokeWidth={2.1} />
    </div>
  );
}
