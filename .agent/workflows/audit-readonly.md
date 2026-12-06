---
description: Přísně read-only technický, architektonický a mobilní UI/UX audit celého projektu Training OS
---

# Workflow: Hloubkový read-only audit (`/audit-readonly`)

**KRITICKÉ PRAVIDLO:** Neupravuj žádné soubory, nevytvářej commity a nic nemazej. Vytvoř čistě analytický report s konkrétními cestami k souborům a čísly řádků.

1. **Integrita modulů a API kontraktu:**
   - Ověř vazby mezi `store.js`, `timers.js`, `modals.js`, `workout.js`, `warmup.js`, `big3.js`, `analytics.js` a `backend/Code.gs` (žádné zlomené `TOS.*` odkazy, sirotčí event listenery nebo rozdíly v outbox akcích).
   - Zkontroluj soulad `sw.js` (`ASSETS` + `CACHE_NAME`), `index.html`, `manifest.json` a `GEMINI.md`.
2. **Živý mobilní UI/UX audit (`390×844`):**
   - Spusť lokální server, projdi všech 5 záložek i hlavní modály v `/browser` a najdi konkrétní chyby: přetečení, useknuté texty, dotykové cíle `< 36 px`, skákání scrollu nebo chyby v `Console` / `Network`. Po testu server ukonči.
3. **Subtraktivní audit (co smazat nebo zjednodušit):**
   - Najdi mrtvý JS kód, nepoužívané CSS třídy v `styles.css`, duplicitní helpery a UI prvky, které v posilovně přidávají šum.
4. **Spolehlivost a fyziologická interpretace:**
   - Zkontroluj offline frontu (`outbox`), race conditions zámků synchronizace, chování při výpadku sítě a přesnost tréninkových výpočtů (RIR, e1RM, CNS readiness, polarizace, regenerace).
5. **Prioritizovaný akční plán:**
   - Rozděl nálezy do 3 skupin: **1) Kritické bugy**, **2) Rychlé výhry & úklid**, **3) Větší zlepšení (odložit na později)**. Nenavrhuj přidání bundlerů ani frameworků.
