from typing import Optional, Tuple


def extrair_referencia_qr_cliente(
    identificador: str,
) -> Tuple[Optional[int], Optional[int], str]:
    """
    Interpreta tags QR Code/código de barras de cliente ou comanda.
    Suporta o padrão oficial alfanumérico (`USR-<id>`, `CMD-<id>`) e os
    formatos legados (`AGAPE:CLI:*`, `TAVERNA:CLI:*`, `AGAPE:CLIENTE:*`,
    `TAVERNA:CLIENTE:*`, `BIPFY:CLIENTE:*`, `BARIX:CLIENTE:*`).

    Retorna `(cliente_id_extraido, comanda_id_extraida, termo_normalizado)`.
    """
    bruto = (identificador or "").strip()
    if not bruto:
        return None, None, ""

    upper = bruto.upper()

    # Padrão oficial sem ':' (evita conflito ABNT2/US em leitores USB HID)
    if upper.startswith("USR-"):
        resto = bruto[4:].strip()
        primeiro_bloco = resto.split("-", 1)[0].split(":", 1)[0].strip()
        cli_id = int(primeiro_bloco) if primeiro_bloco.isdigit() else None
        return cli_id, None, primeiro_bloco or resto

    if upper.startswith("CMD-"):
        resto = bruto[4:].strip()
        primeiro_bloco = resto.split("-", 1)[0].split(":", 1)[0].strip()
        cmd_id = int(primeiro_bloco) if primeiro_bloco.isdigit() else None
        return None, cmd_id, primeiro_bloco or resto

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
