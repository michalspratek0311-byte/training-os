# Pravidla projektu Training OS

## Identita a stack
- **Jazyk UI, logů a komentářů:** výhradně čeština.
- **Účel aplikace:** rychlý offline-first exekuční a rozhodovací kokpit pro hybridní trénink (síla HIT + vytrvalost F1–F7 + McGill Big 3) ovládaný jednou rukou na mobilu (`390×844`). Není náhradou hluboké datové analýzy v Intervals.icu.
- **Stack:** čisté Vanilla JS (IIFE moduly s `'use strict'`), HTML a CSS pro GitHub Pages — **žádný build krok, žádné bundlery, žádné ES moduly, žádné externí knihovny**. Funguje i lokálně přes `file://`.

## Mapa modulů (čti jen relevantní soubory)
- `index.html` — kostra 5 záložek (`Dnes`, `Kalendář`, `Progres`, `Katalog`, `Sync`), boot splash, SW registrace a pořadí skriptů (`store` → `bodymap` → `warmup` → `timers` → `modals` → `workout` → `big3` → `analytics`).
- `js/store.js` — datové jádro (`window.TOS`), `localStorage` (`training_os_v2_state`), paměťový UI bridge (`TOS._workoutUI`), offline outbox fronta, `pushOutbox` / `pullFromServer` / `syncIntervals`, `getEnrichedLogs`, `computeWellnessSummary`, `detectExercisePlateau`, `getRecoveryStatus`, audio, WakeLock, plovoucí pauzovač a modální lifecycle.
- `js/timers.js` — `TOS.timers`: F4 protokoly (`buildF4Protocols`), `F7_PROTOCOL`, přesný `Date.now()` intervalový časovač a superset pauzovač `triggerRestOrSuperset`.
- `js/modals.js` — všechny modály (`openLogSetModal`, `openEnduranceLogModal`, `openCreateExerciseModal`, `openAddExtraExerciseModal`, `openSlotVariantSheet`, `openWorkoutSummaryModal`, `openFinishWorkoutModal`).
- `js/workout.js` — render a listenery záložky `Dnes` (F1–F7, inline logger, RAMP/PAPE panely, CNS/Big 3 stavová lišta).
- `js/warmup.js` — RAMP + PAPE kalkulátor zahřívacích sérií (čistě lokální stav `training_os_ramp_warmup_v1`, nikdy se nesynchronizuje do Sheetu).
- `js/big3.js` — McGill Big 3 pilulka v `Dnes`, modál se 4týdenní historií a zpětným zápisem.
- `js/analytics.js` — záložky `Kalendář` (vč. Hybrid Scorecard), `Progres` (Síla, Vytrvalost/EF/VO2max, Statistiky, PR, Zóny), `Katalog` a `Sync`.
- `js/bodymap.js` — anatomická SVG mapa těla s frakčním objemem synergistů (**obsahuje ~78 kB SVG cest — nečti celý soubor, pokud úkol nemění anatomii mapy**).
- `backend/Code.gs` — Google Apps Script API `v2.7.7` pro Master Sheet (`Posilovny`, `Katalog_Cviku`, `Plan_Sloty`, `Log_Treninku`, `Log_Aktivity`, `Log_Wellness`, `Nastaveni`).

## Neporušitelné invarianty
1. **Service Worker:** Při každé úpravě jakéhokoli `.js`, `.html`, `.css` nebo ikony VŽDY zvedni `CACHE_NAME` v `sw.js` o `+1` patch.
2. **Backend ochrana:** Neupravuj `backend/Code.gs` ani strukturu payloadů (`log_set`, `update_set`, `delete_set`, `log_activity`, `update_activity`, `delete_activity`, `sync_intervals`, `update_settings`) bez explicitního zadání.
3. **XSS a bezpečnost:** Veškeré uživatelské/sheetové texty v `innerHTML` escapuj přes `TOS.esc(...)`. Nikdy neukládej `API_TOKEN` do kódu ani do JSON exportu.
4. **Bez zbytečných přepisů:** Dělej cílené, minimální změny. Nepřidávej frameworky, TypeScript ani nové abstrakce mimo rozsah úkolu.
