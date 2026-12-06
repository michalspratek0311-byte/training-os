---
trigger: glob
globs: backend/**
description: Pravidla pro Google Apps Script backend (backend/Code.gs) a Master Sheet
---

# Pravidla pro Google Apps Script backend (`backend/Code.gs`)

## Zásada neměnnosti
- **Neupravuj `backend/Code.gs`**, pokud uživatel změnu backendu výslovně nepožaduje. Běžné UI/UX a analytické úpravy řeš čistě na frontendu.
- Změna `backend/Code.gs` vyžaduje ruční přepsání kódu v editoru Apps Script a nové nasazení Web App (*Deploy → Manage deployments → New version*) — vždy na to uživatele na konci upozorni.

## Technické invarianty (`API v2.7.7+`)
- Číslo `apiVersion` musí být shodné na všech 3 místech: hlavičkový komentář, `verifyMasterSheet()` a `doGet()`.
- **Bezpečnost:** `doGet()` i `doPost()` musí vyžadovat neprázdný `API_TOKEN` ze Script Properties (`getApiToken_()`).
- **Ochrana proti `#ERROR!`:** Každý textový vstup zapisovaný do buněk (včetně hromadných `setValues()`) musí projít přes `escapeSheetFormula_()`.
- **Odolnost `doPost()`:**
  - Externí HTTP volání (`fetchIntervalsBundle_`) prováděj ještě PŘED získáním `LockService.getScriptLock()` a obal je do vlastního `try/catch`.
  - Každá položka dávky v `items.forEach(...)` musí běžet v izolovaném per-item `try/catch` a vracet `partial`, `failedIndices` a `errors`.
- **Výkon a schéma Master Sheetu:**
  - Při přidávání sloupců do `Log_Aktivity`, `Log_Treninku` nebo `Katalog_Cviku` vždy přidávej nové sloupce až na konec a zavolej `ensureMinColumns_()`.
  - V `doGet()` čti list `Log_Wellness` pouze jednou (`readRawWellnessRows_`) a sdílej řádky mezi `readWellnessLogs_()` a `readWeightHistory_()`.
  - Nikdy nepřepisuj ručně upravenou fázi nebo poznámku u již naimportovaných `icu_*` aktivit.
