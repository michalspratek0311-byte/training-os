---
description: Před-commitová kontrola Training OS před odesláním na GitHub Pages (bez automatického push)
---

# Workflow: Kontrola před pushem (`/pre-push`)

Zkontroluj repozitář před vytvořením commitu a odesláním na GitHub Pages. **Nespouštěj `git push` automaticky.**

1. **Stav pracovního stromu:** Spusť `git status --short` a `git diff --stat`.
   - Ověř, že v repozitáři nejsou zapomenuté dočasné soubory (`training_os_snapshot*.txt`, `training-os-backup-*.json`, `Code-v*.js`, rozbalené zipy).
2. **Kontrola Service Workeru (`sw.js`) a `index.html`:**
   - Pokud byl upraven jakýkoli `.js`, `.html`, `.css`, `manifest.json` nebo ikona, ověř přes `git diff sw.js`, že `CACHE_NAME` bylo zvednuto o `+1` patch oproti `HEAD`.
   - Ověř, že všechny `<script src="js/...">`, `styles.css`, `manifest.json` a ikony z `index.html` a `manifest.json` jsou přesně zapsané v poli `ASSETS` v `sw.js` (včetně případných `?v=...` parametrů).
3. **Kontrola backendu a API kontraktu:**
   - Zkontroluj, zda byl změněn `backend/Code.gs`. Pokud ano, upozorni na nutnost nasadit **New version** v Google Apps Scriptu a ověř shodu `apiVersion` na všech 3 místech.
   - Zkontroluj, že nebyly nechtěně změněny názvy akcí ani klíčová pole v `outbox` payloadech.
4. **Výstup:** Shrň výsledek kontrol (OK / varování) a navrhni přesné příkazy `git add`, `git commit -m "..."` a `git push` pro uživatele.
