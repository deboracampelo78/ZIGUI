import type React from "react";
import { useNavigate } from "react-router-dom";

import Mascot from "../brand/Mascot";
import TopBar from "../components/TopBar";
import { useSheet } from "../components/Sheets";
import { tap } from "../components/ui";
import { useZiguiCount } from "../hooks/useZiguiCount";
import type { ZiguiState } from "../api";
import { VISUALS } from "../pulse/visuals";
import { GROUPS, pathFor, saveScene, SCENE_PARAM, scenesOf, STATES, surprise, type StateConfig } from "../zigui";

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
  const openSheet = useSheet();

  function open(s: StateConfig, scene?: string) {
    rememberSurprise(s.id);
    if (scene) saveScene(s.id, scene);
    navigate(scene ? `${pathFor(s.id)}&${SCENE_PARAM}=${scene}` : pathFor(s.id));
  }

  /** Com mais de uma cena, a pessoa escolhe a cena ANTES de abrir o ZIGUI. */
  function go(s: StateConfig) {
    tap();
    const scenes = scenesOf(s).filter((id) => VISUALS[id]);
    if (scenes.length > 1) openSheet({ kind: "scene", config: s, onPick: (scene) => open(s, scene) });
    else open(s);
  }

  /** Surpresa: sorteia a situação E a cena. */
  function surpriseMe() {
    tap();
    const s = surprise(lastSurprise());
    const scenes = scenesOf(s).filter((id) => VISUALS[id]);
    open(s, scenes.length > 1 ? scenes[Math.floor(Math.random() * scenes.length)] : undefined);
  }

  return (
    <div className="screen screen--wide">
      <TopBar />
      <main className="now">
        <div className="now__top">
          <div className="now__hero">
            <Mascot mood="calm" size={92} className="now__mascot" title="Zigui meditando" />
            <div>
              <h1 className="now__title">Como você está <span className="now__pop">agora?</span></h1>
              <p className="muted">Escolha o que mais combina. Cada situação tem o seu próprio Pulso.</p>
            </div>
          </div>

          <div className="now__row">
            <p className="counter counter--top" aria-live="polite">
              <span className="counter__num">{count}</span> {count === 1 ? "ZIGUI hoje" : "ZIGUIs hoje"}
            </p>
            <button className="surprise" onClick={surpriseMe}>
              <span className="surprise__dice" aria-hidden="true">🎲</span> Surpreenda-me
            </button>
          </div>
        </div>

        <div className="now__groups">
        {GROUPS.map((g) => (
          <section key={g.id} className="group" aria-labelledby={`g-${g.id}`}>
            <h2 id={`g-${g.id}`} className="group__title">
              <span className="group__emoji" aria-hidden="true">{g.emoji}</span> {g.label}
            </h2>
            <div className="states">
              {STATES.filter((s) => s.group === g.id).map((s, i) => (
                <button
                  key={s.id}
                  className="state"
                  style={{
                    "--h1": s.tint ?? s.colors[0],
                    "--h2": s.colors[1] ?? s.colors[0],
                    "--i": i,
                  } as React.CSSProperties}
                  onClick={() => go(s)}
                  title={s.hint}
                >
                  <svg className="state__icon" width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
                    <path d={s.icon} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="state__label">{s.label}</span>
                  {scenesOf(s).length > 1 && (
                    <span className="state__more" title={`${scenesOf(s).length} cenas para escolher`}>
                      {scenesOf(s).length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))}
        </div>
      </main>
    </div>
  );
}

