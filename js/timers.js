/**
 * Training OS v2.1 — Intervalové časovače (F4/F7) a chytrý pauzovač pro supersérie
 */
(function () {
  'use strict';

  const iv = {
    running: false,
    paused: false,
    ownerPhase: '', // 'F4' | 'F7'
    timerId: null,
    steps: [],
    stepIdx: 0,
    stepEndTime: 0,
    pausedRemMs: 0,
    startedAt: 0,
    pausedAt: 0,
    pausedTotalMs: 0,
    lastBeepSec: -1,
    protocolLabel: '',
    finishModalOpts: null
  };

  const F7_STEPS_META = [
    {
      stepNum: 1,
      title: 'Kloubní hygiena (CARs)',
      fullDose: 'Krk 40\u00A0s • Zápěstí 45\u00A0s • Ramena L/P 35\u00A0s',
      expressDose: 'Krk 35\u00A0s • Zápěstí 40\u00A0s • Ramena L/P 30\u00A0s',
      skippedInExpress: false,
      biomechanics: 'Pomalé kontrolované kloubní rotace (CARs) bez švihu stimulují mechanoreceptory kloubního pouzdra, zvyšují produkci synoviální tekutiny a mapují aktuální rozsah pohybu po tréninku.'
    },
    {
      stepNum: 2,
      title: 'Páteřní flossing',
      fullDose: 'Cat-Camel 80\u00A0s (8–10 cyklů)',
      expressDose: 'Cat-Camel 65\u00A0s (8 cyklů)',
      skippedInExpress: false,
      biomechanics: 'Segmentální flexe a extenze páteře bez zátěže hydratuje meziobratlové ploténky a uvolňuje paravertebrální svalstvo po těžkých tazích a dřepech.'
    },
    {
      stepNum: 3,
      title: 'Hrudník, laty a flexe ramene',
      fullDose: 'Butcher\'s Block 2×30\u00A0s (+10\u00A0s) • Thread the Needle L/P 45\u00A0s',
      expressDose: 'Butcher\'s Block 1×30\u00A0s • Thread the Needle L/P 35\u00A0s',
      skippedInExpress: false,
      biomechanics: 'Protažení latissimu a dlouhé hlavy tricepsu obnovuje plnou flexi ramene nad hlavu; rotace hrudní páteře v Thread the Needle snižuje kompenzační přetížení beder.'
    },
    {
      stepNum: 4,
      title: 'Otevření hrudníku a lopatky',
      fullDose: 'Wall Slides 2×45\u00A0s (+15\u00A0s pauza)',
      expressDose: 'Vynecháno v Expresní verzi',
      skippedInExpress: true,
      biomechanics: 'Wall Slides aktivují dolní trapéz a pilovitý sval (serratus anterior) při zadním náklonu lopatky bez prohýbání v bedrech; alternativa Pec Stretch otevírá přední řetězec.'
    },
    {
      stepNum: 5,
      title: 'Kyčle – flexory (PNF)',
      fullDose: '3 cykly/strana (8\u00A0s tlak + 12\u00A0s posun) + 10\u00A0s přechod',
      expressDose: '2 cykly/strana (8\u00A0s tlak + 12\u00A0s posun) + 10\u00A0s přechod',
      skippedInExpress: false,
      biomechanics: 'Izometrická kontrakce ohýbačů kyčle (tlak kolene a nártu do země) s následným aktivním zatnutím hýždě využívá reciproční inhibici k bezpečnému uvolnění iliopsoasu.'
    },
    {
      stepNum: 6,
      title: 'Kyčle – rotace a adduktory',
      fullDose: '90/90 55\u00A0s • IR Lift-offs L/P 30\u00A0s • Rock-backs L/P 40\u00A0s',
      expressDose: '90/90 45\u00A0s • IR Lift-offs L/P 25\u00A0s • Rock-backs L/P 35\u00A0s',
      skippedInExpress: false,
      biomechanics: 'Aktivní přetáčení 90/90 a zvedání kotníku (IR Lift-offs) budují kontrolu vnitřní rotace kyčle v koncovém rozsahu; Adductor Rock-backs uvolňují přitahovače po dřepech a kole.'
    },
    {
      stepNum: 7,
      title: 'Kotník a zadní řetězec',
      fullDose: 'Dorsiflexe L/P 45\u00A0s • ASLR L/P 35\u00A0s',
      expressDose: 'Dorsiflexe L/P 35\u00A0s • ASLR L/P 30\u00A0s',
      skippedInExpress: false,
      biomechanics: 'Zatížená dorziflexe kotníku chrání kolena při dřepu a běhu; aktivní zvednutí natažené nohy (ASLR) s neutrálními bedry učí oddělit pohyb kyčle od flexe bederní páteře.'
    },
    {
      stepNum: 8,
      title: 'Dekomprese & CNS reset',
      fullDose: 'Asistovaný vis 40\u00A0s • Přesun 15\u00A0s • Brániční dech 140\u00A0s',
      expressDose: 'Asistovaný vis 35\u00A0s • Přesun 10\u00A0s • Brániční dech 120\u00A0s',
      skippedInExpress: false,
      biomechanics: 'Asistovaný vis s lehkou oporou špiček odlehčuje bederní obratle bez obranné křeče latů; prodloužený výdech (7–8\u00A0s) v pozici 90/90 aktivuje bloudivý nerv a přepíná CNS do parasympatiku.'
    }
  ];

  const F7_STEP_TITLES = {};
  F7_STEPS_META.forEach(function (m) { F7_STEP_TITLES[m.stepNum] = m.title; });

  function buildF7Phases(mode) {
    const isExpress = mode === 'express';
    const phases = [];
    function add(stepNum, name, sec, cue, type) {
      phases.push({
        kind: 'f7',
        type: type || 'work',
        stepNum: stepNum,
        stepTitle: F7_STEP_TITLES[stepNum] || '',
        name: name,
        sec: sec,
        cue: cue
      });
    }

    // Krok 1 — Kloubní hygiena (CARs)
    add(1, 'Krk CARs', isExpress ? 35 : 40, '3 pomalé kruhy na každý směr, bez švihu.', 'work');
    add(1, 'Zápěstí CARs + flexory na čtyřech', isExpress ? 40 : 45, '5 kruhů + jemné protažení flexorů předloktí.', 'work');
    add(1, 'Ramena CARs — Levá', isExpress ? 30 : 35, '3 pomalé kruhy v plném rozsahu, trup pevný.', 'work');
    add(1, 'Ramena CARs — Pravá', isExpress ? 30 : 35, '3 pomalé kruhy v plném rozsahu, trup pevný.', 'work');

    // Krok 2 — Páteřní flossing
    add(2, 'Pomalý Cat-Camel', isExpress ? 65 : 80, isExpress
      ? '8 plynulých segmentálních cyklů s dechem, nikdy do bolesti.'
      : '8–10 plynulých segmentálních cyklů s dechem, nikdy do bolesti.', 'work');

    // Krok 3 — Hrudník, laty a flexe ramene
    if (isExpress) {
      add(3, "Butcher's Block", 30, 'Lokty na lavici/gauči, tyč v rukou, propad hrudníku.', 'work');
    } else {
      add(3, "Butcher's Block — 1. série", 30, 'Lokty na lavici/gauči, tyč v rukou, propad hrudníku.', 'work');
      add(3, 'Uvolnění', 10, 'Krátké vyvěšení ramen před 2. sérií.', 'rest');
      add(3, "Butcher's Block — 2. série", 30, 'Hrudní extenze, laty a dlouhá hlava tricepsu.', 'work');
    }
    add(3, 'Thread the Needle — Levá', isExpress ? 35 : 45, '6–8 op., 2s pauza v rotaci hrudní páteře.', 'work');
    add(3, 'Thread the Needle — Pravá', isExpress ? 35 : 45, '6–8 op., 2s pauza v rotaci hrudní páteře.', 'work');

    // Krok 4 — Otevření hrudníku a lopatky (v expresní verzi vynechán)
    if (!isExpress) {
      add(4, 'Wall Slides — 1. série', 45, '8 pomalých op., záda a zápěstí u zdi bez prohnutí beder (nebo Pec Stretch L 45 s).', 'work');
      add(4, 'Pauza / změna strany', 15, 'Uvolnění paží.', 'rest');
      add(4, 'Wall Slides — 2. série', 45, '8 pomalých op., aktivní dolní trapéz a serratus (nebo Pec Stretch P 45 s).', 'work');
    }

    // Krok 5 — Kyčle – flexory (PNF)
    const pnfCycles = isExpress ? 2 : 3;
    for (let c = 1; c <= pnfCycles; c++) {
      add(5, 'PNF Levá — Tlak (' + c + '/' + pnfCycles + ')', 8, 'Tlak zadního kolene a nártu do země, ruka nad hlavou.', 'work');
      add(5, 'PNF Levá — Posun (' + c + '/' + pnfCycles + ')', 12, 'Zatni hýždi a plynule posuň pánev vpřed.', 'work');
    }
    add(5, 'Přechod na pravou', 10, 'Výměna nohou do kleku.', 'rest');
    for (let c = 1; c <= pnfCycles; c++) {
      add(5, 'PNF Pravá — Tlak (' + c + '/' + pnfCycles + ')', 8, 'Tlak zadního kolene a nártu do země, ruka nad hlavou.', 'work');
      add(5, 'PNF Pravá — Posun (' + c + '/' + pnfCycles + ')', 12, 'Zatni hýždi a plynule posuň pánev vpřed.', 'work');
    }

    // Krok 6 — Kyčle – rotace a adduktory
    add(6, 'Aktivní 90/90 Switches', isExpress ? 45 : 55, '8 pomalých kontrolovaných překlopení kyčlí.', 'work');
    add(6, 'Hip IR Lift-offs — Levá', isExpress ? 25 : 30, '5× 3s zvednutí zadního kotníku bez záklonu trupu.', 'work');
    add(6, 'Hip IR Lift-offs — Pravá', isExpress ? 25 : 30, '5× 3s zvednutí zadního kotníku bez záklonu trupu.', 'work');
    add(6, 'Adductor Rock-backs — Levá', isExpress ? 35 : 40, '8–10 plynulých zhoupnutí v kyčli.', 'work');
    add(6, 'Adductor Rock-backs — Pravá', isExpress ? 35 : 40, '8–10 plynulých zhoupnutí v kyčli.', 'work');

    // Krok 7 — Kotník a zadní řetězec
    add(7, 'Loaded Ankle Dorsiflexion — Levá', isExpress ? 35 : 45, 'Koleno přes 2. prst, pata na zemi, opora o palec.', 'work');
    add(7, 'Loaded Ankle Dorsiflexion — Pravá', isExpress ? 35 : 45, 'Koleno přes 2. prst, pata na zemi, opora o palec.', 'work');
    add(7, 'Active Straight Leg Raise — Levá', isExpress ? 30 : 35, '8 pomalých zvednutí s popruhem, 2s výdrž, neutrální bedra.', 'work');
    add(7, 'Active Straight Leg Raise — Pravá', isExpress ? 30 : 35, '8 pomalých zvednutí s popruhem, 2s výdrž, neutrální bedra.', 'work');

    // Krok 8 — Dekomprese & CNS reset
    add(8, 'Asistovaný pasivní vis', isExpress ? 35 : 40, 'Špičky lehce na zemi — povol bedra bez reflexního stažení latů.', 'work');
    add(8, 'Přesun na podložku 90/90', isExpress ? 10 : 15, 'Leh na záda, nohy opřené do 90/90.', 'prep');
    add(8, 'Brániční dech 90/90', isExpress ? 120 : 140, '4\u00A0s nádech nosem do 360° žeber • 7–8\u00A0s výdech', 'breath');

    return phases;
  }

  function sumPhaseSec(phases) {
    return phases.reduce(function (acc, p) { return acc + (p.sec || 0); }, 0);
  }

  const fullF7Phases = buildF7Phases('full');
  const expressF7Phases = buildF7Phases('express');

  const F7_PROTOCOLS = {
    full: {
      mode: 'full',
      label: 'Plná',
      shortLabel: 'Plná (19:40)',
      detail: 'F7 Kompenzace (Plná 18–20 min)',
      durationMin: 20,
      totalSec: sumPhaseSec(fullF7Phases),
      pnfCycles: 3,
      phases: fullF7Phases
    },
    express: {
      mode: 'express',
      label: 'Expresní',
      shortLabel: 'Expresní (14:10)',
      detail: 'F7 Kompenzace (Expresní 12–15 min)',
      durationMin: 14,
      totalSec: sumPhaseSec(expressF7Phases),
      pnfCycles: 2,
      phases: expressF7Phases
    }
  };

  // Zpětně kompatibilní alias na plnou verzi
  const F7_PROTOCOL = F7_PROTOCOLS.full;

  function getF7Protocol(mode) {
    return mode === 'express' ? F7_PROTOCOLS.express : F7_PROTOCOLS.full;
  }

  function buildF4Protocols(ftp, map, opts) {
    const o = opts || {};
    const useWarmup = !!o.warmup;
    const useCooldown = !!o.cooldown;
    const reduced = !!o.reduced;
    const w = function (base, pct) { return Math.round((base * pct) / 100); };

    function wrapSteps(coreSteps) {
      const s = [];
      if (useWarmup) {
        s.push({ kind: 'warmup', name: 'Rozjetí Z1/Z2', sec: 480, target: w(ftp, 55) + '–' + w(ftp, 62) + ' W (8 min, 90 RPM)' });
        s.push({ kind: 'warmup', name: 'Opener 1/2', sec: 20, target: w(ftp, 105) + ' W (svižná kadence)' });
        s.push({ kind: 'rest', name: 'Vytočení 1/2', sec: 40, target: w(ftp, 50) + ' W' });
        s.push({ kind: 'warmup', name: 'Opener 2/2', sec: 20, target: w(ftp, 105) + ' W' });
        s.push({ kind: 'rest', name: 'Příprava před blokem', sec: 40, target: w(ftp, 50) + ' W' });
      } else {
        s.push({ kind: 'prep', name: 'Příprava', sec: 10, target: 'Roztoč nohy (85–95 RPM)' });
      }
      coreSteps.forEach(function (st) { s.push(st); });
      if (useCooldown) {
        s.push({ kind: 'cooldown', name: 'Vyjetí (Cool-down)', sec: 300, target: w(ftp, 45) + ' W (5 min lehce)' });
      }
      return s;
    }

    const blocks4A = reduced ? 2 : 3;
    const reps4B = reduced ? 3 : 4;
    const blocks4D = reduced ? 1 : 2;

    return {
      '4A': {
        code: '4A',
        title: '30/15 (Rønnestad)',
        summary: blocks4A + '×10×(30s @ ' + w(map, 100) + ' W / 15s @ ' + w(ftp, 40) + ' W), pauza 3 min',
        targetText: 'Práce: 100 % MAP (' + w(map, 100) + ' W) | Odpočinek: 40 % FTP (' + w(ftp, 40) + ' W)',
        defaultDuration: Math.round(((blocks4A * 435) + ((blocks4A - 1) * 180)) / 60) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let block = 1; block <= blocks4A; block++) {
            for (let rep = 1; rep <= 10; rep++) {
              core.push({ kind: 'work', name: 'Série ' + block + ' • ' + rep + '/10 PRÁCE', sec: 30, target: w(map, 100) + ' W' });
              if (rep < 10) {
                core.push({ kind: 'rest', name: 'Série ' + block + ' • ' + rep + '/10 pauza', sec: 15, target: w(ftp, 40) + ' W' });
              }
            }
            if (block < blocks4A) {
              core.push({ kind: 'blockRest', name: 'Mezisériová pauza (' + block + '/' + blocks4A + ')', sec: 180, target: 'Lehce toč ' + w(ftp, 45) + ' W' });
            }
          }
          return wrapSteps(core);
        }
      },
      '4B': {
        code: '4B',
        title: '4×4 min (Klasika VO2)',
        summary: reps4B + '×(4 min @ ' + w(ftp, 108) + '–' + w(ftp, 114) + ' W / 3 min @ ' + w(ftp, 50) + ' W)',
        targetText: 'Práce: 108–114 % FTP (' + w(ftp, 108) + '–' + w(ftp, 114) + ' W) | Pauza: 50 % FTP (' + w(ftp, 50) + ' W)',
        defaultDuration: (reps4B * 7 - 3) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let i = 1; i <= reps4B; i++) {
            core.push({ kind: 'work', name: 'Interval ' + i + '/' + reps4B + ' PRÁCE', sec: 240, target: w(ftp, 108) + '–' + w(ftp, 114) + ' W' });
            if (i < reps4B) core.push({ kind: 'rest', name: 'Pauza ' + i + '/' + reps4B, sec: 180, target: w(ftp, 50) + ' W' });
          }
          return wrapSteps(core);
        }
      },
      '4C': {
        code: '4C',
        title: '4×4 Hard-Start',
        summary: reps4B + '×(45s @ ' + w(map, 100) + ' W + 3m15s @ ' + w(ftp, 105) + ' W / 3 min)',
        targetText: 'Hard-start 45s: ' + w(map, 100) + ' W → držení 3m15s: ' + w(ftp, 105) + ' W | Pauza: ' + w(ftp, 50) + ' W',
        defaultDuration: (reps4B * 7 - 3) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let i = 1; i <= reps4B; i++) {
            core.push({ kind: 'work', name: 'Interval ' + i + '/' + reps4B + ' HARD START', sec: 45, target: w(map, 100) + ' W' });
            core.push({ kind: 'work', name: 'Interval ' + i + '/' + reps4B + ' DRŽENÍ', sec: 195, target: w(ftp, 105) + ' W' });
            if (i < reps4B) core.push({ kind: 'rest', name: 'Pauza ' + i + '/' + reps4B, sec: 180, target: w(ftp, 50) + ' W' });
          }
          return wrapSteps(core);
        }
      },
      '4D': {
        code: '4D',
        title: '30/30 (Billat / Airbike)',
        summary: blocks4D + '×10×(30s @ ' + w(map, 100) + ' W / 30s @ ' + w(ftp, 45) + ' W), pauza 3 min',
        targetText: 'Práce: 98–102 % MAP (' + w(map, 98) + '–' + w(map, 102) + ' W) | Odpočinek: ' + w(ftp, 45) + ' W',
        defaultDuration: Math.round(((blocks4D * 570) + ((blocks4D - 1) * 180)) / 60) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let block = 1; block <= blocks4D; block++) {
            for (let rep = 1; rep <= 10; rep++) {
              core.push({ kind: 'work', name: 'Blok ' + block + ' • ' + rep + '/10 PRÁCE', sec: 30, target: w(map, 100) + ' W' });
              if (rep < 10) core.push({ kind: 'rest', name: 'Blok ' + block + ' • ' + rep + '/10 pauza', sec: 30, target: w(ftp, 45) + ' W' });
            }
            if (block < blocks4D) {
              core.push({ kind: 'blockRest', name: 'Mezisériová pauza', sec: 180, target: 'Vytoč nohy ' + w(ftp, 45) + ' W' });
            }
          }
          return wrapSteps(core);
        }
      }
    };
  }

  /* ==================== PŘESNÝ INTERVALOVÝ / F7 ČASOVAČ (Date.now()) ==================== */

  function getIvRemainingMs() {
    if (!iv.running) return 0;
    if (iv.paused) return Math.max(0, iv.pausedRemMs);
    return Math.max(0, iv.stepEndTime - Date.now());
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  let ivStopArmed = false;
  let ivStopArmTimer = null;
  let ftStopArmed = false;
  let ftStopArmTimer = null;

  function resetStopArming() {
    if (ivStopArmTimer) {
      clearTimeout(ivStopArmTimer);
      ivStopArmTimer = null;
    }
    if (ftStopArmTimer) {
      clearTimeout(ftStopArmTimer);
      ftStopArmTimer = null;
    }
    ivStopArmed = false;
    ftStopArmed = false;
    const ivStopBtn = document.getElementById('iv-stop');
    if (ivStopBtn) ivStopBtn.textContent = 'Zastavit';
    const ftStopBtn = document.getElementById('ft-stop');
    if (ftStopBtn) {
      ftStopBtn.textContent = 'Stop';
      ftStopBtn.classList.remove('btn-danger');
    }
  }

  function stopIntervalTimer(silent) {
    resetStopArming();
    if (iv.timerId) {
      clearInterval(iv.timerId);
      iv.timerId = null;
    }
    iv.running = false;
    iv.paused = false;
    iv.stepEndTime = 0;
    iv.pausedRemMs = 0;
    iv.startedAt = 0;
    iv.pausedAt = 0;
    iv.pausedTotalMs = 0;
    iv.ownerPhase = '';
    TOS.wakeLock.release('intervalTimer');
    TOS.restTimer.syncExternalBar();
    if (!silent) updateIntervalTimerUI();
  }

  function finishIntervalTimer() {
    const label = iv.protocolLabel;
    const ownerPhase = iv.ownerPhase;
    const startedAt = iv.startedAt;
    const pausedAt = iv.pausedAt;
    const pausedTotalMs = iv.pausedTotalMs;
    const modalOpts = iv.finishModalOpts ? Object.assign({}, iv.finishModalOpts) : null;
    if (ownerPhase === 'F7' && modalOpts && startedAt > 0) {
      const effectiveEnd = pausedAt > 0 ? pausedAt : Date.now();
      const elapsedSec = Math.round((effectiveEnd - startedAt - pausedTotalMs) / 1000);
      if (elapsedSec >= 60) {
        modalOpts.durationMin = Math.max(1, Math.round(elapsedSec / 60));
      }
    }
    stopIntervalTimer(true);
    TOS.audio.chime();
    TOS.audio.speak('Protokol dokončen, výborná práce.');
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 300]);
    TOS.toast('Hotovo: ' + label);
    updateIntervalTimerUI();
    if (modalOpts) {
      if (typeof TOS.openEnduranceLogModal === 'function') TOS.openEnduranceLogModal(modalOpts);
    }
  }

  function retreatIntervalStep() {
    if (!iv.running) return;
    if (iv.stepIdx > 0) iv.stepIdx--;
    iv.lastBeepSec = -1;
    const prevStep = iv.steps[iv.stepIdx];
    const prevMs = (prevStep.sec || 1) * 1000;
    if (iv.paused) {
      iv.pausedRemMs = prevMs;
    } else {
      iv.stepEndTime = Date.now() + prevMs;
      announceStep(prevStep);
    }
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function advanceIntervalStep() {
    if (!iv.running) return;
    iv.stepIdx++;
    iv.lastBeepSec = -1;
    if (iv.stepIdx >= iv.steps.length) {
      finishIntervalTimer();
      return;
    }
    const nextStep = iv.steps[iv.stepIdx];
    const nextMs = (nextStep.sec || 1) * 1000;
    if (iv.paused) {
      iv.pausedRemMs = nextMs;
    } else {
      iv.stepEndTime = Date.now() + nextMs;
      announceStep(nextStep);
    }
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function togglePauseIntervalTimer() {
    if (!iv.running) return;
    if (iv.paused) {
      if (iv.pausedAt > 0) {
        iv.pausedTotalMs += Math.max(0, Date.now() - iv.pausedAt);
        iv.pausedAt = 0;
      }
      iv.paused = false;
      iv.stepEndTime = Date.now() + Math.max(1000, iv.pausedRemMs);
      TOS.wakeLock.acquire('intervalTimer');
    } else {
      iv.pausedRemMs = Math.max(0, iv.stepEndTime - Date.now());
      iv.pausedAt = Date.now();
      iv.paused = true;
      TOS.wakeLock.release('intervalTimer');
    }
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function tickIntervalTimer() {
    if (!iv.running || iv.paused) return;
    let remMs = iv.stepEndTime - Date.now();

    // Při delším spánku telefonu plynule přeskočí případně uplynulé mezikroky
    while (remMs <= 0) {
      iv.stepIdx++;
      iv.lastBeepSec = -1;
      if (iv.stepIdx >= iv.steps.length) {
        finishIntervalTimer();
        return;
      }
      const nextStep = iv.steps[iv.stepIdx];
      iv.stepEndTime += (nextStep.sec || 1) * 1000;
      remMs = iv.stepEndTime - Date.now();
      if (remMs > 0) announceStep(nextStep);
    }

    const remSec = Math.ceil(remMs / 1000);
    if (remSec > 0 && remSec <= 3 && remSec !== iv.lastBeepSec) {
      iv.lastBeepSec = remSec;
      TOS.audio.beep(620, 90, 'sine', 0.14);
    }

    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function startIntervalTimer(steps, protocolLabel, ownerPhase, finishModalOpts) {
    stopIntervalTimer(true);
    resetStopArming();
    if (!steps || !steps.length) return;
    TOS.audio.unlock();
    iv.steps = steps;
    iv.stepIdx = 0;
    iv.ownerPhase = ownerPhase || '';
    iv.stepEndTime = Date.now() + (steps[0].sec || 1) * 1000;
    iv.pausedRemMs = 0;
    iv.startedAt = Date.now();
    iv.pausedAt = 0;
    iv.pausedTotalMs = 0;
    iv.lastBeepSec = -1;
    iv.running = true;
    iv.paused = false;
    iv.protocolLabel = protocolLabel;
    iv.finishModalOpts = finishModalOpts || null;

    TOS.wakeLock.acquire('intervalTimer');
    announceStep(steps[0]);
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();

    const box = document.getElementById('iv-timer-box');
    if (box && box.scrollIntoView) {
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    iv.timerId = setInterval(tickIntervalTimer, 250);
  }

  function announceStep(step) {
    if (!step) return;
    if (step.kind === 'work') {
      TOS.audio.beep(980, 220, 'triangle', 0.22);
      TOS.audio.speak('Jedeme! ' + (step.target || step.name));
    } else if (step.kind === 'rest' || step.kind === 'blockRest') {
      TOS.audio.beep(520, 200, 'sine', 0.18);
      TOS.audio.speak('Pauza.');
    } else if (step.kind === 'warmup' || step.kind === 'cooldown') {
      TOS.audio.beep(700, 160, 'sine', 0.16);
      TOS.audio.speak(step.name);
    } else if (step.kind === 'f7') {
      if (step.type === 'rest') {
        TOS.audio.beep(520, 160, 'sine', 0.16);
        TOS.audio.speak(step.name);
      } else if (step.type === 'prep') {
        TOS.audio.beep(660, 160, 'sine', 0.16);
        TOS.audio.speak(step.name);
      } else if (step.type === 'breath') {
        TOS.audio.beep(480, 220, 'sine', 0.16);
        TOS.audio.speak(step.name + '. Čtyři sekundy nádech nosem, sedm až osm sekund výdech.');
      } else {
        TOS.audio.beep(740, 180, 'sine', 0.18);
        TOS.audio.speak(step.name);
      }
    } else {
      TOS.audio.beep(700, 140, 'sine', 0.15);
    }
  }

  function updateIntervalTimerUI() {
    const box = document.getElementById('iv-timer-box');
    if (!box) return;
    const activePhaseCode = TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx);
    if (!iv.running || (iv.ownerPhase && iv.ownerPhase !== activePhaseCode)) {
      if (box.innerHTML) box.innerHTML = '';
      return;
    }
    const step = iv.steps[iv.stepIdx];
    const next = iv.steps[iv.stepIdx + 1];
    const remSec = Math.ceil(getIvRemainingMs() / 1000);
    const pct = step && step.sec ? Math.min(100, Math.max(0, Math.round(((step.sec - remSec) / step.sec) * 100))) : 0;
    const isF7 = !!(step && (step.kind === 'f7' || step.stepNum));
    let badgeCls = 'badge-blue';
    if (isF7) {
      badgeCls = step.type === 'rest'
        ? 'badge-green'
        : (step.type === 'prep' ? 'badge-gold' : (step.type === 'breath' ? 'badge-purple' : 'badge-blue'));
    } else {
      badgeCls = step.kind === 'work' ? 'badge-red' : (step.kind === 'rest' || step.kind === 'blockRest' ? 'badge-green' : 'badge-blue');
    }

    let totalRemSec = remSec;
    for (let i = iv.stepIdx + 1; i < iv.steps.length; i++) {
      totalRemSec += iv.steps[i].sec || 0;
    }

    // Mountovat kostru časovače jen jednou, aby 250ms tiky neztrácely dotykové události na tlačítkách
    if (!box.querySelector('#iv-card-root')) {
      box.innerHTML =
        '<div id="iv-card-root" class="card" style="border-color:var(--accent);background:var(--surface-2)">' +
          '<div class="row-between">' +
            '<span id="iv-step-badge" class="badge"></span>' +
            '<span id="iv-step-meta" class="small muted tabular"></span>' +
          '</div>' +
          '<div id="iv-proto-title" class="small muted" style="text-align:center;margin-top:4px;font-weight:600"></div>' +
          '<div id="iv-subphase-disp" class="iv-subphase" style="display:none"></div>' +
          '<div id="iv-time-disp" class="timer-display"></div>' +
          '<div id="iv-cue-disp" class="small" style="text-align:center;margin-bottom:10px;font-weight:600"></div>' +
          '<div class="progress-track" style="margin-bottom:10px"><div id="iv-prog-fill" class="progress-fill"></div></div>' +
          '<div id="iv-next-disp" class="small muted" style="text-align:center;margin-bottom:10px"></div>' +
          '<button type="button" class="btn btn-primary btn-block" id="iv-pause" style="margin-bottom:8px;min-height:46px;font-size:15px"></button>' +
          '<div class="grid-3">' +
            '<button type="button" class="btn btn-sm" id="iv-prev">← Zpět</button>' +
            '<button type="button" class="btn btn-sm" id="iv-skip">Další →</button>' +
            '<button type="button" class="btn btn-sm btn-danger" id="iv-stop">Zastavit</button>' +
          '</div>' +
        '</div>';
      const prevBtn = box.querySelector('#iv-prev');
      const pBtn = box.querySelector('#iv-pause');
      const sBtn = box.querySelector('#iv-skip');
      const stBtn = box.querySelector('#iv-stop');
      if (prevBtn) prevBtn.onclick = retreatIntervalStep;
      if (pBtn) pBtn.onclick = togglePauseIntervalTimer;
      if (sBtn) sBtn.onclick = advanceIntervalStep;
      if (stBtn) stBtn.onclick = function () {
        if (!ivStopArmed) {
          ivStopArmed = true;
          stBtn.textContent = 'Opravdu zastavit?';
          stBtn.classList.add('btn-danger');
          if (ivStopArmTimer) clearTimeout(ivStopArmTimer);
          ivStopArmTimer = setTimeout(resetStopArming, 3500);
          return;
        }
        stopIntervalTimer(false);
      };
    }

    const badgeEl = box.querySelector('#iv-step-badge');
    const metaEl = box.querySelector('#iv-step-meta');
    const protoTitleEl = box.querySelector('#iv-proto-title');
    const subphaseEl = box.querySelector('#iv-subphase-disp');
    const timeEl = box.querySelector('#iv-time-disp');
    const cueEl = box.querySelector('#iv-cue-disp');
    const fillEl = box.querySelector('#iv-prog-fill');
    const nextEl = box.querySelector('#iv-next-disp');
    const pauseEl = box.querySelector('#iv-pause');

    if (badgeEl) {
      badgeEl.className = 'badge ' + badgeCls;
      badgeEl.textContent = isF7 ? ('F7 • Krok ' + step.stepNum + '/8') : (step.name || '');
    }
    if (metaEl) {
      metaEl.textContent = (isF7 ? 'Fáze ' : 'Krok ') + (iv.stepIdx + 1) + '/' + iv.steps.length + ' • Zbývá ' + formatMMSS(totalRemSec);
    }
    if (protoTitleEl) {
      protoTitleEl.textContent = isF7
        ? ('Krok ' + step.stepNum + '/8 • ' + (step.stepTitle || ''))
        : (iv.protocolLabel || '');
      protoTitleEl.style.color = isF7 ? 'var(--text-muted)' : '';
    }
    if (subphaseEl) {
      if (isF7) {
        subphaseEl.style.display = '';
        subphaseEl.textContent = step.name || '';
      } else {
        subphaseEl.style.display = 'none';
        subphaseEl.textContent = '';
      }
    }
    if (timeEl) {
      timeEl.textContent = formatMMSS(remSec);
      if (isF7) {
        timeEl.style.color = step.type === 'rest'
          ? 'var(--green)'
          : (step.type === 'prep' ? 'var(--gold)' : (step.type === 'breath' ? 'var(--purple)' : 'var(--accent)'));
      } else {
        timeEl.style.color = step.kind === 'work'
          ? 'var(--red)'
          : ((step.kind === 'rest' || step.kind === 'blockRest') ? 'var(--green)' : 'var(--accent)');
      }
    }
    if (cueEl) {
      cueEl.textContent = step.target || step.cue || '';
      cueEl.className = (isF7 && step.type === 'breath') ? 'small iv-cue-breath' : 'small';
    }
    if (fillEl) fillEl.style.width = pct + '%';
    if (nextEl) {
      nextEl.textContent = next ? ('Následuje: ' + next.name + ' (' + formatMMSS(next.sec) + ')') : '';
      nextEl.style.display = next ? '' : 'none';
    }
    if (pauseEl) {
      pauseEl.textContent = iv.paused ? '▶ Pokračovat' : '⏸ Pauza';
      pauseEl.className = 'btn btn-block ' + (iv.paused ? 'btn-green' : 'btn-primary');
    }
  }

  // Registrace do plovoucí lišty (aby byl běžící F4/F7 časovač vidět při přepnutí fáze/záložky)
  TOS.restTimer.setExternalProvider({
    isActive: function () { return iv.running; },
    shouldShowFloating: function () {
      if (!iv.running) return false;
      const onOwnerScreen = TOS.state.ui.activeTab === 'workout' &&
        TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx) === iv.ownerPhase;
      return !onOwnerScreen;
    },
    getFloatingInfo: function () {
      const step = iv.steps[iv.stepIdx] || { name: '' };
      return {
        label: (iv.paused ? 'PAUZA • ' : '') + iv.ownerPhase + ' • ' + step.name,
        timeText: formatMMSS(Math.ceil(getIvRemainingMs() / 1000)),
        paused: !!iv.paused
      };
    },
    togglePause: function () {
      togglePauseIntervalTimer();
    },
    focusTimer: function () {
      if (iv.ownerPhase === 'F4') TOS.state.ui.currentPhaseIdx = 3;
      else if (iv.ownerPhase === 'F7') TOS.state.ui.currentPhaseIdx = 6;
      TOS.switchTab('workout');
    },
    stop: function () {
      if (!ftStopArmed) {
        ftStopArmed = true;
        const ftStopBtn = document.getElementById('ft-stop');
        if (ftStopBtn) {
          ftStopBtn.textContent = 'Opravdu zastavit?';
          ftStopBtn.classList.add('btn-danger');
        }
        if (ftStopArmTimer) clearTimeout(ftStopArmTimer);
        ftStopArmTimer = setTimeout(resetStopArming, 3500);
        return;
      }
      stopIntervalTimer(false);
    }
  });

  /* ==================== CHYTRÝ PAUZOVAČ PRO SUPERSÉRIE ==================== */

  function triggerRestOrSuperset(ex, slotId, phaseCode, splitKey, savedMsg, undoRec, shouldStartRest) {
    const startRestFlag = shouldStartRest !== false;
    const undoAction = (undoRec && undoRec.id) ? {
      label: 'Zpět',
      onClick: function () {
        TOS._workoutUI.nextUpSlotId = '';
        TOS.deleteSet(undoRec.id);
        TOS.restTimer.stop();
        TOS.toast('Zápis série zrušen');
      }
    } : null;

    // Kontrola, zda zapsaná série dosáhla nového chronologického PR
    let isNewPR = false;
    if (undoRec && undoRec.id) {
      const enr = TOS.getEnrichedLogs().find(function (l) { return l.id === undoRec.id; });
      if (enr && enr.isPR) {
        isNewPR = true;
        TOS.audio.prChime();
        if (navigator.vibrate) navigator.vibrate([120, 60, 120, 60, 220]);
      }
    }
    const finalMsg = isNewPR ? ('🏆 NOVÉ PR! ' + savedMsg) : savedMsg;

    if (slotId && TOS._workoutUI.nextUpSlotId === slotId) {
      TOS._workoutUI.nextUpSlotId = '';
    }

    if (slotId && phaseCode) {
      const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
      const ssMap = TOS.getSupersetMapForPhase(phaseCode, planSlots);
      const ss = ssMap[slotId];
      if (ss && ss.partnerSlotId) {
        const today = TOS.todayISO();
        const todayLogs = (TOS.state.data.strengthLogs || []).filter(function (l) {
          return l.date === today && (!splitKey || !l.split || l.split === splitKey);
        });
        const mySlot = planSlots.find(function (s) { return s.slotId === slotId; });
        const partnerSlot = planSlots.find(function (s) { return s.slotId === ss.partnerSlotId; });
        const myIds = new Set(mySlot ? TOS.getSlotVariants(mySlot).map(function (v) { return v.id; }) : []);
        if (ex && ex.id) myIds.add(ex.id);
        const partnerIds = new Set(partnerSlot ? TOS.getSlotVariants(partnerSlot).map(function (v) { return v.id; }) : []);
        const partnerActiveId = partnerSlot ? TOS.getActiveExerciseIdForSlot(partnerSlot) : '';
        if (partnerActiveId) partnerIds.add(partnerActiveId);

        const claimed = new Set();
        const mySets = todayLogs.filter(function (l) {
          const hit = l.slotId ? l.slotId === slotId : (l.exerciseId && myIds.has(l.exerciseId));
          if (hit) claimed.add(l.id);
          return hit;
        }).length;
        const partnerSets = todayLogs.filter(function (l) {
          if (claimed.has(l.id)) return false;
          return l.slotId ? l.slotId === ss.partnerSlotId : (l.exerciseId && partnerIds.has(l.exerciseId));
        }).length;

        const partnerEx = partnerSlot ? (TOS.getCatalogById(partnerActiveId) || null) : null;
        const partnerTargetSets = partnerSlot
          ? TOS.resolveEffectiveTargetSets(partnerSlot, partnerEx, TOS.state.ui.readiness)
          : 99;
        if (partnerTargetSets > 0 && partnerSets < mySets && partnerSets < partnerTargetSets) {
          const partnerInfo = ssMap[ss.partnerSlotId];
          const partnerLbl = partnerInfo
            ? String(partnerInfo.label || '').replace(/^SS\s*•\s*/i, '')
            : (ss.role === 'A1' ? 'A2' : 'A1');
          TOS._workoutUI.nextUpSlotId = ss.partnerSlotId;
          TOS.renderActiveTab();
          TOS.toast((isNewPR ? '🏆 PR! ' : '') + 'Zapsáno ' + ss.label + ' → na řadě ' + partnerLbl + ' (pauza až po ' + partnerLbl + ')', 4500, undoAction);
          return;
        }
      }
    }

    let restLabel = 'PAUZA • ' + ex.name;
    if (phaseCode && splitKey) {
      const today = TOS.todayISO();
      const todayLogs = (TOS.state.data.strengthLogs || []).filter(function (l) {
        return l.date === today && (!splitKey || !l.split || l.split === splitKey);
      });
      const activeGym = TOS.getActiveGym();
      const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
      const plannedItems = [];

      if (planSlots.length > 0) {
        const claimed = new Set();
        planSlots.forEach(function (slot) {
          const activeExId = TOS.getActiveExerciseIdForSlot(slot);
          const variants = TOS.getSlotVariants(slot);
          const slotEx = TOS.getCatalogById(activeExId) || variants[0] || {
            id: activeExId || slot.defaultExerciseId || slot.slotId,
            name: slot.slotName || slot.slotId,
            resistanceType: 'Stroj/Kladka'
          };
          const variantIds = new Set(variants.map(function (v) { return v.id; }));
          if (slotEx.id) variantIds.add(slotEx.id);

          const slotTodaySets = todayLogs.filter(function (l) {
            if (claimed.has(l.id)) return false;
            if (l.slotId) {
              if (l.slotId === slot.slotId) {
                claimed.add(l.id);
                return true;
              }
              return false;
            }
            if (l.exerciseId && variantIds.has(l.exerciseId)) {
              claimed.add(l.id);
              return true;
            }
            return false;
          });

          const gymName = slotEx.resistanceType === 'Volna_Vaha' ? '' : (slotEx.gymName || (activeGym ? activeGym.name : ''));
          const mKey = TOS.computeMachineKey(slotEx.resistanceType, gymName, slotEx.name);
          const cardKey = slot.slotId + '__' + (slotEx.id || mKey);
          const targetSets = TOS.resolveEffectiveTargetSets(slot, slotEx, TOS.state.ui.readiness);
          const doneSets = slotTodaySets.length;
          const isDone = targetSets === 0 || doneSets >= targetSets || (doneSets < targetSets && TOS.isCardCompletedEarly(cardKey));
          const isCurrent = slotId
            ? (slot.slotId === slotId)
            : !!(ex && (slotEx.id === ex.id || variantIds.has(ex.id)));
          plannedItems.push({
            exName: slotEx.name || slot.slotName || slot.slotId,
            isDone: isDone,
            isCurrent: isCurrent
          });
        });
      } else {
        const exercises = TOS.getExercisesForSplit(splitKey);
        const exGymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
        const exMKey = TOS.computeMachineKey(ex.resistanceType, exGymName, ex.name);
        exercises.forEach(function (itemEx) {
          const gymName = itemEx.resistanceType === 'Volna_Vaha' ? '' : (itemEx.gymName || (activeGym ? activeGym.name : ''));
          const mKey = TOS.computeMachineKey(itemEx.resistanceType, gymName, itemEx.name);
          const cardKey = itemEx.id || mKey;
          const exSets = todayLogs.filter(function (l) { return l.exerciseId === itemEx.id || l.machineKey === mKey; });
          const targetSets = TOS.resolveEffectiveTargetSets(null, itemEx, TOS.state.ui.readiness);
          const doneSets = exSets.length;
          const isDone = targetSets === 0 || doneSets >= targetSets || (doneSets < targetSets && TOS.isCardCompletedEarly(cardKey));
          const isCurrent = !!(ex && (itemEx.id === ex.id || mKey === exMKey));
          plannedItems.push({
            exName: itemEx.name,
            isDone: isDone,
            isCurrent: isCurrent
          });
        });
      }

      const currentIdx = plannedItems.findIndex(function (it) { return it.isCurrent; });
      const currentItem = currentIdx >= 0 ? plannedItems[currentIdx] : null;
      const currentFinished = !!(currentItem && currentItem.isDone);
      const remaining = plannedItems.filter(function (it) { return !it.isDone; });

      if (currentFinished && plannedItems.length > 0 && remaining.length === 0) {
        TOS.restTimer.stop();
        TOS.renderActiveTab();
        TOS.toast((isNewPR ? '🏆 NOVÉ PR! ' : '') + 'Poslední cvik hotový — ' + savedMsg, 6500, {
          label: 'Dokončit trénink',
          onClick: function () {
            if (typeof TOS.openFinishWorkoutModal === 'function') {
              TOS.openFinishWorkoutModal(phaseCode, splitKey, TOS.state.ui.currentPhaseIdx);
            }
          }
        });
        return;
      }
      if (currentFinished && remaining.length > 0) {
        let nextItem = null;
        if (currentIdx >= 0) {
          for (let k = currentIdx + 1; k < plannedItems.length; k++) {
            if (!plannedItems[k].isDone) {
              nextItem = plannedItems[k];
              break;
            }
          }
        }
        if (!nextItem) nextItem = remaining[0];
        if (nextItem && nextItem.exName) {
          restLabel = 'DALŠÍ: ' + nextItem.exName;
        }
      }
    }

    TOS.renderActiveTab();
    TOS.toast(finalMsg, undoAction ? 4500 : 2800, undoAction);
    if (startRestFlag) {
      TOS.restTimer.start(TOS.getRestForExercise(ex), restLabel);
    }
  }

  function getIntervalTimerState() {
    return {
      running: iv.running,
      paused: iv.paused,
      ownerPhase: iv.ownerPhase,
      stepIdx: iv.stepIdx,
      totalSteps: iv.steps.length,
      protocolLabel: iv.protocolLabel
    };
  }

  TOS.timers = {
    F7_PROTOCOLS: F7_PROTOCOLS,
    F7_PROTOCOL: F7_PROTOCOL,
    F7_STEPS_META: F7_STEPS_META,
    getF7Protocol: getF7Protocol,
    buildF4Protocols: buildF4Protocols,
    formatMMSS: formatMMSS,
    startIntervalTimer: startIntervalTimer,
    stopIntervalTimer: stopIntervalTimer,
    getIntervalTimerState: getIntervalTimerState,
    updateIntervalTimerUI: updateIntervalTimerUI,
    triggerRestOrSuperset: triggerRestOrSuperset
  };
})();