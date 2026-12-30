/**
 * Service worker: opens the app without a network. The build puts `BUILD = { version, files }` in front of this file.
 *
 * It keeps the app only. Boards are kept by the page itself, in IndexedDB.
 */
const CACHE = `phan-${BUILD.version}`;
const ANSWER_WITHIN_MS = 3000;

self.addEventListener("install", (event) => {
  const store = async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(BUILD.files.map((file) => new Request(file, { cache: file === "/" ? "reload" : "default" })));
    await self.skipWaiting();
  };
  event.waitUntil(store());
});

self.addEventListener("activate", (event) => {
  const takeOver = async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith("phan-") && name !== CACHE);
    await Promise.all(old.map((name) => caches.delete(name)));
    await self.clients.claim();
  };
  event.waitUntil(takeOver());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (pathname.startsWith("/assets/")) event.respondWith(asset(request));
});

const stored = (request) => caches.match(request, { ignoreVary: true });

/** The newest page if the server answers in time, otherwise the one stored here. Every address is the same page. */
async function page(request) {
  const copy = await stored("/");
  if (!copy) return fetch(request);
  try {
    const answer = await fetch(request, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
    return answer.status < 500 ? answer : copy;
  } catch {
    return copy;
  }
}

/** Built files never change: a new version has a new name. */
const asset = async (request) => (await stored(request)) ?? fetch(request);
