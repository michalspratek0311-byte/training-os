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
    lastBeepSec: -1,
    protocolLabel: '',
    finishModalOpts: null
  };
  const F7_PROTOCOL = [
    { name: 'Pasivní vis na hrazdě / dekomprese', sec: 120, cue: 'Uvolni ramena a pánev, dlouhý výdech. Krátké úseky po 30 sekundách.' },
    { name: 'Protažení kyčelních flexorů (Psoas) — Levá', sec: 90, cue: 'Podsazená pánev, aktivní hýždě, bez prohýbání v bedrech.' },
    { name: 'Protažení kyčelních flexorů (Psoas) — Pravá', sec: 90, cue: 'Podsazená pánev, aktivní hýždě, plynulý nosní dech.' },
    { name: '90/90 mobilita kyčlí (přetáčení)', sec: 180, cue: 'Pomalá kontrolovaná rotace kyčlí ze strany na stranu.' },
    { name: 'Hrudní rotace Open Book — Levá', sec: 90, cue: 'Kolena pevně u země, otevírej hrudník s výdechem.' },
    { name: 'Hrudní rotace Open Book — Pravá', sec: 90, cue: 'Sleduj rukou očima, dýchej do spodních žeber.' },
    { name: 'Uvolnění hamstringů a lýtek', sec: 120, cue: 'Jemné protažení bez bolesti po excentrickém RDL.' },
    { name: '90/90 brániční dýchání na zádech', sec: 120, cue: 'Nohy na židli/lavičce, nádech 4 sekundy nosem, výdech 6 až 8 sekund.' }
  ];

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
    iv.ownerPhase = '';
    TOS.wakeLock.release('intervalTimer');
    TOS.restTimer.syncExternalBar();
    if (!silent) updateIntervalTimerUI();
  }

  function finishIntervalTimer() {
    const label = iv.protocolLabel;
    const modalOpts = iv.finishModalOpts;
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
      iv.paused = false;
      iv.stepEndTime = Date.now() + Math.max(1000, iv.pausedRemMs);
      TOS.wakeLock.acquire('intervalTimer');
    } else {
      iv.pausedRemMs = Math.max(0, iv.stepEndTime - Date.now());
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
      TOS.audio.beep(740, 180, 'sine', 0.18);
      TOS.audio.speak(step.name);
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
    const badgeCls = step.kind === 'work' ? 'badge-red' : (step.kind === 'rest' || step.kind === 'blockRest' ? 'badge-green' : 'badge-blue');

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
    const timeEl = box.querySelector('#iv-time-disp');
    const cueEl = box.querySelector('#iv-cue-disp');
    const fillEl = box.querySelector('#iv-prog-fill');
    const nextEl = box.querySelector('#iv-next-disp');
    const pauseEl = box.querySelector('#iv-pause');

    if (badgeEl) { badgeEl.className = 'badge ' + badgeCls; badgeEl.textContent = step.name || ''; }
    if (metaEl) metaEl.textContent = 'Krok ' + (iv.stepIdx + 1) + '/' + iv.steps.length + ' • Zbývá ' + formatMMSS(totalRemSec);
    if (protoTitleEl) protoTitleEl.textContent = iv.protocolLabel || '';
    if (timeEl) {
      timeEl.textContent = formatMMSS(remSec);
      timeEl.style.color = step.kind === 'work'
        ? 'var(--red)'
        : ((step.kind === 'rest' || step.kind === 'blockRest') ? 'var(--green)' : 'var(--accent)');
    }
    if (cueEl) cueEl.textContent = step.target || step.cue || '';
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

        const partnerTargetSets = partnerSlot && TOS.toNum(partnerSlot.targetSets) > 0
          ? Math.max(1, Math.round(TOS.toNum(partnerSlot.targetSets)))
          : 99;
        if (partnerSets < mySets && partnerSets < partnerTargetSets) {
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
          const targetSets = TOS.toNum(slot.targetSets) > 0
            ? Math.max(1, Math.round(TOS.toNum(slot.targetSets)))
            : TOS.parseTargetSetsCount(slotEx.targetSetsReps);
          const doneSets = slotTodaySets.length;
          const isDone = doneSets >= targetSets || (doneSets < targetSets && TOS.isCardCompletedEarly(cardKey));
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
          const targetSets = TOS.parseTargetSetsCount(itemEx.targetSetsReps);
          const doneSets = exSets.length;
          const isDone = doneSets >= targetSets || (doneSets < targetSets && TOS.isCardCompletedEarly(cardKey));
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

  TOS.timers = {
    F7_PROTOCOL: F7_PROTOCOL,
    buildF4Protocols: buildF4Protocols,
    formatMMSS: formatMMSS,
    startIntervalTimer: startIntervalTimer,
    updateIntervalTimerUI: updateIntervalTimerUI,
    triggerRestOrSuperset: triggerRestOrSuperset
  };
})();