/**
 * Mascote do ZIGUI: um serzinho lilás, redondo e sereno, sentado em lótus, com o topete em
 * zigue-zague (a assinatura da marca). É um personagem próprio — inspirado na postura de
 * meditação, sem representar o Buda.
 *
 * Humores:
 *  - calm: olhos fechados e sorriso (padrão)
 *  - breathe: inspirando — bochechas cheias, boquinha em "o", aura maior
 *  - happy: olhos sorrindo, boca aberta, mãos para cima e brilhinhos
 */
import { useId } from "react";

export type MascotMood = "calm" | "breathe" | "happy";

export const BRAND = {
  violet: "#5B4BDB",
  lavender: "#8C7FFF",
  body: "#B8ADFF",
  bodyShade: "#9D90F7",
  legs: "#7E70F0",
  ink: "#2E2566",
  cheek: "#FF9DB5",
  aura: "#E9E5FF",
  sun: "#FFC768",
  night: "#12111F",
};

export default function Mascot({
  mood = "calm",
  size = 96,
  aura = true,
  title = "Zigui, o mascote",
  className,
}: {
  mood?: MascotMood;
  size?: number;
  aura?: boolean;
  title?: string;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const happy = mood === "happy";
  const breathe = mood === "breathe";

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 240 240"
      role="img"
      aria-label={title}
    >
      <defs>
        <radialGradient id={`aura-${id}`} cx="50%" cy="48%" r="50%">
          <stop offset="0" stopColor={BRAND.aura} stopOpacity="0.95" />
          <stop offset="0.6" stopColor={BRAND.lavender} stopOpacity="0.28" />
          <stop offset="1" stopColor={BRAND.lavender} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`body-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={BRAND.body} />
          <stop offset="1" stopColor={BRAND.bodyShade} />
        </linearGradient>
      </defs>

      {aura && <circle cx="120" cy="124" r={breathe ? 116 : 104} fill={`url(#aura-${id})`} />}

      {/* Pernas cruzadas (lótus) */}
      <ellipse cx="120" cy="190" rx="74" ry="26" fill={BRAND.legs} />
      <ellipse cx="82" cy="184" rx="20" ry="11" fill={BRAND.bodyShade} />
      <ellipse cx="158" cy="184" rx="20" ry="11" fill={BRAND.bodyShade} />

      {/* Corpo */}
      <path d="M72 186 C66 138 86 112 120 112 C154 112 174 138 168 186 Z" fill={`url(#body-${id})`} />

      {happy ? (
        <>
          {/* Braços para cima */}
          <path d="M80 138 C66 122 60 104 58 88" fill="none" stroke={BRAND.bodyShade} strokeWidth="14" strokeLinecap="round" />
          <path d="M160 138 C174 122 180 104 182 88" fill="none" stroke={BRAND.bodyShade} strokeWidth="14" strokeLinecap="round" />
          <circle cx="57" cy="84" r="10" fill={BRAND.body} />
          <circle cx="183" cy="84" r="10" fill={BRAND.body} />
        </>
      ) : (
        <>
          {/* Mãos no colo (gesto de meditação) */}
          <ellipse cx="112" cy="166" rx="16" ry="10" fill={BRAND.body} />
          <ellipse cx="128" cy="166" rx="16" ry="10" fill={BRAND.body} />
          <path d="M100 166 Q120 176 140 166" fill="none" stroke={BRAND.bodyShade} strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}

      {/* Cabeça */}
      <circle cx="120" cy="84" r="48" fill={BRAND.body} />
      <ellipse cx="104" cy="62" rx="18" ry="10" fill="#fff" opacity="0.28" transform="rotate(-20 104 62)" />

      {/* Topete em zigue-zague — a assinatura do ZIGUI */}
      <polyline
        points="102,40 109,28 116,40 123,28 130,40 137,28"
        fill="none"
        stroke={BRAND.violet}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Rosto */}
      <ellipse cx="94" cy={breathe ? 100 : 98} rx={breathe ? 11 : 9} ry={breathe ? 7 : 6} fill={BRAND.cheek} opacity="0.7" />
      <ellipse cx="146" cy={breathe ? 100 : 98} rx={breathe ? 11 : 9} ry={breathe ? 7 : 6} fill={BRAND.cheek} opacity="0.7" />
      {happy ? (
        <>
          <path d="M98 88 Q105 78 112 88" fill="none" stroke={BRAND.ink} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M128 88 Q135 78 142 88" fill="none" stroke={BRAND.ink} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M108 100 Q120 116 132 100 Z" fill={BRAND.ink} />
          <path d="M113 106 Q120 111 127 106" fill="none" stroke={BRAND.cheek} strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M98 84 Q105 91 112 84" fill="none" stroke={BRAND.ink} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M128 84 Q135 91 142 84" fill="none" stroke={BRAND.ink} strokeWidth="4.5" strokeLinecap="round" />
          {breathe ? (
            <ellipse cx="120" cy="104" rx="5" ry="6" fill={BRAND.ink} />
          ) : (
            <path d="M112 100 Q120 107 128 100" fill="none" stroke={BRAND.ink} strokeWidth="4" strokeLinecap="round" />
          )}
        </>
      )}

      {happy && (
        <g fill={BRAND.sun}>
          {/* Brilhinhos */}
          <path d="M36 52 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" />
          <path d="M200 48 l2.5 6.5 6.5 2.5 -6.5 2.5 -2.5 6.5 -2.5 -6.5 -6.5 -2.5 6.5 -2.5 Z" />
          <path d="M206 132 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z" />
        </g>
      )}
    </svg>
  );
}

/** Nome "zigui" desenhado à mão, com o "z" em zigue-zague. Traço arredondado, sem depender de fonte. */
export function Wordmark({ height = 24, color = "currentColor", dot = BRAND.sun }: {
  height?: number;
  color?: string;
  dot?: string;
}) {
  return (
    <svg height={height} viewBox="0 0 140 72" role="img" aria-label="zigui" style={{ display: "block" }}>
      <g fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 22 H27 L5 50 H27" />
        <path d="M41 24 V50" />
        <circle cx="66" cy="36" r="13" />
        <path d="M79 23 V52 Q79 66 65 66 Q57 66 53 61" />
        <path d="M95 23 V40 Q95 50 105 50 Q115 50 115 40 V23 M115 40 V50" />
        <path d="M131 24 V50" />
      </g>
      <circle cx="41" cy="9" r="5.5" fill={dot} />
      <circle cx="131" cy="9" r="5.5" fill={dot} />
    </svg>
  );
}

/**
 * Só o rostinho do mascote, para tamanhos pequenos (topo da tela, favicon, ícone do app).
 * `tile` desenha o fundo arredondado do ícone do app.
 */
export function MascotFace({ size = 32, tile = false, title = "Zigui" }: { size?: number; tile?: boolean; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={title} style={{ display: "block" }}>
      {tile && (
        <>
          <defs>
            <linearGradient id={`tile-${id}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#6E5FEA" />
              <stop offset="1" stopColor="#4334C2" />
            </linearGradient>
          </defs>
          <rect width="120" height="120" rx="27" fill={`url(#tile-${id})`} />
        </>
      )}
      <g transform={tile ? "translate(12 14) scale(0.8)" : undefined}>
        <circle cx="60" cy="68" r="44" fill={tile ? "#D6CFFF" : BRAND.body} />
        <ellipse cx="45" cy="47" rx="15" ry="8" fill="#fff" opacity="0.3" transform="rotate(-20 45 47)" />
        <polyline
          points="40,24 48,10 56,24 64,10 72,24 80,10"
          fill="none"
          stroke={tile ? BRAND.sun : BRAND.violet}
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse cx="34" cy="80" rx="9" ry="6" fill={BRAND.cheek} opacity="0.75" />
        <ellipse cx="86" cy="80" rx="9" ry="6" fill={BRAND.cheek} opacity="0.75" />
        <path d="M37 66 Q45 74 53 66" fill="none" stroke={BRAND.ink} strokeWidth="5.5" strokeLinecap="round" />
        <path d="M67 66 Q75 74 83 66" fill="none" stroke={BRAND.ink} strokeWidth="5.5" strokeLinecap="round" />
        <path d="M51 83 Q60 91 69 83" fill="none" stroke={BRAND.ink} strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
