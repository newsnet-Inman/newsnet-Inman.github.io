/* 지금 뜨는 OTT — service worker
 * - data.json: network-first (falls back to cached copy when offline)
 * - app shell (index.html, manifest, icons): cache-first with background refresh
 */
const VERSION = "ott-root-v1-20261227";
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = `data-${VERSION}`;

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
];

const SCOPE_PATH = new URL("./", self.location.href).pathname;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.all(
          SHELL_ASSETS.map((url) =>
            cache.add(url).catch(() => {
              /* a single missing asset should not block installation */
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== DATA_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isDataRequest(url) {
  return url.pathname.endsWith("/data.json");
}

async function networkFirstData(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request, { cache: "no-store" });
    if (response && response.ok) {
      cache.put("./data.json", response.clone()).catch(() => {});
      return response;
    }
    throw new Error(`HTTP ${response && response.status}`);
  } catch (err) {
    const cached =
      (await cache.match("./data.json")) ||
      (await caches.match("./data.json")) ||
      (await cache.match(request, { ignoreSearch: true }));
    if (cached) return cached;
    return new Response(
      JSON.stringify({ error: "offline", message: "데이터를 불러오지 못했어요" }),
      { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } }
    );
  }
}

async function cacheFirstWithRefresh(request, fallbackUrl) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = (await cache.match(request, { ignoreSearch: true })) ||
    (fallbackUrl ? await cache.match(fallbackUrl) : undefined);

  const refresh = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Serve instantly from cache, refresh in the background for next launch.
    return cached;
  }
  const fresh = await refresh;
  if (fresh) return fresh;
  return new Response("오프라인 상태예요. 인터넷에 연결한 뒤 다시 열어 주세요.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function networkFirstNavigate(request) {
  // Always try the network first for the page shell so a deployed update shows
  // immediately on returning phones; fall back to the cached shell offline.
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request, { cache: "no-store" });
    if (response && response.ok) {
      cache.put("./index.html", response.clone()).catch(() => {});
      return response;
    }
    throw new Error(`HTTP ${response && response.status}`);
  } catch (err) {
    const cached =
      (await cache.match("./index.html")) ||
      (await cache.match(request, { ignoreSearch: true })) ||
      (await cache.match("./"));
    if (cached) return cached;
    return new Response("오프라인 상태예요. 인터넷에 연결한 뒤 다시 열어 주세요.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE_PATH)) return;

  if (isDataRequest(url)) {
    event.respondWith(networkFirstData(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigate(request));
    return;
  }

  event.respondWith(cacheFirstWithRefresh(request));
});
