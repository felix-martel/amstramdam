import { inject, type InjectionKey, onBeforeUnmount } from "vue";

type EventHandler = (payload: unknown) => void;

export interface GameSocket {
  on(event: string, handler: EventHandler): void;
  off(event: string, handler: EventHandler): void;
  emit(event: string, payload?: unknown): void;
  close(): void;
}

export const SOCKET_KEY: InjectionKey<GameSocket> = Symbol("amstramdam-socket");

function resolveWebSocketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const match = window.location.pathname.match(/^\/game\/(.+)$/);
  const roomName = match ? decodeURIComponent(match[1]) : "";
  return `${protocol}//${window.location.host}/ws/game/${encodeURIComponent(roomName)}`;
}

/**
 * Native WebSocket transport speaking JSON `{ type, payload }` frames with
 * Cloudflare Durable Object Hibernation rooms and automatic reconnect.
 */
export function createGameSocket(url = resolveWebSocketUrl()): GameSocket {
  const listeners = new Map<string, Set<EventHandler>>();
  const queue: Array<string> = [];
  let ws: WebSocket | null = null;
  let closedManually = false;
  let reconnectAttempt = 0;
  let reconnectTimer: number | null = null;
  let knownPlayerId: string | null = null;

  function dispatch(event: string, payload?: unknown): void {
    const handlers = listeners.get(event);
    if (!handlers) return;
    for (const handler of Array.from(handlers)) {
      handler(payload);
    }
  }

  function flushQueue(): void {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    while (queue.length > 0) {
      const next = queue.shift();
      if (next !== undefined) ws.send(next);
    }
  }

  function scheduleReconnect(): void {
    if (closedManually || reconnectTimer !== null) return;
    const delayMs = Math.min(5000, 500 * 2 ** reconnectAttempt);
    reconnectAttempt += 1;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delayMs);
  }

  function connect(): void {
    if (closedManually) return;
    ws = new WebSocket(url);

    ws.addEventListener("open", () => {
      reconnectAttempt = 0;
      flushQueue();
      dispatch("connect");
    });

    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== "object" || typeof (parsed as { type?: unknown }).type !== "string") {
        return;
      }
      const { type, payload } = parsed as { type: string; payload?: unknown };
      if (type === "init" && payload && typeof payload === "object" && "player" in payload) {
        const pid = (payload as { player?: unknown }).player;
        if (typeof pid === "string") {
          knownPlayerId = pid;
        }
      }
      if (type === "redirect" || type === "game-change") {
        closedManually = true;
      }
      dispatch(type, payload);
    });

    ws.addEventListener("close", () => {
      ws = null;
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      ws?.close();
    });
  }

  connect();

  return {
    on(event: string, handler: EventHandler): void {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(handler);
      if (event === "connect" && ws && ws.readyState === WebSocket.OPEN) {
        handler(undefined);
      }
    },

    off(event: string, handler: EventHandler): void {
      listeners.get(event)?.delete(handler);
    },

    emit(event: string, payload?: unknown): void {
      let outgoingPayload = payload;
      if (event === "connection" && knownPlayerId) {
        const base =
          payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
        outgoingPayload = { ...base, player: knownPlayerId };
      }
      const frame =
        outgoingPayload === undefined
          ? JSON.stringify({ type: event })
          : JSON.stringify({ type: event, payload: outgoingPayload });

      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(frame);
      } else {
        queue.push(frame);
      }
    },

    close(): void {
      closedManually = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      ws?.close();
      ws = null;
    },
  };
}

export function useGameSocket() {
  const socket = inject(SOCKET_KEY);
  if (!socket) {
    throw new Error("Socket instance was not provided");
  }

  const cleanups: Array<() => void> = [];

  function on<T = unknown>(event: string, handler: (payload: T) => void): void {
    const wrapped: EventHandler = (payload) => handler(payload as T);
    socket!.on(event, wrapped);
    cleanups.push(() => {
      socket!.off(event, wrapped);
    });
  }

  function emit(event: string, payload?: unknown): void {
    socket!.emit(event, payload);
  }

  onBeforeUnmount(() => {
    for (const off of cleanups) {
      off();
    }
    cleanups.length = 0;
  });

  return { socket, on, emit };
}
