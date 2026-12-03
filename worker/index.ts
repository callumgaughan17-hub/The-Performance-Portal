/**
 * Custom service worker — web push (2026-12-03).
 *
 * This file is picked up by @ducanh2912/next-pwa (customWorkerSrc
 * defaults to "worker"): it is compiled to worker-<hash>.js and
 * imported into the generated public/sw.js, so it survives the
 * sw.js regen on every build. Never hand-edit public/sw.js.
 *
 * The server sends a JSON payload { title, body, url, tag } (see
 * src/lib/push.ts). Tapping the notification opens (or focuses)
 * the payload URL.
 *
 * The service-worker types below are declared locally: the
 * project's tsconfig lib is DOM-only, so ServiceWorkerGlobalScope
 * / PushEvent / NotificationEvent don't exist to tsc. Only the
 * surface this file uses is declared, instead of widening the
 * whole project's lib.
 */

export {};

interface ExtendableEventLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface PushEventLike extends ExtendableEventLike {
  data: { text(): string } | null;
}

interface NotificationClickEventLike extends ExtendableEventLike {
  notification: {
    close(): void;
    data?: unknown;
  };
}

interface WindowClientLike {
  url: string;
  focus(): Promise<WindowClientLike>;
}

interface ServiceWorkerGlobalScopeLike {
  location: { origin: string };
  registration: {
    showNotification(title: string, options?: NotificationOptions): Promise<void>;
  };
  clients: {
    matchAll(options?: {
      type?: string;
      includeUncontrolled?: boolean;
    }): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<WindowClientLike | null>;
  };
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void;
  addEventListener(
    type: "notificationclick",
    listener: (event: NotificationClickEventLike) => void,
  ): void;
}

declare const self: ServiceWorkerGlobalScopeLike;

type PushPayload = {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
};

self.addEventListener("push", (event: PushEventLike) => {
  let data: PushPayload = {};
  try {
    const text = event.data?.text() ?? "";
    if (text) data = JSON.parse(text) as PushPayload;
  } catch {
    // Not JSON — fall through to the default notification.
  }
  const title = data.title ?? "The Performance Portal";
  const body = data.body ?? "You have a new notification.";
  const url = data.url ?? "/";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag ?? "tpp",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event: NotificationClickEventLike) => {
  event.notification.close();
  const url =
    (event.notification.data as { url?: string } | undefined)?.url ?? "/";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const target = new URL(url, self.location.origin).href;
      for (const client of all) {
        if (client.url === target) {
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
