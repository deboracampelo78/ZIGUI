import type { ReactNode } from "react";

import { useAuth } from "../session/userSession";
import { useSheet } from "./Sheets";
import { PlanBadge } from "./ui";

/** Espaço reservado para um recurso futuro do plano Pro. Clicar leva ao login ou ao upgrade. */
export default function ProFeature({ title, text, icon }: { title: string; text: string; icon?: ReactNode }) {
  const { plan } = useAuth();
  const openSheet = useSheet();
  return (
    <button className="pro-card" onClick={() => openSheet({ kind: "pro", feature: title })}>
      <span className="pro-card__icon" aria-hidden="true">{icon}</span>
      <span className="pro-card__text">
        <span className="pro-card__title">{title} <PlanBadge plan="pro" /></span>
        <span className="pro-card__desc">{text}</span>
      </span>
      <span className="pro-card__lock" aria-hidden="true">{plan === "pro" ? "→" : "🔒"}</span>
    </button>
  );
}
