/**
 * Training OS v2.1 — Záložka Dnes (F1–F7, Multi-Gym síla, RAMP/PAPE zahřívání, inline logger, CNS)
 */
(function () {
  'use strict';

  const local = {
    f2Dur: 80,
    f5Dur: 50,
    f4Variant: '4A',
    f4Warmup: true,
    f4Cooldown: true,
    f4ReducedBlocks: false,
    phaseContextOpen: false
  };
  let resetScrollNextRender = false;
  let donePulseTimer = null;
  let f7ModeSwitchArmed = '';
  let f7ModeSwitchArmTimer = null;
  const RIR_CYCLE = { '1': '0', '0': '2', '2': '3', '3': '1' };

  function resetF7ModeArming() {
    if (f7ModeSwitchArmTimer) {
      clearTimeout(f7ModeSwitchArmTimer);
      f7ModeSwitchArmTimer = null;
    }
    f7ModeSwitchArmed = '';
    document.querySelectorAll('[data-f7-mode]').forEach(function (btn) {
      btn.classList.remove('active-gold');
      if (btn.dataset.f7Label) btn.textContent = btn.dataset.f7Label;
    });
  }

  function normalizeInlineRir(val) {
    const raw = val !== undefined && val !== null ? String(val).trim() : '';
    const clean = raw.replace(/\+$/, '');
    if (clean === '0' || clean === '1' || clean === '2' || clean === '3') return clean;
    return '1';
  }

  function setInlineRirBtn(btn, val) {
    if (!btn) return;
    const v = normalizeInlineRir(val);
    btn.dataset.rirVal = v;
    btn.textContent = 'RIR ' + v;
    btn.className = 'il-rir il-rir-' + v + ' tabular';
    btn.setAttribute('aria-label', 'RIR ' + v + ' (klepnutím přepneš)');
  }

  function getInlineRirVal(row) {
    if (!row) return '1';
    const btn = row.querySelector('.il-rir');
    if (!btn) return '1';
    return normalizeInlineRir(btn.dataset.rirVal !== undefined ? btn.dataset.rirVal : btn.value);
  }

  function saveInlineDraftFromRow(row) {
    if (!row) return;
    const ck = row.dataset.ilCard;
    if (!ck) return;
    const wEl = row.querySelector('.il-w');
    const rEl = row.querySelector('.il-r');
    TOS._workoutUI.drafts[ck] = {
      w: wEl ? wEl.value : '',
      r: rEl ? rEl.value : '',
      rir: getInlineRirVal(row),
      type: row.dataset.ilType || 'Top Set'
    };
  }
  /* ==================== RAMP + PAPE ZAHŘÍVÁNÍ (FÁZE A & FÁZE B) ==================== */

  function renderPhaseACardHtml(phaseCode) {
    if (!window.TOSWarmup) return '';
    const items = window.TOSWarmup.getPhaseAProtocol(phaseCode);
    if (!items.length) return '';
    const daily = window.TOSWarmup.loadDailyState();
    const isComplete = window.TOSWarmup.isPhaseAComplete(phaseCode, daily);
    const reqItems = items.filter(function (it) { return !it.optional; });
    const reqDone = reqItems.filter(function (it) { return !!daily.phaseA[it.id]; }).length;
    const isOpen = daily.phaseAOpen[phaseCode] === true;

    if (isComplete && !isOpen) {
      return '<div class="card phase-a-card complete" style="padding:8px 12px">' +
        '<button type="button" class="phase-a-toggle" data-phase-a-toggle="' + TOS.esc(phaseCode) + '">' +
          '<span class="small" style="font-weight:700;color:var(--green)">✓ Rozcvička hotova (Fáze A • ' + TOS.esc(phaseCode) + ')</span>' +
          '<span class="small muted">▾</span>' +
        '</button>' +
      '</div>';
    }

    let html = '<div class="card phase-a-card' + (isComplete ? ' complete' : '') + '" style="padding:8px 12px">' +
      '<button type="button" class="phase-a-toggle" data-phase-a-toggle="' + TOS.esc(phaseCode) + '">' +
        '<div class="row-wrap" style="gap:6px">' +
          '<strong style="font-size:13.5px">Rozcvička Fáze A</strong>' +
          '<span class="badge ' + (isComplete ? 'badge-green' : 'badge-blue') + '">' + reqDone + '/' + reqItems.length + (isComplete ? ' ✓' : '') + '</span>' +
        '</div>' +
        '<span class="small muted">' + (isOpen ? '▴' : '▾') + '</span>' +
      '</button>';

    if (isOpen) {
      html += '<div style="margin-top:8px">';
      items.forEach(function (it) {
        const chk = !!daily.phaseA[it.id];
        const tLbl = it.timerSec ? window.TOSWarmup.formatRestLabel(it.timerSec) : '';
        html += '<div class="phase-a-row-wrap">' +
          '<label class="phase-a-item' + (it.optional ? ' optional' : '') + (chk ? ' checked' : '') + '" style="flex:1">' +
            '<input type="checkbox" data-phase-a-item="' + TOS.esc(it.id) + '" data-phase-a-code="' + TOS.esc(phaseCode) + '" ' + (chk ? 'checked' : '') + ' style="width:18px;height:18px;margin-top:2px;flex:0 0 auto">' +
            '<div style="flex:1">' +
              '<span class="phase-a-text small" style="color:var(--text)">' + TOS.esc(it.text) + '</span>' +
              (it.optional ? ' <span class="badge" style="font-size:10px;padding:1px 6px">Volitelné</span>' : '') +
            '</div>' +
          '</label>' +
          (it.timerSec ? '<button type="button" class="wu-rest-btn phase-a-timer-btn tabular" data-phase-a-timer="' + it.timerSec + '" data-phase-a-label="' + TOS.esc(it.text) + '" title="Spustit odpočet">⏱ ' + tLbl + '</button>' : '') +
        '</div>';
      });
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderWarmupRowsHtml(cardKey, ex, category, targetWeight, isSys, daily) {
    const bw = TOS.getBodyWeightKg();
    const sets = window.TOSWarmup.generateWarmupSets({
      category: category,
      targetWeight: targetWeight,
      isSystemWeight: isSys,
      bodyWeightKg: bw,
      exerciseName: ex.name,
      step: 2.5,
      includePapeB: !!daily.papeBEnabled[cardKey],
      includeOptD: !!daily.optDEnabled[cardKey]
    });
    const checks = (daily.phaseBChecks && daily.phaseBChecks[cardKey]) || {};
    if (!sets.length) return '';

    return sets.map(function (st) {
      const isChk = !!checks[st.key];
      return '<div class="wu-row' + (st.isPape ? ' is-pape' : '') + (isChk ? ' checked' : '') + '">' +
        '<label class="row" style="flex:1;cursor:pointer;min-width:0">' +
          '<input type="checkbox" data-wu-chk="' + TOS.esc(st.key) + '" data-wu-card="' + TOS.esc(cardKey) + '" data-wu-total="' + sets.length + '" ' + (isChk ? 'checked' : '') + ' style="width:18px;height:18px;flex:0 0 auto">' +
          '<div class="wu-row-main" style="min-width:0">' +
            '<div class="row-wrap" style="gap:5px">' +
              '<strong class="tabular">' + TOS.esc(st.weightLabel) + '</strong>' +
              (st.pctLabel ? '<span class="small muted tabular">(' + TOS.esc(st.pctLabel) + ')</span>' : '') +
              '<span class="tabular">× ' + TOS.esc(st.reps) + '</span>' +
              (st.tag ? '<span class="badge ' + (st.isPape ? 'badge-gold' : '') + '" style="font-size:10.5px;padding:1px 6px">' + TOS.esc(st.tag) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</label>' +
        '<button type="button" class="wu-rest-btn tabular" data-wu-rest="' + st.restSec + '" data-wu-exname="' + TOS.esc(ex.name) + '" title="Spustit pauzu">⏱ ' + TOS.esc(st.restLabel) + '</button>' +
      '</div>';
    }).join('');
  }

  function renderWarmupPanelData(ex, slot, mKey, lastTop, exTodaySets, dpTarget) {
    if (!window.TOSWarmup) return null;
    const category = window.TOSWarmup.resolveWarmupCategory(slot, ex);
    const isSys = window.TOSWarmup.isSystemWeightExercise(ex);
    const daily = window.TOSWarmup.loadDailyState();
    const cardKey = (slot ? slot.slotId + '__' : '') + (ex.id || mKey);
    const bw = TOS.getBodyWeightKg();

    // Živá cílová váha: 1) lokální vstup dnešní pracovní váhy, 2) dnešní 1. série, 3) dnešní DP cíl, 4) poslední Top Set
    let targetW = 0;
    if (daily.targetWeights && daily.targetWeights[cardKey] !== undefined && daily.targetWeights[cardKey] !== '') {
      targetW = Math.max(0, TOS.toNum(daily.targetWeights[cardKey]));
    } else if (exTodaySets && exTodaySets.length > 0) {
      targetW = Math.max(0, TOS.toNum(exTodaySets[0].weight));
    } else if (dpTarget && TOS.toNum(dpTarget.weight) > 0) {
      targetW = Math.max(0, TOS.toNum(dpTarget.weight));
    } else if (lastTop) {
      targetW = Math.max(0, TOS.toNum(lastTop.weight));
    }

    // U izometrie s vlastní vahou (bez přidané zátěže) nedává procentuální váhové zahřívání smysl
    if (TOS.isTimeExercise(ex, slot) && targetW <= 0) return null;

    const optD = !!(daily.optDEnabled && daily.optDEnabled[cardKey]);
    if (category === 'D' && !optD) {
      return {
        toggleHtml: '<button type="button" class="card-footer-btn" data-wu-opt-d="' + TOS.esc(cardKey) + '">Zahřátí +</button>',
        bodyHtml: ''
      };
    }

    const sets = window.TOSWarmup.generateWarmupSets({
      category: category,
      targetWeight: targetW,
      isSystemWeight: isSys,
      bodyWeightKg: bw,
      exerciseName: ex.name,
      step: 2.5,
      includePapeB: !!(daily.papeBEnabled && daily.papeBEnabled[cardKey]),
      includeOptD: optD
    });

    const checks = (daily.phaseBChecks && daily.phaseBChecks[cardKey]) || {};
    const doneCnt = sets.filter(function (s) { return !!checks[s.key]; }).length;
    const allDone = sets.length > 0 && doneCnt === sets.length;
    const isOpen = !!(daily.phaseBOpen && daily.phaseBOpen[cardKey]);

    const toggleHtml =
      '<button type="button" class="card-footer-btn' + (isOpen ? ' active' : '') + (allDone ? ' is-done' : '') + '" data-wu-toggle="' + TOS.esc(cardKey) + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
        '<span>Zahřátí ' + (allDone ? '✓' : (doneCnt + '/' + sets.length)) + '</span>' +
        '<span class="card-footer-chev">' + (isOpen ? '▴' : '▾') + '</span>' +
      '</button>';

    const bodyHtml = isOpen
      ? ('<div class="wu-panel" data-wu-panel="' + TOS.esc(cardKey) + '" data-wu-cat="' + TOS.esc(category) + '" data-wu-sys="' + (isSys ? '1' : '0') + '" data-wu-exid="' + TOS.esc(ex.id) + '">' +
          '<div class="wu-body" style="border-top:none">' +
            '<div class="wu-controls">' +
              '<label class="row small muted" style="gap:6px">' +
                '<span>' + (isSys ? 'Přídavná váha (kg):' : 'Pracovní váha (kg):') + '</span>' +
                '<input type="number" step="2.5" min="0" class="wu-weight-input tabular" data-wu-weight="' + TOS.esc(cardKey) + '" value="' + (targetW > 0 ? targetW : '') + '" placeholder="%">' +
              '</label>' +
              '<div class="row" style="gap:5px;flex-wrap:wrap">' +
                '<span class="badge" style="font-size:10.5px;padding:1px 6px">Kat. ' + TOS.esc(category) + '</span>' +
                (isSys ? '<span class="badge badge-purple" data-wu-sw-badge="' + TOS.esc(cardKey) + '" style="font-size:10.5px;padding:1px 6px">SW ' + Math.round(bw + targetW) + '\u00A0kg</span>' : '') +
                (category === 'B'
                  ? '<button type="button" class="chip ' + (daily.papeBEnabled && daily.papeBEnabled[cardKey] ? 'active-gold' : '') + '" style="font-size:11.5px" data-wu-pape-b="' + TOS.esc(cardKey) + '">' + (daily.papeBEnabled && daily.papeBEnabled[cardKey] ? '✓ ' : '+ ') + 'PAPE 90%</button>'
                  : '') +
                (category === 'D'
                  ? '<button type="button" class="btn btn-sm btn-ghost" style="font-size:11px" data-wu-opt-d="' + TOS.esc(cardKey) + '">Skrýt</button>'
                  : '') +
              '</div>' +
            '</div>' +
            '<div data-wu-rows="' + TOS.esc(cardKey) + '">' +
              renderWarmupRowsHtml(cardKey, ex, category, targetW, isSys, daily) +
            '</div>' +
          '</div>' +
        '</div>')
      : '';

    return { toggleHtml: toggleHtml, bodyHtml: bodyHtml };
  }

  /* ==================== RENDER SILOVÝCH FÁZÍ (F1, F3, F6) ==================== */

  function renderExerciseCardHtml(ex, opts) {
    const o = opts || {};
    const slot = o.slot || null;
    const variantsCount = o.variantsCount || 0;
    const supersetInfo = o.supersetInfo || null;
    const phaseCode = o.phaseCode || '';
    const today = TOS.todayISO();
    const activeGym = TOS.getActiveGym();
    const gymNameById = {};
    (TOS.state.data.gyms || []).forEach(function (g) {
      if (g && g.id) gymNameById[g.id] = g.name || '';
    });
    const exOwnGymName = ex.gymName || (ex.gymId && gymNameById[ex.gymId]) || '';
    const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (exOwnGymName || (activeGym ? activeGym.name : ''));
    const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
    const exTodaySets = o.todaySets || [];
    // Série patřící výhradně aktuálně zvolené variantě cviku (ochrana proti kontaminaci při přepnutí varianty)
    const exSpecificTodaySets = exTodaySets.filter(function (l) {
      return !l.exerciseId || l.exerciseId === ex.id;
    });
    const lastTop = TOS.getLastSetForMachine(mKey, 'Top Set', today);
    const lastBack = TOS.getLastSetForMachine(mKey, 'Back-off Set', today);
    const bestPR = TOS.getBestPRForMachine(mKey);
    const isTime = TOS.isTimeExercise(ex, slot);
    const cardKey = (slot ? slot.slotId + '__' : '') + (ex.id || mKey);
    const plateau = TOS.detectExercisePlateau(mKey);

    const targetSets = TOS.resolveEffectiveTargetSets(slot, ex, TOS.state.ui.readiness);
    const doneSets = exTodaySets.length;
    const exDoneSets = exSpecificTodaySets.length;
    const isOptionalSkippedByFatigue = targetSets === 0 && doneSets === 0;
    const isEarlyDone = targetSets > 0 && doneSets < targetSets && TOS.isCardCompletedEarly(cardKey);
    const isDone = (targetSets === 0) || doneSets >= targetSets || isEarlyDone;
    const canFinishEarly = doneSets > 0 && targetSets > 0 && doneSets < targetSets && !isEarlyDone;
    const isExpandedInline = !!TOS._workoutUI.expandedInlineExIds[cardKey];
    const isDoneExpanded = isDone && (!!TOS._workoutUI.expandedDoneCards[cardKey] || isExpandedInline);
    const isCompactDone = isDone && !isDoneExpanded;
    const cardStateCls = isDone ? 'done' : (doneSets > 0 ? 'partial' : '');
    const ssCls = supersetInfo ? (supersetInfo.role === 'A1' ? ' superset-a1' : ' superset-a2') : '';
    const nextUpCls = (slot && TOS._workoutUI.nextUpSlotId === slot.slotId) ? ' superset-next' : '';
    const slotAttr = slot ? (' data-slot-id="' + TOS.esc(slot.slotId) + '"') : '';

    const dpTarget = exDoneSets === 0 ? TOS.computeDoubleProgressionTarget(slot, ex, lastTop, TOS.state.ui.readiness) : null;
    const hasTopToday = exSpecificTodaySets.some(function (x) { return x.setType === 'Top Set'; });
    const showInline = !isDone || isExpandedInline;

    // Odstranit redundantní štítek aktivního fitka (svítí v topbaru); zobrazit jen Volnou váhu nebo jiné fitko
    let gymBadgeHtml = '';
    if (ex.resistanceType === 'Volna_Vaha') {
      gymBadgeHtml = '<span class="badge badge-purple">Volná váha</span>';
    } else if (activeGym && ex.gymId && ex.gymId !== activeGym.id) {
      gymBadgeHtml = '<span class="badge badge-gold">⚠ ' + TOS.esc(exOwnGymName || 'Jiné fitko') + '</span>';
    } else if (!activeGym && exOwnGymName) {
      gymBadgeHtml = '<span class="badge badge-blue">' + TOS.esc(exOwnGymName) + '</span>';
    }

    const isPlateauOpen = !!(plateau && plateau.isPlateau && TOS._workoutUI && TOS._workoutUI.openPlateauCardKey === cardKey);
    const plateauBadgeHtml = (plateau && plateau.isPlateau)
      ? '<button type="button" class="badge badge-plateau badge-plateau-btn" data-plateau-tip="' + TOS.esc(cardKey) + '" aria-expanded="' + (isPlateauOpen ? 'true' : 'false') + '" title="Klepni pro praktický tip">Plateau 3×</button>'
      : '';
    const plateauTipHtml = isPlateauOpen
      ? ('<div class="plateau-tip-box">' +
          '<span class="small">3× bez posunu — zkus jinou variantu přes ⇄, deload −10\u00A0%, nebo úpravu rozsahu opakování.</span>' +
          (slot ? '<button type="button" class="btn btn-sm btn-gold" data-swap-slot="' + TOS.esc(slot.slotId) + '">⇄ Varianta</button>' : '') +
        '</div>')
      : '';
    let ssBtnHtml = '';
    if (slot && phaseCode && supersetInfo && supersetInfo.role === 'A1') {
      ssBtnHtml = '<button type="button" class="ss-link-btn active" data-ss-toggle="1" data-ss-phase="' + TOS.esc(phaseCode) + '" data-ss-a="' + TOS.esc(slot.slotId) + '" data-ss-b="' + TOS.esc(supersetInfo.partnerSlotId) + '" data-ss-paired="1" title="Zrušit supersérii" aria-label="Zrušit supersérii">⛓</button>';
    }

    let html = '<div class="ex-card ' + cardStateCls + (isCompactDone ? ' done-compact' : '') + ssCls + nextUpCls + '">';
    const doneHeadAttr = isDone ? (' data-done-header-toggle="' + TOS.esc(cardKey) + '"') : '';
    const doneHeadCls = isDone ? ' done-toggle-head' : '';

    if (slot) {
      const presc = (slot.targetSets ? (slot.targetSets + ' × ') : '') + (slot.targetReps || '');
      let dispSlotTitle = String(slot.slotName || slot.slotId || '');
      if (supersetInfo) {
        dispSlotTitle = dispSlotTitle.replace(/\s*\(\s*SS\s*\)/gi, '').replace(/\s+SS\b/gi, '').trim();
      }
      html +=
        '<div class="slot-head' + doneHeadCls + '"' + doneHeadAttr + '>' +
          '<div class="row-wrap" style="flex:1">' +
            (supersetInfo ? '<span class="badge badge-ss">' + TOS.esc(supersetInfo.label) + '</span>' : '') +
            (nextUpCls ? '<span class="badge badge-gold">Na řadě →</span>' : '') +
            '<span class="slot-title">' + TOS.esc(dispSlotTitle) + '</span>' +
            (presc.trim() ? '<span class="badge">' + TOS.esc(presc.trim()) + '</span>' : '') +
            (slot.targetRir ? '<span class="badge">' + TOS.esc(slot.targetRir) + '</span>' : '') +
            gymBadgeHtml +
            ((doneSets > 0 || isEarlyDone)
              ? '<span class="badge ' + (isDone ? 'badge-green' : 'badge-blue') + '">' + doneSets + '/' + Math.max(doneSets, targetSets) + (isDone ? ' ✓' : '') + '</span>'
              : (isOptionalSkippedByFatigue ? '<span class="badge badge-gold">Volitelné</span>' : '')) +
          '</div>' +
          ssBtnHtml +
        '</div>';
    }

    html +=
      '<div class="row-between' + doneHeadCls + '"' + doneHeadAttr + ' style="align-items:center;gap:8px">' +
        '<div style="flex:1;min-width:0">' +
          (!slot ? (
            '<div class="row-wrap" style="margin-bottom:4px">' +
              (ex.pattern ? '<span class="badge">' + TOS.esc(ex.pattern) + '</span>' : '') +
              gymBadgeHtml +
              (ex.targetSetsReps ? '<span class="badge">' + TOS.esc(ex.targetSetsReps) + '</span>' : '') +
              (ex.targetRir ? '<span class="badge">' + TOS.esc(ex.targetRir) + '</span>' : '') +
              ((doneSets > 0 || isEarlyDone)
                ? '<span class="badge ' + (isDone ? 'badge-green' : 'badge-blue') + '">' + doneSets + '/' + Math.max(doneSets, targetSets) + (isDone ? ' ✓' : '') + '</span>'
                : (isOptionalSkippedByFatigue ? '<span class="badge badge-gold">Volitelné</span>' : '')) +
            '</div>'
          ) : '') +
          '<div class="row-wrap" style="gap:6px">' +
            '<span style="font-weight:700;font-size:15.5px">' + TOS.esc(ex.name) + '</span>' +
            plateauBadgeHtml +
            (slot && !isCompactDone
              ? '<button type="button" class="btn-swap-variant" data-swap-slot="' + TOS.esc(slot.slotId) + '" aria-label="Přepnout variantu cviku" title="Přepnout variantu cviku">' + (variantsCount > 1 ? ('⇄ ' + variantsCount) : '⇄') + '</button>'
              : '') +
            (!isCompactDone
              ? '<button type="button" class="btn-swap-variant" data-card-more="' + TOS.esc(ex.id) + '" data-il-card="' + TOS.esc(cardKey) + '"' + slotAttr + ' aria-label="Plný modál (poznámka, kotouče)" title="Plný modál (poznámka, kotouče)">⋯</button>'
              : '') +
            (o.isExtra && doneSets === 0
              ? '<button type="button" class="btn-swap-variant" data-remove-extra="' + TOS.esc(ex.id) + '" aria-label="Odebrat přidaný cvik" title="Odebrat přidaný cvik">✕</button>'
              : '') +
          '</div>' +
        '</div>' +
        (!showInline ? (
          '<div class="row" style="flex:0 0 auto;gap:4px">' +
            (canFinishEarly
              ? '<button type="button" class="btn btn-sm btn-ghost btn-finish-early" data-finish-early="' + TOS.esc(cardKey) + '"' + slotAttr + ' title="Ukončit cvik s dosavadními sériemi">✓ Hotovo</button>'
              : '') +
            (isDone
              ? '<button type="button" class="btn btn-sm btn-ghost" data-toggle-done-card="' + TOS.esc(cardKey) + '" aria-label="' + (isCompactDone ? 'Rozbalit hotový cvik' : 'Sbalit hotový cvik') + '" title="' + (isCompactDone ? 'Rozbalit detaily' : 'Sbalit kartu') + '" style="padding:4px 8px">' + (isCompactDone ? '▾' : '▴') + '</button>'
              : '') +
            (isDone
              ? '<button type="button" class="btn btn-sm btn-ghost" data-expand-inline="' + TOS.esc(cardKey) + '">+ Série</button>'
              : (dpTarget && !isDone
                ? '<button type="button" class="btn btn-sm btn-ghost" data-log-ex="' + TOS.esc(ex.id) + '"' + slotAttr + ' aria-label="Zapsat vlastní sérii" title="Zapsat vlastní sérii" style="min-width:38px;padding:4px 10px;font-size:16px;font-weight:800">+</button>'
                : '<button type="button" class="btn btn-sm ' + (isDone ? 'btn-ghost' : 'btn-primary') + '" data-log-ex="' + TOS.esc(ex.id) + '"' + slotAttr + '>+ Série</button>')) +
          '</div>'
        ) : (isDone ? (
          '<div class="row" style="flex:0 0 auto">' +
            '<button type="button" class="btn btn-sm btn-ghost" data-toggle-done-card="' + TOS.esc(cardKey) + '" title="Sbalit hotový cvik" style="padding:4px 8px">▴</button>' +
          '</div>'
        ) : (canFinishEarly ? (
          '<div class="row" style="flex:0 0 auto">' +
            '<button type="button" class="btn btn-sm btn-ghost btn-finish-early" data-finish-early="' + TOS.esc(cardKey) + '"' + slotAttr + ' title="Ukončit cvik s dosavadními sériemi">✓ Hotovo</button>' +
          '</div>'
        ) : ''))) +
      '</div>' + plateauTipHtml;

    if (isCompactDone) {
      if (exTodaySets.length > 0) {
        const sumParts = exTodaySets.map(function (s) {
          const tag = s.setType === 'Top Set' ? 'Top' : 'BO';
          const wFmt = TOS.fmtCZ(s.weight, 2);
          const kgTxt = s.weight <= 0 ? 'BW' : ((s.usesBW || s.isTime) ? ('+' + wFmt) : wFmt);
          return tag + ' ' + kgTxt + (s.weight > 0 ? '\u00A0kg' : '') + ' × ' + s.reps + (s.isTime ? '\u00A0s' : '');
        });
        html += '<div class="ex-done-summary small muted tabular" data-toggle-done-card="' + TOS.esc(cardKey) + '">✓ ' + TOS.esc(sumParts.join('  •  ')) + (isEarlyDone ? ' <span class="muted" style="font-weight:500">• ukončeno</span>' : '') + '</div>';
      } else if (isOptionalSkippedByFatigue) {
        html += '<div class="ex-done-summary small muted tabular" data-toggle-done-card="' + TOS.esc(cardKey) + '">✓ Volitelné (únava — lze přeskočit)</div>';
      } else if (isEarlyDone) {
        html += '<div class="ex-done-summary small muted tabular" data-toggle-done-card="' + TOS.esc(cardKey) + '">✓ Přeskočeno dnes</div>';
      }
      return html + '</div>';
    }

    // Rychlá historie „Poslední 3×“ přímo na aktivní kartě cviku (čistě paměťový stav)
    const recentSessions = TOS.getRecentSessionsForMachine ? TOS.getRecentSessionsForMachine(mKey, 3, today) : [];
    const hasRecentHist = recentSessions.length > 0;
    const isHistOpen = !!(hasRecentHist && TOS._workoutUI && TOS._workoutUI.expandedHistCards && TOS._workoutUI.expandedHistCards[cardKey]);
    const histChipHtml = hasRecentHist
      ? '<button type="button" class="il-sub-chip il-sub-chip-hist' + (isHistOpen ? ' active' : '') + '" data-toggle-hist="' + TOS.esc(cardKey) + '" aria-expanded="' + (isHistOpen ? 'true' : 'false') + '" title="Poslední 3 tréninky">⏱\u00A03×</button>'
      : '';
    let recentHistPanelHtml = '';
    if (isHistOpen) {
      recentHistPanelHtml = '<div class="ex-recent-hist">' +
        recentSessions.map(function (s) {
          const setsTxt = s.sets.map(function (st) {
            if (st.isTime) {
              return (st.weight > 0 ? ('+' + TOS.fmtCZ(st.weight, 2) + '\u00A0kg\u00A0×\u00A0') : '') + st.reps + '\u00A0s';
            }
            if (st.isBW) return st.reps + '\u00A0op.';
            const wStr = (st.usesBW && st.weight > 0 ? '+' : '') + TOS.fmtCZ(st.weight, 2);
            return wStr + '×' + st.reps;
          }).join(' • ');
          const bs = s.bestSet;
          const rirHtml = (bs && bs.rir !== '' && bs.rir !== null && bs.rir !== undefined)
            ? '<span class="ex-hist-rir tabular">RIR\u00A0' + TOS.esc(String(bs.rir)) + '</span>'
            : '';
          const e1rmHtml = (bs && !bs.isTime && !bs.isBW && bs.e1rm > 0)
            ? '<span class="ex-hist-e1rm tabular">1RM\u00A0' + TOS.esc(TOS.fmtCZ(bs.e1rm, 1)) + '</span>'
            : '';
          const upHtml = (bs && bs.isProgress) ? '<span class="ex-hist-up" title="Progres">↑</span>' : '';
          const noteHtml = s.note ? '<div class="ex-hist-note">📝 ' + TOS.esc(s.note) + '</div>' : '';
          return '<div class="ex-hist-row">' +
            '<div class="ex-hist-main">' +
              '<span class="ex-hist-date tabular">' + TOS.esc(TOS.formatDateShortCZ(s.date)) + '</span>' +
              '<span class="ex-hist-sets tabular">' + TOS.esc(setsTxt) + '</span>' +
              '<span class="ex-hist-meta">' + rirHtml + e1rmHtml + upHtml + '</span>' +
            '</div>' +
            noteHtml +
          '</div>';
        }).join('') +
      '</div>';
    }

    // Inline 1řádkový rychlý zápis (pro neizometrické cviky) nebo klasický Double Progression banner (pro izometrii)
    if (showInline) {
      const lastTopToday = exSpecificTodaySets.filter(function (x) { return x.setType === 'Top Set'; }).slice(-1)[0] || null;
      const lastBoToday = exSpecificTodaySets.filter(function (x) { return x.setType === 'Back-off Set'; }).slice(-1)[0] || null;
      let liveRampWeight = null;
      if (window.TOSWarmup) {
        const dailyWu = window.TOSWarmup.loadDailyState();
        if (dailyWu.targetWeights && dailyWu.targetWeights[cardKey] !== undefined && dailyWu.targetWeights[cardKey] !== '') {
          liveRampWeight = Math.max(0, TOS.toNum(dailyWu.targetWeights[cardKey]));
        }
      }
      const bw = TOS.getBodyWeightKg();
      const isBwNamed = TOS.isWeightedBodyweightName(ex.name, ex.resistanceType);
      const isDumbbellOrKb = TOS.isDumbbellOrKbName(ex.name);
      const showInlinePlates = !isBwNamed && !isDumbbellOrKb && ex.resistanceType === 'Volna_Vaha';

      const defaultSlotRir = TOS.resolveDefaultTargetRir ? TOS.resolveDefaultTargetRir((slot && slot.targetRir) || ex.targetRir || '') : '1';
      const baseTopW = lastTopToday
        ? lastTopToday.weight
        : ((liveRampWeight !== null)
          ? liveRampWeight
          : (dpTarget ? dpTarget.weight : (lastTop ? lastTop.weight : 0)));
      const baseTopR = lastTopToday ? lastTopToday.reps : (dpTarget ? dpTarget.reps : (lastTop ? lastTop.reps : (isTime ? 45 : 8)));
      const baseTopRir = lastTopToday && lastTopToday.rir !== ''
        ? normalizeInlineRir(lastTopToday.rir)
        : (dpTarget ? normalizeInlineRir(dpTarget.rir) : (lastTop && lastTop.rir !== '' ? normalizeInlineRir(lastTop.rir) : defaultSlotRir));
      const baseBoW = lastBoToday
        ? lastBoToday.weight
        : (isTime
          ? (lastTopToday ? lastTopToday.weight : (lastBack ? lastBack.weight : 0))
          : ((lastTopToday && lastTopToday.weight > 0)
            ? TOS.computeBackoffWeight(lastTopToday.weight, isBwNamed, bw)
            : (lastTopToday && lastTopToday.weight === 0 ? 0 : (lastBack ? lastBack.weight : 0))));
      const baseBoR = lastBoToday
        ? lastBoToday.reps
        : (isTime
          ? (lastTopToday ? Math.max(1, Math.round(TOS.toNum(lastTopToday.reps) || 45)) : (lastBack ? lastBack.reps : 45))
          : (lastTopToday
            ? (lastTopToday.weight > 0 ? Math.max(1, Math.round(TOS.toNum(lastTopToday.reps) || 8) + 2) : Math.max(1, Math.round(TOS.toNum(lastTopToday.reps) || 8)))
            : (lastBack ? lastBack.reps : 10)));
      const baseBoRir = lastBoToday && lastBoToday.rir !== '' ? normalizeInlineRir(lastBoToday.rir) : defaultSlotRir;

      let ilType = 'Top Set';
      let ilBadgeLbl = 'Top';
      let ilBadgeCls = 'badge-gold';
      let ilW = baseTopW;
      let ilR = baseTopR;
      let ilRir = baseTopRir;

      if (hasTopToday) {
        ilType = 'Back-off Set';
        ilBadgeLbl = 'BO';
        ilBadgeCls = 'badge-blue';
        ilW = baseBoW;
        ilR = baseBoR;
        ilRir = baseBoRir;
      }

      const ilRirNorm = normalizeInlineRir(ilRir);
      const wValAttr = ilW > 0 ? String(ilW) : '';
      const useBwPh = TOS.isBodyweightPlaceholderExercise ? TOS.isBodyweightPlaceholderExercise(ex) : false;
      const wPlaceholder = useBwPh ? 'BW' : 'kg';
      const rPlaceholder = isTime ? 's' : 'op.';
      const rAria = isTime ? 'Čas (s)' : 'Opakování';
      html +=
        '<div class="inline-logger" data-il-card="' + TOS.esc(cardKey) + '" data-il-ex="' + TOS.esc(ex.id) + '" data-il-slot="' + TOS.esc(slot ? slot.slotId : '') + '" data-il-is-time="' + (isTime ? '1' : '0') + '" data-il-type="' + TOS.esc(ilType) + '" data-top-w="' + baseTopW + '" data-top-r="' + baseTopR + '" data-top-rir="' + TOS.esc(baseTopRir) + '" data-bo-w="' + baseBoW + '" data-bo-r="' + baseBoR + '" data-bo-rir="' + TOS.esc(baseBoRir) + '" data-bo-edited="' + (lastBoToday ? '1' : '0') + '" data-show-plates="' + (showInlinePlates ? '1' : '0') + '">' +
          '<button type="button" class="badge ' + ilBadgeCls + ' il-type-badge" data-il-toggle-type="1" title="Přepnout Top / Back-off">' + ilBadgeLbl + '</button>' +
          '<input type="number" inputmode="decimal" enterkeyhint="next" step="0.5" min="0" class="il-input il-w tabular" value="' + wValAttr + '" aria-label="Váha (kg)" placeholder="' + wPlaceholder + '">' +
          '<span class="il-x">×</span>' +
          '<input type="number" inputmode="numeric" enterkeyhint="done" step="1" min="1" class="il-input il-r tabular" value="' + ilR + '" aria-label="' + rAria + '" placeholder="' + rPlaceholder + '">' +
          '<button type="button" class="il-rir il-rir-' + ilRirNorm + ' tabular" data-rir-val="' + ilRirNorm + '" aria-label="RIR ' + ilRirNorm + ' (klepnutím přepneš)" title="Klepnutím přepneš RIR">RIR ' + ilRirNorm + '</button>' +
          '<button type="button" class="btn btn-sm btn-green il-ok" data-il-save="1" title="Zapsat sérii" aria-label="Zapsat sérii">✓</button>' +
        '</div>';

      const prevRef = ilType === 'Back-off Set' ? lastBack : lastTop;
      const prevChipRir = prevRef && prevRef.rir !== '' && prevRef.rir !== undefined && prevRef.rir !== null
        ? normalizeInlineRir(prevRef.rir)
        : ilRirNorm;
      const matchesDpTarget = !!(dpTarget && ilType === 'Top Set' && TOS.toNum(ilW) === TOS.toNum(dpTarget.weight) && Math.round(TOS.toNum(ilR)) === Math.round(TOS.toNum(dpTarget.reps)));
      const dpChipText = dpTarget ? (matchesDpTarget ? (dpTarget.shortLabel || dpTarget.label) : dpTarget.label) : '';
      const stepDelta = isTime ? 5 : 1;
      const stepUnitLbl = isTime ? 's' : 'op.';

      html +=
        '<div class="il-subbar">' +
          '<div class="il-subbar-left">' +
            (dpTarget
              ? '<button type="button" class="il-sub-chip il-sub-chip-dp tabular" data-il-dp="1" data-il-card="' + TOS.esc(cardKey) + '" data-dp-w="' + dpTarget.weight + '" data-dp-r="' + dpTarget.reps + '" data-dp-rir="' + TOS.esc(dpTarget.rir) + '" data-dp-short="' + TOS.esc(dpTarget.shortLabel || dpTarget.label) + '" data-dp-full="' + TOS.esc(dpTarget.label) + '" title="Klepnutím vyplníš doporučený cíl">🎯 <strong>' + TOS.esc(dpChipText) + '</strong></button>'
              : '') +
            histChipHtml +
          '</div>' +
          '<div class="il-subbar-right">' +
            '<div class="il-rep-group" aria-label="Úprava ' + (isTime ? 'času' : 'opakování') + '">' +
              '<span class="il-rep-lbl">' + stepUnitLbl + '</span>' +
              '<button type="button" class="il-rep-btn tabular" data-il-rep-delta="-' + stepDelta + '" data-il-card="' + TOS.esc(cardKey) + '" aria-label="Ubrat ' + stepDelta + ' ' + stepUnitLbl + '" title="Ubrat ' + stepDelta + ' ' + stepUnitLbl + '">−' + stepDelta + '</button>' +
              '<button type="button" class="il-rep-btn tabular" data-il-rep-delta="' + stepDelta + '" data-il-card="' + TOS.esc(cardKey) + '" aria-label="Přidat ' + stepDelta + ' ' + stepUnitLbl + '" title="Přidat ' + stepDelta + ' ' + stepUnitLbl + '">+' + stepDelta + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        recentHistPanelHtml;

      if (showInlinePlates) {
        let platesTxt = '';
        if (ilW > 20) {
          const pl = TOS.calcBarbellPlates(ilW, 20);
          platesTxt = '🏋️ Na stranu (20\u00A0kg osa): ' + (pl.plates.map(function (it) { return it.count + '×' + TOS.fmtCZ(it.weight, 2); }).join(' + ') || '—') +
            (pl.remainder > 0 ? (' (+' + TOS.fmtCZ(pl.remainder, 2) + '\u00A0kg)') : '');
        }
        html += '<div class="il-plates-hint tabular" data-il-plates="' + TOS.esc(cardKey) + '"' + (platesTxt ? '' : ' style="display:none"') + '>' + TOS.esc(platesTxt) + '</div>';
      }
      o._prevRef = prevRef;
      o._prevChipRir = prevChipRir;
      o._prevType = ilType;
    } else {
      if (dpTarget) {
        html +=
          '<div class="row" style="gap:6px;margin-top:8px">' +
            '<button type="button" class="dp-target-btn tabular" style="flex:1;margin-top:0" data-dp-ex="' + TOS.esc(ex.id) + '"' + slotAttr +
              ' data-dp-w="' + dpTarget.weight + '" data-dp-r="' + dpTarget.reps + '" data-dp-rir="' + TOS.esc(dpTarget.rir) + '">' +
              '<span>🎯 Cíl: <strong>' + TOS.esc(dpTarget.label) + '</strong></span>' +
            '</button>' +
            '<button type="button" class="btn btn-sm btn-green" style="flex:0 0 auto;min-width:38px;padding:6px 12px" data-dp-quick="' + TOS.esc(ex.id) + '"' + slotAttr +
              ' data-dp-w="' + dpTarget.weight + '" data-dp-r="' + dpTarget.reps + '" data-dp-rir="' + TOS.esc(dpTarget.rir) + '" title="1-tap zapsat cílový Top Set" aria-label="1-tap zapsat cílový Top Set">✓</button>' +
          '</div>';
      }
      if (hasRecentHist) {
        html += '<div class="il-subbar"><div class="il-subbar-left">' + histChipHtml + '</div></div>' + recentHistPanelHtml;
      }
    }

    if (ex.machineSetup) {
      html += '<div class="setup-box"><strong>Nastavení:</strong> ' + TOS.esc(ex.machineSetup) + '</div>';
    }

    const hasAnyPrev = !!(lastTop || lastBack);
    html += '<div class="ghost-line">';
    const makePrevBtn = function (ref, typeName, labelHtml) {
      if (!showInline || !ref) return labelHtml;
      const rirForBtn = ref.rir !== '' && ref.rir !== undefined && ref.rir !== null
        ? normalizeInlineRir(ref.rir)
        : (o._prevChipRir || '1');
      return '<button type="button" class="ghost-prev-btn tabular" data-il-prev="1" data-il-card="' + TOS.esc(cardKey) + '" data-prev-type="' + TOS.esc(typeName) + '" data-prev-w="' + TOS.toNum(ref.weight) + '" data-prev-r="' + Math.max(1, Math.round(TOS.toNum(ref.reps) || 1)) + '" data-prev-rir="' + TOS.esc(rirForBtn) + '" title="Klepnutím vyplníš minulé hodnoty">↺ ' + labelHtml + '</button>';
    };
    if (hasTopToday && lastBack) {
      const boRirStr = (lastBack.rir !== undefined && lastBack.rir !== '' && lastBack.rir !== null) ? (' • RIR\u00A0' + TOS.esc(String(lastBack.rir))) : '';
      html += makePrevBtn(lastBack, 'Back-off Set', '<span class="ghost-bo">Minule BO: <strong>' + TOS.esc(lastBack.perfText) + '</strong>' + boRirStr + ' (' + TOS.formatDateShortCZ(lastBack.date) + ')</span>');
      if (lastTop) {
        html += '<span>Top: <strong class="tabular">' + TOS.esc(lastTop.perfText) + '</strong></span>';
      }
    } else if (lastTop) {
      html += makePrevBtn(lastTop, 'Top Set', '<span>Minule Top: <strong>' + TOS.esc(lastTop.perfText) + '</strong> (' + TOS.formatDateShortCZ(lastTop.date) + ')</span>');
    } else if (lastBack) {
      html += makePrevBtn(lastBack, 'Back-off Set', '<span class="ghost-bo">Minule BO: <strong>' + TOS.esc(lastBack.perfText) + '</strong> (' + TOS.formatDateShortCZ(lastBack.date) + ')</span>');
    } else {
      html += '<span>Zatím bez záznamu z minulých dnů</span>';
    }
    if (bestPR && bestPR.machineKey === mKey && hasAnyPrev) {
      const prTxt = bestPR.isTime
        ? ((bestPR.weight > 0 ? ('+' + TOS.fmtCZ(bestPR.weight, 2) + '\u00A0kg × ') : '') + bestPR.reps + '\u00A0s')
        : (bestPR.isBW ? (bestPR.reps + '\u00A0op.') : (TOS.fmtCZ(bestPR.e1rm, 1) + '\u00A0kg 1RM'));
      html += '<span style="color:var(--gold)">PR: ' + prTxt + '</span>';
    }
    html += '</div>';

    const noteRef = (hasTopToday && lastBack && lastBack.setupNote) ? lastBack : lastTop;
    const prevNote = noteRef && noteRef.setupNote ? String(noteRef.setupNote).trim() : '';
    const catSetup = ex.machineSetup ? String(ex.machineSetup).trim() : '';
    if (prevNote && prevNote.toLowerCase() !== catSetup.toLowerCase()) {
      html += '<div class="ex-last-note">📝 Minule: ' + TOS.esc(prevNote) + '</div>';
    }

    // Sloučená spodní lišta: Zahřátí X/Y ▾ | Technika ▾ (1 kompaktní řádek)
    const hasTech = !!((slot && slot.note) || ex.biomechanics || ex.safetyProtocol);
    const isTechOpen = !!(hasTech && TOS._workoutUI && TOS._workoutUI.expandedTechCards && TOS._workoutUI.expandedTechCards[cardKey]);
    const wuData = renderWarmupPanelData(ex, slot, mKey, lastTop, exSpecificTodaySets, dpTarget);
    if (wuData || hasTech) {
      html += '<div class="card-footer-bar">' +
        (wuData ? wuData.toggleHtml : '') +
        (hasTech
          ? '<button type="button" class="card-footer-btn' + (isTechOpen ? ' active' : '') + '" data-toggle-tech="' + TOS.esc(cardKey) + '" aria-expanded="' + (isTechOpen ? 'true' : 'false') + '"><span>Technika</span><span class="card-footer-chev">' + (isTechOpen ? '▴' : '▾') + '</span></button>'
          : '') +
      '</div>';
      if (wuData && wuData.bodyHtml) html += wuData.bodyHtml;
      if (isTechOpen) {
        html += '<div class="tech-panel-body small muted">' +
          (slot && slot.note ? '<div style="margin-bottom:4px;color:var(--text)"><strong>Poznámka slotu:</strong> ' + TOS.esc(slot.note) + '</div>' : '') +
          (ex.biomechanics ? '<div>' + TOS.esc(ex.biomechanics) + '</div>' : '') +
          (ex.safetyProtocol ? '<div style="margin-top:4px;color:var(--gold)">Bezpečnost: ' + TOS.esc(ex.safetyProtocol) + '</div>' : '') +
        '</div>';
      }
    }

    // PAPE diagnostika: pokud u Kat. A/B byla 2. pracovní série silnější než 1. při stejné/vyšší váze
    if (window.TOSWarmup) {
      const wuCat = window.TOSWarmup.resolveWarmupCategory(slot, ex);
      if (window.TOSWarmup.shouldShowPapeDiagnostic(wuCat, exSpecificTodaySets)) {
        html += '<div class="pape-diag-box">⚡ 2. série byla silnější než 1. — příště zvaž těžší PAPE jedničku nebo delší pauzu (2–3 min) před Top Setem.</div>';
      }
    }

    if (exTodaySets.length > 0) {
      const cardIsTime = TOS.isTimeExercise(ex, slot) || exTodaySets.some(function (x) { return x.isTime; });
      html +=
        '<div class="sets-table">' +
          '<div class="sets-head">' +
            '<span>Typ</span><span>Kg</span><span>' + (cardIsTime ? 'Čas' : 'Opak.') + '</span><span style="text-align:right">RIR</span>' +
          '</div>';
      exTodaySets.forEach(function (s) {
        const isTop = s.setType === 'Top Set';
        const sTime = !!(s.isTime || cardIsTime);
        const setExId = s.exerciseId || ex.id;
        const diffEx = slot && s.exerciseId && s.exerciseId !== ex.id;

        const kgTxt = s.weight <= 0 ? 'BW' : ((s.usesBW || sTime) ? ('+' + TOS.fmtCZ(s.weight, 2)) : TOS.fmtCZ(s.weight, 2));
        const wArrow = s.weightUp
          ? ('<span class="prog-arrow prog-weight" title="Minule ' + (s.prevWeight !== null ? (TOS.fmtCZ(s.prevWeight, 2) + '\u00A0kg') : '—') + '">↑ +' + TOS.fmtCZ(s.deltaWeight, 2) + '</span>')
          : '';
        const rArrow = s.repsUp
          ? ('<span class="prog-arrow prog-reps" title="Minule ' + (s.prevReps !== null ? (s.prevReps + (sTime ? ' s' : ' op.')) : '—') + '">↑ +' + s.deltaReps + (sTime ? ' s' : '') + '</span>')
          : '';
        const rirRaw = s.rir !== undefined && s.rir !== '' ? String(s.rir).trim() : '';
        const rirNum = rirRaw !== '' ? parseInt(rirRaw, 10) : NaN;
        const rirCls = isNaN(rirNum) ? '' : (rirNum <= 0 ? 'rir-0' : (rirNum === 1 ? 'rir-1' : (rirNum === 2 ? 'rir-2' : 'rir-3')));
        const rirHtml = rirRaw !== ''
          ? ('<span class="rir-pill ' + rirCls + '">RIR ' + TOS.esc(rirRaw) + '</span>')
          : '<span class="small muted">—</span>';

        const hasMeta = s.isPR || (!sTime && s.e1rm > 0) || diffEx || (s.setupNote && s.setupNote !== ex.machineSetup);

        html +=
          '<div class="sets-item ' + (isTop ? 'top-set' : 'backoff-set') + (s.isProgress ? ' is-progress' : '') + '">' +
            '<div class="sets-row" data-edit-set="' + TOS.esc(s.id) + '" data-edit-ex="' + TOS.esc(setExId) + '" title="Klepni pro úpravu série">' +
              '<div class="sets-cell"><span class="badge ' + (isTop ? 'badge-gold' : 'badge-blue') + '" style="font-size:10.5px;padding:2px 6px">' + (isTop ? 'Top' : 'Back-off') + '</span></div>' +
              '<div class="sets-cell tabular"><strong>' + TOS.esc(kgTxt) + '</strong>' + wArrow + '</div>' +
              '<div class="sets-cell tabular"><strong>' + s.reps + (sTime ? ' s' : '') + '</strong>' + rArrow + '</div>' +
              '<div class="sets-cell" style="justify-content:flex-end;gap:4px">' + rirHtml + '<span class="small muted" style="font-size:11px;opacity:0.65">✎</span></div>' +
            '</div>' +
            (hasMeta ? (
              '<div class="sets-meta" style="cursor:pointer" data-edit-set="' + TOS.esc(s.id) + '" data-edit-ex="' + TOS.esc(setExId) + '">' +
                '<div class="row-wrap" style="gap:5px">' +
                  (s.isPR ? '<span class="badge badge-gold">Nové PR</span>' : '') +
                  (!sTime && s.e1rm > 0 ? '<span class="small muted tabular">1RM: ' + TOS.fmtCZ(s.e1rm, 1) + '\u00A0kg • ' + TOS.fmtCZ(s.tonnage, 2) + '\u00A0kg</span>' : '') +
                  (diffEx ? '<span class="small muted">Cvik: ' + TOS.esc(s.exerciseName) + '</span>' : '') +
                '</div>' +
                (s.setupNote && s.setupNote !== ex.machineSetup ? '<div class="small muted" style="width:100%">📝 ' + TOS.esc(s.setupNote) + '</div>' : '') +
              '</div>'
            ) : '') +
          '</div>';
      });
      html += '</div>';
    }

    if (isDone && !isCompactDone) {
      if (isEarlyDone) {
        html += '<button type="button" class="ex-done-unfinish-btn" data-unfinish-early="' + TOS.esc(cardKey) + '">↺ Zrušit předčasné ukončení</button>';
      }
      html += '<button type="button" class="ex-done-collapse-btn" data-toggle-done-card="' + TOS.esc(cardKey) + '">Sbalit hotový cvik ▴</button>';
    }

    html += '</div>';
    return html;
  }

  /* ==================== DYNAMICKÉ 3ZÓNOVÉ ŘAZENÍ (ODCVIČENO / PRÁVĚ CVIČÍM / ZBÝVÁ) ==================== */

  function getLogActivityTs(log, orderIdx) {
    if (!log) return orderIdx + 1;
    if (typeof log.loggedAt === 'number' && isFinite(log.loggedAt) && log.loggedAt > 0) {
      return log.loggedAt;
    }
    if (log.timestamp) {
      const parsed = Date.parse(log.timestamp);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    if (log.rowNumber && Number(log.rowNumber) > 0) {
      return Number(log.rowNumber);
    }
    return orderIdx + 1;
  }

  function lookupUnitZone(zoneMap, info) {
    if (!zoneMap || !info) return null;
    if (info.unitKey && zoneMap.byUnitKey && zoneMap.byUnitKey[info.unitKey]) {
      return zoneMap.byUnitKey[info.unitKey];
    }
    if (info.cardKey && zoneMap.byCardKey && zoneMap.byCardKey[info.cardKey]) {
      return zoneMap.byCardKey[info.cardKey];
    }
    if (info.slotId && zoneMap.bySlotId && zoneMap.bySlotId[info.slotId]) {
      return zoneMap.bySlotId[info.slotId];
    }
    if (info.exerciseId && zoneMap.byExId && zoneMap.byExId[info.exerciseId]) {
      return zoneMap.byExId[info.exerciseId];
    }
    return null;
  }

  TOS.recordStrengthZoneAction = function (phaseCode, info) {
    if (!phaseCode || !info || !TOS._workoutUI) return;
    const last = TOS._workoutUI._lastUnitZones;
    const found = (last && last.phaseCode === phaseCode) ? lookupUnitZone(last.map, info) : null;
    TOS._workoutUI._pendingTransition = {
      phaseCode: phaseCode,
      unitKey: found ? found.unitKey : '',
      cardKey: info.cardKey || '',
      slotId: info.slotId || '',
      exerciseId: info.exerciseId || '',
      prevZone: found ? found.zone : 'todo'
    };
  };

  function buildStrengthPhaseModel(phaseCode, splitKey) {
    const today = TOS.todayISO();
    const readiness = TOS.state.ui.readiness;
    const activeGym = TOS.getActiveGym();
    const enrichedLogs = TOS.getEnrichedLogs();
    const todayAllLogs = enrichedLogs.filter(function (l) { return l.date === today; });
    // Filtrovat dnešní záznamy jen pro aktuálně zobrazený split / fázi (včetně vlastních a přejmenovaných splitů)
    const todayLogs = todayAllLogs.filter(function (l) {
      return TOS.doesLogMatchPhase ? TOS.doesLogMatchPhase(l, phaseCode) : (!l.split || l.split === splitKey);
    });
    const otherSplitCount = todayAllLogs.length - todayLogs.length;

    const logOrderMap = new Map();
    todayLogs.forEach(function (l, i) { logOrderMap.set(l.id, i); });

    const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
    const useSlots = planSlots.length > 0;
    const splitMeta = useSlots && TOS.getPhaseSplitMeta
      ? TOS.getPhaseSplitMeta(phaseCode, activeGym ? activeGym.id : '')
      : null;

    const items = [];
    let totalPlannedSets = 0;

    function createModelItem(ex, slot, opts) {
      const o = opts || {};
      const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
      const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
      const cardKey = (slot ? slot.slotId + '__' : '') + (ex.id || mKey);
      const targetSets = TOS.resolveEffectiveTargetSets(slot || null, ex, readiness);
      const todaySets = o.todaySets || [];
      const doneSets = todaySets.length;
      const isEarlyDone = targetSets > 0 && doneSets < targetSets && TOS.isCardCompletedEarly(cardKey);
      const isItemDone = (targetSets === 0) || doneSets >= targetSets || isEarlyDone;
      const hasAnySet = doneSets > 0;
      const maxSetTs = todaySets.reduce(function (mx, s) {
        const ts = getLogActivityTs(s, logOrderMap.has(s.id) ? logOrderMap.get(s.id) : 0);
        return Math.max(mx, ts);
      }, 0);
      const earlyTs = isEarlyDone ? TOS.getCardCompletedEarlyAt(cardKey) : 0;
      const lastActivityTs = Math.max(maxSetTs, earlyTs);
      const tonnage = todaySets.reduce(function (sum, s) { return sum + (s.tonnage || 0); }, 0);
      totalPlannedSets += (targetSets === 0 || isEarlyDone) ? doneSets : targetSets;

      return {
        origIdx: items.length,
        ex: ex,
        slot: slot || null,
        variantsCount: o.variantsCount || 0,
        supersetInfo: o.supersetInfo || null,
        isExtra: !!o.isExtra,
        todaySets: todaySets,
        mKey: mKey,
        cardKey: cardKey,
        targetSets: targetSets,
        doneSets: doneSets,
        isEarlyDone: isEarlyDone,
        isItemDone: isItemDone,
        hasAnySet: hasAnySet,
        lastActivityTs: lastActivityTs,
        tonnage: tonnage
      };
    }

    if (useSlots) {
      const claimedLogIds = new Set();
      const supersetMap = TOS.getSupersetMapForPhase(phaseCode, planSlots);

      planSlots.forEach(function (slot) {
        const activeExId = TOS.getActiveExerciseIdForSlot(slot);
        const variants = TOS.getSlotVariants(slot);
        const ex = TOS.getCatalogById(activeExId) || variants[0] || {
          id: activeExId || slot.defaultExerciseId || slot.slotId,
          name: slot.slotName || slot.slotId,
          resistanceType: 'Stroj/Kladka',
          muscle: ''
        };
        const variantIds = new Set(variants.map(function (v) { return v.id; }));
        if (ex.id) variantIds.add(ex.id);

        const slotTodaySets = todayLogs.filter(function (l) {
          if (claimedLogIds.has(l.id)) return false;
          if (l.slotId) {
            if (l.slotId === slot.slotId) {
              claimedLogIds.add(l.id);
              return true;
            }
            return false;
          }
          if (l.exerciseId && variantIds.has(l.exerciseId)) {
            claimedLogIds.add(l.id);
            return true;
          }
          return false;
        });

        items.push(createModelItem(ex, slot, {
          variantsCount: variants.length,
          supersetInfo: supersetMap[slot.slotId] || null,
          todaySets: slotTodaySets
        }));
      });

      // Ad-hoc přidané cviky mimo sloty + dnešní série mimo sloty
      const extraCards = [];
      const extras = (TOS.state.ui.extraExercisesByPhase && TOS.state.ui.extraExercisesByPhase[phaseCode]) || [];
      extras.forEach(function (exId) {
        if (!extraCards.some(function (e) { return e.id === exId; })) {
          const c = TOS.getCatalogById(exId);
          if (c) extraCards.push(c);
        }
      });
      todayLogs.forEach(function (l) {
        if (claimedLogIds.has(l.id)) return;
        if (l.exerciseId && !extraCards.some(function (e) { return e.id === l.exerciseId; })) {
          const c = TOS.getCatalogById(l.exerciseId);
          if (c) extraCards.push(c);
        }
      });

      extraCards.forEach(function (ex) {
        const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
        const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
        const exSets = todayLogs.filter(function (l) {
          if (claimedLogIds.has(l.id)) return false;
          if (l.exerciseId === ex.id || l.machineKey === mKey) {
            claimedLogIds.add(l.id);
            return true;
          }
          return false;
        });
        items.push(createModelItem(ex, null, { todaySets: exSets, isExtra: true }));
      });
    } else {
      // Fallback (pokud Plan_Sloty není v API/cache)
      const exercises = TOS.getExercisesForSplit(splitKey).slice();
      const extras = (TOS.state.ui.extraExercisesByPhase && TOS.state.ui.extraExercisesByPhase[phaseCode]) || [];
      extras.forEach(function (exId) {
        if (!exercises.some(function (e) { return e.id === exId; })) {
          const c = TOS.getCatalogById(exId);
          if (c) exercises.push(c);
        }
      });
      todayLogs.forEach(function (l) {
        if (l.exerciseId && !exercises.some(function (e) { return e.id === l.exerciseId; })) {
          const c = TOS.getCatalogById(l.exerciseId);
          if (c) exercises.push(c);
        }
      });

      exercises.forEach(function (ex) {
        const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
        const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
        const exTodaySets = todayLogs.filter(function (l) { return l.exerciseId === ex.id || l.machineKey === mKey; });
        items.push(createModelItem(ex, null, { todaySets: exTodaySets }));
      });
    }

    // Seskupení do atomických jednotek (nikdy neroztrhávat spárované supersérie A1 + A2)
    const units = [];
    for (let i = 0; i < items.length; i++) {
      const cur = items[i];
      const next = i + 1 < items.length ? items[i + 1] : null;
      if (
        cur.slot &&
        cur.supersetInfo &&
        cur.supersetInfo.role === 'A1' &&
        next &&
        next.slot &&
        next.slot.slotId === cur.supersetInfo.partnerSlotId
      ) {
        units.push({
          unitKey: 'ss:' + cur.slot.slotId + '+' + next.slot.slotId,
          items: [cur, next],
          isSuperset: true,
          origIdx: cur.origIdx
        });
        i++;
      } else {
        units.push({
          unitKey: cur.slot ? ('slot:' + cur.slot.slotId) : ('ex:' + cur.cardKey),
          items: [cur],
          isSuperset: false,
          origIdx: cur.origIdx
        });
      }
    }

    const doneUnits = [];
    const activeUnits = [];
    const todoUnits = [];
    const zoneMap = { byCardKey: {}, bySlotId: {}, byExId: {}, byUnitKey: {} };

    units.forEach(function (u) {
      const allDone = u.items.every(function (it) { return it.isItemDone; });
      const anyStarted = u.items.some(function (it) { return it.hasAnySet || it.isItemDone; });
      u.zone = allDone ? 'done' : (anyStarted ? 'active' : 'todo');
      u.unitLastTs = u.items.reduce(function (mx, it) { return Math.max(mx, it.lastActivityTs); }, 0);
      u.tonnage = u.items.reduce(function (sum, it) { return sum + it.tonnage; }, 0);
      u.setsCount = u.items.reduce(function (sum, it) { return sum + it.doneSets; }, 0);

      const ref = { unitKey: u.unitKey, zone: u.zone };
      zoneMap.byUnitKey[u.unitKey] = ref;
      u.items.forEach(function (it) {
        if (it.cardKey) zoneMap.byCardKey[it.cardKey] = ref;
        if (it.slot && it.slot.slotId) zoneMap.bySlotId[it.slot.slotId] = ref;
        if (it.ex && it.ex.id) zoneMap.byExId[it.ex.id] = ref;
      });

      if (u.zone === 'done') doneUnits.push(u);
      else if (u.zone === 'active') activeUnits.push(u);
      else todoUnits.push(u);
    });

    // Odcvičeno: chronologicky vzestupně; Právě cvičím: poslední aktivita sestupně; Zbývá: šablonové pořadí
    doneUnits.sort(function (a, b) {
      return (a.unitLastTs - b.unitLastTs) || (a.origIdx - b.origIdx);
    });
    activeUnits.sort(function (a, b) {
      return (b.unitLastTs - a.unitLastTs) || (a.origIdx - b.origIdx);
    });

    const todayTonnage = todayLogs.reduce(function (acc, l) { return acc + (l.tonnage || 0); }, 0);
    const todayUniquePRs = new Set(todayLogs.filter(function (l) { return l.isPR; }).map(function (l) { return l.machineKey; })).size;
    const totalExCount = items.length;
    const doneIndividualCount = items.filter(function (it) { return it.isItemDone; }).length;
    const doneDrawerExCount = doneUnits.reduce(function (s, u) { return s + u.items.length; }, 0);
    const activeExCount = activeUnits.reduce(function (s, u) { return s + u.items.length; }, 0);
    const todoExCount = todoUnits.reduce(function (s, u) { return s + u.items.length; }, 0);
    const doneDrawerTonnage = doneUnits.reduce(function (s, u) { return s + u.tonnage; }, 0);
    const doneDrawerSets = doneUnits.reduce(function (s, u) { return s + u.setsCount; }, 0);

    return {
      today: today,
      readiness: readiness,
      activeGym: activeGym,
      todayLogs: todayLogs,
      otherSplitCount: otherSplitCount,
      planSlots: planSlots,
      useSlots: useSlots,
      splitMeta: splitMeta,
      items: items,
      units: units,
      doneUnits: doneUnits,
      activeUnits: activeUnits,
      todoUnits: todoUnits,
      zoneMap: zoneMap,
      totalExCount: totalExCount,
      doneIndividualCount: doneIndividualCount,
      doneDrawerExCount: doneDrawerExCount,
      activeExCount: activeExCount,
      todoExCount: todoExCount,
      doneDrawerTonnage: doneDrawerTonnage,
      doneDrawerSets: doneDrawerSets,
      totalPlannedSets: totalPlannedSets,
      todayTonnage: todayTonnage,
      todayUniquePRs: todayUniquePRs
    };
  }

  function renderStrengthItemCard(it, phaseCode) {
    return renderExerciseCardHtml(it.ex, {
      slot: it.slot,
      variantsCount: it.variantsCount,
      todaySets: it.todaySets,
      supersetInfo: it.supersetInfo,
      phaseCode: phaseCode,
      isExtra: it.isExtra
    });
  }

  function renderStrengthPhase(idx, phaseCode, splitKey, prebuiltModel) {
    const model = prebuiltModel || buildStrengthPhaseModel(phaseCode, splitKey);
    const readiness = model.readiness;
    const activeGym = model.activeGym;
    const todayLogs = model.todayLogs;
    const otherSplitCount = model.otherSplitCount;

    if (TOS._workoutUI) {
      TOS._workoutUI._lastUnitZones = { phaseCode: phaseCode, map: model.zoneMap };
    }

    let html = '';

    // Autoregulace & bezpečnostní tipy pro VŠECHNY silové fáze
    if (readiness === 'high') {
      html += '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--red)"><strong>Autoregulace (Únava):</strong> Zvaž redukci objemu — odjeď pouze <strong>Top Sety (vynech Back-off)</strong> a drž <strong>RIR +1 až 2</strong>.' +
        (phaseCode === 'F6' ? ' U RDL uber 5–10 % nebo nahraď 45° Back Extension.' : '') + '</div>';
    } else if (readiness === 'mild') {
      html += '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--gold)"><strong>Autoregulace (Mírná únava):</strong> Hlídáš kvalitu techniky a RIR 1–2 u vícekloubových cviků.' +
        (phaseCode === 'F6' ? ' Při únavě zadního řetězce po F4/F5 uber 5 % u RDL.' : '') + '</div>';
    }

    const isEditBypass = !!(TOS._workoutUI && (TOS._workoutUI.editSplitMode || TOS._workoutUI.editMode));
    let isAllDone = !isEditBypass && (model.useSlots || model.items.length > 0) &&
      model.items.length > 0 && model.doneUnits.length > 0 && model.activeUnits.length === 0 && model.todoUnits.length === 0;
    const isFinishedToday = !!(TOS.isPhaseFinishedToday && TOS.isPhaseFinishedToday(phaseCode));

    // Průběh tréninku je sloučen přímo do horní lišty fáze (phase-header-bar)
    if (todayLogs.length === 0 && otherSplitCount > 0) {
      html += '<div class="small muted" style="font-size:11.5px;margin-bottom:6px">Dnes máš zapsáno ' + otherSplitCount + ' sérií v jiném splitu (zobrazují se v příslušné fázi).</div>';
    }

    // Fáze A: Obecná příprava dne (RAMP, 6–8 min) — na již kompletním/uloženém tréninku ji skryjeme
    if (!isAllDone && !isFinishedToday) {
      html += renderPhaseACardHtml(phaseCode);
    }

    const gymOvBadge = (model.splitMeta && model.splitMeta.hasGymOverrides && activeGym)
      ? (' <span class="badge badge-blue" style="margin-left:4px;font-size:10px;padding:1px 6px">Fitko: ' + TOS.esc(activeGym.name) + '</span>')
      : '';

    if (isEditBypass) {
      // Defenzivní obejití 3 zón v editačním režimu: přesné šablonové pořadí
      if (model.useSlots) {
        const slotItems = model.items.filter(function (it) { return !it.isExtra; });
        const extraItems = model.items.filter(function (it) { return it.isExtra; });
        html += '<div class="section-label">Tréninkové sloty (' + slotItems.length + ') • Řazeno podle pořadí' + gymOvBadge + '</div>';
        slotItems.forEach(function (it) { html += renderStrengthItemCard(it, phaseCode); });
        if (extraItems.length > 0) {
          html += '<div class="section-label">Další přidané cviky (' + extraItems.length + ')</div>';
          extraItems.forEach(function (it) { html += renderStrengthItemCard(it, phaseCode); });
        }
      } else if (model.items.length === 0) {
        html +=
          '<div class="card">' +
            '<p class="muted small" style="margin:0">V katalogu zatím nejsou cviky pro split <strong>' + TOS.esc(splitKey) + '</strong>' +
            (activeGym && String(activeGym.name || '').trim() ? (' ve fitku <strong>' + TOS.esc(String(activeGym.name || '').trim()) + '</strong>') : '') + '. Zkus kliknout na ikonu synchronizace vpravo nahoře nebo přepni posilovnu.</p>' +
          '</div>';
      } else {
        html += '<div class="section-label">Cviky (' + model.items.length + ') • Řazeno podle priority CNS</div>';
        model.items.forEach(function (it) { html += renderStrengthItemCard(it, phaseCode); });
      }
    } else if (!model.useSlots && model.items.length === 0) {
      html +=
        '<div class="card">' +
          '<p class="muted small" style="margin:0">V katalogu zatím nejsou cviky pro split <strong>' + TOS.esc(splitKey) + '</strong>' +
          (activeGym && String(activeGym.name || '').trim() ? (' ve fitku <strong>' + TOS.esc(String(activeGym.name || '').trim()) + '</strong>') : '') + '. Zkus kliknout na ikonu synchronizace vpravo nahoře nebo přepni posilovnu.</p>' +
        '</div>';
    } else {
      isAllDone = model.items.length > 0 && model.doneUnits.length > 0 && model.activeUnits.length === 0 && model.todoUnits.length === 0;
      const drawerExpanded = isAllDone
        ? !(TOS._workoutUI && TOS._workoutUI.doneDrawerClosedOnAllDone)
        : !!(TOS._workoutUI && TOS._workoutUI.doneDrawerOpen);

      // Pokud je vše hotovo a trénink ještě není uložený, zobraz CTA pro dokončení; po uložení je Souhrn v hlavičce fáze
      if (isAllDone && !isFinishedToday) {
        const completeDurMin = todayLogs.length > 0 ? TOS.getSessionDurationMin(model.today, true) : 0;
        const completeSubTxt = todayLogs.length + ' sér.' +
          (model.todayTonnage > 0 ? (' • ' + Math.round(model.todayTonnage).toLocaleString('cs-CZ') + '\u00A0kg') : '') +
          (completeDurMin > 0 ? (' • ⏱\u00A0' + completeDurMin + '\u00A0min') : '');
        html +=
          '<div class="workout-complete-card" style="margin-top:8px">' +
            '<div style="min-width:0">' +
              '<div class="workout-complete-title">Trénink kompletní (' + model.doneDrawerExCount + '/' + model.totalExCount + ')</div>' +
              '<div class="small muted tabular">' + completeSubTxt + '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-green btn-sm workout-complete-btn" data-finish-workout-cta="1">✓ Dokončit trénink</button>' +
          '</div>';
      }

      // Zóna 1 — Sbalený 1řádkový šuplík ✓ Odcvičeno dnes
      if (model.doneUnits.length > 0) {
        let rightMeta = '';
        if (model.doneDrawerTonnage > 0) {
          rightMeta = Math.round(model.doneDrawerTonnage).toLocaleString('cs-CZ') + '\u00A0kg';
        } else if (model.doneDrawerSets > 0) {
          rightMeta = model.doneDrawerSets + '\u00A0sér.';
        }
        html +=
          '<div id="workout-done-drawer" class="done-drawer">' +
            '<button type="button" class="done-drawer-toggle" data-toggle-done-drawer="1" aria-expanded="' + (drawerExpanded ? 'true' : 'false') + '" data-all-done="' + (isAllDone ? '1' : '0') + '">' +
              '<span class="done-drawer-title">✓ Odcvičeno dnes <span class="tabular">(' + model.doneDrawerExCount + '/' + model.totalExCount + ')</span></span>' +
              '<span class="done-drawer-meta tabular">' +
                (rightMeta ? '<span>' + rightMeta + '</span>' : '') +
                '<span class="done-drawer-chev">' + (drawerExpanded ? '▴' : '▾') + '</span>' +
              '</span>' +
            '</button>';
        if (drawerExpanded) {
          html += '<div class="done-drawer-body">';
          model.doneUnits.forEach(function (u) {
            u.items.forEach(function (it) { html += renderStrengthItemCard(it, phaseCode); });
          });
          html += '</div>';
        }
        html += '</div>';
      }

      // Zóna 2 — Právě cvičím
      if (model.activeUnits.length > 0) {
        html +=
          '<div id="workout-active-zone" class="workout-zone workout-zone-active">' +
            '<div class="workout-zone-label zone-active">Právě cvičím • ' + model.activeExCount + '</div>';
        model.activeUnits.forEach(function (u) {
          u.items.forEach(function (it) { html += renderStrengthItemCard(it, phaseCode); });
        });
        html += '</div>';
      }

      // Zóna 3 — Zbývá
      if (model.todoUnits.length > 0) {
        const hasUpperZone = model.doneUnits.length > 0 || model.activeUnits.length > 0;
        html += '<div id="workout-todo-zone" class="workout-zone workout-zone-todo">';
        if (!hasUpperZone) {
          if (model.useSlots) {
            html += '<div class="section-label">Tréninkové sloty (' + model.planSlots.length + ') • Řazeno podle pořadí' + gymOvBadge + '</div>';
          } else {
            html += '<div class="section-label">Cviky (' + model.items.length + ') • Řazeno podle priority CNS</div>';
          }
        } else {
          html += '<div class="workout-zone-label zone-todo">Zbývá • ' + model.todoExCount + gymOvBadge + '</div>';
        }
        model.todoUnits.forEach(function (u) {
          u.items.forEach(function (it) { html += renderStrengthItemCard(it, phaseCode); });
        });
        html += '</div>';
      }
    }

    html += '<button type="button" id="btn-add-extra-ex" class="btn btn-ghost btn-block" style="margin-bottom:10px">+ Přidat další cvik / alternativu do dneška</button>';

    if (todayLogs.length > 0 && !isAllDone) {
      html += '<button type="button" id="btn-finish-workout" class="btn btn-green btn-block" data-finish-workout-cta="1" style="margin-bottom:12px">✓ Dokončit trénink (' + phaseCode + ')</button>';
    }

    return html;
  }

  /* ==================== RENDER VYTRVALOSTNÍCH A KOMPENZAČNÍCH FÁZÍ ==================== */

  function renderTodayPhaseActivities(phaseCode, typeHint) {
    const today = TOS.todayISO();
    const list = (TOS.state.data.activityLogs || []).filter(function (a) {
      if (a.date !== today) return false;
      if (String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (TOS.isExtraActivity(a)) return false;
      return a.phase === phaseCode || (typeHint && String(a.type || '').toLowerCase() === typeHint.toLowerCase());
    });
    if (!list.length) return '';
    return '<div style="margin-top:10px;border-top:1px solid var(--border);padding-top:8px">' +
      '<div class="small muted" style="font-weight:700;margin-bottom:4px">Dnes zapsáno (' + list.length + ') — klikni pro úpravu:</div>' +
      list.map(function (a) {
        return '<div class="set-row" style="cursor:pointer;border-left:3px solid var(--green);flex-direction:column;align-items:stretch;gap:5px" data-edit-act="' + TOS.esc(a.id) + '">' +
          '<div class="row-between"><strong>' + TOS.esc(a.detail || a.type) + '</strong><span class="small muted">✎</span></div>' +
          '<div class="row-wrap">' + TOS.renderActivityMetricPills(a) + '</div>' +
          (a.note ? '<div class="small muted">' + TOS.esc(a.note) + '</div>' : '') +
        '</div>';
      }).join('') +
    '</div>';
  }

  function renderExtraRowHtml(a, phaseCode, today) {
    const when = a.date === today ? 'Dnes' : TOS.formatDateShortCZ(a.date);
    return '<div class="set-row" style="border-left:3px solid var(--border);flex-direction:column;align-items:stretch;gap:6px">' +
      '<div class="row-between" style="gap:6px;align-items:center">' +
        '<div style="min-width:0;flex:1"><span class="small muted tabular">' + TOS.esc(when) + '</span> <strong>' + TOS.esc(a.detail || a.type || 'Aktivita') + '</strong></div>' +
        '<div class="row" style="gap:4px;flex-shrink:0">' +
          '<button type="button" class="btn btn-sm btn-primary" style="min-height:36px;padding:4px 10px" data-assign-extra="' + TOS.esc(a.id) + '" data-assign-phase="' + TOS.esc(phaseCode) + '">Přiřadit ' + TOS.esc(phaseCode) + '</button>' +
          '<button type="button" class="btn btn-sm btn-ghost extra-dismiss-btn" data-dismiss-extra="' + TOS.esc(a.id) + '" aria-label="Ponechat jako Extra a skrýt" title="Ponechat jako Extra">×</button>' +
        '</div>' +
      '</div>' +
      '<div class="row-wrap">' + TOS.renderActivityMetricPills(a) + '</div>' +
    '</div>';
  }

  function renderUnassignedActivitiesForPhase(phaseCode) {
    const today = TOS.todayISO();
    const dismissed = (TOS.state.ui && TOS.state.ui.dismissedExtraIds) || {};
    let extras = (TOS.state.data.activityLogs || []).filter(function (a) {
      if (!a.date || String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (!TOS.isExtraActivity(a)) return false;
      if (dismissed[a.id]) return false;
      const d = TOS.daysBetween(a.date, today);
      return d !== null && d >= 0 && d <= 2;
    }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });

    if (phaseCode === 'F7') {
      extras = extras.filter(function (a) {
        const sp = TOS.resolveActivitySport(a);
        const hay = String((a.detail || '') + ' ' + (a.type || ''));
        return sp === 'kompenzace' || /(mobil|j[oó]g|yoga|stre[čc]|strec|kompenz|dekompres|foam|roll|pilates)/i.test(hay);
      });
    }

    if (!extras.length) return '';

    if (phaseCode === 'F4') {
      const intense = [];
      const other = [];
      extras.forEach(function (a) {
        const m = TOS.parseEnduranceMetrics(a);
        if (m.z5Min >= 2 || m.avgHr >= 145) intense.push(a);
        else other.push(a);
      });
      if (!intense.length && !other.length) return '';
      return '<div style="margin-top:10px;border-top:1px dashed var(--border);padding-top:8px">' +
        (intense.length
          ? '<div class="small muted" style="font-weight:700;margin-bottom:5px">Nezařazené intenzivní aktivity (posl. 2 dny):</div>' +
            intense.map(function (a) { return renderExtraRowHtml(a, phaseCode, today); }).join('')
          : '') +
        (other.length
          ? '<details class="extra-collapsed-details"' + (intense.length ? ' style="margin-top:6px"' : '') + '>' +
              '<summary class="small muted" style="font-weight:600;cursor:pointer;min-height:36px;display:flex;align-items:center">Další nezařazené aktivity (' + other.length + ') ▾</summary>' +
              other.map(function (a) { return renderExtraRowHtml(a, phaseCode, today); }).join('') +
            '</details>'
          : '') +
      '</div>';
    }

    return '<div style="margin-top:10px;border-top:1px dashed var(--border);padding-top:8px">' +
      '<div class="small muted" style="font-weight:700;margin-bottom:5px">Nezařazené aktivity z posledních 2 dnů (Extra):</div>' +
      extras.map(function (a) { return renderExtraRowHtml(a, phaseCode, today); }).join('') +
    '</div>';
  }

  function getThisWeekPhaseActivity(phaseCode, typeHint) {
    const today = TOS.todayISO();
    const curWk = TOS.getISOWeekInfo(today).key;
    const matches = (TOS.state.data.activityLogs || []).filter(function (a) {
      if (!a || !a.date) return false;
      if (String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (TOS.isExtraActivity(a)) return false;
      if (TOS.getISOWeekInfo(a.date).key !== curWk) return false;
      return String(a.phase || '').toUpperCase() === phaseCode || (typeHint && String(a.type || '').toLowerCase() === typeHint.toLowerCase());
    }).sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
    return matches[0] || null;
  }

  function renderWeekDoneBanner(phaseCode, typeHint) {
    const act = getThisWeekPhaseActivity(phaseCode, typeHint);
    if (!act || act.date === TOS.todayISO()) return '';
    const m = TOS.parseEnduranceMetrics(act);
    const durStr = m.durationMin > 0 ? (' • ' + m.durationMin + '\u00A0min') : '';
    return '<div class="week-done-strip tabular">✓ Splněno v tomto týdnu (' + TOS.formatDateShortCZ(act.date) + durStr + ')</div>';
  }

  function hasTodayPhaseActivity(phaseCode, typeHint) {
    const today = TOS.todayISO();
    return (TOS.state.data.activityLogs || []).some(function (a) {
      if (a.date !== today) return false;
      if (String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (TOS.isExtraActivity(a)) return false;
      return a.phase === phaseCode || (typeHint && String(a.type || '').toLowerCase() === typeHint.toLowerCase());
    });
  }

  function getLastActivityForPhase(phaseCode, typeHint) {
    const today = TOS.todayISO();
    const list = (TOS.state.data.activityLogs || []).filter(function (a) {
      if (!a.date || a.date >= today) return false;
      if (String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (TOS.isExtraActivity(a)) return false;
      const ph = String(a.phase || '').toUpperCase();
      if (ph === phaseCode) return true;
      return !ph && typeHint && String(a.type || '').toLowerCase() === typeHint.toLowerCase();
    }).sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
    return list[0] || null;
  }

  function renderEnduranceGhostLine(phaseCode, typeHint) {
    const act = getLastActivityForPhase(phaseCode, typeHint);
    if (!act) return '';
    const m = TOS.parseEnduranceMetrics(act);
    const parts = [];
    if (phaseCode === 'F4') {
      if (m.z5Min > 0) parts.push('Z5+ ' + TOS.fmtCZ(m.z5Min, 1, true) + '\u00A0min');
      if (m.npWatts > 0) parts.push('NP ' + m.npWatts + '\u00A0W');
      else if (m.avgWatts > 0) parts.push(m.avgWatts + '\u00A0W');
      else if (m.avgCadence > 0) parts.push(m.avgCadence + '\u00A0RPM');
      if (m.maxHr > 0) parts.push('Max ' + m.maxHr + '\u00A0bpm');
      if (m.hrrc > 0) parts.push('HRRc ' + m.hrrc + '\u00A0bpm');
      if (!parts.length && m.durationMin > 0) parts.push(m.durationMin + '\u00A0min');
    } else {
      if (m.durationMin > 0) parts.push(m.durationMin + '\u00A0min');
      if (m.avgWatts > 0) parts.push(m.avgWatts + '\u00A0W');
      if (m.avgHr > 0) parts.push(m.avgHr + '\u00A0bpm');
      if (m.ef > 0) parts.push('EF ' + TOS.fmtCZ(m.ef, 2, true));
      if (m.decouplingPct !== null) parts.push('Drift ' + TOS.fmtCZ(m.decouplingPct, 1, true) + '\u00A0%');
    }
    if (!parts.length) return '';
    return '<div class="ghost-line tabular" style="margin-top:10px"><span>Minule (' + TOS.formatDateShortCZ(act.date) + '): <strong>' + TOS.esc(parts.join(' • ')) + '</strong></span></div>';
  }

  function renderF2Phase() {
    const ftp = TOS.state.settings.ftp;
    const vt1 = TOS.state.settings.vt1;
    const rd = TOS.state.ui.readiness;
    const adj = rd === 'high' ? -10 : (rd === 'mild' ? -5 : 0);
    const w = function (pct) { return Math.round((ftp * pct) / 100) + adj; };
    const is90 = local.f2Dur === 90;
    const doneToday = hasTodayPhaseActivity('F2', 'Z2');
    const bw = TOS.getBodyWeightKg();

    return (
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px">' +
          '<div class="row-wrap"><h3 class="card-title">F2 — Kolo Zóna 2</h3>' + (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') + '</div>' +
          '<div class="row">' +
            '<button type="button" class="btn btn-sm ' + (!is90 ? 'btn-primary' : '') + '" style="white-space:nowrap" data-f2-dur="80">80\u00A0min</button>' +
            '<button type="button" class="btn btn-sm ' + (is90 ? 'btn-primary' : '') + '" style="white-space:nowrap" data-f2-dur="90">90\u00A0min</button>' +
          '</div>' +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:10px">' +
          '<span class="badge badge-blue">FTP: ' + ftp + '\u00A0W' + (bw > 0 ? (' (' + TOS.fmtCZ(ftp / bw, 2, true) + '\u00A0W/kg)') : '') + '</span>' +
          '<span class="badge badge-green">Strop VT1: ≤ ' + vt1 + '\u00A0bpm</span>' +
          '<span class="badge">Kadence 85–95 RPM</span>' +
          (adj < 0 ? '<span class="badge badge-gold">Autoregulace: ' + adj + '\u00A0W</span>' : '') +
        '</div>' +
        renderWeekDoneBanner('F2', 'Z2') +
        '<div class="set-row"><span>1. Rozjetí (3 min)</span><strong class="tabular" style="white-space:nowrap">52 % • ' + Math.round(ftp * 0.52) + '\u00A0W</strong></div>' +
        '<div class="set-row top-set"><span>2. Blok A (' + (is90 ? 35 : 30) + ' min)</span><strong class="tabular" style="white-space:nowrap">63 % • ' + w(63) + '\u00A0W</strong></div>' +
        '<div class="set-row top-set"><span>3. Blok B (' + (is90 ? 30 : 25) + ' min)</span><strong class="tabular" style="white-space:nowrap">61 % • ' + w(61) + '\u00A0W</strong></div>' +
        '<div class="set-row backoff-set"><span>4. Blok C (20 min)</span><strong class="tabular" style="white-space:nowrap">59 % • ' + w(59) + '\u00A0W</strong></div>' +
        '<div class="set-row"><span>5. Vyjetí (2 min)</span><strong class="tabular" style="white-space:nowrap">45 % • ' + Math.round(ftp * 0.45) + '\u00A0W</strong></div>' +
        '<div class="setup-box" style="margin-top:10px">' +
          '<strong>Běh alternativa:</strong> ' +
          (rd === 'full'
            ? 'Nohy čerstvé — povoleno 45–50 min v měkkém terénu, 170–180 kroků/min, tep do 142\u00A0bpm.'
            : 'Zaznamenána únava — dnes raději trenažér/kolo bez dopadů.') +
        '</div>' +
        renderEnduranceGhostLine('F2', 'Z2') +
        '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + ' btn-block" style="margin-top:10px">' +
          (doneToday ? '+ Zapsat další F2 aktivitu (W / HR)' : 'Zapsat splněnou F2 (délka, W, HR)') +
        '</button>' +
        renderTodayPhaseActivities('F2', 'Z2') +
        renderUnassignedActivitiesForPhase('F2') +
      '</div>'
    );
  }

  function renderF4Phase() {
    const ftp = TOS.state.settings.ftp;
    const map = TOS.state.settings.map;
    const rd = TOS.state.ui.readiness;
    const protos = TOS.timers.buildF4Protocols(ftp, map, {
      warmup: local.f4Warmup,
      cooldown: local.f4Cooldown,
      reduced: local.f4ReducedBlocks
    });
    const active = protos[local.f4Variant] || protos['4A'];
    const doneToday = hasTodayPhaseActivity('F4', 'VO2max');

    let warnHtml = '';
    if (rd === 'high') {
      warnHtml =
        '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--red)">' +
          '<strong>Pozor — vysoká únava před VO2max!</strong> Intervaly na 100 % MAP při únavě CNS snižují adaptaci a prodlužují regeneraci před F6. ' +
          '<div class="row-wrap" style="margin-top:6px">' +
            '<button type="button" id="btn-f4-to-z2" class="btn btn-sm btn-gold">Přepnout na F2 (Zóna 2)</button>' +
            '<button type="button" id="btn-f4-reduce" class="btn btn-sm ' + (local.f4ReducedBlocks ? 'btn-primary' : '') + '">' + (local.f4ReducedBlocks ? 'Zkráceno (−1 blok) ✓' : 'Zkrátit o 1 blok') + '</button>' +
          '</div>' +
        '</div>';
    } else if (rd === 'mild') {
      warnHtml =
        '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--gold)">' +
          '<strong>Mírná únava (F4):</strong> Pokud po prvním bloku nedržíš cílové watty, zkrať jednotku o 1 blok nebo zvol plynulejší 4B/4D.' +
        '</div>';
    }

    return (
      warnHtml +
      '<div id="iv-timer-box"></div>' +
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:8px">' +
          '<h3 class="card-title">F4 — VO2max Intervaly</h3>' +
          (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') +
        '</div>' +
        renderWeekDoneBanner('F4', 'VO2max') +
        '<div class="scroll-strip">' +
          Object.keys(protos).map(function (k) {
            return '<button type="button" class="chip ' + (k === local.f4Variant ? 'active' : '') + '" data-f4-var="' + k + '">' + protos[k].code + ' • ' + protos[k].title + '</button>';
          }).join('') +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:8px">' +
          '<button type="button" class="chip ' + (local.f4Warmup ? 'active-gold' : '') + '" id="f4-tog-wu">' + (local.f4Warmup ? '✓ ' : '') + 'Rozjetí 10 min</button>' +
          '<button type="button" class="chip ' + (local.f4Cooldown ? 'active-gold' : '') + '" id="f4-tog-cd">' + (local.f4Cooldown ? '✓ ' : '') + 'Vyjetí 5 min</button>' +
          '<button type="button" class="chip ' + (local.f4ReducedBlocks ? 'active-gold' : '') + '" id="f4-tog-red">' + (local.f4ReducedBlocks ? '✓ ' : '') + '−1 blok</button>' +
        '</div>' +
        '<div class="setup-box" style="margin-top:4px;margin-bottom:10px">' +
          '<div class="row-between"><strong>' + TOS.esc(active.title) + '</strong><span class="small muted tabular">~' + active.defaultDuration + ' min</span></div>' +
          '<div class="tabular" style="margin-top:3px">' + TOS.esc(active.summary) + '</div>' +
          '<div class="small muted" style="margin-top:3px">' + TOS.esc(active.targetText) + '</div>' +
        '</div>' +
        renderEnduranceGhostLine('F4', 'VO2max') +
        '<div class="grid-2" style="margin-top:10px">' +
          '<button type="button" id="btn-start-f4" class="btn btn-primary">Spustit hlasový časovač</button>' +
          '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + '">' + (doneToday ? '+ Zapsat další' : 'Zapsat F4 (W/HR)') + '</button>' +
        '</div>' +
        renderTodayPhaseActivities('F4', 'VO2max') +
        renderUnassignedActivitiesForPhase('F4') +
      '</div>'
    );
  }

  function renderF5Phase() {
    const ftp = TOS.state.settings.ftp;
    const vt1 = TOS.state.settings.vt1;
    const rd = TOS.state.ui.readiness;
    const is60 = local.f5Dur === 60;
    const adj = rd === 'high' ? -10 : 0;
    const w = function (pct) { return Math.round((ftp * pct) / 100) + adj; };
    const doneToday = hasTodayPhaseActivity('F5', 'Flush');
    const hrLow = Math.max(95, vt1 - 15);
    const hrHigh = Math.max(hrLow + 5, vt1 - 4);

    return (
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px">' +
          '<div class="row-wrap"><h3 class="card-title">F5 — Active Flush (Z1/Z2)</h3>' + (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') + '</div>' +
          '<div class="row">' +
            '<button type="button" class="btn btn-sm ' + (!is60 ? 'btn-primary' : '') + '" style="white-space:nowrap" data-f5-dur="50">50\u00A0min</button>' +
            '<button type="button" class="btn btn-sm ' + (is60 ? 'btn-primary' : '') + '" style="white-space:nowrap" data-f5-dur="60">60\u00A0min</button>' +
          '</div>' +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:10px">' +
          '<span class="badge badge-green">Cílový tep: ' + hrLow + '–' + hrHigh + '\u00A0bpm (≤ ' + vt1 + ')</span>' +
          '<span class="badge">Kadence 85–95 RPM</span>' +
          (rd === 'high' ? '<span class="badge badge-gold">Únava: čistá Z1 (−10\u00A0W)</span>' : '') +
        '</div>' +
        renderWeekDoneBanner('F5', 'Flush') +
        '<div class="set-row"><span>1. Rozjetí (3 min)</span><strong class="tabular" style="white-space:nowrap">50 % • ' + w(50) + '\u00A0W</strong></div>' +
        '<div class="set-row backoff-set"><span>2. Blok A (' + (is60 ? 30 : 25) + ' min)</span><strong class="tabular" style="white-space:nowrap">60 % • ' + w(60) + '\u00A0W</strong></div>' +
        '<div class="set-row backoff-set"><span>3. Blok B (' + (is60 ? 25 : 20) + ' min)</span><strong class="tabular" style="white-space:nowrap">57 % • ' + w(57) + '\u00A0W</strong></div>' +
        '<div class="set-row"><span>4. Vyjetí (2 min)</span><strong class="tabular" style="white-space:nowrap">42 % • ' + w(42) + '\u00A0W</strong></div>' +
        renderEnduranceGhostLine('F5', 'Flush') +
        '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + ' btn-block" style="margin-top:10px">' +
          (doneToday ? '+ Zapsat další F5 aktivitu' : 'Zapsat splněnou F5 (délka, W, HR)') +
        '</button>' +
        renderTodayPhaseActivities('F5', 'Flush') +
        renderUnassignedActivitiesForPhase('F5') +
      '</div>'
    );
  }

  function renderF7Phase() {
    const doneToday = hasTodayPhaseActivity('F7', 'Kompenzace');
    const f7Mode = (TOS._workoutUI && TOS._workoutUI.f7Mode === 'express') ? 'express' : 'full';
    const proto = TOS.timers.getF7Protocol(f7Mode);
    const stepSecMap = {};
    (proto.phases || []).forEach(function (ph) {
      stepSecMap[ph.stepNum] = (stepSecMap[ph.stepNum] || 0) + (ph.sec || 0);
    });
    const big3DoneToday = (TOS.state.data.big3Dates || []).indexOf(TOS.todayISO()) !== -1;

    const stepsHtml = TOS.timers.F7_STEPS_META.map(function (st) {
      if (f7Mode === 'express' && st.skippedInExpress) {
        return '<div class="f7-step-item f7-step-skipped">' +
          '<div class="row" style="align-items:flex-start;gap:8px;min-width:0">' +
            '<span class="f7-step-num tabular">' + st.stepNum + '</span>' +
            '<div style="min-width:0">' +
              '<div class="f7-step-title">' + TOS.esc(st.title) + '</div>' +
              '<div class="small muted">Vynecháno v Expresní verzi</div>' +
            '</div>' +
          '</div>' +
          '<span class="badge" style="flex:0 0 auto">Vynecháno</span>' +
        '</div>';
      }
      const dose = f7Mode === 'express' ? st.expressDose : st.fullDose;
      const sec = stepSecMap[st.stepNum] || 0;
      return '<div class="f7-step-item">' +
        '<div class="row" style="align-items:flex-start;gap:8px;min-width:0">' +
          '<span class="f7-step-num tabular">' + st.stepNum + '</span>' +
          '<div style="min-width:0">' +
            '<div class="f7-step-title">' + TOS.esc(st.title) + '</div>' +
            '<div class="small muted">' + TOS.esc(dose) + '</div>' +
          '</div>' +
        '</div>' +
        '<span class="small muted tabular" style="flex:0 0 auto;white-space:nowrap;font-weight:700">' + TOS.timers.formatMMSS(sec) + '</span>' +
      '</div>';
    }).join('');

    const bioHtml = TOS.timers.F7_STEPS_META.map(function (st) {
      const skippedNote = (f7Mode === 'express' && st.skippedInExpress) ? ' <span class="muted">(v Expresní vynecháno)</span>' : '';
      return '<div><strong>' + st.stepNum + '. ' + TOS.esc(st.title) + ':</strong>' + skippedNote + ' ' + TOS.esc(st.biomechanics) + '</div>';
    }).join('');

    return (
      '<div id="iv-timer-box"></div>' +
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px">' +
          '<h3 class="card-title">F7 — Celotělová kompenzace</h3>' +
          '<div class="row" style="gap:6px;flex-shrink:0">' +
            '<span class="badge badge-blue tabular">' + TOS.timers.formatMMSS(proto.totalSec) + '</span>' +
            (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') +
          '</div>' +
        '</div>' +
        renderWeekDoneBanner('F7', 'Kompenzace') +
        '<div class="f7-mode-row">' +
          '<button type="button" class="chip ' + (f7Mode === 'full' ? 'active' : '') + '" data-f7-mode="full" data-f7-label="Plná (19:40)">Plná (19:40)</button>' +
          '<button type="button" class="chip ' + (f7Mode === 'express' ? 'active' : '') + '" data-f7-mode="express" data-f7-label="Expresní (14:10)">Expresní (14:10)</button>' +
        '</div>' +
        (TOS.state.settings.showBig3
          ? (big3DoneToday
            ? '<div class="f7-big3-banner f7-big3-ok">✓ McGill Big 3 dnes hotovo — připraveno na kompenzaci.</div>'
            : '<div class="f7-big3-banner f7-big3-warn">Pořadí: McGill Big 3 dělej odděleně přes den (10:00–17:00) nebo PŘED kompenzací — nikdy až po ní.</div>')
          : '') +
        '<div class="grid-2">' +
          '<button type="button" id="btn-start-f7" class="btn btn-primary">▶ Spustit (' + TOS.timers.formatMMSS(proto.totalSec) + ')</button>' +
          '<button type="button" id="btn-quick-log-f7" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + '">' + (doneToday ? '+ Zapsat znovu (' : '✓ Zapsat F7 (') + proto.durationMin + '\u00A0min)</button>' +
        '</div>' +
        (f7Mode === 'express'
          ? '<div class="f7-express-note small muted">Expresní verze: vynechány Wall Slides (krok 4), PNF zkráceno na 2 cykly.</div>'
          : '') +
        '<div class="f7-steps-list">' + stepsHtml + '</div>' +
        '<details class="f7-bio-details">' +
          '<summary>Biomechanika a zásady kroků 1–8</summary>' +
          '<div class="f7-bio-list">' + bioHtml + '</div>' +
        '</details>' +
        renderTodayPhaseActivities('F7', 'Kompenzace') +
        renderUnassignedActivitiesForPhase('F7') +
      '</div>'
    );
  }

  function renderCnsReadinessCardHtml(phaseCode, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const w = TOS.state.data.latestWellness;
    const rd = TOS.state.ui.readiness || 'full';
    const isManual = !!TOS.state.ui.readinessManualOverride;
    const isCollapsed = !!TOS.state.ui.cnsCardCollapsed;
    const todayIso = TOS.todayISO();
    const hasIcuCreds = !!(TOS.state.settings.apiUrl && TOS.state.settings.apiToken);
    const wHrvDate = w ? (w.hrvDate || w.date || '') : '';
    const wHrvAge = wHrvDate ? TOS.daysBetween(wHrvDate, todayIso) : null;
    const canAutoFromW = !!(w && w.cnsStatus && (wHrvAge === null || (wHrvAge >= 0 && wHrvAge <= 2)));
    const suppressHint = !!(o.isAllDone || (phaseCode && TOS.isPhaseFinishedToday && TOS.isPhaseFinishedToday(phaseCode)));
    const ctxHint = (!suppressHint && phaseCode && TOS.getContextualReadinessHint)
      ? TOS.getContextualReadinessHint(phaseCode, { isAllDone: !!o.isAllDone, excludeTodaySplit: o.activeSplitName || '' })
      : null;
    const ctxHintHtml = ctxHint
      ? ('<div class="cns-context-hint cns-ctx-' + ctxHint.level + '">' + TOS.esc(ctxHint.text) + '</div>')
      : '';

    const rdButtonsHtml =
      '<div class="row-between" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">' +
        '<span class="small muted" style="font-weight:600">Připravenost' + (isManual ? ' (ruční)' : (w ? ' (auto)' : '')) + ':</span>' +
        '<div class="row" style="gap:5px">' +
          '<button type="button" class="btn btn-sm ' + (rd === 'full' ? 'btn-green' : '') + '" data-rd="full">Plná</button>' +
          '<button type="button" class="btn btn-sm ' + (rd === 'mild' ? 'btn-gold' : '') + '" data-rd="mild">Mírná</button>' +
          '<button type="button" class="btn btn-sm ' + (rd === 'high' ? 'btn-danger' : '') + '" data-rd="high">Únava</button>' +
          (isManual && canAutoFromW ? '<button type="button" class="btn btn-sm btn-ghost" id="btn-rd-auto" title="Vrátit automaticky z Intervals.icu">Auto</button>' : '') +
        '</div>' +
      '</div>';

    const rdLabel = rd === 'full' ? 'Plná' : (rd === 'mild' ? 'Mírná' : 'Únava');
    const manualMetaMap = {
      full: { status: 'green', color: 'var(--green)', badgeCls: 'badge-green', label: 'Ruční: Plná připravenost', guidance: 'Ruční přepis: Plná připravenost — standardní HIT objem i intenzita.' },
      mild: { status: 'amber', color: 'var(--gold)', badgeCls: 'badge-gold', label: 'Ruční: Mírná únava', guidance: 'Ruční přepis: Mírná únava — hlídej RIR 1–2 a kvalitu techniky.' },
      high: { status: 'red', color: 'var(--red)', badgeCls: 'badge-red', label: 'Ruční: Únava', guidance: 'Ruční přepis: Zvýšená únava — zvaž vynechat Back-off série a držet RIR 2.' }
    };
    const showBig3 = !!(TOS.state.settings && TOS.state.settings.showBig3);
    const big3PillHtml = (showBig3 && typeof TOS.renderBig3StatusPillHtml === 'function') ? TOS.renderBig3StatusPillHtml() : '';

    if (!w) {
      const mInfo = isManual ? manualMetaMap[rd] : null;
      const dotCol = mInfo ? mInfo.color : 'var(--text-muted)';
      const pillCls = mInfo ? (' status-pill-cns cns-' + mInfo.status) : '';
      const cnsPill =
        '<div class="status-pill' + pillCls + '" style="' + (hasIcuCreds ? 'padding:2px 6px 2px 10px;justify-content:space-between' : '') + '">' +
          '<button type="button" class="status-pill-link" id="btn-cns-toggle" aria-label="Rozbalit připravenost">' +
            '<span class="cns-dot" style="background:' + dotCol + '"></span>' +
            '<span>CNS • ' + rdLabel + (isCollapsed ? ' ▾' : ' ▴') + '</span>' +
          '</button>' +
          (hasIcuCreds ? '<button type="button" class="status-pill-sync" id="btn-cns-quick-intervals" title="Stáhnout data z Intervals.icu">↻</button>' : '') +
        '</div>';
      const stripHtml = '<div class="status-strip">' + cnsPill + big3PillHtml + '</div>';
      if (isCollapsed) return stripHtml + ctxHintHtml;
      return stripHtml +
        '<div class="card cns-card" style="padding:10px 12px">' +
          '<div class="row-between" style="gap:8px">' +
            '<div class="small muted"><strong>CNS & Readiness (Intervals.icu):</strong> zatím bez dat</div>' +
            (hasIcuCreds
              ? '<button type="button" class="btn btn-sm btn-ghost" id="btn-cns-card-sync">↻ Načíst Intervals</button>'
              : '<button type="button" class="btn btn-sm btn-ghost" id="btn-cns-open-sync">Nastavit Sync</button>') +
          '</div>' +
          ctxHintHtml +
          rdButtonsHtml +
        '</div>';
    }

    const baseMeta = TOS.getCnsMeta(w.cnsStatus);
    const meta = isManual && manualMetaMap[rd] ? manualMetaMap[rd] : baseMeta;
    const hrvVal = TOS.toNum(w.hrv);
    const deltaPct = w.hrvDeltaPct !== null && w.hrvDeltaPct !== undefined && w.hrvDeltaPct !== ''
      ? Math.round(TOS.toNum(w.hrvDeltaPct))
      : null;
    const deltaHtml = deltaPct !== null
      ? (' <span style="font-size:12px;color:' + (deltaPct >= 0 ? 'var(--green)' : (deltaPct <= -8 ? 'var(--red)' : 'var(--gold)')) + '">(' + (deltaPct >= 0 ? '+' : '') + deltaPct + ' %)</span>')
      : '';
    const rhrVal = TOS.toNum(w.rhr);
    const rhrDeltaBpm = (w.rhrDeltaBpm !== null && w.rhrDeltaBpm !== undefined && w.rhrDeltaBpm !== '')
      ? TOS.round1(TOS.toNum(w.rhrDeltaBpm))
      : null;
    const rhrDeltaHtml = (rhrDeltaBpm !== null && rhrDeltaBpm >= 3)
      ? (' <span style="font-size:12px;color:' + (rhrDeltaBpm >= 5 ? 'var(--red)' : 'var(--gold)') + '">(+' + TOS.fmtCZ(rhrDeltaBpm, 1) + '\u00A0bpm)</span>')
      : '';
    const hrvBaseLbl = TOS.toNum(w.hrv28dAvg) > 0
      ? ('28d Ø ' + Math.round(TOS.toNum(w.hrv28dAvg)) + ' ms')
      : (TOS.toNum(w.hrv7dAvg) > 0 ? ('7d Ø ' + Math.round(TOS.toNum(w.hrv7dAvg)) + ' ms') : '');
    const reasonsHtml = (!isManual && Array.isArray(w.cnsReasons) && w.cnsReasons.length > 0)
      ? '<div class="small muted tabular" style="margin-top:8px"><strong>Signály:</strong> ' + TOS.esc(w.cnsReasons.join(' • ')) + '</div>'
      : '';
    const sleepH = TOS.toNum(w.sleepHours);
    const sleepSc = TOS.toNum(w.sleepScore);
    const tsbVal = w.tsb !== null && w.tsb !== undefined && w.tsb !== '' ? Math.round(TOS.toNum(w.tsb)) : null;
    const ctlVal = TOS.toNum(w.ctl);
    const atlVal = TOS.toNum(w.atl);
    const tsbColor = tsbVal === null ? 'var(--text)' : (tsbVal >= 0 ? 'var(--green)' : (tsbVal < -20 ? 'var(--red)' : 'var(--gold)'));

    const lastSyncMs = TOS.state.ui.lastSyncAt ? Date.parse(TOS.state.ui.lastSyncAt) : 0;
    const isStaleIntervals = !!(hasIcuCreds &&
      ((w.date && w.date < todayIso) || hrvVal <= 0 || (lastSyncMs && (Date.now() - lastSyncMs) > 6 * 3600000)));

    const extraWellnessHint = (!showBig3 && sleepH > 0)
      ? ('<span class="cns-pill-ctx tabular">Spánek\u00A0' + TOS.fmtCZ(sleepH, 1) + '\u00A0h</span>')
      : ((!showBig3 && deltaPct !== null)
        ? ('<span class="cns-pill-ctx tabular">HRV\u00A0' + (deltaPct >= 0 ? '+' : '') + deltaPct + '\u00A0%</span>')
        : '');
    const cnsPillHtml =
      '<div class="status-pill status-pill-cns cns-' + meta.status + '">' +
        '<button type="button" class="status-pill-link" id="btn-cns-toggle" aria-label="Rozbalit CNS a připravenost">' +
          '<span class="cns-dot" style="background:' + meta.color + '"></span>' +
          '<span class="tabular"><strong>CNS</strong>' + (hrvVal > 0 ? (' ' + Math.round(hrvVal) + '\u00A0ms') : '') + ' • ' + rdLabel + (isCollapsed ? ' ▾' : ' ▴') + '</span>' +
          extraWellnessHint +
        '</button>' +
        (isStaleIntervals ? '<button type="button" class="status-pill-sync" id="btn-cns-quick-intervals" title="Stáhnout dnešní data z Intervals.icu">↻</button>' : '') +
      '</div>';

    const statusStripHtml = '<div class="status-strip">' + cnsPillHtml + big3PillHtml + '</div>';
    if (isCollapsed) return statusStripHtml + ctxHintHtml;

    let plateauCount = 0;
    const seenPlateauKeys = new Set();
    ['F1', 'F3', 'F6'].forEach(function (ph) {
      TOS.getPlanSlotsForPhase(ph).forEach(function (sl) {
        if (!sl || !sl.slotId) return;
        const exId = TOS.getActiveExerciseIdForSlot(sl);
        const ex = TOS.getCatalogById(exId);
        if (!ex) return;
        const gName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || '');
        const mk = TOS.computeMachineKey(ex.resistanceType, gName, ex.name);
        if (!mk || seenPlateauKeys.has(mk)) return;
        seenPlateauKeys.add(mk);
        if (TOS.detectExercisePlateau(mk).isPlateau) plateauCount++;
      });
    });
    const rampRate = (w.rampRate !== null && w.rampRate !== undefined && w.rampRate !== '') ? TOS.toNum(w.rampRate) : null;
    const deloadReasons = [];
    if (plateauCount >= 3) deloadReasons.push('stagnace u ' + plateauCount + ' cviků');
    if (tsbVal !== null && tsbVal <= -15 && rampRate !== null && rampRate > 5) {
      deloadReasons.push('TSB ' + tsbVal + ' + RampRate +' + TOS.fmtCZ(rampRate, 1));
    }
    const deloadTipHtml = deloadReasons.length
      ? ('<div class="setup-box" style="margin-top:8px;margin-bottom:0;border-left-color:var(--gold)">' +
          '<strong>Zvážit deload týden:</strong> ' + TOS.esc(deloadReasons.join(' • ')) +
          ' — doporučeno 1 týden −30 % objemu (vynechat Back-off série).' +
        '</div>')
      : '';

    return statusStripHtml +
      '<div class="card cns-card cns-' + meta.status + '">' +
        '<div class="row-between" style="gap:6px;margin-bottom:4px">' +
          '<button type="button" class="phase-a-toggle" id="btn-cns-toggle-card" aria-label="Sbalit CNS a připravenost" style="flex:1">' +
            '<div class="row-wrap" style="gap:6px">' +
              '<span class="cns-dot" style="background:' + meta.color + '"></span>' +
              '<strong style="font-size:14px">CNS & Readiness</strong>' +
              '<span class="badge ' + meta.badgeCls + '">' + TOS.esc(meta.label) + '</span>' +
            '</div>' +
            '<span class="small muted tabular">' + TOS.formatDateShortCZ(w.date || w.hrvDate) + ' ▴</span>' +
          '</button>' +
          (hasIcuCreds ? '<button type="button" class="status-pill-sync" id="btn-cns-card-sync" title="Obnovit z Intervals.icu">↻</button>' : '') +
        '</div>' +
        '<div class="cns-metrics">' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">HRV</div>' +
            '<div class="cns-val">' + (hrvVal > 0 ? (Math.round(hrvVal) + ' ms') : '—') + deltaHtml + '</div>' +
            (hrvBaseLbl ? '<div class="cns-sub tabular">' + TOS.esc(hrvBaseLbl) + '</div>' : '') +
          '</div>' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">RHR</div>' +
            '<div class="cns-val">' + (rhrVal > 0 ? (Math.round(rhrVal) + '\u00A0bpm') : '—') + rhrDeltaHtml + '</div>' +
            (TOS.toNum(w.weight) > 0 ? '<div class="cns-sub tabular">' + TOS.fmtCZ(TOS.toNum(w.weight), 1) + '\u00A0kg</div>' : '') +
          '</div>' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">Spánek</div>' +
            '<div class="cns-val">' + (sleepH > 0 ? (TOS.fmtCZ(sleepH, 1) + '\u00A0h') : '—') + '</div>' +
            (sleepSc > 0 ? '<div class="cns-sub tabular">Skóre ' + Math.round(sleepSc) + '</div>' : '') +
          '</div>' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">Forma (TSB)</div>' +
            '<div class="cns-val" style="color:' + tsbColor + '">' + (tsbVal !== null ? ((tsbVal > 0 ? '+' : '') + tsbVal) : '—') + '</div>' +
            ((ctlVal > 0 || atlVal > 0) ? '<div class="cns-sub tabular">CTL ' + Math.round(ctlVal) + ' • ATL ' + Math.round(atlVal) + '</div>' : '') +
          '</div>' +
        '</div>' +
        reasonsHtml +
        '<div class="cns-guidance cns-' + meta.status + '">' + TOS.esc(meta.guidance) + '</div>' +
        ctxHintHtml +
        deloadTipHtml +
        rdButtonsHtml +
      '</div>';
  }

  /* ==================== HLAVNÍ RENDER ZÁLOŽKY DNES ==================== */

  function renderWorkout(container) {
    resetF7ModeArming();
    const prevScrollY = window.scrollY || window.pageYOffset || 0;
    // Uložit případné rozdělané hodnoty inline loggerů před přepisem DOMu (např. po RAMP kliku nebo background auto-syncu)
    container.querySelectorAll('.inline-logger[data-il-dirty="1"]').forEach(function (row) {
      saveInlineDraftFromRow(row);
    });

    TOS.ensureTodayReadiness();
    const schedule = TOS.state.data.schedule;
    const idx = Math.max(0, Math.min(schedule.length - 1, TOS.state.ui.currentPhaseIdx || 0));
    if (TOS._workoutUI._lastPhaseIdx !== undefined && TOS._workoutUI._lastPhaseIdx !== idx) {
      TOS._workoutUI.doneDrawerOpen = false;
      TOS._workoutUI.doneDrawerClosedOnAllDone = false;
      TOS._workoutUI._pendingTransition = null;
      TOS._workoutUI._scrollToDoneDrawer = false;
    }
    TOS._workoutUI._lastPhaseIdx = idx;
    const phase = schedule[idx] || schedule[0];
    const phaseCode = TOS.phaseIdxToCode(idx);
    const splitKey = TOS.phaseIdxToSplitKey(idx);
    const suggestion = TOS.getSuggestedNextPhase();
    const doneThisWeek = TOS.getCompletedPhasesThisWeek();
    const skippedThisWeek = TOS.getSkippedPhasesThisWeek();

    let html = '';

    // Chytrý návrh dnešní fáze (pokud uživatel kouká na jinou, než která logicky následuje po posledním tréninku)
    const hideSugForFinishedCurrent = !!(suggestion && suggestion.daysAgo === 0 && suggestion.isLatestDoneToday && idx === suggestion.lastPhaseIdx);
    if (suggestion && !hideSugForFinishedCurrent && suggestion.nextPhaseIdx !== idx && suggestion.daysAgo !== null && suggestion.daysAgo <= 7) {
      const sugPhase = schedule[suggestion.nextPhaseIdx];
      if (sugPhase) {
        const sugPrefix = (suggestion.daysAgo === 0 && suggestion.isLatestDoneToday)
          ? ('Dnes splněno: <strong>' + TOS.esc(suggestion.lastLabel) + '</strong>')
          : ('Naposledy: <strong>' + TOS.esc(suggestion.lastLabel) + '</strong> (' + (suggestion.daysAgo === 0 ? 'dnes' : (suggestion.daysAgo === 1 ? 'včera' : ('před ' + suggestion.daysAgo + ' dny'))) + ')');
        html +=
          '<div class="suggest-banner">' +
            '<span style="min-width:0;flex:1 1 180px">' + sugPrefix + ' → na řadě <strong>F' + (suggestion.nextPhaseIdx + 1) + '</strong></span>' +
            '<div class="row" style="gap:6px;flex-shrink:0">' +
              '<button type="button" class="btn btn-sm btn-primary" id="btn-accept-sug">Přepnout</button>' +
            '</div>' +
          '</div>';
      }
    }
    if (suggestion && suggestion.overdueStrengthPhase && suggestion.overdueStrengthPhase.phaseIdx !== idx) {
      const ov = suggestion.overdueStrengthPhase;
      const ovDaysTxt = ov.daysAgo === 1 ? '1 den' : (ov.daysAgo >= 2 && ov.daysAgo <= 4 ? (ov.daysAgo + ' dny') : (ov.daysAgo + ' dní'));
      html +=
        '<div class="suggest-banner" style="border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.08)">' +
          '<span style="min-width:0;flex:1 1 180px">⚠ <strong>' + TOS.esc(ov.code) + '</strong> necvičena ' + ovDaysTxt + '</span>' +
          '<div class="row" style="gap:6px;flex-shrink:0">' +
            '<button type="button" class="btn btn-sm btn-gold" id="btn-accept-overdue" style="min-height:36px">Přepnout</button>' +
          '</div>' +
        '</div>';
    }

    // 1. Pás výběru fáze F1–F7 (s fajfkou splněných, šipkou přeskočených a indikátorem stáří >= 10d)
    const weeklyOverview = TOS.getWeeklyPhaseOverview ? TOS.getWeeklyPhaseOverview() : null;
    html += '<div class="scroll-strip">';
    schedule.forEach(function (ph, i) {
      const code = 'F' + (i + 1);
      const isDoneWk = doneThisWeek.has(code);
      const isSkippedWk = !isDoneWk && skippedThisWeek.has(code);
      const ageDays = (!isDoneWk && weeklyOverview && weeklyOverview.daysSinceByPhase && Object.prototype.hasOwnProperty.call(weeklyOverview.daysSinceByPhase, code))
        ? weeklyOverview.daysSinceByPhase[code]
        : null;
      const isOverdueChip = ageDays !== null && ageDays >= 10;
      html += '<button type="button" class="chip ' + (i === idx ? 'active' : '') + (isDoneWk ? ' phase-done' : (isSkippedWk ? ' phase-skipped' : '')) + (isOverdueChip ? ' phase-overdue' : '') + '" data-phase-idx="' + i + '">' +
        code + ' • ' + TOS.esc(ph.unit) + (isDoneWk ? ' ✓' : (isSkippedWk ? ' ↷' : '')) +
        (isOverdueChip ? (' <span class="phase-age-badge tabular">' + ageDays + 'd</span>') : '') +
      '</button>';
    });
    html += '</div>';

    // 2. Kompaktní sloučená hlavička fáze + průběh tréninku (u silových fází F1/F3/F6)
    let phaseProgHtml = '';
    const strengthModel = splitKey ? buildStrengthPhaseModel(phaseCode, splitKey) : null;
    if (strengthModel) {
      const totalPlannedEx = strengthModel.totalExCount;
      const doneExCount = strengthModel.doneIndividualCount;
      const totalPlannedSets = strengthModel.totalPlannedSets;
      const todayLogsCount = strengthModel.todayLogs.length;
      const todayTonnage = strengthModel.todayTonnage;
      const todayUniquePRs = strengthModel.todayUniquePRs;
      const progPct = totalPlannedSets > 0
        ? Math.min(100, Math.round((todayLogsCount / totalPlannedSets) * 100))
        : (totalPlannedEx > 0 && doneExCount >= totalPlannedEx ? 100 : 0);
      const liveDurMin = todayLogsCount > 0 ? TOS.getSessionDurationMin(strengthModel.today, true) : 0;

      if (totalPlannedEx > 0 || todayLogsCount > 0) {
        const isAllDoneHdr = totalPlannedEx > 0 && strengthModel.doneUnits.length > 0 && strengthModel.activeUnits.length === 0 && strengthModel.todoUnits.length === 0;
        const drawerOpen = isAllDoneHdr
          ? !(TOS._workoutUI && TOS._workoutUI.doneDrawerClosedOnAllDone)
          : !!(TOS._workoutUI && TOS._workoutUI.doneDrawerOpen);
        const doneSummaryHtml = strengthModel.doneUnits.length > 0
          ? ('<button type="button" class="done-filter-chip' + (drawerOpen ? ' active' : '') + '" data-toggle-done-drawer-chip="1" data-all-done="' + (isAllDoneHdr ? '1' : '0') + '" aria-expanded="' + (drawerOpen ? 'true' : 'false') + '" title="' + (drawerOpen ? 'Sbalit šuplík odcvičených cviků' : 'Rozbalit šuplík odcvičených cviků') + '">' +
              doneExCount + '/' + Math.max(doneExCount, totalPlannedEx) + ' hotovo ' + (drawerOpen ? '▴' : '▾') +
            '</button>')
          : ('<span class="muted">' + doneExCount + '/' + Math.max(doneExCount, totalPlannedEx) + ' hotovo</span>');
        phaseProgHtml =
          '<div class="row-between small tabular" style="margin-top:6px;margin-bottom:4px;gap:8px;flex-wrap:wrap">' +
            '<div class="row" style="gap:6px;flex-wrap:wrap">' +
              doneSummaryHtml +
              '<span class="muted">' + todayLogsCount + (totalPlannedSets > 0 ? ('/' + totalPlannedSets) : '') + ' sér.' + (liveDurMin > 0 ? (' • ⏱ ' + liveDurMin + ' min') : '') + '</span>' +
            '</div>' +
            '<span style="color:var(--green);font-weight:700">' + Math.round(todayTonnage).toLocaleString('cs-CZ') + ' kg' + (todayUniquePRs > 0 ? (' • ' + todayUniquePRs + ' PR') : '') + '</span>' +
          '</div>' +
          '<div class="hbar-track" style="height:4px"><div class="hbar-fill" style="width:' + progPct + '%;background:' + (progPct >= 100 ? 'var(--green)' : 'var(--accent)') + '"></div></div>';
      }
    }

    const activePhaseMeta = splitKey && TOS.getPhaseSplitMeta ? TOS.getPhaseSplitMeta(phaseCode) : null;
    const dailySplitOvId = (splitKey && TOS.getDailySplitOverride) ? TOS.getDailySplitOverride(phaseCode) : '';
    const isDailySplitOv = !!(dailySplitOvId && activePhaseMeta && activePhaseMeta.isDailyOverride);
    const phaseTitleText = (activePhaseMeta && (activePhaseMeta.hasCustomSplits || isDailySplitOv) && activePhaseMeta.splitName)
      ? activePhaseMeta.splitName
      : phase.focus;
    const isCurDone = doneThisWeek.has(phaseCode);
    const isCurSkipped = !isCurDone && skippedThisWeek.has(phaseCode);
    const phaseSkipActionHtml = !isCurDone
      ? (isCurSkipped
        ? '<button type="button" id="btn-phase-unskip" class="btn btn-sm btn-gold" style="min-height:36px;padding:4px 9px;font-size:12px;white-space:nowrap">Vrátit fázi</button>'
        : '<button type="button" id="btn-phase-skip" class="btn btn-sm btn-ghost" style="min-height:36px;padding:4px 9px;font-size:12px;white-space:nowrap" title="Přeskočit tuto fázi pro tento týden">Přeskočit →</button>')
      : '';
    const switchSplitBtnHtml = splitKey
      ? '<button type="button" id="btn-switch-split" class="btn btn-sm btn-ghost" style="min-height:36px;padding:4px 9px;font-size:12px;white-space:nowrap" title="Přepnout split jen pro dnešek nebo trvale">⇄ Split</button>'
      : '';
    const dailyOvChipHtml = isDailySplitOv
      ? '<button type="button" id="btn-clear-daily-split" class="daily-override-chip" title="Zrušit jednorázový split a vrátit výchozí">Jen dnes ×</button>'
      : '';

    const isStrengthAllDone = !!(strengthModel && strengthModel.items.length > 0 && strengthModel.doneUnits.length > 0 && strengthModel.activeUnits.length === 0 && strengthModel.todoUnits.length === 0);
    const isStrengthFinishedToday = !!(splitKey && TOS.isPhaseFinishedToday && TOS.isPhaseFinishedToday(phaseCode));
    const wkStrCnt = weeklyOverview ? weeklyOverview.strengthDoneCount : 0;
    const wkEndCnt = weeklyOverview ? weeklyOverview.enduranceDoneCount : 0;
    const weeklyBarHtml =
      '<button type="button" id="btn-week-bar-cal" class="phase-week-bar phase-week-bar-btn tabular" title="Otevřít Kalendář">' +
        '<span class="muted">Týden:</span>' +
        '<span class="' + (wkStrCnt >= 3 ? 'week-ok' : 'muted') + '">Síla\u00A0' + wkStrCnt + '/3</span>' +
        '<span class="muted">•</span>' +
        '<span class="' + (wkEndCnt >= 2 ? 'week-ok' : 'muted') + '">Vytrv.\u00A0' + wkEndCnt + '/2</span>' +
        '<span class="muted" style="margin-left:2px;font-size:11px">→</span>' +
      '</button>';

    html +=
      '<div class="phase-header-bar">' +
        '<div class="row-between" style="gap:8px;align-items:center">' +
          '<div class="row-wrap" style="gap:6px;min-width:0;flex:1 1 auto;align-items:center">' +
            '<h2 class="card-title" style="font-size:15.5px;min-width:0;word-break:break-word">' + TOS.esc(phaseTitleText) + '</h2>' +
            dailyOvChipHtml +
          '</div>' +
          '<div class="row" style="gap:6px;flex-shrink:0">' +
            (isStrengthAllDone && isStrengthFinishedToday ? '<button type="button" class="btn btn-sm btn-ghost workout-summary-btn" data-open-today-summary="1">Souhrn</button>' : '') +
            (!splitKey ? phaseSkipActionHtml : '') +
            (phase.context ? '<button type="button" id="btn-phase-ctx-toggle" class="phase-info-btn" title="Kontext fáze" aria-label="Kontext fáze">ⓘ</button>' : '') +
          '</div>' +
        '</div>' +
        weeklyBarHtml +
        (splitKey ? (
          '<div class="phase-header-actions">' +
            switchSplitBtnHtml +
            phaseSkipActionHtml +
          '</div>'
        ) : '') +
        (phase.context && local.phaseContextOpen ? '<p class="small muted" style="margin:6px 0 0">' + TOS.esc(phase.context) + '</p>' : '') +
        phaseProgHtml +
      '</div>';

    // 2b. Lišta stavu (CNS + volitelně McGill Big 3) + kontextový hint + případně rozbalená karta CNS
    const activeSplitName = splitKey ? ((TOS.getActiveSplitLogName && TOS.getActiveSplitLogName(phaseCode)) || splitKey) : '';
    html += renderCnsReadinessCardHtml(phaseCode, { isAllDone: isStrengthAllDone, activeSplitName: activeSplitName });

    // 3. Obsah podle typu fáze
    if (splitKey) {
      html += renderStrengthPhase(idx, phaseCode, splitKey, strengthModel);
    } else if (idx === 1) {
      html += renderF2Phase();
    } else if (idx === 3) {
      html += renderF4Phase();
    } else if (idx === 4) {
      html += renderF5Phase();
    } else {
      html += renderF7Phase();
    }

    container.innerHTML = html;
    TOS.timers.updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();

    // Odscrollovat aktivní čip fáze F1-F7 vodorovně do středu lišty bez zásahu do vertikálního scrollu
    const activePhaseChip = container.querySelector('.scroll-strip .chip.active[data-phase-idx]');
    if (activePhaseChip) TOS.centerChipHorizontally(activePhaseChip);
    if (resetScrollNextRender) {
      resetScrollNextRender = false;
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (prevScrollY > 0) {
      window.scrollTo({ top: prevScrollY, behavior: 'instant' });
    }

    // Plynulý scroll a vizuální impulz při přechodech mezi 3 zónami
    if (TOS._workoutUI._scrollToDoneDrawer) {
      TOS._workoutUI._scrollToDoneDrawer = false;
      const drawerEl = container.querySelector('#workout-done-drawer');
      if (drawerEl && typeof drawerEl.scrollIntoView === 'function') {
        requestAnimationFrame(function () {
          drawerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    }
    if (TOS._workoutUI._pendingTransition && strengthModel && TOS._workoutUI._pendingTransition.phaseCode === phaseCode) {
      const tr = TOS._workoutUI._pendingTransition;
      TOS._workoutUI._pendingTransition = null;
      const afterRef = lookupUnitZone(strengthModel.zoneMap, tr);
      const newZone = afterRef ? afterRef.zone : '';
      if (tr.prevZone === 'todo' && newZone === 'active') {
        const activeZoneEl = container.querySelector('#workout-active-zone');
        if (activeZoneEl && typeof activeZoneEl.scrollIntoView === 'function') {
          requestAnimationFrame(function () {
            activeZoneEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      } else if (tr.prevZone !== 'done' && newZone === 'done') {
        const drawerToggleEl = container.querySelector('.done-drawer-toggle');
        if (drawerToggleEl) {
          drawerToggleEl.classList.remove('just-updated');
          void drawerToggleEl.offsetWidth;
          drawerToggleEl.classList.add('just-updated');
          if (donePulseTimer) clearTimeout(donePulseTimer);
          donePulseTimer = setTimeout(function () {
            drawerToggleEl.classList.remove('just-updated');
            donePulseTimer = null;
          }, 1250);
        }
      }
    }

    function updateInlinePlatesHint(row) {
      if (!row || row.dataset.showPlates !== '1') return;
      const ck = row.dataset.ilCard;
      const platesEl = ck ? container.querySelector('[data-il-plates="' + ck.replace(/"/g, '\\"') + '"]') : null;
      if (!platesEl) return;
      const wIn = row.querySelector('.il-w');
      const w = wIn ? Math.max(0, TOS.toNum(wIn.value)) : 0;
      if (w > 20) {
        const pl = TOS.calcBarbellPlates(w, 20);
        platesEl.textContent = '🏋️ Na stranu (20\u00A0kg osa): ' + (pl.plates.map(function (it) { return it.count + '×' + TOS.fmtCZ(it.weight, 2); }).join(' + ') || '—') +
          (pl.remainder > 0 ? (' (+' + TOS.fmtCZ(pl.remainder, 2) + '\u00A0kg)') : '');
        platesEl.style.display = '';
      } else {
        platesEl.textContent = '';
        platesEl.style.display = 'none';
      }
    }

    function syncDpChipText(row) {
      if (!row) return;
      const ck = row.dataset.ilCard;
      if (!ck) return;
      const dpBtn = container.querySelector('[data-il-dp][data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
      if (!dpBtn) return;
      const strongEl = dpBtn.querySelector('strong');
      if (!strongEl) return;
      const wIn = row.querySelector('.il-w');
      const rIn = row.querySelector('.il-r');
      const curW = wIn ? TOS.toNum(wIn.value) : 0;
      const curR = rIn ? Math.round(TOS.toNum(rIn.value)) : 0;
      const matches = row.dataset.ilType !== 'Back-off Set' &&
        curW === TOS.toNum(dpBtn.dataset.dpW) &&
        curR === Math.round(TOS.toNum(dpBtn.dataset.dpR));
      strongEl.textContent = matches ? (dpBtn.dataset.dpShort || dpBtn.dataset.dpFull || '') : (dpBtn.dataset.dpFull || '');
    }

    // Obnovit rozdělané hodnoty inline loggerů
    Object.keys(TOS._workoutUI.drafts).forEach(function (ck) {
      const dr = TOS._workoutUI.drafts[ck];
      const row = container.querySelector('.inline-logger[data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
      if (!row || !dr) return;
      row.dataset.ilDirty = '1';
      row.dataset.ilType = dr.type || 'Top Set';
      const tBtn = row.querySelector('[data-il-toggle-type]');
      if (tBtn) {
        const isBo = row.dataset.ilType === 'Back-off Set';
        tBtn.textContent = isBo ? 'BO' : 'Top';
        tBtn.className = 'badge ' + (isBo ? 'badge-blue' : 'badge-gold') + ' il-type-badge';
      }
      const wIn = row.querySelector('.il-w');
      const rIn = row.querySelector('.il-r');
      const rirBtn = row.querySelector('.il-rir');
      if (wIn && dr.w !== undefined) wIn.value = dr.w;
      if (rIn && dr.r !== undefined) rIn.value = dr.r;
      if (rirBtn && dr.rir !== undefined) setInlineRirBtn(rirBtn, dr.rir);
      updateInlinePlatesHint(row);
      syncDpChipText(row);
    });

    // ==================== EVENT LISTENERS ====================
    const cnsSyncBtn = container.querySelector('#btn-cns-open-sync');
    if (cnsSyncBtn) {
      cnsSyncBtn.addEventListener('click', function () {
        TOS.switchTab('settings');
      });
    }

    const weekBarCalBtn = container.querySelector('#btn-week-bar-cal');
    if (weekBarCalBtn) {
      weekBarCalBtn.addEventListener('click', function () {
        TOS.switchTab('calendar');
      });
    }

    container.querySelectorAll('[data-plateau-tip]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.plateauTip;
        TOS._workoutUI.openPlateauCardKey = TOS._workoutUI.openPlateauCardKey === ck ? '' : ck;
        renderWorkout(container);
      });
    });

    container.querySelectorAll('[data-toggle-tech]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.toggleTech;
        if (!ck) return;
        if (!TOS._workoutUI.expandedTechCards) TOS._workoutUI.expandedTechCards = {};
        if (TOS._workoutUI.expandedTechCards[ck]) delete TOS._workoutUI.expandedTechCards[ck];
        else TOS._workoutUI.expandedTechCards[ck] = true;
        renderWorkout(container);
      });
    });

    const phaseCtxBtn = container.querySelector('#btn-phase-ctx-toggle');
    if (phaseCtxBtn) {
      phaseCtxBtn.addEventListener('click', function () {
        local.phaseContextOpen = !local.phaseContextOpen;
        renderWorkout(container);
      });
    }

    const cnsToggleBtn = container.querySelector('#btn-cns-toggle');
    const cnsToggleCardBtn = container.querySelector('#btn-cns-toggle-card');
    function onCnsToggle() {
      TOS.state.ui.cnsCardCollapsed = !TOS.state.ui.cnsCardCollapsed;
      TOS.save({ uiOnly: true });
      renderWorkout(container);
    }
    if (cnsToggleBtn) cnsToggleBtn.addEventListener('click', onCnsToggle);
    if (cnsToggleCardBtn) cnsToggleCardBtn.addEventListener('click', onCnsToggle);

    const rdAutoBtn = container.querySelector('#btn-rd-auto');
    if (rdAutoBtn) {
      rdAutoBtn.addEventListener('click', function () {
        TOS.resetReadinessToAuto();
        renderWorkout(container);
        TOS.toast('Připravenost přepnuta na automatiku z Intervals.icu');
      });
    }

    container.querySelectorAll('[data-dp-ex]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.dpEx);
        if (ex) {
          TOS.openLogSetModal(ex, {
            setType: 'Top Set',
            slotId: btn.dataset.slotId || '',
            presetWeight: TOS.toNum(btn.dataset.dpW),
            presetReps: TOS.toNum(btn.dataset.dpR),
            presetRir: btn.dataset.dpRir || '1'
          });
        }
      });
    });

    container.querySelectorAll('[data-finish-workout-cta]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        TOS.openFinishWorkoutModal(phaseCode, splitKey, idx);
      });
    });

    container.querySelectorAll('[data-open-today-summary]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (typeof TOS.openWorkoutSummaryModal === 'function') {
          TOS.openWorkoutSummaryModal({
            date: TOS.todayISO(),
            mode: 'history',
            phaseCode: phaseCode,
            splitKey: splitKey
          });
        }
      });
    });

    function nextNonSkippedPhaseIdx(startIdx) {
      const sk = TOS.getSkippedPhasesThisWeek();
      const total = schedule.length || 7;
      let cand = (startIdx + 1) % total;
      for (let t = 0; t < total; t++) {
        if (!sk.has('F' + (cand + 1))) return cand;
        cand = (cand + 1) % total;
      }
      return (startIdx + 1) % total;
    }

    const sugBtn = container.querySelector('#btn-accept-sug');
    if (sugBtn && suggestion) {
      sugBtn.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = suggestion.nextPhaseIdx;
        TOS._workoutUI.doneDrawerOpen = false;
        TOS._workoutUI.doneDrawerClosedOnAllDone = false;
        TOS._workoutUI._pendingTransition = null;
        TOS._workoutUI._scrollToDoneDrawer = false;
        TOS.save({ uiOnly: true });
        resetScrollNextRender = true;
        renderWorkout(container);
      });
    }

    const overdueBtn = container.querySelector('#btn-accept-overdue');
    if (overdueBtn && suggestion && suggestion.overdueStrengthPhase) {
      overdueBtn.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = suggestion.overdueStrengthPhase.phaseIdx;
        TOS._workoutUI.doneDrawerOpen = false;
        TOS._workoutUI.doneDrawerClosedOnAllDone = false;
        TOS._workoutUI._pendingTransition = null;
        TOS._workoutUI._scrollToDoneDrawer = false;
        TOS.save({ uiOnly: true });
        resetScrollNextRender = true;
        renderWorkout(container);
      });
    }

    const phaseSkipBtn = container.querySelector('#btn-phase-skip');
    if (phaseSkipBtn) {
      phaseSkipBtn.addEventListener('click', function () {
        const curCode = phaseCode;
        const curIdx = idx;
        TOS.skipPhaseThisWeek(curCode);
        TOS.state.ui.currentPhaseIdx = nextNonSkippedPhaseIdx(curIdx);
        TOS._workoutUI.doneDrawerOpen = false;
        TOS._workoutUI.doneDrawerClosedOnAllDone = false;
        TOS._workoutUI._pendingTransition = null;
        TOS._workoutUI._scrollToDoneDrawer = false;
        TOS.save({ uiOnly: true });
        resetScrollNextRender = true;
        renderWorkout(container);
        TOS.toast('Fáze ' + curCode + ' přeskočena tento týden', 4500, {
          label: 'Vrátit',
          onClick: function () {
            TOS.unskipPhaseThisWeek(curCode);
            TOS.state.ui.currentPhaseIdx = curIdx;
            TOS.save({ uiOnly: true });
            TOS.renderActiveTab();
          }
        });
      });
    }

    const phaseUnskipBtn = container.querySelector('#btn-phase-unskip');
    if (phaseUnskipBtn) {
      phaseUnskipBtn.addEventListener('click', function () {
        TOS.unskipPhaseThisWeek(phaseCode);
        renderWorkout(container);
        TOS.toast('Fáze ' + phaseCode + ' obnovena');
      });
    }

    container.querySelectorAll('[data-phase-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const nextIdx = parseInt(btn.dataset.phaseIdx, 10);
        if (nextIdx === idx) return;
        TOS.state.ui.currentPhaseIdx = nextIdx;
        TOS._workoutUI.doneDrawerOpen = false;
        TOS._workoutUI.doneDrawerClosedOnAllDone = false;
        TOS._workoutUI._pendingTransition = null;
        TOS._workoutUI._scrollToDoneDrawer = false;
        TOS.save({ uiOnly: true });
        resetScrollNextRender = true;
        renderWorkout(container);
      });
    });

    // Přepínač splitu (1-tap) a zrušení denního override
    const switchSplitBtn = container.querySelector('#btn-switch-split');
    if (switchSplitBtn && typeof TOS.openSwitchSplitModal === 'function') {
      switchSplitBtn.addEventListener('click', function () {
        TOS.openSwitchSplitModal(phaseCode);
      });
    }
    const clearDailySplitBtn = container.querySelector('#btn-clear-daily-split');
    if (clearDailySplitBtn) {
      clearDailySplitBtn.addEventListener('click', function () {
        TOS.setDailySplitOverride(phaseCode, '');
        renderWorkout(container);
        TOS.toast('Vrácen výchozí split fáze ' + phaseCode);
      });
    }

    container.querySelectorAll('[data-toggle-hist]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.toggleHist;
        if (!ck) return;
        if (!TOS._workoutUI.expandedHistCards) TOS._workoutUI.expandedHistCards = {};
        if (TOS._workoutUI.expandedHistCards[ck]) delete TOS._workoutUI.expandedHistCards[ck];
        else TOS._workoutUI.expandedHistCards[ck] = true;
        renderWorkout(container);
      });
    });

    const toggleDoneDrawerBtn = container.querySelector('[data-toggle-done-drawer]');
    if (toggleDoneDrawerBtn) {
      toggleDoneDrawerBtn.addEventListener('click', function () {
        if (toggleDoneDrawerBtn.dataset.allDone === '1') {
          TOS._workoutUI.doneDrawerClosedOnAllDone = !TOS._workoutUI.doneDrawerClosedOnAllDone;
        } else {
          TOS._workoutUI.doneDrawerOpen = !TOS._workoutUI.doneDrawerOpen;
        }
        renderWorkout(container);
      });
    }
    const toggleDoneDrawerChip = container.querySelector('[data-toggle-done-drawer-chip]');
    if (toggleDoneDrawerChip) {
      toggleDoneDrawerChip.addEventListener('click', function () {
        if (toggleDoneDrawerChip.dataset.allDone === '1') {
          const nextClosed = !TOS._workoutUI.doneDrawerClosedOnAllDone;
          TOS._workoutUI.doneDrawerClosedOnAllDone = nextClosed;
          if (!nextClosed) TOS._workoutUI._scrollToDoneDrawer = true;
        } else {
          const nextOpen = !TOS._workoutUI.doneDrawerOpen;
          TOS._workoutUI.doneDrawerOpen = nextOpen;
          if (nextOpen) TOS._workoutUI._scrollToDoneDrawer = true;
        }
        renderWorkout(container);
      });
    }

    container.querySelectorAll('[data-rd]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        TOS.setReadiness(btn.dataset.rd);
        renderWorkout(container);
      });
    });

    // RAMP + PAPE zahřívání — listenery (Fáze A + Fáze B, čistě lokální)
    if (window.TOSWarmup) {
      container.querySelectorAll('[data-phase-a-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const code = btn.dataset.phaseAToggle;
          const daily = window.TOSWarmup.loadDailyState();
          const curOpen = daily.phaseAOpen[code] === true;
          daily.phaseAOpen[code] = !curOpen;
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-phase-a-timer]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          const sec = parseInt(btn.dataset.phaseATimer, 10) || 60;
          const lbl = btn.dataset.phaseALabel || 'Rozcvička';
          TOS.restTimer.start(sec, 'ROZCVIČKA • ' + lbl, { isWarmup: true });
        });
      });

      container.querySelectorAll('[data-phase-a-item]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          const id = cb.dataset.phaseAItem;
          const code = cb.dataset.phaseACode;
          const daily = window.TOSWarmup.loadDailyState();
          const wasComplete = window.TOSWarmup.isPhaseAComplete(code, daily);
          daily.phaseA[id] = cb.checked;
          const nowComplete = window.TOSWarmup.isPhaseAComplete(code, daily);
          if (!wasComplete && nowComplete) {
            daily.phaseAOpen[code] = false;
            TOS.toast('Rozcvička (Fáze A) hotova!');
          }
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-wu-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const ck = btn.dataset.wuToggle;
          const daily = window.TOSWarmup.loadDailyState();
          daily.phaseBOpen[ck] = !daily.phaseBOpen[ck];
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-wu-pape-b]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const ck = btn.dataset.wuPapeB;
          const daily = window.TOSWarmup.loadDailyState();
          daily.papeBEnabled[ck] = !daily.papeBEnabled[ck];
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-wu-opt-d]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const ck = btn.dataset.wuOptD;
          const daily = window.TOSWarmup.loadDailyState();
          daily.optDEnabled[ck] = !daily.optDEnabled[ck];
          if (daily.optDEnabled[ck]) daily.phaseBOpen[ck] = true;
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      function bindWarmupRowListeners(scopeEl) {
        scopeEl.querySelectorAll('[data-wu-chk]').forEach(function (cb) {
          cb.addEventListener('change', function () {
            const ck = cb.dataset.wuCard;
            const sk = cb.dataset.wuChk;
            const total = parseInt(cb.dataset.wuTotal, 10) || 0;
            const daily = window.TOSWarmup.loadDailyState();
            if (!daily.phaseBChecks[ck]) daily.phaseBChecks[ck] = {};
            daily.phaseBChecks[ck][sk] = cb.checked;
            const escapedCk = ck.replace(/"/g, '\\"');
            const checkedCount = scopeEl.querySelectorAll('[data-wu-chk][data-wu-card="' + escapedCk + '"]:checked').length;
            if (cb.checked) {
              const rowEl = cb.closest('.wu-row');
              const restBtn = rowEl ? rowEl.querySelector('[data-wu-rest]') : null;
              if (total > 0 && checkedCount >= total) {
                daily.phaseBOpen[ck] = false;
                TOS.toast('Zahřívací série hotovy — jdeme na Top Set!');
                if (restBtn) {
                  const sec = parseInt(restBtn.dataset.wuRest, 10) || 90;
                  TOS.restTimer.start(sec, 'ZAHŘÁTÍ • ' + (restBtn.dataset.wuExname || 'Top Set'), { isWarmup: true });
                }
              } else if (restBtn) {
                const sec = parseInt(restBtn.dataset.wuRest, 10) || 60;
                TOS.restTimer.start(sec, 'ZAHŘÁTÍ • ' + (restBtn.dataset.wuExname || 'Zahřátí'), { isWarmup: true });
              }
            }
            window.TOSWarmup.saveDailyState(daily);
            renderWorkout(container);
          });
        });

        scopeEl.querySelectorAll('[data-wu-rest]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const sec = parseInt(btn.dataset.wuRest, 10) || 60;
            const exName = btn.dataset.wuExname || 'Zahřátí';
            TOS.restTimer.start(sec, 'ZAHŘÁTÍ • ' + exName, { isWarmup: true });
          });
        });
      }

      bindWarmupRowListeners(container);

      container.querySelectorAll('[data-wu-weight]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          const ck = inp.dataset.wuWeight;
          const panel = inp.closest('[data-wu-panel]');
          if (!panel) return;
          const daily = window.TOSWarmup.loadDailyState();
          const newW = inp.value === '' ? '' : Math.max(0, TOS.toNum(inp.value));
          daily.targetWeights[ck] = newW;
          window.TOSWarmup.saveDailyState(daily);

          // Živá synchronizace pracovní váhy z RAMP panelu do inline loggeru a SW štítku
          const escapedCk = ck.replace(/"/g, '\\"');
          const swBadge = panel.querySelector('[data-wu-sw-badge="' + escapedCk + '"]');
          if (swBadge) {
            const curBw = TOS.getBodyWeightKg();
            swBadge.textContent = 'SW ' + Math.round(curBw + (newW !== '' ? newW : 0)) + ' kg';
          }
          if (newW !== '') {
            const ilRow = container.querySelector('.inline-logger[data-il-card="' + escapedCk + '"]');
            if (ilRow) {
              ilRow.dataset.topW = String(newW);
              if (ilRow.dataset.ilType === 'Top Set') {
                const ilWIn = ilRow.querySelector('.il-w');
                if (ilWIn) ilWIn.value = newW > 0 ? String(newW) : '';
                updateInlinePlatesHint(ilRow);
              }
            }
          }

          const rowsWrap = panel.querySelector('[data-wu-rows="' + escapedCk + '"]');
          const ex = TOS.getCatalogById(panel.dataset.wuExid) || { name: '' };
          const cat = panel.dataset.wuCat || 'B';
          const isSys = panel.dataset.wuSys === '1';
          if (rowsWrap) {
            rowsWrap.innerHTML = renderWarmupRowsHtml(ck, ex, cat, TOS.toNum(inp.value), isSys, daily);
            bindWarmupRowListeners(rowsWrap);
          }
        });
      });
    }

    // Silové akce
    container.querySelectorAll('[data-swap-slot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const slot = TOS.getSlotById(btn.dataset.swapSlot, phaseCode);
        if (slot) TOS.openSlotVariantSheet(slot, phaseCode, splitKey);
      });
    });

    container.querySelectorAll('[data-log-ex]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.logEx);
        if (!ex) return;
        const today = TOS.todayISO();
        const slotFilter = btn.dataset.slotId || '';
        const todaySetsForEx = (TOS.state.data.strengthLogs || []).filter(function (l) {
          return l.date === today && (!slotFilter ? (l.exerciseId === ex.id) : (l.slotId === slotFilter || (!l.slotId && l.exerciseId === ex.id)));
        });
        const hasTop = todaySetsForEx.some(function (l) { return l.setType === 'Top Set'; });
        const defaultSetType = hasTop ? 'Back-off Set' : 'Top Set';
        TOS.openLogSetModal(ex, { setType: defaultSetType, slotId: btn.dataset.slotId || '' });
      });
    });

    container.querySelectorAll('[data-edit-set]').forEach(function (el) {
      el.addEventListener('click', function () {
        const log = TOS.state.data.strengthLogs.find(function (l) { return l.id === el.dataset.editSet; });
        const ex = TOS.getCatalogById(el.dataset.editEx) || (log ? { id: log.exerciseId, name: log.exerciseName, resistanceType: log.resistanceType, gymId: log.gymId, metricType: log.metricType } : null);
        if (log && ex) TOS.openLogSetModal(ex, { editLog: log, slotId: log.slotId || '' });
      });
    });

    container.querySelectorAll('[data-dp-quick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.dpQuick);
        if (!ex) return;
        const slotId = btn.dataset.slotId || '';
        const slotObj = slotId ? TOS.getSlotById(slotId, phaseCode) : null;
        const isTime = TOS.isTimeExercise(ex, slotObj);
        const w = Math.max(0, TOS.toNum(btn.dataset.dpW));
        const r = Math.max(1, Math.round(TOS.toNum(btn.dataset.dpR) || (isTime ? 45 : 8)));
        const rir = btn.dataset.dpRir !== undefined ? String(btn.dataset.dpRir) : '1';
        const activeGym = TOS.getActiveGym();
        const gymId = ex.resistanceType === 'Volna_Vaha'
          ? (activeGym ? activeGym.id : '')
          : (ex.gymId || (activeGym ? activeGym.id : ''));
        const splitForSet = (TOS.getActiveSplitLogName && TOS.getActiveSplitLogName(phaseCode)) || splitKey || ex.split || 'Upper';
        const dpCardKey = (slotId ? slotId + '__' : '') + (ex.id || '');
        TOS.recordStrengthZoneAction(phaseCode, { cardKey: dpCardKey, slotId: slotId, exerciseId: ex.id });
        const savedRec = TOS.logSet({
          date: TOS.todayISO(),
          gymId: gymId,
          split: splitForSet,
          muscle: ex.muscle,
          slotId: slotId,
          exerciseId: ex.id,
          exerciseName: ex.name,
          metricType: isTime ? 'time' : 'reps',
          setType: 'Top Set',
          weight: w,
          reps: r,
          rir: rir,
          setupNote: ''
        }, { skipRender: true });
        const toastMsg = isTime
          ? ('1-tap zapsáno: ' + (w > 0 ? ('+' + w + ' kg × ' + r + ' s') : ('Výdrž ' + r + ' s')) + ' (RIR ' + rir + ')')
          : ('1-tap zapsáno: ' + (w > 0 ? (w + ' kg × ' + r) : ('BW × ' + r)) + ' (RIR ' + rir + ')');
        TOS.timers.triggerRestOrSuperset(ex, slotId, phaseCode, splitForSet, toastMsg, savedRec, true);
      });
    });

    // Odebrání přidaného extra cviku (dokud nemá dnešní série)
    container.querySelectorAll('[data-remove-extra]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const exId = btn.dataset.removeExtra;
        if (TOS.state.ui.extraExercisesByPhase && Array.isArray(TOS.state.ui.extraExercisesByPhase[phaseCode])) {
          TOS.state.ui.extraExercisesByPhase[phaseCode] = TOS.state.ui.extraExercisesByPhase[phaseCode].filter(function (id) {
            return id !== exId;
          });
          TOS.save({ uiOnly: true });
          renderWorkout(container);
          TOS.toast('Přidaný cvik odebrán');
        }
      });
    });

    // Inline rychlý zápis sérií přímo na kartě cviku
    container.querySelectorAll('.inline-logger').forEach(function (row) {
      const wIn = row.querySelector('.il-w');
      const rIn = row.querySelector('.il-r');
      const rirBtn = row.querySelector('.il-rir');
      if (wIn) {
        wIn.addEventListener('focus', function () { try { wIn.select(); } catch (e) {} });
        wIn.addEventListener('input', function () {
          row.dataset.ilDirty = '1';
          updateInlinePlatesHint(row);
          syncDpChipText(row);
          saveInlineDraftFromRow(row);
        });
        wIn.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && rIn) {
            e.preventDefault();
            rIn.focus();
            try { rIn.select(); } catch (err) {}
          }
        });
      }
      if (rIn) {
        rIn.addEventListener('focus', function () { try { rIn.select(); } catch (e) {} });
        rIn.addEventListener('input', function () {
          row.dataset.ilDirty = '1';
          syncDpChipText(row);
          saveInlineDraftFromRow(row);
        });
        rIn.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            rIn.blur();
            const saveBtn = row.querySelector('[data-il-save]');
            if (saveBtn) saveBtn.click();
          }
        });
      }
      if (rirBtn) {
        rirBtn.addEventListener('click', function () {
          const curRir = getInlineRirVal(row);
          const nextRir = RIR_CYCLE[curRir] || '1';
          setInlineRirBtn(rirBtn, nextRir);
          row.dataset.ilDirty = '1';
          saveInlineDraftFromRow(row);
        });
      }
    });

    container.querySelectorAll('[data-il-dp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.ilCard;
        if (!ck) return;
        const row = container.querySelector('.inline-logger[data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
        if (!row) return;
        const tBtn = row.querySelector('[data-il-toggle-type]');
        row.dataset.ilType = 'Top Set';
        if (tBtn) {
          tBtn.textContent = 'Top';
          tBtn.className = 'badge badge-gold il-type-badge';
        }
        const dpW = TOS.toNum(btn.dataset.dpW);
        const dpR = Math.max(1, Math.round(TOS.toNum(btn.dataset.dpR) || 8));
        const dpRir = normalizeInlineRir(btn.dataset.dpRir || '1');
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const rirBtn = row.querySelector('.il-rir');
        if (wIn) wIn.value = dpW > 0 ? String(dpW) : '';
        if (rIn) rIn.value = String(dpR);
        if (rirBtn) setInlineRirBtn(rirBtn, dpRir);
        row.dataset.topW = String(dpW);
        row.dataset.topR = String(dpR);
        row.dataset.topRir = dpRir;
        row.dataset.ilDirty = '1';
        updateInlinePlatesHint(row);
        syncDpChipText(row);
        saveInlineDraftFromRow(row);
        TOS.toast('Vyplněn doporučený cíl');
      });
    });

    container.querySelectorAll('[data-il-prev]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.ilCard;
        if (!ck) return;
        const row = container.querySelector('.inline-logger[data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
        if (!row) return;
        const prevType = btn.dataset.prevType || 'Top Set';
        const isBo = prevType === 'Back-off Set';
        row.dataset.ilType = prevType;
        const tBtn = row.querySelector('[data-il-toggle-type]');
        if (tBtn) {
          tBtn.textContent = isBo ? 'BO' : 'Top';
          tBtn.className = 'badge ' + (isBo ? 'badge-blue' : 'badge-gold') + ' il-type-badge';
        }
        const prevW = TOS.toNum(btn.dataset.prevW);
        const prevR = Math.max(1, Math.round(TOS.toNum(btn.dataset.prevR) || 8));
        const prevRir = normalizeInlineRir(btn.dataset.prevRir || '1');
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const rirBtn = row.querySelector('.il-rir');
        if (wIn) wIn.value = prevW > 0 ? String(prevW) : '';
        if (rIn) rIn.value = String(prevR);
        if (rirBtn) setInlineRirBtn(rirBtn, prevRir);
        if (isBo) {
          row.dataset.boW = String(prevW);
          row.dataset.boR = String(prevR);
          row.dataset.boRir = prevRir;
          row.dataset.boEdited = '1';
        } else {
          row.dataset.topW = String(prevW);
          row.dataset.topR = String(prevR);
          row.dataset.topRir = prevRir;
        }
        row.dataset.ilDirty = '1';
        updateInlinePlatesHint(row);
        syncDpChipText(row);
        saveInlineDraftFromRow(row);
        TOS.toast('Vyplněno podle minule');
      });
    });

    container.querySelectorAll('[data-il-rep-delta]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.ilCard;
        if (!ck) return;
        const row = container.querySelector('.inline-logger[data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
        if (!row) return;
        const rIn = row.querySelector('.il-r');
        if (!rIn) return;
        const delta = parseInt(btn.dataset.ilRepDelta, 10) || 0;
        const curR = Math.round(TOS.toNum(rIn.value) || 1);
        const nextR = Math.max(1, curR + delta);
        rIn.value = String(nextR);
        row.dataset.ilDirty = '1';
        syncDpChipText(row);
        saveInlineDraftFromRow(row);
      });
    });

    container.querySelectorAll('[data-expand-inline]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.expandInline;
        if (ck) {
          TOS._workoutUI.expandedInlineExIds[ck] = true;
          TOS._workoutUI.expandedDoneCards[ck] = true;
          renderWorkout(container);
        }
      });
    });

    function toggleDoneCardState(ck) {
      if (!ck) return;
      const currentlyExpanded = !!(TOS._workoutUI.expandedDoneCards[ck] || TOS._workoutUI.expandedInlineExIds[ck]);
      if (currentlyExpanded) {
        delete TOS._workoutUI.expandedDoneCards[ck];
        delete TOS._workoutUI.expandedInlineExIds[ck];
      } else {
        TOS._workoutUI.expandedDoneCards[ck] = true;
      }
      renderWorkout(container);
    }

    container.querySelectorAll('[data-toggle-done-card]').forEach(function (el) {
      el.addEventListener('click', function () {
        toggleDoneCardState(el.dataset.toggleDoneCard);
      });
    });

    container.querySelectorAll('[data-done-header-toggle]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        if (e.target && e.target.closest('button, input, select, a, label')) return;
        toggleDoneCardState(el.dataset.doneHeaderToggle);
      });
    });

    container.querySelectorAll('[data-finish-early]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.finishEarly;
        if (!ck) return;
        TOS.recordStrengthZoneAction(phaseCode, { cardKey: ck, slotId: btn.dataset.slotId || '' });
        TOS.setCardCompletedEarly(ck, true);
        delete TOS._workoutUI.expandedDoneCards[ck];
        delete TOS._workoutUI.expandedInlineExIds[ck];
        if (btn.dataset.slotId && TOS._workoutUI.nextUpSlotId === btn.dataset.slotId) {
          TOS._workoutUI.nextUpSlotId = '';
        }
        renderWorkout(container);
        TOS.toast('Cvik označen jako hotový ✓');
      });
    });

    container.querySelectorAll('[data-unfinish-early]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.unfinishEarly;
        if (!ck) return;
        TOS.setCardCompletedEarly(ck, false);
        delete TOS._workoutUI.expandedDoneCards[ck];
        delete TOS._workoutUI.expandedInlineExIds[ck];
        renderWorkout(container);
        TOS.toast('Předčasné ukončení zrušeno');
      });
    });

    container.querySelectorAll('[data-card-more]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.cardMore);
        if (!ex) return;
        const ck = btn.dataset.ilCard || '';
        const escapedCk = ck.replace(/"/g, '\\"');
        const row = ck ? container.querySelector('.inline-logger[data-il-card="' + escapedCk + '"]') : null;
        if (row) {
          const wIn = row.querySelector('.il-w');
          const rIn = row.querySelector('.il-r');
          TOS.openLogSetModal(ex, {
            setType: row.dataset.ilType || 'Top Set',
            slotId: row.dataset.ilSlot || btn.dataset.slotId || '',
            presetWeight: wIn ? TOS.toNum(wIn.value) : undefined,
            presetReps: rIn ? TOS.toNum(rIn.value) : undefined,
            presetRir: getInlineRirVal(row)
          });
        } else {
          const today = TOS.todayISO();
          const slotFilter = btn.dataset.slotId || '';
          const todaySetsForEx = (TOS.state.data.strengthLogs || []).filter(function (l) {
            return l.date === today && (!slotFilter ? (l.exerciseId === ex.id) : (l.slotId === slotFilter || (!l.slotId && l.exerciseId === ex.id)));
          });
          const hasTop = todaySetsForEx.some(function (l) { return l.setType === 'Top Set'; });
          TOS.openLogSetModal(ex, { setType: hasTop ? 'Back-off Set' : 'Top Set', slotId: slotFilter });
        }
      });
    });

    container.querySelectorAll('[data-il-toggle-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const row = btn.closest('.inline-logger');
        if (!row) return;
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const rirBtn = row.querySelector('.il-rir');
        const isTimeRow = row.dataset.ilIsTime === '1';
        const isCurrentlyTop = row.dataset.ilType !== 'Back-off Set';
        const nextType = isCurrentlyTop ? 'Back-off Set' : 'Top Set';
        row.dataset.ilType = nextType;
        row.dataset.ilDirty = '1';
        btn.textContent = nextType === 'Back-off Set' ? 'BO' : 'Top';
        btn.className = 'badge ' + (nextType === 'Back-off Set' ? 'badge-blue' : 'badge-gold') + ' il-type-badge';

        if (nextType === 'Back-off Set') {
          const curW = wIn ? Math.max(0, TOS.toNum(wIn.value)) : 0;
          const curR = rIn ? Math.max(1, Math.round(TOS.toNum(rIn.value) || (isTimeRow ? 45 : 8))) : (isTimeRow ? 45 : 8);
          const curRir = getInlineRirVal(row);
          const prevSavedTopW = TOS.toNum(row.dataset.topW);
          row.dataset.topW = String(curW);
          row.dataset.topR = String(curR);
          row.dataset.topRir = curRir;
          if (row.dataset.boEdited === '1' && curW === prevSavedTopW) {
            const savedBoW = TOS.toNum(row.dataset.boW);
            const savedBoR = Math.max(1, Math.round(TOS.toNum(row.dataset.boR) || (isTimeRow ? curR : (curR + 2))));
            if (wIn) wIn.value = savedBoW > 0 ? String(savedBoW) : '';
            if (rIn) rIn.value = String(savedBoR);
          } else if (isTimeRow) {
            if (wIn) wIn.value = curW > 0 ? String(curW) : '';
            if (rIn) rIn.value = String(curR);
          } else {
            if (wIn) {
              if (curW > 0) {
                const ex = TOS.getCatalogById(row.dataset.ilEx);
                const bw = TOS.getBodyWeightKg();
                const isBwNamed = ex ? TOS.isWeightedBodyweightName(ex.name, ex.resistanceType) : false;
                const boW = TOS.computeBackoffWeight(curW, isBwNamed, bw);
                wIn.value = boW > 0 ? String(boW) : '';
              } else {
                wIn.value = '';
              }
            }
            if (rIn) {
              rIn.value = String(curW > 0 ? (curR + 2) : curR);
            }
          }
          if (rirBtn && row.dataset.boRir !== undefined) {
            setInlineRirBtn(rirBtn, row.dataset.boRir);
          }
        } else {
          // Bezeztrátová obnova původních hodnot obou stran (BO i Top)
          const curBoW = wIn ? Math.max(0, TOS.toNum(wIn.value)) : 0;
          const curBoR = rIn ? Math.max(1, Math.round(TOS.toNum(rIn.value) || 8)) : 8;
          row.dataset.boW = String(curBoW);
          row.dataset.boR = String(curBoR);
          if (rirBtn) row.dataset.boRir = getInlineRirVal(row);
          row.dataset.boEdited = '1';

          const origW = TOS.toNum(row.dataset.topW);
          const origR = Math.max(1, Math.round(TOS.toNum(row.dataset.topR) || 8));
          if (wIn) wIn.value = origW > 0 ? String(origW) : '';
          if (rIn) rIn.value = String(origR);
          if (rirBtn && row.dataset.topRir !== undefined) setInlineRirBtn(rirBtn, row.dataset.topRir);
        }
        updateInlinePlatesHint(row);
        syncDpChipText(row);
        saveInlineDraftFromRow(row);
      });
    });

    container.querySelectorAll('[data-il-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const row = btn.closest('.inline-logger');
        if (!row) return;
        const ex = TOS.getCatalogById(row.dataset.ilEx);
        if (!ex) return;
        const slotId = row.dataset.ilSlot || '';
        const slotObj = slotId ? TOS.getSlotById(slotId, phaseCode) : null;
        const isTimeRow = row.dataset.ilIsTime === '1' || TOS.isTimeExercise(ex, slotObj);
        const setType = row.dataset.ilType || 'Top Set';
        const cardKey = row.dataset.ilCard || '';
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const w = Math.max(0, TOS.toNum(wIn ? wIn.value : 0));
        const r = Math.max(1, Math.round(TOS.toNum(rIn ? rIn.value : (isTimeRow ? 45 : 8)) || 1));
        const rir = getInlineRirVal(row);
        const activeGym = TOS.getActiveGym();
        const gymId = ex.resistanceType === 'Volna_Vaha'
          ? (activeGym ? activeGym.id : '')
          : (ex.gymId || (activeGym ? activeGym.id : ''));
        const splitForSet = (TOS.getActiveSplitLogName && TOS.getActiveSplitLogName(phaseCode)) || splitKey || ex.split || 'Upper';
        TOS.recordStrengthZoneAction(phaseCode, { cardKey: cardKey, slotId: slotId, exerciseId: ex.id });

        if (cardKey && TOS._workoutUI.expandedInlineExIds[cardKey]) {
          delete TOS._workoutUI.expandedInlineExIds[cardKey];
        }
        if (cardKey && TOS._workoutUI.expandedDoneCards[cardKey]) {
          delete TOS._workoutUI.expandedDoneCards[cardKey];
        }
        if (cardKey && TOS._workoutUI.drafts[cardKey]) {
          delete TOS._workoutUI.drafts[cardKey];
        }
        delete row.dataset.ilDirty;

        const savedRec = TOS.logSet({
          date: TOS.todayISO(),
          gymId: gymId,
          split: splitForSet,
          muscle: ex.muscle,
          slotId: slotId,
          exerciseId: ex.id,
          exerciseName: ex.name,
          metricType: isTimeRow ? 'time' : 'reps',
          setType: setType,
          weight: w,
          reps: r,
          rir: rir,
          setupNote: ''
        }, { skipRender: true });
        const labelShort = setType === 'Back-off Set' ? 'BO' : 'Top';
        const toastMsg = isTimeRow
          ? (labelShort + ' zapsáno: ' + (w > 0 ? ('+' + TOS.fmtCZ(w, 2) + '\u00A0kg × ' + r + '\u00A0s') : ('Výdrž ' + r + '\u00A0s')) + ' (RIR\u00A0' + rir + ')')
          : (labelShort + ' zapsáno: ' + (w > 0 ? (TOS.fmtCZ(w, 2) + '\u00A0kg × ' + r) : ('BW × ' + r)) + ' (RIR\u00A0' + rir + ')');
        TOS.timers.triggerRestOrSuperset(ex, slotId, phaseCode, splitForSet, toastMsg, savedRec, true);
      });
    });

    // Párování / rozpárování supersérií jedním klikem
    container.querySelectorAll('[data-ss-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ph = btn.dataset.ssPhase || phaseCode;
        const aId = btn.dataset.ssA;
        const bId = btn.dataset.ssB;
        const isPaired = btn.dataset.ssPaired === '1';
        if (TOS._workoutUI && (TOS._workoutUI.nextUpSlotId === aId || TOS._workoutUI.nextUpSlotId === bId)) {
          TOS._workoutUI.nextUpSlotId = '';
        }
        TOS.toggleSupersetPair(ph, aId, bId, isPaired);
        renderWorkout(container);
        TOS.toast(isPaired ? 'Supersérie zrušena' : 'Spárováno jako supersérie ✓');
      });
    });

    const b3ModalBtn = container.querySelector('#btn-open-big3-modal');
    if (b3ModalBtn && typeof TOS.openBig3Modal === 'function') b3ModalBtn.addEventListener('click', function () { TOS.openBig3Modal(); });
    const b3QuickDone = container.querySelector('#btn-quick-big3-done');
    if (b3QuickDone && typeof TOS.toggleBig3Today === 'function') {
      b3QuickDone.addEventListener('click', function () { TOS.toggleBig3Today(); });
    }

    const quickIcuBtn = container.querySelector('#btn-cns-quick-intervals');
    const cardIcuBtn = container.querySelector('#btn-cns-card-sync');
    function bindIcuSyncBtn(btn) {
      if (!btn) return;
      btn.addEventListener('click', async function () {
        btn.disabled = true;
        btn.textContent = '…';
        try {
          if (typeof TOS.syncIntervals === 'function') {
            await TOS.syncIntervals(14);
          } else {
            await TOS.syncAll(false);
          }
        } finally {
          if (TOS.state.ui.activeTab === 'workout') {
            renderWorkout(container);
          }
        }
      });
    }
    bindIcuSyncBtn(quickIcuBtn);
    bindIcuSyncBtn(cardIcuBtn);

    const addExtraBtn = container.querySelector('#btn-add-extra-ex');
    if (addExtraBtn) {
      addExtraBtn.addEventListener('click', function () {
        TOS.openAddExtraExerciseModal(phaseCode, splitKey);
      });
    }

    // Vytrvalostní přepínače
    container.querySelectorAll('[data-f2-dur]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.f2Dur = parseInt(btn.dataset.f2Dur, 10);
        renderWorkout(container);
      });
    });
    container.querySelectorAll('[data-f5-dur]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.f5Dur = parseInt(btn.dataset.f5Dur, 10);
        renderWorkout(container);
      });
    });
    container.querySelectorAll('[data-f4-var]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.f4Variant = btn.dataset.f4Var;
        renderWorkout(container);
      });
    });

    const f4Wu = container.querySelector('#f4-tog-wu');
    if (f4Wu) f4Wu.addEventListener('click', function () { local.f4Warmup = !local.f4Warmup; renderWorkout(container); });
    const f4Cd = container.querySelector('#f4-tog-cd');
    if (f4Cd) f4Cd.addEventListener('click', function () { local.f4Cooldown = !local.f4Cooldown; renderWorkout(container); });
    const f4Red = container.querySelector('#f4-tog-red');
    if (f4Red) f4Red.addEventListener('click', function () { local.f4ReducedBlocks = !local.f4ReducedBlocks; renderWorkout(container); });

    const f4ToZ2 = container.querySelector('#btn-f4-to-z2');
    if (f4ToZ2) {
      f4ToZ2.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = 1;
        TOS._workoutUI.doneDrawerOpen = false;
        TOS._workoutUI.doneDrawerClosedOnAllDone = false;
        TOS._workoutUI._pendingTransition = null;
        TOS._workoutUI._scrollToDoneDrawer = false;
        TOS.save({ uiOnly: true });
        renderWorkout(container);
        TOS.toast('Přepnuto na F2 Zóna 2');
      });
    }
    const f4ReduceWarn = container.querySelector('#btn-f4-reduce');
    if (f4ReduceWarn) {
      f4ReduceWarn.addEventListener('click', function () {
        local.f4ReducedBlocks = !local.f4ReducedBlocks;
        renderWorkout(container);
      });
    }

    const startF4 = container.querySelector('#btn-start-f4');
    if (startF4) {
      startF4.addEventListener('click', function () {
        const protos = TOS.timers.buildF4Protocols(TOS.state.settings.ftp, TOS.state.settings.map, {
          warmup: local.f4Warmup,
          cooldown: local.f4Cooldown,
          reduced: local.f4ReducedBlocks
        });
        const p = protos[local.f4Variant];
        if (p) {
          TOS.timers.startIntervalTimer(p.buildSteps(), 'F4 ' + p.code + ' ' + p.title, 'F4', {
            phase: 'F4',
            sportCode: 'ride',
            detail: 'F4 ' + p.code + ' ' + p.title,
            durationMin: p.defaultDuration
          });
        }
      });
    }

    container.querySelectorAll('[data-f7-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const targetMode = btn.dataset.f7Mode === 'express' ? 'express' : 'full';
        const curMode = (TOS._workoutUI && TOS._workoutUI.f7Mode === 'express') ? 'express' : 'full';
        if (targetMode === curMode) return;

        const tState = typeof TOS.timers.getIntervalTimerState === 'function' ? TOS.timers.getIntervalTimerState() : null;
        const f7Running = !!(tState && tState.running && tState.ownerPhase === 'F7');
        if (f7Running) {
          if (f7ModeSwitchArmed !== targetMode) {
            resetF7ModeArming();
            f7ModeSwitchArmed = targetMode;
            btn.textContent = targetMode === 'express' ? 'Potvrdit Expresní?' : 'Potvrdit Plnou?';
            btn.classList.add('active-gold');
            f7ModeSwitchArmTimer = setTimeout(resetF7ModeArming, 3500);
            TOS.toast('Časovač F7 běží — klepni znovu pro přepnutí režimu', 3000);
            return;
          }
          resetF7ModeArming();
          if (typeof TOS.timers.stopIntervalTimer === 'function') {
            TOS.timers.stopIntervalTimer(false);
          }
          TOS._workoutUI.f7Mode = targetMode;
          renderWorkout(container);
          TOS.toast('Přepnuto na režim: ' + TOS.timers.getF7Protocol(targetMode).shortLabel);
          return;
        }

        TOS._workoutUI.f7Mode = targetMode;
        renderWorkout(container);
      });
    });

    const startF7 = container.querySelector('#btn-start-f7');
    if (startF7) {
      startF7.addEventListener('click', function () {
        const curMode = (TOS._workoutUI && TOS._workoutUI.f7Mode === 'express') ? 'express' : 'full';
        const proto = TOS.timers.getF7Protocol(curMode);
        TOS.timers.startIntervalTimer(proto.phases.slice(), proto.detail, 'F7', {
          phase: 'F7',
          sportCode: 'kompenzace',
          detail: proto.detail,
          durationMin: proto.durationMin
        });
      });
    }

    const quickLogF7 = container.querySelector('#btn-quick-log-f7');
    if (quickLogF7) {
      quickLogF7.addEventListener('click', function () {
        const curMode = (TOS._workoutUI && TOS._workoutUI.f7Mode === 'express') ? 'express' : 'full';
        const proto = TOS.timers.getF7Protocol(curMode);
        const saved = TOS.logActivity({
          date: TOS.todayISO(),
          phase: 'F7',
          type: 'kompenzace',
          detail: proto.detail,
          value: proto.durationMin + ' min',
          note: '',
          durationMin: proto.durationMin,
          avgHr: null,
          avgWatts: null,
          ef: null
        });
        TOS.toast('Zapsáno: ' + proto.detail + ' (' + proto.durationMin + ' min)', 4500, {
          label: 'Zpět',
          onClick: function () {
            if (saved && saved.id) TOS.deleteActivity(saved.id, saved.date, saved.type);
            TOS.toast('Zápis F7 zrušen');
          }
        });
      });
    }

    const logEndBtn = container.querySelector('#btn-log-endurance');
    if (logEndBtn) {
      logEndBtn.addEventListener('click', function () {
        const ftp = TOS.state.settings.ftp;
        const map = TOS.state.settings.map;
        const rd = TOS.state.ui.readiness;
        if (idx === 1) {
          const adj = rd === 'high' ? -10 : (rd === 'mild' ? -5 : 0);
          TOS.openEnduranceLogModal({
            phase: 'F2',
            sportCode: 'ride',
            detail: 'F2 Zóna 2',
            durationMin: local.f2Dur,
            avgWatts: Math.round(ftp * 0.61) + adj
          });
        } else if (idx === 3) {
          const protos = TOS.timers.buildF4Protocols(ftp, map, {
            warmup: local.f4Warmup,
            cooldown: local.f4Cooldown,
            reduced: local.f4ReducedBlocks
          });
          const p = protos[local.f4Variant] || protos['4A'];
          TOS.openEnduranceLogModal({
            phase: 'F4',
            sportCode: 'ride',
            detail: 'F4 ' + p.code + ' ' + p.title,
            durationMin: p.defaultDuration
          });
        } else if (idx === 4) {
          const adj = rd === 'high' ? -10 : 0;
          TOS.openEnduranceLogModal({
            phase: 'F5',
            sportCode: 'ride',
            detail: 'F5 Active Flush',
            durationMin: local.f5Dur,
            avgWatts: Math.round(ftp * 0.58) + adj
          });
        } else {
          const curMode = (TOS._workoutUI && TOS._workoutUI.f7Mode === 'express') ? 'express' : 'full';
          const proto = TOS.timers.getF7Protocol(curMode);
          TOS.openEnduranceLogModal({
            phase: 'F7',
            sportCode: 'kompenzace',
            detail: proto.detail,
            durationMin: proto.durationMin
          });
        }
      });
    }

    container.querySelectorAll('[data-edit-act]').forEach(function (el) {
      el.addEventListener('click', function () {
        const act = (TOS.state.data.activityLogs || []).find(function (a) { return a.id === el.dataset.editAct; });
        if (act) TOS.openEnduranceLogModal({ editActivity: act });
      });
    });

    container.querySelectorAll('[data-dismiss-extra]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.dataset.dismissExtra;
        if (!id) return;
        TOS.dismissExtraActivity(id);
        renderWorkout(container);
        TOS.toast('Aktivita ponechána jako Extra', 4000, {
          label: 'Zpět',
          onClick: function () {
            TOS.undismissExtraActivity(id);
            renderWorkout(container);
          }
        });
      });
    });

    container.querySelectorAll('[data-assign-extra]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.dataset.assignExtra;
        const ph = btn.dataset.assignPhase;
        const act = (TOS.state.data.activityLogs || []).find(function (a) { return a.id === id; });
        const keepType = ph === 'F7' ? 'kompenzace' : TOS.resolveActivitySport(act);
        if (TOS.updateActivity(id, { phase: ph, type: keepType })) {
          TOS.toast('Aktivita přiřazena k ' + ph + ' ✓');
        }
      });
    });
  }

  TOS.registerView('workout', renderWorkout);
})();