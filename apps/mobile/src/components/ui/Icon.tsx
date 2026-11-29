import {
  Apple,
  Bell,
  Calendar,
  CalendarDays,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Check,
  Clock,
  Copy,
  CreditCard,
  DoorOpen,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  Globe,
  House,
  KeyRound,
  LayoutGrid,
  Leaf,
  ListChecks,
  Lock,
  LogOut,
  Mail,
  MonitorDown,
  Package,
  Plus,
  RefreshCw,
  Refrigerator,
  ScanBarcode,
  ScanLine,
  Settings,
  Share,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  SquarePlus,
  SunMoon,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react-native';
import type { ColorValue } from 'react-native';
import { useTheme } from '@/theme/theme';

/** Semantic icon names → one consistent icon family (Lucide), the same on every platform. */
const ICONS = {
  home: House,
  homeFill: House,
  list: ListChecks,
  scan: ScanLine,
  barcode: ScanBarcode,
  inventory: Refrigerator,
  person: UserRound,
  personAdd: UserPlus,
  group: Users,
  chevronRight: ChevronRight,
  back: ChevronLeft,
  add: Plus,
  mail: Mail,
  lock: Lock,
  leaf: Leaf,
  share: Share,
  copy: Copy,
  logout: LogOut,
  trash: Trash2,
  language: Globe,
  appearance: SunMoon,
  shield: ShieldCheck,
  download: Download,
  check: CircleCheck,
  alert: CircleAlert,
  clock: Clock,
  cart: ShoppingCart,
  box: Package,
  calendar: Calendar,
  bell: Bell,
  offline: WifiOff,
  eye: Eye,
  eyeOff: EyeOff,
  sync: RefreshCw,
  door: DoorOpen,
  checkSmall: Check,
  install: MonitorDown,
  card: CreditCard,
  key: KeyRound,
  plusSquare: SquarePlus,
  more: Ellipsis,
  sparkles: Sparkles,
  nutrition: Apple,
  wallet: Wallet,
  grid: LayoutGrid,
  meals: CalendarDays,
  recipes: ChefHat,
  settings: Settings,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

const STROKE = { regular: 1.75, medium: 2, semibold: 2.25, bold: 2.5 } as const;

export function Icon({
  name,
  size = 22,
  color,
  weight = 'regular',
}: {
  name: IconName;
  size?: number;
  color?: ColorValue;
  weight?: keyof typeof STROKE;
}) {
  const { colors } = useTheme();
  const Glyph = ICONS[name];
  return <Glyph size={size} color={(color as string) ?? colors.text} strokeWidth={STROKE[weight]} absoluteStrokeWidth={false} aria-hidden />;
}
