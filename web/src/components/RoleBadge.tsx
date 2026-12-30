import type { RelationshipType } from "@/lib/types";

const ROLE_STYLES: Record<
  RelationshipType,
  { label: string; emoji: string; badgeClass: string; avatarClass: string }
> = {
  FAMILY_FATHER: {
    label: "아빠",
    emoji: "🏠",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-200",
    avatarClass: "bg-amber-100 text-amber-900",
  },
  FRIEND: {
    label: "친구",
    emoji: "🌿",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-200",
    avatarClass: "bg-emerald-100 text-emerald-900",
  },
  COWORKER: {
    label: "직장 동료",
    emoji: "💼",
    badgeClass: "bg-indigo-100 text-indigo-900 border-indigo-200",
    avatarClass: "bg-indigo-100 text-indigo-900",
  },
};

export function getRoleMeta(type: string) {
  return (
    ROLE_STYLES[type as RelationshipType] || {
      label: type,
      emoji: "✨",
      badgeClass: "bg-stone-100 text-stone-800 border-stone-200",
      avatarClass: "bg-stone-100 text-stone-800",
    }
  );
}

export function RoleBadge({ type }: { type: string }) {
  const meta = getRoleMeta(type);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
    >
      <span>{meta.emoji}</span>
      <span>{meta.label}</span>
    </span>
  );
}
