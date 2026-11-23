import type { Plan } from "../api";

export function PlanBadge({ plan }: { plan: Plan }) {
  return <span className={`badge badge--${plan}`}>{plan === "pro" ? "PRO" : "FREE"}</span>;
}

export function Avatar({ name, src, size = 32 }: { name: string; src: string | null; size?: number }) {
  return src ? (
    <img src={src} alt="" className="avatar" width={size} height={size} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar avatar--letter" style={{ width: size, height: size }} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Vibração curtinha nos botões (quando o aparelho suporta). */
export function tap(pattern: number | number[] = 12): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}
