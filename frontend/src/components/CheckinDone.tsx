import { useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ZiguiCheckin } from "../api";
import Mascot from "../brand/Mascot";
import { CHECKINS } from "../zigui";
import { tap } from "./ui";

/** Check-in final ("Mais leve", "Igual", "Pronto para seguir") e a mensagem de encerramento. */
export default function CheckinDone({ onCheckin, again, note, onShare }: {
  onCheckin: (c: ZiguiCheckin) => void;
  again: () => void;
  /** Recado gentil da situação (cuidados / onde buscar ajuda). */
  note?: string;
  /** "Enviar este ZIGUI para alguém". */
  onShare?: () => void;
}) {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<ZiguiCheckin | null>(null);
  const reply = CHECKINS.find((c) => c.id === choice)?.reply;

  if (!choice) {
    return (
      <section className="checkin">
        <Mascot mood="breathe" size={112} className="checkin__mascot" title="Zigui respirando" />
        <h1 className="checkin__title">E agora, como está?</h1>
        <div className="checkin__options">
          {CHECKINS.map((c) => (
            <button
              key={c.id}
              className={`chip chip--${c.id}`}
              onClick={() => {
                tap();
                setChoice(c.id);
                onCheckin(c.id);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
        <button className="link-btn" onClick={() => navigate("/")}>Pular</button>
      </section>
    );
  }
  return (
    <section className="checkin">
      <Mascot
        mood={choice === "same" ? "calm" : "happy"}
        size={128}
        className="checkin__mascot"
        title={choice === "same" ? "Zigui tranquilo" : "Zigui comemorando"}
      />
      <p className="checkin__reply">{reply}</p>
      {note && <p className="checkin__note">{note}</p>}
      <button className="btn btn--block" onClick={() => navigate("/")}>Voltar ao início</button>
      {onShare && (
        <button className="btn btn--ghost btn--block" onClick={onShare}>💜 Enviar este ZIGUI para alguém</button>
      )}
      {choice === "same" && <button className="btn btn--ghost btn--block" onClick={again}>Fazer outro ZIGUI</button>}
    </section>
  );
}
