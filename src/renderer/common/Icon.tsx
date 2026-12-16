import {
  Briefcase,
  Book,
  Code2,
  Coffee,
  Gamepad2,
  Globe,
  GraduationCap,
  Heart,
  Home,
  Layers,
  Music,
  Palette,
  Plane,
  Rocket,
  ShoppingBag,
  Sparkles,
  Star,
  User,
  type LucideIcon,
} from 'lucide-react';

/** Icons offered for workspaces. Stored by name in settings so they survive JSON export. */
export const WORKSPACE_ICONS: Record<string, LucideIcon> = {
  user: User,
  briefcase: Briefcase,
  code: Code2,
  home: Home,
  layers: Layers,
  globe: Globe,
  book: Book,
  education: GraduationCap,
  palette: Palette,
  music: Music,
  game: Gamepad2,
  shopping: ShoppingBag,
  travel: Plane,
  coffee: Coffee,
  heart: Heart,
  star: Star,
  rocket: Rocket,
  sparkles: Sparkles,
};

export function NamedIcon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  const Icon = WORKSPACE_ICONS[name] ?? Layers;
  return <Icon size={size} className={className} />;
}
