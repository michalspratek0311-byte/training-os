---
trigger: glob
globs: index.html, styles.css, js/workout.js, js/modals.js, js/analytics.js, js/big3.js, js/timers.js
description: Pravidla pro mobilní UI/UX (390x844), dotykovou ergonomii, scroll a výkon DOMu v Training OS
---

# Pravidla UI/UX a mobilní ergonomie (Training OS)

## Viewport a dotykové cíle
- Primární cílový displej je mobil **`390×844 px`** ovládaný jednou rukou v posilovně.
- Nulové horizontální přetečení (`document.documentElement.scrollWidth <= window.innerWidth`) na všech záložkách i modálech.
- Interaktivní tlačítka a akční ikony musí mít dotykovou plochu minimálně **`36×36 px`** (inline logger a primární CTA `>= 38 px`).
- Jednotky u čísel (`W`, `bpm`, `min`, `kg`, `s`) spojuj nedělitelnou mezerou (` `) nebo `white-space: nowrap`, aby nikdy nesirotčely na dalším řádku.
- U 2- a 3sloupcových `.stat-box` karet drž srovnanou výšku a zarovnání popisků (`display: flex; flex-direction: column; justify-content: space-between;`).

## Scroll a stabilita při překreslení
- **Zákaz `scrollIntoView()` u horizontálních lišt `.scroll-strip`:** `scrollIntoView()` strhává i vertikální scroll celé stránky (`window`) zpět nahoru. Pro centrování aktivního čipu používej výhradně horizontální posun přes `strip.scrollLeft`.
- Při re-renderu `renderWorkout()` a `renderAnalytics()` zachovávej `window.scrollY` (na `top: 0` resetuj pouze při vědomém přepnutí fáze `F1–F7`, podzáložky nebo hlavní spodní záložky).
- Před přepisem `container.innerHTML` v `workout.js` zachovávej rozdělané hodnoty inline loggerů (`TOS._workoutUI.drafts`).

## Karty cviků a modály
- Hotová karta cviku (`isDone === true`) musí jít pohodlně rozbalit i zpětně sbalit (kliknutím na souhrn, hlavičku karty, šipku i spodní sbalovací proužek). Při delegaci na hlavičku ignoruj kliky uvnitř `button, input, select, a, label`.
- Při dopsání dodatečné série u již hotového cviku vymaž oba příznaky (`expandedInlineExIds` i `expandedDoneCards`), aby se karta opět sbalila.
- Každý modál s `setInterval` nebo asynchronním callbackem musí z `onMount` vrátit cleanup funkci pro `TOS.openModal`, aby se po zavření modálu nepřepisoval `#modal-body` ani neběžely sirotčí intervaly.

## Úspora kontextu a výkonu
- **Nečti celý `js/bodymap.js`**, pokud úkol explicitně nemění anatomické SVG cesty (soubor má ~78 kB surových path dat).
- Pro čistě UI změny stavu (přepnutí fáze, sbalení CNS, supersérie) volej `TOS.save({ uiOnly: true })`, aby se zbytečně nezahazovala cache `_enrichedCache`.
