import { io, type Socket } from "socket.io-client";
import { inject, type InjectionKey, onBeforeUnmount } from "vue";

export const SOCKET_KEY: InjectionKey<Socket> = Symbol("amstramdam-socket");

export function createGameSocket(): Socket {
  return io();
}

export function useGameSocket() {
  const socket = inject(SOCKET_KEY);
  if (!socket) {
    throw new Error("Socket instance was not provided");
  }

  const cleanups: Array<() => void> = [];

  function on<T = unknown>(event: string, handler: (payload: T) => void): void {
    socket!.on(event, handler as (...args: unknown[]) => void);
    cleanups.push(() => {
      socket!.off(event, handler as (...args: unknown[]) => void);
    });
  }

  function emit(event: string, payload?: unknown): void {
    if (typeof payload === "undefined") {
      socket!.emit(event);
    } else {
      socket!.emit(event, payload);
    }
  }

  onBeforeUnmount(() => {
    for (const off of cleanups) {
      off();
    }
    cleanups.length = 0;
  });

  return { socket, on, emit };
}
