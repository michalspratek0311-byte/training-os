# Pravidla projektu Training OS
- Jazyk UI a komentářů: čeština.
- Stack: Vanilla JS, HTML, CSS (bez build kroku / bundlerů, čistý ES6+ pro GitHub Pages; moduly `Dnes` rozděleny do `js/timers.js`, `js/modals.js`, `js/workout.js` se sdíleným paměťovým stavem `TOS._workoutUI`).
- Service Worker: Při každé úpravě jakéhokoli `.js`, `.html` nebo `.css` souboru VŽDY zvedni verzi `CACHE_NAME` v `@sw.js` o +1 patch (např. v2.1.8 -> v2.1.9).
- Synchronizace: Offline-first přes localStorage outbox frontu -> Google Apps Script API v2.7.7 (`Content-Type: text/plain;charset=utf-8`, zdroj backendu `backend/Code.gs`, per-item `try/catch` a `failedIndices` částečné ACK v `doPost`, podpora `update_slot_variants`, `update_settings`, sloupců `Typ_Metriky` a `Aktivni`, automatických VO2max polí `Max_HR`, `Z5_Min`, `HRRc`, `Avg_Cadence`, oddělení `Fáze` × `Typ` disciplíny pod `TOS.SPORTS`).
- Master Sheet listy: `Posilovny`, `Katalog_Cviku`, `Plan_Sloty`, `Log_Treninku`, `Log_Aktivity`, `Log_Wellness` (Intervals.icu), `Nastaveni`.
- Nikdy neměň strukturu payloadu pro `log_set`, `update_set`, `delete_set`, `log_activity`, `update_activity`, `delete_activity`, `sync_intervals` a `update_settings` bez explicitního zadání.
