/*
  Lucide icons (https://lucide.dev/icons). <Icon name="arrow-up-right" />
  Only the icons below are bundled; add one here to use it.
*/
import {
  ArrowRight, ArrowUpRight, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleX,
  Copy, Delete, Image, Info, Lock, LockOpen, Maximize2, Menu, Minimize2, Pause, Play, Plus, Search, Share2, Trash2, Type, Upload, Volume2, VolumeX, X,
} from "lucide-react";

const ICONS = {
  "arrow-right": ArrowRight,
  "arrow-up-right": ArrowUpRight,
  camera: Camera,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "circle-check": CircleCheck,
  "circle-x": CircleX,
  copy: Copy,
  delete: Delete,
  image: Image,
  info: Info,
  lock: Lock,
  "lock-open": LockOpen,
  "maximize-2": Maximize2,
  menu: Menu,
  "minimize-2": Minimize2,
  pause: Pause,
  play: Play,
  plus: Plus,
  search: Search,
  share: Share2,
  trash: Trash2,
  type: Type,
  upload: Upload,
  "volume-2": Volume2,
  "volume-x": VolumeX,
  x: X,
};

export default function Icon({ name, className = "" }) {
  const Svg = ICONS[name];
  if (!Svg) {
    console.warn(`No icon named "${name}" in src/components/Icon.jsx`);
    return null;
  }
  // "icon icon-<name>" keeps the sizes set in styles.css
  return <Svg className={`icon icon-${name} ${className}`.trim()} aria-hidden="true" />;
}
