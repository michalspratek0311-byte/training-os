---
description: Ověří živou aplikaci v prohlížeči na mobilním viewportu 390x844 (včetně kontroly scrollu, konzole a SW)
---

# Workflow: Mobilní ověření aplikace (`/verify-mobile`)

Proveď rychlý, ale důkladný end-to-end test aplikace bez úpravy zdrojových souborů:

1. **Spusť lokální HTTP server** nad kořenem repozitáře (např. `python -m http.server 8765` nebo `npx serve -l 8765`).
2. **Otevři aplikaci v `/browser`** na adrese `http://localhost:8765` a nastav mobilní viewport **`390×844`**.
3. **Načti testovací data (pokud existují):**
   - Zkontroluj, zda v repozitáři existuje soubor `dev/seed-state.json`.
   - Pokud existuje, načti jeho obsah do `localStorage.setItem('training_os_v2_state', ...)` a obnov stránku (testuj tak na realisticky naplněné aplikaci). Pokud neexistuje, poznamenej to do reportu a otestuj prázdný stav + 1 ručně zapsanou sérii.
4. **Projdi všech 5 záložek a ověř:**
   - **Console & Network:** `0` JS chyb (`ReferenceError`, `TypeError`, `InvalidStateError`) a `0` HTTP chyb (`404`/`500`) u všech JS/CSS/ikon/manifestu.
   - **Layout bez přetečení:** na každé záložce (`Dnes` F1–F7, `Kalendář`, `Progres` všechny podzáložky, `Katalog`, `Sync`) ověř `document.documentElement.scrollWidth <= window.innerWidth`.
   - **Kritické toky v `Dnes`:**
     - Inline zápis série na spodním cviku nezpůsobí skok `window.scrollY` zpět na `0`.
     - Sbalení a rozbalení hotového cviku funguje kliknutím na souhrn, hlavičku i spodní sbalovací lištu.
     - Modál `⋯` zobrazí celou váhu (např. `102,5`) bez oříznutí.
     - Boot splash `#boot-splash` (pokud je přítomen) se po startu skryje a odstraní z DOMu.
5. **Ukonči lokální HTTP server** a vypiš stručný přehled **PASS / FAIL** po jednotlivých bodech.
