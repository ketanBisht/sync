import { Ionicons } from '@expo/vector-icons';
import type { IncidentCategory } from '@sync/shared';

export const CATEGORY_META: Record<
  IncidentCategory,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  medical: { label: 'Medical', icon: 'medkit' },
  fire: { label: 'Fire', icon: 'flame' },
  flood: { label: 'Flood', icon: 'water' },
  structural_collapse: { label: 'Collapse', icon: 'business' },
  missing_person: { label: 'Missing', icon: 'person-search' as keyof typeof Ionicons.glyphMap },
  resource_request: { label: 'Supplies', icon: 'cube' },
  security: { label: 'Security', icon: 'shield' },
  other: { label: 'Other', icon: 'alert-circle' },
};

// Ensure icon names are valid Ionicons glyphs
CATEGORY_META.missing_person.icon = 'person';

export function formatRelativeTime(isoString: string): string {
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
