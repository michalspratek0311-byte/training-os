---
trigger: glob
globs: sw.js, manifest.json, index.html, js/store.js
description: Pravidla pro offline-first outbox synchronizaci, Service Worker a PWA lifecycle
---

# Pravidla synchronizace a PWA (Training OS)

## Service Worker (`sw.js` + `index.html`)
- Při každé úpravě frontendového kódu, stylů nebo ikon zvedni `CACHE_NAME` v `sw.js` o `+1` patch.
- Každý nově přidaný nebo přejmenovaný asset (`.js`, `.css`, ikona s query parametrem `?v=...`) musí být **ve stejném commitu** zapsán v `index.html`, `manifest.json` (pokud jde o ikonu) i v poli `ASSETS` v `sw.js`.
- **Zákaz `event.waitUntil()` uvnitř asynchronního `.then()`** ve `fetch` handleru (`InvalidStateError`). Cache update po síťovém `fetch` spouštěj přímo přes `caches.open(CACHE_NAME).then(...).catch(...)`.
- Aktualizace SW nesmí probíhat násilným `self.skipWaiting()` v `install` — aktivuj až po uživatelském potvrzení (`postMessage({ type: 'SKIP_WAITING' })`) a při startu stránky v `index.html` zkontroluj i existující `reg.waiting`.
- Pořadí skriptů v `index.html` je pevné: `store.js` → `bodymap.js` → `warmup.js` → `timers.js` → `modals.js` → `workout.js` → `big3.js` → `analytics.js`.

## Offline-first fronta (`outbox`) a zámky (`js/store.js`)
- Všechny 3 zámky (`_syncing`, `_pulling`, `_syncingIntervals`) se musí vzájemně respektovat, aby neběžel paralelní POST/GET.
- Před odesláním `wireItems` na server vždy očisti klientská metadata (`_opId`, `_lastError`, `_failCount`).
- Při odpovědi s částečným selháním (`json.partial` nebo neprázdné `json.failedIndices`):
  - V `pushOutbox()` odstraň jen potvrzené položky, selhaným zapiš `_lastError` + `_failCount` a ukonči `while` smyčku (žádný nekonečný retry pro serverové validační chyby).
  - V `syncIntervals()` vyhodnoť `json.partial` / `failedIndices` jako chybu (nikdy nehlásit falešný úspěch při výpadku Intervals.icu).
- Tichý background `pullFromServer(true)` nesmí přepsat rozpracované psaní: pokud je otevřený modál nebo má focus `INPUT`/`TEXTAREA`/`SELECT`, překreslení DOMu odlož.
- V `updateActivity()` posílej volitelná Intervals.icu pole (`load`, `maxHr`, `z5Min`, `hrrc`, `avgCadence`) do outboxu pouze tehdy, když byla explicitně předána v `patch`.
- Při importu JSON zálohy vždy zruš čekající Undo delete časovače (`cancelPendingUndoDeletes()`), zvyšte `_mutationSeq++` a zachovej lokální `apiUrl` / `apiToken`, pokud v záloze chybí.
