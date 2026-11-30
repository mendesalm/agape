import asyncio
import json
from typing import Any, Dict, Optional, Set
from collections import defaultdict

from sqlalchemy import text
from app.core.config import config
from app.core.database import SessionLocal
from app.core.logger import logger


class RealtimeBus:
    """
    Pub/Sub assíncrono multi-worker para eventos SSE por tenant_id.
    Em PostgreSQL usa LISTEN/NOTIFY para broadcast entre todos os workers Uvicorn;
    em SQLite/testes faz dispatch direto em memória.
    """

    CHANNEL = "taverna_realtime"

    def __init__(self) -> None:
        self._subscribers: Dict[int, Set[asyncio.Queue]] = defaultdict(set)
        self._pg_conn: Optional[Any] = None
        self._listener_active: bool = False

    def subscribe(self, tenant_id: int) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._subscribers[tenant_id].add(queue)
        return queue

    def unsubscribe(self, tenant_id: int, queue: asyncio.Queue) -> None:
        subs = self._subscribers.get(tenant_id)
        if subs and queue in subs:
            subs.remove(queue)
            if not subs:
                self._subscribers.pop(tenant_id, None)

    def _dispatch_local(self, tenant_id: int, event_type: str, data: Dict[str, Any]) -> None:
        subs = list(self._subscribers.get(tenant_id, ()))
        if not subs:
            return
        payload = json.dumps({"type": event_type, "data": data}, default=str)
        for queue in subs:
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait({"event": event_type, "data": payload})
            except asyncio.QueueFull:
                pass

    async def start_pg_listener(self) -> None:
        if not config.DATABASE_URL.startswith("postgresql"):
            return
        try:
            import asyncpg
            dsn = config.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://", 1)
            self._pg_conn = await asyncpg.connect(dsn)

            def _on_notify(_conn, _pid, _channel, raw_payload: str) -> None:
                try:
                    msg = json.loads(raw_payload)
                    t_id = int(msg.get("tenant_id", 0))
                    ev_type = str(msg.get("type", "MESSAGE"))
                    ev_data = msg.get("data") or {}
                    self._dispatch_local(t_id, ev_type, ev_data)
                except Exception as exc:
                    logger.warning(f"Erro ao processar NOTIFY SSE: {exc}")

            await self._pg_conn.add_listener(self.CHANNEL, _on_notify)
            self._listener_active = True
            logger.info("RealtimeBus PostgreSQL LISTEN/NOTIFY ativo.")
        except Exception as exc:
            self._listener_active = False
            logger.warning(f"Fallback RealtimeBus em memória (LISTEN indisponível): {exc}")

    async def stop_pg_listener(self) -> None:
        if self._pg_conn is not None:
            try:
                await self._pg_conn.close()
            except Exception:
                pass
            self._pg_conn = None
            self._listener_active = False

    async def publish(self, tenant_id: int, event_type: str, data: Dict[str, Any]) -> None:
        if self._listener_active and config.DATABASE_URL.startswith("postgresql"):
            try:
                raw = json.dumps(
                    {"tenant_id": int(tenant_id), "type": event_type, "data": data},
                    default=str,
                )
                async with SessionLocal() as db:
                    await db.execute(
                        text("SELECT pg_notify(:ch, :payload)"),
                        {"ch": self.CHANNEL, "payload": raw},
                    )
                    await db.commit()
                return
            except Exception as exc:
                logger.warning(f"Falha no pg_notify SSE, usando dispatch local: {exc}")

        self._dispatch_local(int(tenant_id), event_type, data)


realtime_bus = RealtimeBus()
