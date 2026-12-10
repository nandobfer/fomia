import { BASE_PATH, withBasePath } from "@/lib/base-path"
import { PWA_VERSION_PATTERN } from "@/lib/theme/pwa"

/**
 * Service worker do app instalável (FOM-9, padrão do Zaturno ZC-49 com o cache de assets do Opex OPE-196): a despensa é
 * dado da pessoa e em tempo real, então nada de página, API, sessão ou dado sai de cache. Ele guarda a página offline
 * (mostrada quando uma NAVEGAÇÃO falha sem rede) e os arquivos públicos da casca: `/_next/static/*` (JS, CSS e fontes,
 * com hash no nome), `/brand/*` e os ícones versionados do app (só os servidos como `immutable`). Esses vêm do cache
 * primeiro e o que chega da rede é guardado, no cache da versão. Toda outra requisição (`/api/*`, Auth.js, RSC,
 * fotos, Pusher) passa direto pelo navegador.
 *
 * Atualização: a versão (build + carimbo do tema) vai no código, servido sempre na mesma URL; cada deploy ou troca no
 * Tema muda o arquivo, e o novo assume na hora (`skipWaiting` + `clients.claim`), apagando o cache da versão anterior,
 * e avisa as abas abertas do build novo (`fomia-sw-activated`), para a tela oferecer "Atualizar".
 */

/** Mensagem do service worker às abas ao assumir. */
export const SW_ACTIVATED_MESSAGE = "fomia-sw-activated"

export const OFFLINE_PATH = "/offline.html"
export const SERVICE_WORKER_PATH = "/sw.js"
export const PWA_CACHE_PREFIX = "fomia-offline-"
/** Páginas públicas lidas na instalação só para descobrir os arquivos da casca (o HTML não vai para o cache). */
export const SHELL_PAGES = ["/", "/sign-in"] as const

/** Versão válida para o código e o nome do cache; qualquer outra coisa vira `fallback`. */
export function safePwaVersion(value: string | null | undefined, fallback: string): string {
    return value && PWA_VERSION_PATTERN.test(value) ? value : fallback
}

export function serviceWorkerSource(version: string, basePath: string = BASE_PATH, build: string = "dev"): string {
    if (!PWA_VERSION_PATTERN.test(version)) throw new Error("Versão do service worker inválida")
    if (!PWA_VERSION_PATTERN.test(build)) throw new Error("Build do service worker inválido")
    const cacheName = JSON.stringify(`${PWA_CACHE_PREFIX}${version}`)
    const offline = JSON.stringify(withBasePath(`${OFFLINE_PATH}?v=${version}`, basePath))
    const prefix = JSON.stringify(PWA_CACHE_PREFIX)
    const assets = JSON.stringify([withBasePath("/_next/static/", basePath), withBasePath("/brand/", basePath)])
    const icons = JSON.stringify(withBasePath("/api/tema/pwa-icon/", basePath))
    const shellPages = JSON.stringify(SHELL_PAGES.map((page) => withBasePath(page, basePath)))
    return `/* FomIA — service worker ${version} */
"use strict";
var CACHE = ${cacheName};
var OFFLINE = ${offline};
var PREFIX = ${prefix};
var BUILD = ${JSON.stringify(build)};
var ACTIVATED = ${JSON.stringify(SW_ACTIVATED_MESSAGE)};
var ASSETS = ${assets};
var ICONS = ${icons};
var SHELL_PAGES = ${shellPages};

/** Arquivo público da casca que pode ir para o cache: o caminho e, para os ícones, só a resposta imutável. */
function shellAsset(url) {
  if (url.origin !== self.location.origin) return null;
  if (ASSETS.some(function (prefix) { return url.pathname.indexOf(prefix) === 0; })) return "asset";
  if (url.pathname.indexOf(ICONS) === 0) return "icon";
  return null;
}

function keep(kind, response) {
  if (!response || !response.ok) return false;
  if (kind === "icon") return (response.headers.get("Cache-Control") || "").indexOf("immutable") !== -1;
  return true;
}

/**
 * Pré-carga da casca: baixa as páginas públicas (sem cookie), só para ler os arquivos /_next/static e /brand que
 * elas referenciam (CSS, JS, fontes pré-carregadas, marca), e guarda esses arquivos no cache da versão. O HTML nunca é
 * guardado. Sem rede, a instalação segue: a casca entra no cache conforme for usada.
 */
function precacheShell(cache) {
  return Promise.all(SHELL_PAGES.map(function (page) {
    return fetch(page, { credentials: "omit", cache: "reload" })
      .then(function (response) { return response.ok ? response.text() : ""; })
      .catch(function () { return ""; });
  })).then(function (pages) {
    var urls = {};
    var pattern = /(?:src|href)="([^"]+)"/g;
    var html = pages.join("");
    var match;
    while ((match = pattern.exec(html))) {
      var url = new URL(match[1].replace(/&amp;/g, "&"), self.location.origin);
      if (shellAsset(url) === "asset") urls[url.href] = true;
    }
    return Promise.all(Object.keys(urls).map(function (href) {
      return fetch(href, { credentials: "omit" })
        .then(function (response) { if (keep("asset", response)) return cache.put(href, response); })
        .catch(function () {});
    }));
  });
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) {
        return cache.add(new Request(OFFLINE, { cache: "reload" })).then(function () { return precacheShell(cache); });
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key.indexOf(PREFIX) === 0 && key !== CACHE; }).map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
      .then(function () { return self.clients.matchAll({ type: "window" }); })
      .then(function (clients) { clients.forEach(function (client) { client.postMessage({ type: ACTIVATED, build: BUILD }); }); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  if (request.mode !== "navigate") {
    var kind = shellAsset(new URL(request.url));
    if (!kind) return;
    event.respondWith(
      caches.open(CACHE).then(function (cache) {
        return cache.match(request).then(function (hit) {
          return hit || fetch(request).then(function (response) {
            // A gravação prende o evento até terminar (o navegador não encerra o worker no meio); falha de escrita não
            // derruba a resposta da rede.
            if (keep(kind, response)) event.waitUntil(cache.put(request, response.clone()).catch(function () {}));
            return response;
          });
        });
      })
    );
    return;
  }
  event.respondWith(
    fetch(request).catch(function () {
      return caches.open(CACHE)
        .then(function (cache) { return cache.match(OFFLINE); })
        .then(function (response) { return response || Response.error(); })
    })
  );
});
`
}
