import type React from "react";
import { useNavigate } from "react-router-dom";

import Mascot from "../brand/Mascot";
import ProFeature from "../components/ProFeature";
import TopBar from "../components/TopBar";
import { tap } from "../components/ui";
import { useZiguiCount } from "../hooks/useZiguiCount";
import type { ZiguiState } from "../api";
import { GROUPS, pathFor, STATES, surprise, swatch, type StateConfig } from "../zigui";

const LAST_KEY = "zigui:v1:last-state";
const lastSurprise = (): ZiguiState | null => {
  try {
    return window.localStorage.getItem(LAST_KEY) as ZiguiState | null;
  } catch {
    return null;
  }
};
const rememberSurprise = (id: ZiguiState) => {
  try {
    window.localStorage.setItem(LAST_KEY, id);
  } catch {
    /* ignore */
  }
};

/** Tela inicial: "Como você está agora?" */
export default function Now() {
  const navigate = useNavigate();
  const count = useZiguiCount();

  function go(s: StateConfig) {
    tap();
    rememberSurprise(s.id);
    navigate(pathFor(s.id));
  }

  return (
    <div className="screen">
      <TopBar />
      <main className="now">
        <div className="now__hero">
          <div>
            <h1 className="now__title">Como você está agora?</h1>
            <p className="muted">Escolha o que mais combina. Cada situação tem o seu próprio Pulso.</p>
          </div>
          <Mascot mood="calm" size={92} className="now__mascot" title="Zigui meditando" />
        </div>

        <div className="now__row">
          <p className="counter counter--top" aria-live="polite">
            <span className="counter__num">{count}</span> {count === 1 ? "ZIGUI hoje" : "ZIGUIs hoje"}
          </p>
          <button className="surprise" onClick={() => go(surprise(lastSurprise()))}>✦ Surpreenda-me</button>
        </div>

        {GROUPS.map((g) => (
          <section key={g.id} className="group" aria-labelledby={`g-${g.id}`}>
            <h2 id={`g-${g.id}`} className="group__title">{g.label}</h2>
            <div className="states">
              {STATES.filter((s) => s.group === g.id).map((s) => (
                <button
                  key={s.id}
                  className="state"
                  style={{ "--c": swatch(s.tint ?? s.colors[0]) } as React.CSSProperties}
                  onClick={() => go(s)}
                  title={s.hint}
                >
                  <svg className="state__icon" width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
                    <path d={s.icon} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="state__label">{s.label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}

        <section className="later" aria-label="Em breve">
          <ProFeature
            title="Mapa de Padrões"
            text="Veja em que horários e situações você mais precisa de um respiro."
            icon={<MapIcon />}
          />
        </section>
      </main>
    </div>
  );
}

function MapIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinejoin="round" />
    </svg>
  );
}
