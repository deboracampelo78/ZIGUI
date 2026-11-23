from datetime import UTC, datetime


def utcnow() -> datetime:
    """Data/hora atual em UTC. Todo datetime persistido no Zigui é UTC.

    O MongoDB guarda datas com precisão de milissegundos; truncamos aqui para que o valor
    em memória seja idêntico ao lido do banco (evita diferenças em comparações e cursores).
    """
    now = datetime.now(UTC)
    return now.replace(microsecond=(now.microsecond // 1000) * 1000)
