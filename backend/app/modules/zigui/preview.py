"""Prévia de link (Open Graph) para quando alguém envia um ZIGUI pelo WhatsApp, Teams etc.

Os apps de conversa não rodam JavaScript: leem só as tags <meta> do HTML. Por isso o servidor
ajusta título, descrição e imagem do index.html conforme o Pulso do link (/pulso?estado=...).
"""

import html
import re

from app.core.domain import ZiguiState

# Nome de cada situação, igual ao das telas (frontend/src/zigui.ts).
STATE_LABELS: dict[ZiguiState, str] = {
    ZiguiState.RACING: "Desacelerar",
    ZiguiState.ANXIOUS: "Ansiedade",
    ZiguiState.PANIC: "Acalmar a mente",
    ZiguiState.ANGRY: "Acabar com a irritação",
    ZiguiState.OVERWHELMED: "Limpar a alma",
    ZiguiState.BREATHE: "Respirar",
    ZiguiState.MORNING: "Bom dia",
    ZiguiState.RAIN: "Chuva que acalma",
    ZiguiState.CONFIDENCE: "Confiança",
    ZiguiState.LOVE: "Te amo",
    ZiguiState.TIRED: "Recarregar energias",
    ZiguiState.EYES: "Descansar a vista",
    ZiguiState.SLEEP: "Boa noite",
    ZiguiState.HEADACHE: "Aliviar dor de cabeça",
    ZiguiState.HUNGRY: "Tomar água",
    ZiguiState.LOW: "Te alegrar",
    ZiguiState.CHEER: "Te animar",
    ZiguiState.COURAGE: "Coragem",
    ZiguiState.LONGING: "Saudades",
    ZiguiState.SELFCARE: "Carinho",
    ZiguiState.GRATITUDE: "Gratidão",
    ZiguiState.SWITCH: "Mudança de tarefa",
    ZiguiState.FOCUS: "Foco",
    ZiguiState.CREATIVE: "Criatividade",
    ZiguiState.DECIDE: "Decisão",
    ZiguiState.MEDITATE: "Meditação",
}

_META = re.compile(r'(<meta\s+(?:property|name)="(og:[a-z_]+)"\s+content=")([^"]*)(")')
_TITLE = re.compile(r"<title>[^<]*</title>")
_DESC = re.compile(r'(<meta\s+name="description"\s+content=")([^"]*)(")')


def page_meta(path: str, query: dict[str, str], base_url: str, page_url: str) -> dict[str, str]:
    """Valores das tags og:* para esta página. base_url termina com "/"."""
    meta = {"og:image": f"{base_url}pwa-512x512.png", "og:url": page_url}
    parts = path.strip("/").split("/")
    # /pulso?estado=eyes[&presente=1]  ou o link curto de envio  /z/eyes
    if parts == ["pulso"] or (len(parts) == 2 and parts[0] == "z"):
        state = query.get("estado", "") if parts == ["pulso"] else parts[1]
        try:
            label = STATE_LABELS.get(ZiguiState(state))
        except ValueError:
            label = None
        if label:
            gift = parts[0] == "z" or bool(query.get("presente"))
            meta["og:title"] = f"{'Um ZIGUI para você: ' if gift else 'ZIGUI · '}{label}"
            meta["og:description"] = "Meio minutinho de respiro guiado. Abra, acompanhe a luz e respire junto. 🧘"
    return meta


def render_index(template: str, meta: dict[str, str]) -> str:
    """Troca o content das tags og:* existentes e acrescenta og:url se faltar."""

    def sub(m: re.Match[str]) -> str:
        value = meta.get(m.group(2))
        return m.group(0) if value is None else f"{m.group(1)}{html.escape(value, quote=True)}{m.group(4)}"

    out = _META.sub(sub, template)
    # Alguns apps (ex.: Teams) usam <title> e a descrição comum em vez das tags og:*.
    if "og:title" in meta:
        out = _TITLE.sub(f"<title>{html.escape(meta['og:title'])}</title>", out, count=1)
    if "og:description" in meta:
        desc = html.escape(meta["og:description"], quote=True)
        out = _DESC.sub(lambda m: f"{m.group(1)}{desc}{m.group(3)}", out, count=1)
    if "og:url" in meta and 'property="og:url"' not in out:
        tag = f'<meta property="og:url" content="{html.escape(meta["og:url"], quote=True)}" />'
        out = out.replace("</head>", f"    {tag}\n  </head>", 1)
    return out
