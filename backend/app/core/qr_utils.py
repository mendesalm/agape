import re
from typing import Any, Optional, Tuple

TIPOS_CODIGO_OFICIAIS = {"CMD", "USR", "OPR", "SPV", "PRD", "PED", "ADM"}


def normalizar_trigrama(valor: Optional[str]) -> Optional[str]:
    if not valor:
        return None
    limpo = re.sub(r"[^A-Z0-9]", "", valor.upper())[:6]
    return limpo or None


def resolver_trigrama_estabelecimento(est: Any, tenant_id: Optional[int] = None) -> str:
    """
    Retorna o trigrama oficial do estabelecimento (ex.: 'JPJ', 'T33').
    Caso não configurado explicitamente, deriva das iniciais do nome fantasia ou do nº da loja.
    """
    if est is not None:
        explicit = normalizar_trigrama(getattr(est, "trigrama", None))
        if explicit:
            return explicit
        nome = (getattr(est, "nome_fantasia", None) or "").strip()
        palavras = [re.sub(r"[^A-Z0-9]", "", p.upper()) for p in nome.split() if len(p) > 0]
        palavras = [p for p in palavras if p not in {"DE", "DA", "DO", "DOS", "DAS", "E", "A", "O", "LOJA"}]
        if len(palavras) >= 3:
            return f"{palavras[0][0]}{palavras[1][0]}{palavras[2][0]}"
        if len(palavras) == 2 and len(palavras[1]) >= 2:
            return f"{palavras[0][0]}{palavras[1][:2]}"
        if len(palavras) == 1 and len(palavras[0]) >= 3:
            return palavras[0][:3]
        num = re.sub(r"[^A-Z0-9]", "", (getattr(est, "numero_loja", None) or "").upper())
        if num:
            return f"T{num}"[:6]
    if tenant_id:
        return f"L{int(tenant_id):02d}"
    return "TAV"


def extrair_trigrama_codigo(codigo: str) -> Tuple[Optional[str], Optional[str], str]:
    """
    Interpreta códigos no formato encadeado `[TRIGRAMA]-[TIPO]-[RESTO]`
    (ex.: `T33-CMD-0001`, `JPJ-OPR-A1B2C3D4`, `T33-SPV-A1B2C3D4`).
    Retorna `(trigrama, tipo, resto)` ou `(None, tipo_direto, resto)`.
    """
    bruto = (codigo or "").strip()
    upper = bruto.upper()
    partes = upper.split("-", 2)
    if len(partes) == 3 and 2 <= len(partes[0]) <= 6 and partes[1] in TIPOS_CODIGO_OFICIAIS:
        return partes[0], partes[1], bruto.split("-", 2)[2].strip()
    if len(partes) >= 2 and partes[0] in TIPOS_CODIGO_OFICIAIS:
        return None, partes[0], bruto.split("-", 1)[1].strip()
    return None, None, bruto


def extrair_referencia_qr_cliente(
    identificador: str,
) -> Tuple[Optional[int], Optional[int], str]:
    """
    Interpreta tags QR Code/código de barras de cliente ou comanda.
    Suporta o padrão encadeado (`[TRIGRAMA]-USR-<id>`, `[TRIGRAMA]-CMD-<id>`),
    o padrão direto (`USR-<id>`, `CMD-<id>`) e os formatos legados.

    Retorna `(cliente_id_extraido, comanda_id_extraida, termo_normalizado)`.
    """
    bruto = (identificador or "").strip()
    if not bruto:
        return None, None, ""

    _, tipo_enc, resto_enc = extrair_trigrama_codigo(bruto)
    if tipo_enc == "USR":
        primeiro_bloco = resto_enc.split("-", 1)[0].split(":", 1)[0].strip()
        cli_id = int(primeiro_bloco) if primeiro_bloco.isdigit() else None
        return cli_id, None, primeiro_bloco or resto_enc

    if tipo_enc == "CMD":
        primeiro_bloco = resto_enc.split("-", 1)[0].split(":", 1)[0].strip()
        cmd_id = int(primeiro_bloco) if primeiro_bloco.isdigit() else None
        return None, cmd_id, primeiro_bloco or resto_enc

    upper = bruto.upper()

    # Legados com ID numérico explícito: AGAPE:CLI:14[:272875] / TAVERNA:CLI:14
    for prefixo_cli in ("AGAPE:CLI:", "TAVERNA:CLI:"):
        if upper.startswith(prefixo_cli):
            partes = bruto.split(":")
            if len(partes) >= 3 and partes[2].isdigit():
                return int(partes[2]), None, partes[2]
            return None, None, bruto[len(prefixo_cli):].strip()

    # Legados com CIM ou CPF após o prefixo
    for prefixo in (
        "AGAPE:CLIENTE:",
        "TAVERNA:CLIENTE:",
        "BIPFY:CLIENTE:",
        "BARIX:CLIENTE:",
    ):
        if upper.startswith(prefixo):
            return None, None, bruto[len(prefixo):].strip()

    return None, None, bruto
