from datetime import datetime, timezone


def utc_now() -> datetime:
    """Retorna datetime UTC naive compatível com colunas DateTime sem timezone."""
    return datetime.now(timezone.utc).replace(tzinfo=None)
