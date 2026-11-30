import asyncio
import json
from typing import Any, Dict, Set
from collections import defaultdict


class RealtimeBus:
    """Pub/Sub assíncrono em memória para eventos SSE por tenant_id."""

    def __init__(self) -> None:
        self._subscribers: Dict[int, Set[asyncio.Queue]] = defaultdict(set)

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

    async def publish(self, tenant_id: int, event_type: str, data: Dict[str, Any]) -> None:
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
            await queue.put({"event": event_type, "data": payload})


realtime_bus = RealtimeBus()
