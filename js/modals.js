/**
 * Training OS v2.1 — Modály pro silové a vytrvalostní logování, varianty slotů a souhrn tréninku
 */
(function () {
  'use strict';
  /* ==================== MODÁL PRO LOGOVÁNÍ VYTRVALOSTI A F7 ==================== */

  function openEnduranceLogModal(opts) {
    const o = opts || {};
    const editAct = o.editActivity || null;
    const parsed = editAct ? TOS.parseEnduranceMetrics(editAct) : null;

    const rawPhase = editAct
      ? (TOS.isExtraActivity(editAct) ? 'EXTRA' : String(editAct.phase || '').toUpperCase())
      : (o.phase || TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx));
    const phaseInit = ['F2', 'F4', 'F5', 'F7', 'EXTRA'].indexOf(rawPhase) !== -1 ? rawPhase : (editAct ? 'EXTRA' : 'F2');
    const resolvedInit = editAct
      ? TOS.resolveActivitySport(editAct)
      : (o.sportCode || (phaseInit === 'F7' ? 'kompenzace' : 'ride'));
    const sportInit = (resolvedInit && resolvedInit !== 'kompenzace' && resolvedInit !== 'big3') ? resolvedInit : 'ride';

    const dateVal = editAct ? editAct.date : (o.date || TOS.todayISO());
    const durInit = parsed && parsed.durationMin ? parsed.durationMin : (o.durationMin || (phaseInit === 'F7' ? 15 : 60));
    const origAvgWatts = (editAct && parsed && parsed.avgWatts) ? parsed.avgWatts : 0;
    const origAvgHr = (editAct && parsed && parsed.avgHr) ? parsed.avgHr : 0;
    const origNpWatts = (editAct && parsed && parsed.npWatts) ? parsed.npWatts : 0;
    const origEf = (editAct && editAct.ef !== undefined && editAct.ef !== null && editAct.ef !== '' && TOS.toNum(editAct.ef) > 0)
      ? TOS.round2(TOS.toNum(editAct.ef))
      : null;
    const wattsInit = origAvgWatts || (o.avgWatts || '');
    const hrInit = origAvgHr || (o.avgHr || '');
    const noteInit = editAct ? (editAct.note || '') : (o.note || '');
    const detailBase = editAct ? (editAct.detail || '') : (o.detail || (phaseInit === 'F7' ? 'F7 15min dekomprese' : (phaseInit + ' ' + TOS.getSportMeta(sportInit).label)));
    const isKomp = phaseInit === 'F7';
    const wantsWattsInit = !isKomp && TOS.getSportMeta(sportInit).showWatts !== false;

    const phaseChoices = [
      { id: 'F2', lbl: 'F2 (Z2)' },
      { id: 'F4', lbl: 'F4 (VO2)' },
      { id: 'F5', lbl: 'F5 (Flush)' },
      { id: 'F7', lbl: 'F7 (Komp)' },
      { id: 'EXTRA', lbl: 'Extra (mimo plán)' }
    ];
    const sportChoices = (TOS.SPORTS || []).filter(function (sp) { return sp.id !== 'kompenzace'; });

    let html =
      '<div class="field"><label>Tréninková fáze</label>' +
        '<div class="row-wrap">' +
          phaseChoices.map(function (pc) {
            return '<button type="button" class="chip ' + (phaseInit === pc.id ? 'active' : '') + '" style="font-size:12px" data-end-phase="' + pc.id + '">' + pc.lbl + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div id="end-sport-wrap" class="field" style="' + (isKomp ? 'display:none' : '') + '"><label>Disciplína</label>' +
        '<div class="row-wrap">' +
          sportChoices.map(function (sp) {
            return '<button type="button" class="chip ' + (sportInit === sp.id ? 'active-gold' : '') + '" style="font-size:12px" data-end-sport="' + TOS.esc(sp.id) + '">' + TOS.esc(sp.label) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Datum</label><input id="end-date" class="input tabular" type="date" value="' + TOS.esc(dateVal) + '"></div>' +
      '<div class="field"><label>Popis aktivity</label><input id="end-detail" class="input" value="' + TOS.esc(detailBase) + '"></div>' +
      '<div id="end-metrics-grid" class="' + (isKomp ? 'field' : (wantsWattsInit ? 'grid-3' : 'grid-2')) + '">' +
        '<div class="field"><label>Délka (min)</label><input id="end-dur" class="input tabular" type="number" min="1" value="' + TOS.esc(durInit) + '"></div>' +
        '<div id="end-w-wrap" class="field" style="' + (!wantsWattsInit ? 'display:none' : '') + '"><label>Prům. výkon (W)</label><input id="end-w" class="input tabular" type="number" min="0" placeholder="např. 165" value="' + TOS.esc(wattsInit) + '"></div>' +
        '<div id="end-hr-wrap" class="field" style="' + (isKomp ? 'display:none' : '') + '"><label>Prům. tep (bpm)</label><input id="end-hr" class="input tabular" type="number" min="0" placeholder="např. 128" value="' + TOS.esc(hrInit) + '"></div>' +
      '</div>' +
      '<div id="end-ef-preview" class="small muted tabular" style="margin-bottom:10px;' + (!wantsWattsInit ? 'display:none' : '') + '"></div>' +
      '<div class="field"><label>Poznámka (pocit, drift tepu, terén...)</label><input id="end-note" class="input" value="' + TOS.esc(noteInit) + '" placeholder="Volitelná poznámka..."></div>' +
      '<div class="row" style="gap:8px">' +
        '<button type="button" id="end-save" class="btn btn-green btn-block">' + (editAct ? 'Uložit úpravu' : 'Zapsat do Log_Aktivity') + '</button>' +
        (editAct ? '<button type="button" id="end-del" class="btn btn-danger">Smazat</button>' : '') +
      '</div>';

    TOS.openModal(editAct ? 'Upravit aktivitu' : ('Zapsat ' + phaseInit), html, function (bodyEl) {
      let curSport = sportInit;
      let curPhase = phaseInit;
      let detailDirty = !!editAct;
      let wattsDirty = !!(editAct && wattsInit);
      let durDirty = !!(editAct || o.durationMin);
      const durIn = bodyEl.querySelector('#end-dur');
      const detailIn = bodyEl.querySelector('#end-detail');
      const wIn = bodyEl.querySelector('#end-w');
      const hrIn = bodyEl.querySelector('#end-hr');
      const efEl = bodyEl.querySelector('#end-ef-preview');
      const sportWrap = bodyEl.querySelector('#end-sport-wrap');
      const metricsGrid = bodyEl.querySelector('#end-metrics-grid');
      const wWrap = bodyEl.querySelector('#end-w-wrap');
      const hrWrap = bodyEl.querySelector('#end-hr-wrap');

      if (durIn) durIn.addEventListener('input', function () { durDirty = true; });
      if (detailIn) detailIn.addEventListener('input', function () { detailDirty = true; });
      if (wIn) wIn.addEventListener('input', function () { wattsDirty = true; });

      function defaultDetailFor(ph, sp) {
        if (ph === 'F7') return 'F7 15min dekomprese';
        const lbl = TOS.getSportMeta(sp).label;
        return ph === 'EXTRA' ? lbl : (ph + ' ' + lbl);
      }

      function syncMetricFields() {
        const kompNow = curPhase === 'F7';
        const meta = TOS.getSportMeta(curSport);
        const wantsWatts = !kompNow && meta.showWatts !== false;
        if (sportWrap) sportWrap.style.display = kompNow ? 'none' : '';
        if (wWrap) wWrap.style.display = wantsWatts ? '' : 'none';
        if (hrWrap) hrWrap.style.display = kompNow ? 'none' : '';
        if (efEl) efEl.style.display = kompNow ? 'none' : '';
        if (metricsGrid) metricsGrid.className = kompNow ? 'field' : (wantsWatts ? 'grid-3' : 'grid-2');
      }

      function updateEf() {
        if (!efEl || !hrIn) return;
        const kompNow = curPhase === 'F7';
        if (kompNow) return;
        const wantsWatts = TOS.getSportMeta(curSport).showWatts !== false;
        const w = (wantsWatts && wIn) ? TOS.toNum(wIn.value) : 0;
        const hr = TOS.toNum(hrIn.value);
        const vt1Warn = (hr > 0 && hr > TOS.state.settings.vt1 && (curPhase === 'F2' || curPhase === 'F5'))
          ? '<span style="color:var(--gold);font-weight:700">⚠ Tep nad VT1 (' + TOS.state.settings.vt1 + '\u00A0bpm)</span>'
          : '';
        if (wantsWatts && w > 0 && hr > 0) {
          let ef = TOS.round2(w / hr);
          let npNote = '';
          if (editAct && w === origAvgWatts && origNpWatts > 0) {
            ef = TOS.round2(origNpWatts / hr);
            npNote = ' (NP ' + origNpWatts + '\u00A0W)';
          } else if (editAct && w === origAvgWatts && hr === origAvgHr && origEf !== null) {
            ef = origEf;
          }
          efEl.innerHTML = 'Aerobní efektivita (EF): <strong>' + TOS.fmtCZ(ef, 2, true) + '\u00A0W/bpm</strong>' + TOS.esc(npNote) + (vt1Warn ? (' • ' + vt1Warn) : '');
        } else if (vt1Warn) {
          efEl.innerHTML = vt1Warn;
        } else if (wantsWatts) {
          efEl.textContent = 'Vyplň průměrné watty a tep pro sledování aerobní efektivity (EF) v Progresu.';
        } else {
          efEl.textContent = '';
        }
      }
      syncMetricFields();
      updateEf();
      if (wIn) wIn.addEventListener('input', updateEf);
      if (hrIn) hrIn.addEventListener('input', updateEf);

      bodyEl.querySelectorAll('[data-end-phase]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curPhase = btn.dataset.endPhase;
          bodyEl.querySelectorAll('[data-end-phase]').forEach(function (b) {
            b.className = 'chip ' + (b.dataset.endPhase === curPhase ? 'active' : '');
          });
          if (!detailDirty && detailIn) {
            detailIn.value = defaultDetailFor(curPhase, curSport);
          }
          if (!durDirty && durIn) {
            durIn.value = curPhase === 'F7' ? '15' : '60';
          }
          syncMetricFields();
          updateEf();
        });
      });

      bodyEl.querySelectorAll('[data-end-sport]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curSport = btn.dataset.endSport;
          bodyEl.querySelectorAll('[data-end-sport]').forEach(function (b) {
            b.className = 'chip ' + (b.dataset.endSport === curSport ? 'active-gold' : '');
          });
          const meta = TOS.getSportMeta(curSport);
          // Při přepnutí ze sportu s výchozími watty (kolo) na jiný sport (běh, turistika...) vyčistit předvyplněné watty
          if (wIn && !wattsDirty && meta.showWatts !== true) {
            wIn.value = '';
          }
          if (!detailDirty && detailIn) {
            detailIn.value = defaultDetailFor(curPhase, curSport);
          }
          syncMetricFields();
          updateEf();
        });
      });

      bodyEl.querySelector('#end-save').addEventListener('click', function () {
        const kompNow = curPhase === 'F7';
        const wantsWatts = !kompNow && TOS.getSportMeta(curSport).showWatts !== false;
        const saveType = kompNow ? 'kompenzace' : curSport;
        const dur = Math.max(1, Math.round(TOS.toNum(durIn.value) || 15));
        const w = (wantsWatts && wIn) ? Math.max(0, Math.round(TOS.toNum(wIn.value))) : 0;
        const hr = (!kompNow && hrIn) ? Math.max(0, Math.round(TOS.toNum(hrIn.value))) : 0;
        const note = bodyEl.querySelector('#end-note').value.trim();
        const fallbackDetail = kompNow
          ? 'F7 Kompenzace'
          : (curPhase === 'EXTRA' ? TOS.getSportMeta(curSport).label : (curPhase + ' ' + TOS.getSportMeta(curSport).label));
        const detail = bodyEl.querySelector('#end-detail').value.trim() || fallbackDetail;

        const parts = [dur + ' min'];
        if (wantsWatts && w > 0) parts.push(w + ' W');
        if (!kompNow && hr > 0) parts.push(hr + ' bpm');
        if (editAct && editAct.value) {
          const origVal = String(editAct.value);
          const kmMatch = origVal.match(/\d+(?:[.,]\d+)?\s*km\b/i);
          const loadMatch = origVal.match(/\bLoad\s+\d+\b/i);
          if (kmMatch) parts.push(kmMatch[0]);
          if (loadMatch) parts.push(loadMatch[0]);
        }
        const valueStr = parts.join(' | ');
        const wattsChanged = !editAct || (w !== origAvgWatts);
        const hrChanged = !editAct || (hr !== origAvgHr);
        let efVal = null;
        if (wantsWatts) {
          if (editAct && !wattsChanged && !hrChanged) {
            efVal = origEf !== null
              ? origEf
              : ((origNpWatts > 0 && hr > 0) ? TOS.round2(origNpWatts / hr) : ((w > 0 && hr > 0) ? TOS.round2(w / hr) : null));
          } else if (editAct && !wattsChanged && origNpWatts > 0) {
            efVal = hr > 0 ? TOS.round2(origNpWatts / hr) : null;
          } else {
            const effW = w > 0 ? w : ((editAct && origNpWatts > 0) ? origNpWatts : 0);
            efVal = (effW > 0 && hr > 0) ? TOS.round2(effW / hr) : null;
          }
        }
        const chosenDate = bodyEl.querySelector('#end-date').value || TOS.todayISO();

        const payload = {
          date: chosenDate,
          phase: curPhase,
          type: saveType,
          detail: detail,
          value: valueStr,
          note: note,
          durationMin: dur,
          avgHr: (!kompNow && hr > 0) ? hr : null,
          avgWatts: (wantsWatts && w > 0) ? w : null,
          ef: efVal
        };
        if (!wantsWatts || (editAct && wattsChanged && origNpWatts > 0)) {
          payload.npWatts = null;
        }

        if (editAct) {
          TOS.updateActivity(editAct.id, payload);
          TOS.closeModal();
          TOS.toast('Aktivita upravena (' + (curPhase === 'EXTRA' ? 'Extra' : curPhase) + ')');
        } else {
          TOS.logActivity(payload);
          TOS.closeModal();
          TOS.toast('Zapsáno: ' + detail + ' (' + valueStr + ')');
        }
      });

      const delBtn = bodyEl.querySelector('#end-del');
      if (delBtn && editAct) {
        let delArmTimer = null;
        const delOrigText = delBtn.textContent;
        delBtn.addEventListener('click', function () {
          if (delBtn.dataset.armed === '1') {
            if (delArmTimer) { clearTimeout(delArmTimer); delArmTimer = null; }
            TOS.deleteActivity(editAct.id, editAct.date, editAct.type);
            TOS.closeModal();
            TOS.toast('Aktivita smazána');
            return;
          }
          delBtn.dataset.armed = '1';
          delBtn.classList.add('btn-danger-armed');
          delBtn.textContent = 'Opravdu smazat?';
          delArmTimer = setTimeout(function () {
            delArmTimer = null;
            if (!delBtn.isConnected) return;
            delete delBtn.dataset.armed;
            delBtn.classList.remove('btn-danger-armed');
            delBtn.textContent = delOrigText;
          }, 3500);
        });
      }
    });
  }

  /* ==================== MODÁLY PRO SILOVÉ LOGOVÁNÍ ==================== */

  function openLogSetModal(exercise, opts) {
    const o = opts || {};
    const editLog = o.editLog || null;
    const setTypeInit = editLog ? editLog.setType : (o.setType || 'Top Set');
    const gym = TOS.getActiveGym();
    const gymId = editLog ? editLog.gymId : (exercise.resistanceType === 'Volna_Vaha' ? (gym ? gym.id : '') : (exercise.gymId || (gym ? gym.id : '')));
    const gymObj = TOS.getGymById(gymId);
    const gymName = gymObj ? gymObj.name : (editLog ? (editLog.gymName || '') : '');
    const machineKey = (editLog && editLog.machineKey)
      ? editLog.machineKey
      : TOS.computeMachineKey(exercise.resistanceType, gymName, exercise.name);
    const cardKey = (o.slotId ? o.slotId + '__' : '') + (exercise.id || machineKey);

    const today = TOS.todayISO();
    const lastTop = TOS.getLastSetForMachine(machineKey, 'Top Set', editLog ? editLog.date : today);
    const lastBack = TOS.getLastSetForMachine(machineKey, 'Back-off Set', editLog ? editLog.date : today);
    const todayTop = !editLog ? TOS.getEnrichedLogs().filter(function (l) {
      return l.date === today && l.machineKey === machineKey && l.setType === 'Top Set';
    }).slice(-1)[0] : null;
    const bestPR = TOS.getBestPRForMachine(machineKey);
    const bw = TOS.getBodyWeightKg();
    const isBwNamed = TOS.isWeightedBodyweightName(exercise.name, exercise.resistanceType);
    const isDumbbellOrKb = TOS.isDumbbellOrKbName(exercise.name);
    const showPlates = !isBwNamed && !isDumbbellOrKb && exercise.resistanceType === 'Volna_Vaha';

    // Propojení živé cílové váhy z RAMP/PAPE panelu do modálu + Série
    let liveRampWeight = null;
    if (!editLog && window.TOSWarmup) {
      const daily = window.TOSWarmup.loadDailyState();
      if (daily.targetWeights && daily.targetWeights[cardKey] !== undefined && daily.targetWeights[cardKey] !== '') {
        liveRampWeight = Math.max(0, TOS.toNum(daily.targetWeights[cardKey]));
      }
    }

    const slotObj = o.slotId ? TOS.getSlotById(o.slotId) : null;
    const slotVariantIds = slotObj ? new Set(TOS.getSlotVariants(slotObj).map(function (v) { return v.id; })) : null;
    if (slotVariantIds && exercise.id) slotVariantIds.add(exercise.id);
    const todaySetsCount = !editLog ? (TOS.state.data.strengthLogs || []).filter(function (l) {
      if (l.date !== today) return false;
      if (o.slotId) {
        if (l.slotId) return l.slotId === o.slotId;
        return !!(l.exerciseId && slotVariantIds && slotVariantIds.has(l.exerciseId));
      }
      return l.exerciseId === exercise.id || l.machineKey === machineKey;
    }).length : 0;
    const canSkipToday = !editLog && todaySetsCount === 0 && !TOS.isCardCompletedEarly(cardKey);
    const isTime = (editLog && editLog.isTime) || TOS.isTimeExercise(exercise, slotObj);
    const dpTarget = !editLog ? TOS.computeDoubleProgressionTarget(slotObj, exercise, lastTop, TOS.state.ui.readiness) : null;
    const initWeightStep = TOS.getWeightStepForExercise(exercise, (lastTop && lastTop.weight) || 0);
    const isoDp = isTime ? dpTarget : null;
    const isoTargetSec = isTime ? (isoDp ? isoDp.reps : (lastTop ? lastTop.reps : 0)) : 0;

    function defaultValsForType(t) {
      if (editLog) {
        return { weight: editLog.weight, reps: editLog.reps, rir: editLog.rir !== '' ? editLog.rir : '0', note: editLog.setupNote || '' };
      }
      if (t === setTypeInit && (o.presetWeight !== undefined || o.presetReps !== undefined)) {
        return {
          weight: o.presetWeight !== undefined ? Math.max(0, TOS.toNum(o.presetWeight)) : (lastTop ? lastTop.weight : 0),
          reps: o.presetReps !== undefined ? Math.max(1, Math.round(TOS.toNum(o.presetReps))) : (lastTop ? lastTop.reps : (isTime ? 45 : 8)),
          rir: o.presetRir !== undefined ? String(o.presetRir) : '1',
          note: ''
        };
      }
      const refTop = todayTop || lastTop;
      const ref = t === 'Back-off Set' ? (lastBack || refTop) : lastTop;
      let w = ref ? ref.weight : 0;
      if (t === 'Top Set' && liveRampWeight !== null) {
        w = liveRampWeight;
      }
      if (!isTime && t === 'Back-off Set' && !lastBack && refTop && refTop.weight > 0) {
        w = TOS.computeBackoffWeight(refTop.weight, isBwNamed, bw);
      }
      const r = ref ? ref.reps : (isTime ? 45 : 8);
      const rirPresc = (slotObj && slotObj.targetRir) || exercise.targetRir || '';
      const rir = ref && ref.rir !== '' ? String(ref.rir) : (TOS.resolveDefaultTargetRir ? TOS.resolveDefaultTargetRir(rirPresc) : '1');
      return { weight: w, reps: r, rir: rir, note: '' };
    }

    const initVals = defaultValsForType(setTypeInit);
    const defaultRest = TOS.getRestForExercise(exercise);

    let html =
      '<div class="row-wrap" style="margin-bottom:10px">' +
        '<span class="badge badge-blue">' + TOS.esc(machineKey) + '</span>' +
        (isTime ? '<span class="badge badge-purple">Výdrž (s)</span>' : '') +
        (editLog ? '<span class="badge">' + TOS.formatDateCZ(editLog.date) + '</span>' : '') +
        (exercise.targetSetsReps ? '<span class="badge">' + TOS.esc(exercise.targetSetsReps) + '</span>' : '') +
        (exercise.targetRir ? '<span class="badge">' + TOS.esc(exercise.targetRir) + '</span>' : '') +
      '</div>';

    if (lastTop || lastBack || bestPR) {
      html += '<div class="setup-box" style="margin-top:0;margin-bottom:10px">';
      if (lastTop) {
        html += '<div><strong>Minulý Top Set:</strong> ' + TOS.esc(lastTop.perfText) + (!isTime && lastTop.e1rm ? ' (1RM ' + TOS.fmtCZ(lastTop.e1rm, 1) + '\u00A0kg)' : '') + ' • ' + TOS.formatDateShortCZ(lastTop.date) + '</div>';
      }
      if (lastBack) {
        html += '<div><strong>Minulý Back-off:</strong> ' + TOS.esc(lastBack.perfText) + ' • ' + TOS.formatDateShortCZ(lastBack.date) + '</div>';
      }
      if (bestPR) {
        html += '<div style="color:var(--gold)"><strong>PR:</strong> ' + TOS.esc(bestPR.perfText) + (!isTime && bestPR.e1rm ? ' | 1RM ' + TOS.fmtCZ(bestPR.e1rm, 1) + '\u00A0kg' : '') + '</div>';
      }
      html += '</div>';
    }

    // Rychlé 1-tap předvolby pro posilovnu (bez duplicity s ± steppery níže)
    if (!editLog && (todayTop || lastTop || lastBack || dpTarget)) {
      html +=
        '<div class="row-wrap" style="margin-bottom:10px">' +
          ((lastTop || lastBack) ? '<button type="button" class="chip" id="q-same">= Minule</button>' : '') +
          (dpTarget ? '<button type="button" class="chip active-gold" id="q-goal">🎯 Cíl</button>' : '') +
          (!isTime && (todayTop || lastTop) ? '<button type="button" class="chip" id="q-minus-15">−15 % BO</button>' : '') +
        '</div>';
    }

    html +=
      '<div class="field">' +
        '<label>Typ série</label>' +
        '<div class="grid-2">' +
          '<button type="button" class="btn btn-sm ' + (setTypeInit === 'Top Set' ? 'btn-gold' : '') + '" data-st="Top Set">Top Set</button>' +
          '<button type="button" class="btn btn-sm ' + (setTypeInit === 'Back-off Set' ? 'btn-primary' : '') + '" data-st="Back-off Set">Back-off Set</button>' +
        '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field">' +
          '<label>Váha (kg) <span class="muted">(0 = vlastní váha)</span></label>' +
          '<div class="stepper">' +
            '<button type="button" data-step-w="-' + initWeightStep + '">−</button>' +
            '<input id="m-weight" class="input tabular" type="number" step="0.25" min="0" value="' + initVals.weight + '">' +
            '<button type="button" data-step-w="' + initWeightStep + '">+</button>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label>' + (isTime ? 'Výdrž (s)' : 'Opakování') + '</label>' +
          '<div class="stepper">' +
            '<button type="button" data-step-r="' + (isTime ? '-5' : '-1') + '">−</button>' +
            '<input id="m-reps" class="input tabular" type="number" step="1" min="1" value="' + initVals.reps + '">' +
            '<button type="button" data-step-r="' + (isTime ? '5' : '1') + '">+</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      (isTime ? (
        '<div class="iso-stopwatch">' +
          '<div class="row-between" style="gap:8px">' +
            '<div><div class="small muted">Vestavěné stopky výdrže' + (isoTargetSec > 0 ? (' (cíl: <strong id="iso-sw-goal">' + isoTargetSec + ' s</strong>)') : '') + '</div><strong id="iso-sw-display" class="tabular" style="font-size:20px">00:00.0</strong></div>' +
            '<div class="row" style="gap:6px">' +
              '<button type="button" id="iso-sw-toggle" class="btn btn-sm btn-primary">▶ Start</button>' +
              '<button type="button" id="iso-sw-reset" class="btn btn-sm btn-ghost">↺ Reset</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      ) : '') +
      '<div class="field">' +
        '<label>RIR (opakování v rezervě)</label>' +
        '<div class="grid-4">' +
          ['0', '1', '2', '3'].map(function (v) {
            return '<button type="button" class="btn btn-sm ' + (String(initVals.rir) === v ? 'btn-primary' : '') + '" data-rir="' + v + '">RIR ' + v + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div id="m-live-calc" class="small muted tabular" style="margin-bottom:8px"></div>' +
      (showPlates ? '<div id="m-plate-box" class="plate-box tabular"></div>' : '') +
      '<div class="field">' +
        '<label>Poznámka k dnešní sérii <span class="muted">(nepřepisuje katalog)</span></label>' +
        '<input id="m-setup" class="input" value="' + TOS.esc(editLog ? (editLog.setupNote || '') : '') + '" placeholder="Pocit, tempo, tahalo rameno...">' +
      '</div>' +
      '<details style="margin-bottom:10px">' +
        '<summary class="small muted">Trvalé nastavení stroje v katalogu' + (exercise.machineSetup ? (': ' + TOS.esc(exercise.machineSetup)) : ' (prázdné)') + '</summary>' +
        '<div class="field" style="margin-top:6px;margin-bottom:0">' +
          '<input id="m-cat-setup" class="input" value="' + TOS.esc(exercise.machineSetup || '') + '" placeholder="Sedák 4, opěrka 2, adaptér...">' +
        '</div>' +
      '</details>';

    let ssPairCandidate = null;
    let ssPhaseCode = '';
    if (!editLog && o.slotId) {
      ssPhaseCode = TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx);
      const ssPlanSlots = TOS.getPlanSlotsForPhase(ssPhaseCode);
      const ssMap = TOS.getSupersetMapForPhase(ssPhaseCode, ssPlanSlots);
      const slotIdx = ssPlanSlots.findIndex(function (sl) { return sl.slotId === o.slotId; });
      const nextSlot = slotIdx >= 0 ? ssPlanSlots[slotIdx + 1] : null;
      if (!ssMap[o.slotId] && nextSlot && !ssMap[nextSlot.slotId]) {
        ssPairCandidate = nextSlot;
      }
    }

    if (!editLog) {
      html +=
        '<label class="row small" style="margin-bottom:10px;cursor:pointer">' +
          '<input id="m-start-rest" type="checkbox" checked style="width:18px;height:18px">' +
          '<span id="m-start-rest-lbl">Po uložení spustit pauzovač (' + TOS.timers.formatMMSS(defaultRest) + ')</span>' +
        '</label>';
      if (ssPairCandidate) {
        html +=
          '<button type="button" id="m-pair-ss" class="btn btn-sm btn-ghost btn-block" style="margin-bottom:10px">' +
            '⛓ Spárovat supersérii s dalším slotem (' + TOS.esc(ssPairCandidate.slotName || ssPairCandidate.slotId) + ')' +
          '</button>';
      }
    }

    if (exercise && exercise.id) {
      const customRestMap = (TOS.state.settings && TOS.state.settings.exerciseRestSec) || {};
      const curCustomRest = TOS.toNum(customRestMap[exercise.id]) > 0 ? Math.round(TOS.toNum(customRestMap[exercise.id])) : 0;
      const restOpts = [
        { sec: 0, lbl: 'Auto' },
        { sec: 60, lbl: '60\u00A0s' },
        { sec: 90, lbl: '90\u00A0s' },
        { sec: 120, lbl: '2:00' },
        { sec: 150, lbl: '2:30' },
        { sec: 180, lbl: '3:00' }
      ];
      html +=
        '<div class="field">' +
          '<label>Vlastní pauza cviku:</label>' +
          '<div class="ex-rest-chips">' +
            restOpts.map(function (ro) {
              const isAct = ro.sec === curCustomRest;
              return '<button type="button" class="chip' + (isAct ? ' active' : '') + '" data-ex-rest="' + ro.sec + '">' + ro.lbl + '</button>';
            }).join('') +
          '</div>' +
        '</div>';
      const customStepMap = (TOS.state.settings && TOS.state.settings.exerciseWeightStep) || {};
      const curCustomStep = TOS.toNum(customStepMap[exercise.id]) >= 0.25 ? TOS.round2(TOS.toNum(customStepMap[exercise.id])) : 0;
      const stepOpts = [
        { val: 0, lbl: 'Auto' },
        { val: 1.25, lbl: '1,25\u00A0kg' },
        { val: 2.5, lbl: '2,5\u00A0kg' },
        { val: 5, lbl: '5\u00A0kg' }
      ];
      html +=
        '<div class="field">' +
          '<label>Krok zátěže (DP & ±):</label>' +
          '<div class="ex-rest-chips">' +
            stepOpts.map(function (so) {
              const isAct = Math.abs(so.val - curCustomStep) < 0.001;
              return '<button type="button" class="chip' + (isAct ? ' active' : '') + '" data-ex-wstep="' + so.val + '">' + so.lbl + '</button>';
            }).join('') +
          '</div>' +
        '</div>';
    }

    html +=
      '<div class="row" style="gap:8px">' +
        '<button type="button" id="m-save-set" class="btn btn-green btn-block">' + (editLog ? 'Uložit úpravu' : 'Uložit sérii') + '</button>' +
        (editLog ? '<button type="button" id="m-del-set" class="btn btn-danger">Smazat</button>' : '') +
      '</div>';
    if (canSkipToday) {
      html +=
        '<button type="button" id="m-skip-today" class="btn btn-sm btn-ghost btn-block" style="margin-top:8px">' +
          'Přeskočit tento cvik pro dnešek' +
        '</button>';
    }

    TOS.openModal(editLog ? ('Upravit sérii — ' + exercise.name) : exercise.name, html, function (bodyEl) {
      let curType = setTypeInit;
      let curRir = String(initVals.rir);
      const wIn = bodyEl.querySelector('#m-weight');
      const rIn = bodyEl.querySelector('#m-reps');
      const calcEl = bodyEl.querySelector('#m-live-calc');
      const plateEl = bodyEl.querySelector('#m-plate-box');

      function refreshLiveCalc() {
        const w = Math.max(0, TOS.toNum(wIn.value));
        const r = Math.max(0, TOS.toNum(rIn.value));
        if (isTime) {
          calcEl.textContent = 'Výdrž: ' + Math.round(r) + '\u00A0s' + (w > 0 ? (' • Přídavná zátěž: +' + TOS.fmtCZ(w, 2) + '\u00A0kg') : ' • Vlastní váha');
        } else if (isBwNamed && bw > 0 && w > 0) {
          const effW = TOS.round1(bw + w);
          calcEl.textContent = 'Efektivně (BW ' + TOS.fmtCZ(bw, 1) + ' + ' + TOS.fmtCZ(w, 2) + '\u00A0kg = ' + TOS.fmtCZ(effW, 1) + '\u00A0kg) • 1RM: ' + TOS.fmtCZ(TOS.calcE1RM(effW, r), 1) + '\u00A0kg';
        } else if (w <= 0) {
          calcEl.textContent = 'Vlastní váha × ' + r + ' opakování' + (isBwNamed && bw > 0 ? (' (BW ' + TOS.fmtCZ(bw, 1) + '\u00A0kg → 1RM ~' + TOS.fmtCZ(TOS.calcE1RM(bw, r), 1) + '\u00A0kg)') : '');
        } else {
          calcEl.textContent = 'Odhad 1RM: ' + TOS.fmtCZ(TOS.calcE1RM(w, r), 1) + '\u00A0kg  •  Tonáž série: ' + TOS.fmtCZ(TOS.calcTonnage(w, r), 2) + '\u00A0kg';
        }
        if (plateEl && !isTime) {
          const p = TOS.calcBarbellPlates(w, 20);
          if (w <= 20) {
            plateEl.textContent = 'Kotouče / strana (20\u00A0kg osa): pouze prázdná osa';
          } else {
            const parts = p.plates.map(function (it) { return it.count + '×' + TOS.fmtCZ(it.weight, 2) + '\u00A0kg'; }).join(' + ');
            plateEl.innerHTML = '<strong>Kotouče / strana (20\u00A0kg osa):</strong> ' + (parts || '—') +
              (p.remainder > 0 ? (' (+ zbytek ' + TOS.fmtCZ(p.remainder, 2) + '\u00A0kg)') : '');
          }
        } else if (plateEl && isTime) {
          plateEl.style.display = 'none';
        }
      }
      refreshLiveCalc();

      // Vestavěné 1-tap stopky (Date.now() bez driftu) + zvukové/vibrační ohlášení cíle výdrže
      let swRunning = false;
      let swStartMs = 0;
      let swAccumMs = 0;
      let swTimerId = null;
      let swGoalReached = false;
      let swLastBonusSec = 0;
      const swDisp = bodyEl.querySelector('#iso-sw-display');
      const swToggleBtn = bodyEl.querySelector('#iso-sw-toggle');
      const swResetBtn = bodyEl.querySelector('#iso-sw-reset');

      function formatSwMs(ms) {
        const totalTenths = Math.max(0, Math.floor(ms / 100));
        const tenths = totalTenths % 10;
        const totalSec = Math.floor(totalTenths / 10);
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + '.' + tenths;
      }
      function stopSwInterval() {
        if (swTimerId) {
          clearInterval(swTimerId);
          swTimerId = null;
        }
        TOS.wakeLock.release('isoStopwatch');
      }
      if (isTime && swDisp && swToggleBtn && swResetBtn) {
        swToggleBtn.addEventListener('click', function () {
          if (!swRunning) {
            TOS.audio.unlock();
            swRunning = true;
            swStartMs = Date.now();
            TOS.wakeLock.acquire('isoStopwatch');
            swToggleBtn.textContent = '⏹ Stop';
            swToggleBtn.className = 'btn btn-sm btn-danger';
            swTimerId = setInterval(function () {
              const curMs = swAccumMs + (Date.now() - swStartMs);
              swDisp.textContent = formatSwMs(curMs);
              if (isoTargetSec > 0) {
                const curSec = Math.floor(curMs / 1000);
                if (!swGoalReached && curSec >= isoTargetSec) {
                  swGoalReached = true;
                  swLastBonusSec = curSec;
                  swDisp.style.color = 'var(--green)';
                  TOS.audio.chime();
                  if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
                } else if (swGoalReached && curSec >= swLastBonusSec + 5) {
                  swLastBonusSec = curSec;
                  TOS.audio.beep(880, 100, 'sine', 0.16);
                }
              }
            }, 100);
          } else {
            swRunning = false;
            swAccumMs += (Date.now() - swStartMs);
            stopSwInterval();
            swDisp.textContent = formatSwMs(swAccumMs);
            swToggleBtn.textContent = '▶ Start';
            swToggleBtn.className = 'btn btn-sm btn-primary';
            const elapsedSec = Math.max(1, Math.round(swAccumMs / 1000));
            rIn.value = elapsedSec;
            refreshLiveCalc();
          }
        });
        swResetBtn.addEventListener('click', function () {
          swRunning = false;
          swAccumMs = 0;
          swGoalReached = false;
          swLastBonusSec = 0;
          stopSwInterval();
          swDisp.textContent = '00:00.0';
          swDisp.style.color = '';
          swToggleBtn.textContent = '▶ Start';
          swToggleBtn.className = 'btn btn-sm btn-primary';
        });
      }

      wIn.addEventListener('input', refreshLiveCalc);
      rIn.addEventListener('input', refreshLiveCalc);

      function selectSetType(t) {
        curType = t;
        bodyEl.querySelectorAll('[data-st]').forEach(function (b) {
          b.className = 'btn btn-sm ' + (b.dataset.st === curType ? (curType === 'Top Set' ? 'btn-gold' : 'btn-primary') : '');
        });
      }

      const qSame = bodyEl.querySelector('#q-same');
      if (qSame) {
        qSame.addEventListener('click', function () {
          const ref = curType === 'Back-off Set' ? (lastBack || lastTop) : lastTop;
          if (!ref) return;
          wIn.value = ref.weight;
          rIn.value = ref.reps;
          refreshLiveCalc();
        });
      }
      const qGoal = bodyEl.querySelector('#q-goal');
      if (qGoal && dpTarget) {
        qGoal.addEventListener('click', function () {
          selectSetType('Top Set');
          wIn.value = dpTarget.weight;
          rIn.value = dpTarget.reps;
          if (dpTarget.rir !== undefined && dpTarget.rir !== '') {
            curRir = String(dpTarget.rir);
            bodyEl.querySelectorAll('[data-rir]').forEach(function (b) {
              b.className = 'btn btn-sm ' + (b.dataset.rir === curRir ? 'btn-primary' : '');
            });
          }
          refreshLiveCalc();
        });
      }
      const qMinus15 = bodyEl.querySelector('#q-minus-15');
      if (qMinus15) {
        qMinus15.addEventListener('click', function () {
          const base = todayTop || lastTop;
          selectSetType('Back-off Set');
          if (base && base.weight > 0) {
            wIn.value = TOS.computeBackoffWeight(base.weight, isBwNamed, bw);
            rIn.value = base.reps;
          }
          refreshLiveCalc();
        });
      }

      bodyEl.querySelectorAll('[data-st]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          selectSetType(btn.dataset.st);
          if (!editLog) {
            const v = defaultValsForType(curType);
            wIn.value = v.weight;
            rIn.value = v.reps;
            curRir = String(v.rir);
            bodyEl.querySelectorAll('[data-rir]').forEach(function (b) {
              b.className = 'btn btn-sm ' + (b.dataset.rir === curRir ? 'btn-primary' : '');
            });
            refreshLiveCalc();
          }
        });
      });

      bodyEl.querySelectorAll('[data-rir]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curRir = btn.dataset.rir;
          bodyEl.querySelectorAll('[data-rir]').forEach(function (b) {
            b.className = 'btn btn-sm ' + (b.dataset.rir === curRir ? 'btn-primary' : '');
          });
        });
      });

      bodyEl.querySelectorAll('[data-step-w]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const next = Math.max(0, TOS.round2(TOS.toNum(wIn.value) + parseFloat(btn.dataset.stepW)));
          wIn.value = next;
          refreshLiveCalc();
        });
      });

      bodyEl.querySelectorAll('[data-step-r]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const next = Math.max(1, Math.round(TOS.toNum(rIn.value) + parseInt(btn.dataset.stepR, 10)));
          rIn.value = next;
          refreshLiveCalc();
        });
      });

      bodyEl.querySelector('#m-save-set').addEventListener('click', function () {
        // Pokud při ukládání izometrie stále běží stopky, automaticky je zastavíme a převezmeme čas
        if (isTime && swRunning) {
          swRunning = false;
          swAccumMs += (Date.now() - swStartMs);
          stopSwInterval();
          const elapsedSec = Math.max(1, Math.round(swAccumMs / 1000));
          rIn.value = elapsedSec;
        }
        const w = Math.max(0, TOS.toNum(wIn.value));
        const r = Math.max(1, Math.round(TOS.toNum(rIn.value)));
        const setupNote = bodyEl.querySelector('#m-setup').value.trim();
        const catSetupEl = bodyEl.querySelector('#m-cat-setup');
        const newCatSetup = catSetupEl ? catSetupEl.value.trim() : (exercise.machineSetup || '');
        if (exercise.id && newCatSetup !== String(exercise.machineSetup || '').trim()) {
          TOS.updateExerciseSetup(exercise.id, { machineSetup: newCatSetup }, { skipRender: true });
        }

        if (editLog) {
          TOS.updateSet(editLog.id, {
            weight: w,
            reps: r,
            rir: curRir,
            setType: curType,
            slotId: editLog.slotId || o.slotId || '',
            setupNote: setupNote
          });
          TOS.closeModal();
          TOS.toast('Série upravena');
        } else {
          const phaseCode = TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx);
          const splitKey = (TOS.getActiveSplitLogName && TOS.getActiveSplitLogName(phaseCode)) || TOS.phaseIdxToSplitKey(TOS.state.ui.currentPhaseIdx) || exercise.split || 'Upper';
          if (typeof TOS.recordStrengthZoneAction === 'function') {
            TOS.recordStrengthZoneAction(phaseCode, { cardKey: cardKey, slotId: o.slotId || '', exerciseId: exercise.id });
          }
          if (TOS._workoutUI.expandedInlineExIds[cardKey]) delete TOS._workoutUI.expandedInlineExIds[cardKey];
          if (TOS._workoutUI.expandedDoneCards[cardKey]) delete TOS._workoutUI.expandedDoneCards[cardKey];
          if (TOS._workoutUI.drafts[cardKey]) delete TOS._workoutUI.drafts[cardKey];
          document.querySelectorAll('.inline-logger[data-il-dirty="1"]').forEach(function (ilEl) {
            if (ilEl.dataset.ilCard === cardKey) ilEl.removeAttribute('data-il-dirty');
          });
          const savedRec = TOS.logSet({
            date: TOS.todayISO(),
            gymId: gymId,
            split: splitKey,
            muscle: exercise.muscle,
            slotId: o.slotId || '',
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            metricType: isTime ? 'time' : 'reps',
            setType: curType,
            weight: w,
            reps: r,
            rir: curRir,
            setupNote: setupNote
          }, { skipRender: true });
          const startRest = bodyEl.querySelector('#m-start-rest');
          TOS.closeModal();
          const savedMsg = 'Zapsáno: ' + (isTime ? (w > 0 ? ('+' + w + ' kg × ' + r + ' s') : ('Výdrž ' + r + ' s')) : (w > 0 ? (w + ' kg × ' + r) : ('BW × ' + r)));
          TOS.timers.triggerRestOrSuperset(exercise, o.slotId || '', phaseCode, splitKey, savedMsg, savedRec, !!(startRest && startRest.checked));
        }
      });

      const delBtn = bodyEl.querySelector('#m-del-set');
      if (delBtn && editLog) {
        delBtn.addEventListener('click', function () {
          if (TOS._workoutUI && editLog.slotId && TOS._workoutUI.nextUpSlotId === editLog.slotId) {
            TOS._workoutUI.nextUpSlotId = '';
          }
          TOS.closeModal();
          TOS.deleteSet(editLog.id, { allowUndo: true });
        });
      }

      const pairSsBtn = bodyEl.querySelector('#m-pair-ss');
      if (pairSsBtn && ssPairCandidate) {
        pairSsBtn.addEventListener('click', function () {
          TOS.toggleSupersetPair(ssPhaseCode, o.slotId, ssPairCandidate.slotId, false);
          TOS.closeModal();
          TOS.renderActiveTab();
          TOS.toast('Supersérie spárována');
        });
      }

      const skipTodayBtn = bodyEl.querySelector('#m-skip-today');
      if (skipTodayBtn && canSkipToday) {
        skipTodayBtn.addEventListener('click', function () {
          if (typeof TOS.recordStrengthZoneAction === 'function') {
            TOS.recordStrengthZoneAction(TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx), { cardKey: cardKey, slotId: o.slotId || '', exerciseId: exercise.id });
          }
          TOS.setCardCompletedEarly(cardKey, true);
          delete TOS._workoutUI.expandedDoneCards[cardKey];
          delete TOS._workoutUI.expandedInlineExIds[cardKey];
          if (o.slotId && TOS._workoutUI && TOS._workoutUI.nextUpSlotId === o.slotId) {
            TOS._workoutUI.nextUpSlotId = '';
          }
          TOS.closeModal();
          TOS.renderActiveTab();
          TOS.toast('Cvik přeskočen pro dnešek');
        });
      }

      if (exercise && exercise.id) {
        bodyEl.querySelectorAll('[data-ex-rest]').forEach(function (chipBtn) {
          chipBtn.addEventListener('click', function () {
            const sec = parseInt(chipBtn.dataset.exRest, 10) || 0;
            TOS.setRestForExercise(exercise.id, sec);
            bodyEl.querySelectorAll('[data-ex-rest]').forEach(function (b) {
              b.classList.toggle('active', parseInt(b.dataset.exRest, 10) === sec);
            });
            const restLbl = bodyEl.querySelector('#m-start-rest-lbl');
            if (restLbl) {
              restLbl.textContent = 'Po uložení spustit pauzovač (' + TOS.timers.formatMMSS(TOS.getRestForExercise(exercise)) + ')';
            }
          });
        });
        bodyEl.querySelectorAll('[data-ex-wstep]').forEach(function (chipBtn) {
          chipBtn.addEventListener('click', function () {
            const val = parseFloat(chipBtn.dataset.exWstep) || 0;
            TOS.setWeightStepForExercise(exercise.id, val);
            bodyEl.querySelectorAll('[data-ex-wstep]').forEach(function (b) {
              b.classList.toggle('active', Math.abs((parseFloat(b.dataset.exWstep) || 0) - val) < 0.001);
            });
            const effStep = TOS.getWeightStepForExercise(exercise, TOS.toNum(wIn.value));
            const stepBtns = bodyEl.querySelectorAll('[data-step-w]');
            if (stepBtns.length >= 2) {
              stepBtns[0].dataset.stepW = String(-effStep);
              stepBtns[1].dataset.stepW = String(effStep);
            }
            TOS.toast(val > 0 ? ('Krok zátěže: ' + TOS.fmtCZ(val, 2) + '\u00A0kg') : 'Krok zátěže: Auto');
          });
        });
      }

      // Bezpečný úklid intervalu stopek při zavření modálu
      return function () {
        stopSwInterval();
      };
    });
  }

  function openAddExtraExerciseModal(phaseCode, splitKey) {
    const activeGymId = TOS.state.ui.activeGymId;
    const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
    const activeSlotExIds = new Set();
    planSlots.forEach(function (sl) {
      const aId = TOS.getActiveExerciseIdForSlot(sl);
      if (aId) activeSlotExIds.add(aId);
    });
    const allMatchingGym = TOS.state.data.catalog.filter(function (ex) {
      if (ex.archived) return false;
      if (activeSlotExIds.has(ex.id)) return false;
      if (!activeGymId) return true;
      return ex.resistanceType === 'Volna_Vaha' || !ex.gymId || ex.gymId === activeGymId;
    }).sort(function (a, b) {
      return String(a.name).localeCompare(String(b.name), 'cs');
    });

    function addExtraPersistent(exId) {
      if (!TOS.state.ui.extraExercisesByPhase || typeof TOS.state.ui.extraExercisesByPhase !== 'object') {
        TOS.state.ui.extraExercisesByPhase = {};
      }
      if (!Array.isArray(TOS.state.ui.extraExercisesByPhase[phaseCode])) {
        TOS.state.ui.extraExercisesByPhase[phaseCode] = [];
      }
      if (TOS.state.ui.extraExercisesByPhase[phaseCode].indexOf(exId) === -1) {
        TOS.state.ui.extraExercisesByPhase[phaseCode].push(exId);
        TOS.state.ui.extraExercisesDate = TOS.todayISO();
        TOS.save({ uiOnly: true });
      }
    }

    let html =
      '<div class="field"><input id="ex-search" class="input" placeholder="Hledat cvik v katalogu..."></div>' +
      '<div id="ex-pick-list" style="max-height:50vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div>' +
      '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:10px">' +
        '<button type="button" id="btn-go-new-ex" class="btn btn-primary btn-block">+ Vytvořit úplně nový cvik</button>' +
      '</div>';

    TOS.openModal('Přidat cvik do dnešního tréninku', html, function (bodyEl) {
      const listEl = bodyEl.querySelector('#ex-pick-list');
      const searchEl = bodyEl.querySelector('#ex-search');

      function renderList(q) {
        const ql = (q || '').toLowerCase();
        const filtered = allMatchingGym.filter(function (ex) {
          return !ql || ex.name.toLowerCase().indexOf(ql) !== -1 || (ex.muscle || '').toLowerCase().indexOf(ql) !== -1;
        });
        listEl.innerHTML = filtered.slice(0, 40).map(function (ex) {
          return '<button type="button" class="btn btn-sm" data-add-ex="' + TOS.esc(ex.id) + '" style="justify-content:space-between;text-align:left">' +
            '<span><strong>' + TOS.esc(ex.name) + '</strong> <span class="muted">(' + TOS.esc(ex.muscle || ex.pattern) + ')</span></span>' +
            '<span class="badge">' + TOS.esc(ex.resistanceType === 'Volna_Vaha' ? 'Volná' : (ex.gymName || 'Stroj')) + '</span>' +
            '</button>';
        }).join('') || '<div class="muted small">Žádný cvik nenalezen.</div>';

        listEl.querySelectorAll('[data-add-ex]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            addExtraPersistent(btn.dataset.addEx);
            TOS.closeModal();
            TOS.renderActiveTab();
            TOS.toast('Cvik přidán do dnešní jednotky');
          });
        });
      }

      renderList('');
      searchEl.addEventListener('input', function () { renderList(searchEl.value); });

      bodyEl.querySelector('#btn-go-new-ex').addEventListener('click', function () {
        openCreateExerciseModal(splitKey, function (newEx) {
          addExtraPersistent(newEx.id);
        });
      });
    });
  }

  function openCreateExerciseModal(defaultSplitKey, onCreated, opts) {
    const o = opts || {};
    const tpl = o.templateExercise || null;
    const gyms = TOS.state.data.gyms || [];
    const activeGymId = TOS.state.ui.activeGymId || (gyms[0] ? gyms[0].id : '');
    let initGymId = activeGymId;
    if (tpl && tpl.gymId && gyms.length > 1) {
      const otherGym = gyms.find(function (g) { return g.id !== tpl.gymId; });
      if (otherGym) initGymId = otherGym.id;
    }
    const muscles = TOS.MUSCLES.slice();
    const patterns = TOS.PATTERNS.slice();
    const catalogSorted = (TOS.state.data.catalog || []).filter(function (c) { return !c.archived; }).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), 'cs');
    });

    const initSlots = new Set(
      Array.isArray(o.defaultSlotIds) && o.defaultSlotIds.length
        ? o.defaultSlotIds
        : (tpl ? TOS.getSlotIdsForExercise(tpl.id) : [])
    );
    const initMetric = tpl ? (TOS.isTimeExercise(tpl, null) ? 'time' : 'reps') : 'reps';
    const initRes = tpl ? (tpl.resistanceType || 'Stroj/Kladka') : 'Stroj/Kladka';
    const initSplits = tpl && Array.isArray(tpl.targetSplits) && tpl.targetSplits.length
      ? tpl.targetSplits
      : (defaultSplitKey ? [defaultSplitKey] : []);

    const gymOptions = gyms.length
      ? gyms.map(function (g) { return '<option value="' + TOS.esc(g.id) + '" ' + (g.id === initGymId ? 'selected' : '') + '>' + TOS.esc(g.name) + '</option>'; }).join('')
      : '<option value="">— Zatím bez fitka —</option>';

    const slotsByPhase = { F1: [], F3: [], F6: [] };
    (TOS.state.data.planSlots || []).forEach(function (sl) {
      const ph = String(sl.phase || '').toUpperCase();
      if (slotsByPhase[ph]) slotsByPhase[ph].push(sl);
    });
    const hasAnySlots = slotsByPhase.F1.length || slotsByPhase.F3.length || slotsByPhase.F6.length;
    const slotsHtml = hasAnySlots
      ? ('<div class="field"><label>Zařadit do slotů (Plan_Sloty)</label>' +
          ['F1', 'F3', 'F6'].map(function (ph) {
            if (!slotsByPhase[ph].length) return '';
            return '<div style="margin-bottom:6px">' +
              '<div class="small muted" style="font-weight:700;margin-bottom:3px">' + ph + '</div>' +
              '<div class="row-wrap">' +
                slotsByPhase[ph].map(function (sl) {
                  const chk = initSlots.has(sl.slotId) ? 'checked' : '';
                  return '<label class="chip" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;font-size:12px">' +
                    '<input type="checkbox" name="nx-slot" value="' + TOS.esc(sl.slotId) + '" ' + chk + '> ' + TOS.esc(sl.slotName || sl.slotId) +
                  '</label>';
                }).join('') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>')
      : '';

    const html =
      '<div class="field"><label>Předvyplnit ze šablony existujícího cviku</label>' +
        '<select id="nx-tpl" class="select">' +
          '<option value="">— Prázdný formulář —</option>' +
          catalogSorted.map(function (c) {
            return '<option value="' + TOS.esc(c.id) + '" ' + (tpl && tpl.id === c.id ? 'selected' : '') + '>' +
              TOS.esc(c.name) + (c.gymName ? (' (' + TOS.esc(c.gymName) + ')') : '') +
            '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="field"><label>Název cviku *</label><input id="nx-name" class="input" value="' + TOS.esc(tpl ? tpl.name : '') + '" placeholder="Např. Chest Press stroj"></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Typ odporu</label><select id="nx-res" class="select">' +
          '<option value="Stroj/Kladka" ' + (initRes !== 'Volna_Vaha' ? 'selected' : '') + '>Stroj / Kladka</option>' +
          '<option value="Volna_Vaha" ' + (initRes === 'Volna_Vaha' ? 'selected' : '') + '>Volná váha</option>' +
        '</select></div>' +
        '<div class="field" id="nx-gym-wrap" style="' + (initRes === 'Volna_Vaha' ? 'display:none' : '') + '"><label>Posilovna</label><select id="nx-gym" class="select">' + gymOptions + '</select></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Pohybový vzor (CNS priorita)</label><select id="nx-pattern" class="select">' +
          patterns.map(function (p) { return '<option value="' + TOS.esc(p) + '" ' + (tpl && tpl.pattern === p ? 'selected' : '') + '>' + TOS.esc(p) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>Svalová partie</label><select id="nx-muscle" class="select">' +
          muscles.map(function (m) { return '<option value="' + TOS.esc(m) + '" ' + (tpl && tpl.muscle === m ? 'selected' : '') + '>' + TOS.esc(m) + '</option>'; }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label>Typ metriky</label>' +
        '<div class="grid-2">' +
          '<button type="button" class="btn btn-sm ' + (initMetric === 'reps' ? 'btn-primary' : '') + '" data-nx-metric="reps">Opakování</button>' +
          '<button type="button" class="btn btn-sm ' + (initMetric === 'time' ? 'btn-primary' : '') + '" data-nx-metric="time">Izometrická výdrž (s)</button>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Určeno pro split</label>' +
        '<div class="row-wrap">' +
          ['Full Body (A)', 'Upper', 'Full Body (B)', 'Lower', 'Abs'].map(function (sp) {
            const chk = initSplits.indexOf(sp) !== -1 ? 'checked' : '';
            return '<label class="chip" style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" name="nx-sp" value="' + sp + '" ' + chk + '> ' + sp + '</label>';
          }).join('') +
        '</div>' +
      '</div>' +
      slotsHtml +
      '<div class="grid-2">' +
        '<div class="field"><label>Cílové série × op./čas</label><input id="nx-sr" class="input" value="' + TOS.esc(tpl ? (tpl.targetSetsReps || '') : '') + '" placeholder="2 × 8–10"></div>' +
        '<div class="field"><label>Cílové RIR</label><input id="nx-rir" class="input" value="' + TOS.esc(tpl ? (tpl.targetRir || '') : '') + '" placeholder="RIR 1"></div>' +
      '</div>' +
      '<div class="field"><label>Nastavení stroje</label><input id="nx-setup" class="input" placeholder="Sedák, opěrka, adaptér..."></div>' +
      '<div class="field"><label>Biomechanická poznámka</label><textarea id="nx-bio" class="textarea" placeholder="Tempo, pozice loktů...">' + TOS.esc(tpl ? (tpl.biomechanics || '') : '') + '</textarea></div>' +
      '<div class="field"><label>Bezpečnostní protokol</label><input id="nx-safe" class="input" value="' + TOS.esc(tpl ? (tpl.safetyProtocol || '') : '') + '" placeholder="Volitelná poznámka k bezpečnosti..."></div>' +
      '<button type="button" id="nx-save" class="btn btn-green btn-block">Uložit cvik do katalogu</button>';

    TOS.openModal(tpl ? 'Duplikovat cvik do Katalog_Cviku' : 'Nový cvik do Katalog_Cviku', html, function (bodyEl) {
      let curMetric = initMetric;
      const resSel = bodyEl.querySelector('#nx-res');
      const gymWrap = bodyEl.querySelector('#nx-gym-wrap');
      const patSel = bodyEl.querySelector('#nx-pattern');
      const musSel = bodyEl.querySelector('#nx-muscle');
      const rirIn = bodyEl.querySelector('#nx-rir');

      function setMetricUI(m) {
        curMetric = m === 'time' ? 'time' : 'reps';
        bodyEl.querySelectorAll('[data-nx-metric]').forEach(function (b) {
          b.className = 'btn btn-sm ' + (b.dataset.nxMetric === curMetric ? 'btn-primary' : '');
        });
      }

      bodyEl.querySelectorAll('[data-nx-metric]').forEach(function (btn) {
        btn.addEventListener('click', function () { setMetricUI(btn.dataset.nxMetric); });
      });

      resSel.addEventListener('change', function () {
        gymWrap.style.display = resSel.value === 'Volna_Vaha' ? 'none' : 'block';
      });

      patSel.addEventListener('change', function () {
        const def = TOS.PATTERN_DEFAULTS[patSel.value];
        if (!def) return;
        if (def.muscle) musSel.value = def.muscle;
        if (def.metricType) setMetricUI(def.metricType);
        if (def.targetRir && !rirIn.value.trim()) rirIn.value = def.targetRir;
      });
      if (!tpl) {
        const initDef = TOS.PATTERN_DEFAULTS[patSel.value];
        if (initDef) {
          if (initDef.muscle) musSel.value = initDef.muscle;
          if (initDef.metricType) setMetricUI(initDef.metricType);
          if (initDef.targetRir && !rirIn.value.trim()) rirIn.value = initDef.targetRir;
        }
      }

      const tplSel = bodyEl.querySelector('#nx-tpl');
      if (tplSel) {
        tplSel.addEventListener('change', function () {
          const picked = TOS.getCatalogById(tplSel.value);
          if (!picked) return;
          bodyEl.querySelector('#nx-name').value = picked.name || '';
          resSel.value = picked.resistanceType === 'Volna_Vaha' ? 'Volna_Vaha' : 'Stroj/Kladka';
          gymWrap.style.display = resSel.value === 'Volna_Vaha' ? 'none' : 'block';
          if (picked.resistanceType !== 'Volna_Vaha' && gyms.length > 1) {
            const gymSel = bodyEl.querySelector('#nx-gym');
            if (gymSel) {
              if (activeGymId && activeGymId !== picked.gymId) {
                gymSel.value = activeGymId;
              } else {
                const other = gyms.find(function (g) { return g.id !== picked.gymId; });
                if (other) gymSel.value = other.id;
              }
            }
          }
          if (picked.pattern) patSel.value = picked.pattern;
          if (picked.muscle) musSel.value = picked.muscle;
          setMetricUI(TOS.isTimeExercise(picked, null) ? 'time' : 'reps');
          bodyEl.querySelector('#nx-sr').value = picked.targetSetsReps || '';
          rirIn.value = picked.targetRir || '';
          bodyEl.querySelector('#nx-setup').value = '';
          bodyEl.querySelector('#nx-bio').value = picked.biomechanics || '';
          bodyEl.querySelector('#nx-safe').value = picked.safetyProtocol || '';
          const spSet = new Set(Array.isArray(picked.targetSplits) ? picked.targetSplits : (picked.split ? [picked.split] : []));
          bodyEl.querySelectorAll('input[name="nx-sp"]').forEach(function (cb) { cb.checked = spSet.has(cb.value); });
          const slSet = new Set(TOS.getSlotIdsForExercise(picked.id));
          if (Array.isArray(o.defaultSlotIds)) {
            o.defaultSlotIds.forEach(function (sid) { if (sid) slSet.add(sid); });
          }
          bodyEl.querySelectorAll('input[name="nx-slot"]').forEach(function (cb) { cb.checked = slSet.has(cb.value); });
        });
      }

      bodyEl.querySelector('#nx-save').addEventListener('click', function () {
        const name = bodyEl.querySelector('#nx-name').value.trim();
        if (!name) return TOS.toast('Zadej název cviku.');
        const splits = Array.from(bodyEl.querySelectorAll('input[name="nx-sp"]:checked')).map(function (el) { return el.value; });
        const slotIds = Array.from(bodyEl.querySelectorAll('input[name="nx-slot"]:checked')).map(function (el) { return el.value; });
        const ex = TOS.addExercise({
          name: name,
          resistanceType: resSel.value,
          gymId: resSel.value === 'Volna_Vaha' ? '' : bodyEl.querySelector('#nx-gym').value,
          muscle: musSel.value,
          pattern: patSel.value,
          metricType: curMetric,
          targetSplits: splits,
          slotIds: slotIds,
          targetSetsReps: bodyEl.querySelector('#nx-sr').value.trim(),
          targetRir: rirIn.value.trim(),
          machineSetup: bodyEl.querySelector('#nx-setup').value.trim(),
          biomechanics: bodyEl.querySelector('#nx-bio').value.trim(),
          safetyProtocol: bodyEl.querySelector('#nx-safe').value.trim()
        }, { skipRender: true });
        if (typeof onCreated === 'function') onCreated(ex);
        TOS.closeModal();
        TOS.renderActiveTab();
        TOS.toast('Cvik uložen: ' + ex.name);
      });
    });
  }

  /* ==================== BOTTOM SHEET PRO PŘEPÍNÁNÍ VARIANT SLOTU ==================== */

  function openCatalogPickerForSlot(slot, phaseCode, splitKey) {
    const activeGymId = TOS.state.ui.activeGymId;
    const allCatalog = (TOS.state.data.catalog || []).filter(function (c) { return !c.archived; }).slice().sort(function (a, b) {
      const aIn = TOS.isExerciseAvailableInGym(a, activeGymId) ? 0 : 1;
      const bIn = TOS.isExerciseAvailableInGym(b, activeGymId) ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      return String(a.name).localeCompare(String(b.name), 'cs');
    });

    const html =
      '<div class="small muted" style="margin-bottom:8px">Nouzová náhrada pro slot <strong>' + TOS.esc(slot.slotName || slot.slotId) + '</strong>.</div>' +
      '<div class="field"><input id="slot-cat-search" class="input" placeholder="Hledat libovolný cvik v katalogu..."></div>' +
      '<div id="slot-cat-list" style="max-height:52vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div>' +
      '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:10px">' +
        '<button type="button" id="slot-cat-new" class="btn btn-primary btn-block">+ Vytvořit nový cvik</button>' +
      '</div>';

    TOS.openModal('Vybrat jiný cvik — ' + (slot.slotName || slot.slotId), html, function (bodyEl) {
      const listEl = bodyEl.querySelector('#slot-cat-list');
      const searchEl = bodyEl.querySelector('#slot-cat-search');

      function renderList(q) {
        const ql = (q || '').toLowerCase();
        const filtered = allCatalog.filter(function (ex) {
          return !ql ||
            String(ex.name || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.muscle || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.gymName || '').toLowerCase().indexOf(ql) !== -1;
        });
        listEl.innerHTML = filtered.slice(0, 50).map(function (ex) {
          const inGym = TOS.isExerciseAvailableInGym(ex, activeGymId);
          return '<button type="button" class="btn btn-sm" data-pick-slot-ex="' + TOS.esc(ex.id) + '" style="justify-content:space-between;text-align:left;' + (!inGym ? 'opacity:0.75' : '') + '">' +
            '<span><strong>' + TOS.esc(ex.name) + '</strong> <span class="muted">(' + TOS.esc(ex.muscle || ex.pattern || '') + ')</span></span>' +
            '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '">' +
              TOS.esc(ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : (ex.gymName || 'Stroj')) +
            '</span>' +
          '</button>';
        }).join('') || '<div class="muted small">Žádný cvik nenalezen.</div>';

        listEl.querySelectorAll('[data-pick-slot-ex]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            TOS.setActiveSlotChoice(slot.slotId, btn.dataset.pickSlotEx);
            TOS.closeModal();
            TOS.renderActiveTab();
            const picked = TOS.getCatalogById(btn.dataset.pickSlotEx);
            TOS.toast('Varianta změněna: ' + (picked ? picked.name : btn.dataset.pickSlotEx));
          });
        });
      }

      renderList('');
      searchEl.addEventListener('input', function () { renderList(searchEl.value); });

      bodyEl.querySelector('#slot-cat-new').addEventListener('click', function () {
        openCreateExerciseModal(splitKey, function (newEx) {
          TOS.setActiveSlotChoice(slot.slotId, newEx.id);
        }, { defaultSlotIds: [slot.slotId] });
      });
    });
  }

  function openSlotVariantSheet(slot, phaseCode, splitKey) {
    if (!slot) return;
    const activeGymId = TOS.state.ui.activeGymId;
    const activeGym = TOS.getActiveGym();
    const currentExId = TOS.getActiveExerciseIdForSlot(slot);
    const variants = TOS.getSlotVariants(slot);
    const lastUsed = TOS.getLastUsedInSlot(slot, activeGymId);

    // Pokud uživatel zvolil nouzovou náhradu mimo seznam povolených variant, zobrazit ji také nahoře
    const allChoices = variants.slice();
    if (currentExId && !allChoices.some(function (v) { return v.id === currentExId; })) {
      const curCat = TOS.getCatalogById(currentExId);
      if (curCat) allChoices.unshift(curCat);
    }

    const inGymVariants = [];
    const otherGymVariants = [];
    allChoices.forEach(function (ex) {
      if (TOS.isExerciseAvailableInGym(ex, activeGymId)) inGymVariants.push(ex);
      else otherGymVariants.push(ex);
    });

    function renderVariantCard(ex, isOtherGym) {
      const isSelected = ex.id === currentExId;
      const isLastHere = activeGymId && lastUsed.lastHereExerciseId === ex.id;
      const isLastOverall = !isLastHere && lastUsed.lastOverallExerciseId === ex.id;
      const perf = TOS.getLastPerformanceForExercise(ex.id, activeGymId);

      let perfLine = '<span class="small muted">Zatím bez záznamu</span>';
      if (perf && perf.log) {
        const l = perf.log;
        const when = TOS.formatDaysAgoCZ(perf.daysAgo);
        const otherNote = perf.fromOtherGym && l.gymName ? (' • ' + l.gymName) : '';
        perfLine = '<span class="small muted tabular">Poslední: <strong style="color:var(--text)">' +
          TOS.esc(l.perfText) + '</strong>' + (when ? (' (' + TOS.esc(when) + ')') : '') + TOS.esc(otherNote) + '</span>';
      }

      return '<button type="button" class="variant-item ' + (isSelected ? 'selected' : '') + (isOtherGym ? ' other-gym' : '') + '" data-choose-var="' + TOS.esc(ex.id) + '">' +
        '<div class="row-between" style="width:100%">' +
          '<strong style="font-size:14.5px">' + TOS.esc(ex.name) + '</strong>' +
          (isSelected ? '<span class="badge badge-blue">Vybráno</span>' : '') +
        '</div>' +
        '<div class="row-wrap">' +
          '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '">' +
            (ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : TOS.esc(ex.gymName || 'Stroj')) +
          '</span>' +
          (isLastHere ? '<span class="badge badge-last-here">Minule zde</span>' : '') +
          (isLastOverall ? '<span class="badge badge-last-any">Minule</span>' : '') +
        '</div>' +
        '<div>' + perfLine + '</div>' +
      '</button>';
    }

    let html = '<div class="small muted" style="margin-bottom:10px">' +
      'Preskripce: <strong>' + TOS.esc((slot.targetSets || '') + (slot.targetReps ? (' × ' + slot.targetReps) : '')) + '</strong>' +
      (slot.targetRir ? (' • ' + TOS.esc(slot.targetRir)) : '') +
      (activeGym ? (' • Fitko: <strong>' + TOS.esc(activeGym.name) + '</strong>') : '') +
    '</div>';

    if (inGymVariants.length > 0) {
      html += '<div class="variant-section-title">' +
        (activeGym ? ('Dostupné v ' + TOS.esc(activeGym.name)) : 'Varianty slotu') +
      '</div>';
      html += inGymVariants.map(function (ex) { return renderVariantCard(ex, false); }).join('');
    } else if (otherGymVariants.length > 0) {
      html += '<div class="small muted" style="margin-bottom:8px">V aktuální posilovně není pro tento slot přiřazená žádná varianta.</div>';
    }

    if (otherGymVariants.length > 0) {
      html += '<div class="variant-section-title">Ostatní posilovny</div>';
      html += otherGymVariants.map(function (ex) { return renderVariantCard(ex, true); }).join('');
    }

    html +=
      '<div style="border-top:1px solid var(--border);margin-top:10px;padding-top:10px">' +
        '<button type="button" id="btn-slot-other-cat" class="btn btn-ghost btn-block">+ Jiný cvik z katalogu</button>' +
      '</div>';

    TOS.openModal('Varianta cviku — ' + (slot.slotName || slot.slotId), html, function (bodyEl) {
      bodyEl.querySelectorAll('[data-choose-var]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const exId = btn.dataset.chooseVar;
          TOS.setActiveSlotChoice(slot.slotId, exId);
          TOS.closeModal();
          TOS.renderActiveTab();
          const chosen = TOS.getCatalogById(exId);
          if (chosen) TOS.toast('Zvoleno: ' + chosen.name);
        });
      });

      const otherBtn = bodyEl.querySelector('#btn-slot-other-cat');
      if (otherBtn) {
        otherBtn.addEventListener('click', function () {
          openCatalogPickerForSlot(slot, phaseCode, splitKey);
        });
      }
    });
  }

  function openWorkoutSummaryModal(opts) {
    const o = (typeof opts === 'string') ? { date: opts, mode: 'history' } : (opts || {});
    const mode = o.mode === 'history' ? 'history' : 'finish';
    const targetDate = o.date || TOS.todayISO();
    const enriched = TOS.getEnrichedLogs();
    const sessionLogs = enriched.filter(function (l) {
      if (l.date !== targetDate) return false;
      if (mode === 'finish') {
        if (o.phaseCode && TOS.doesLogMatchPhase) return TOS.doesLogMatchPhase(l, o.phaseCode);
        if (o.splitKey) return !l.split || l.split === o.splitKey;
      }
      return true;
    });

    const uniqueDaySplits = Array.from(new Set(sessionLogs.map(function (l) { return l.split; }).filter(Boolean)));
    const firstSplit = o.splitKey || uniqueDaySplits[0] || '';
    const firstGym = (sessionLogs.find(function (l) { return !!l.gymName; }) || {}).gymName || '';
    const firstReadiness = (sessionLogs.find(function (l) { return !!l.readiness; }) || {}).readiness || '';
    const rdMap = {
      full: { lbl: 'Připravenost: Plná', cls: 'badge-green' },
      mild: { lbl: 'Připravenost: Mírná únava', cls: 'badge-gold' },
      high: { lbl: 'Připravenost: Únava', cls: 'badge-red' }
    };
    const rdMeta = rdMap[String(firstReadiness).toLowerCase()] || null;

    const sessionTon = sessionLogs.reduce(function (a, b) { return a + (b.tonnage || 0); }, 0);
    const sessionExCount = new Set(sessionLogs.map(function (l) { return l.exerciseId || l.machineKey; })).size;
    const sessionPRs = new Set(sessionLogs.filter(function (l) { return l.isPR; }).map(function (l) { return l.machineKey; })).size;

    // HIT souhrn: efektivní série (RIR ≤ 2) a průměrná změna e1RM (%) oproti předchozímu Top Setu
    const effectiveSetsCount = sessionLogs.filter(function (l) {
      return l.rir !== '' && l.rir !== null && l.rir !== undefined && TOS.toNum(l.rir) <= 2;
    }).length;
    const todayTopByKey = {};
    sessionLogs.forEach(function (l) {
      if (l.setType !== 'Top Set' || l.isTime || !(l.e1rm > 0) || !l.machineKey) return;
      const cur = todayTopByKey[l.machineKey];
      if (!cur || l.e1rm > cur.e1rm) todayTopByKey[l.machineKey] = l;
    });
    let sumDeltaPct = 0;
    let comparedTopCount = 0;
    Object.keys(todayTopByKey).forEach(function (mk) {
      const tTop = todayTopByKey[mk];
      let prevTop = null;
      for (let i = enriched.length - 1; i >= 0; i--) {
        const l = enriched[i];
        if (l.date < targetDate && l.machineKey === mk && l.setType === 'Top Set' && !l.isTime && l.e1rm > 0) {
          prevTop = l;
          break;
        }
      }
      if (prevTop && prevTop.e1rm > 0) {
        sumDeltaPct += ((tTop.e1rm - prevTop.e1rm) / prevTop.e1rm) * 100;
        comparedTopCount++;
      }
    });
    const avgDeltaE1rmPct = comparedTopCount > 0 ? Math.round((sumDeltaPct / comparedTopCount) * 10) / 10 : null;

    // Posuny v tomto tréninku (unikátní cviky s weightUp nebo repsUp)
    const shiftsByEx = {};
    sessionLogs.forEach(function (l) {
      if (!l.weightUp && !l.repsUp) return;
      const k = l.machineKey || l.exerciseName;
      const cur = shiftsByEx[k];
      if (!cur || (l.setType === 'Top Set' && cur.setType !== 'Top Set') || (l.weightUp && !cur.weightUp)) {
        shiftsByEx[k] = l;
      }
    });
    const shiftItems = Object.values(shiftsByEx);
    const shiftsHtml = shiftItems.length
      ? ('<div style="margin-bottom:14px">' +
          '<div class="small muted" style="font-weight:700;margin-bottom:6px">Posuny v tomto tréninku (' + shiftItems.length + ')</div>' +
          shiftItems.map(function (s) {
            const badges = [];
            if (s.weightUp) {
              const dStr = TOS.fmtCZ(s.deltaWeight, 2);
              const pStr = TOS.fmtCZ(s.prevWeight, 2);
              const wStr = TOS.fmtCZ(s.weight, 2);
              badges.push('<span class="prog-arrow prog-weight">↑ +' + dStr + '\u00A0kg (' + pStr + ' → ' + wStr + '\u00A0kg)</span>');
            }
            if (s.repsUp) {
              const unit = s.isTime ? ' s' : ' op.';
              badges.push('<span class="prog-arrow prog-reps">↑ +' + s.deltaReps + unit + ' (' + s.prevReps + ' → ' + s.reps + unit + ')</span>');
            }
            return '<div class="set-row" style="flex-direction:column;align-items:stretch;gap:4px">' +
              '<div class="row-between"><strong>' + TOS.esc(s.exerciseName) + '</strong><span class="small muted">' + TOS.esc(s.setType) + '</span></div>' +
              '<div class="row-wrap tabular">' + badges.join('') + '</div>' +
            '</div>';
          }).join('') +
        '</div>')
      : '<div class="setup-box" style="margin-top:0;margin-bottom:14px"><span class="small muted">' +
          (mode === 'history'
            ? 'V tomto tréninku udržena výkonnost na úrovni předchozího záznamu bez váhového či opakovacího posunu.'
            : 'Dnes udržena výkonnost na úrovni minulého tréninku bez váhového či opakovacího posunu.') +
        '</span></div>';

    // Přehled odcvičených cviků a sérií (s jednotkami kg×op. vs. s, mikro-šipkami a PR dne)
    const exGroups = [];
    const exGroupMap = {};
    sessionLogs.forEach(function (l) {
      const gk = l.exerciseId || l.machineKey || l.exerciseName;
      if (!exGroupMap[gk]) {
        exGroupMap[gk] = { name: l.exerciseName || gk, muscle: l.muscle || '', sets: [] };
        exGroups.push(exGroupMap[gk]);
      }
      exGroupMap[gk].sets.push(l);
    });

    const exercisesListHtml = exGroups.length
      ? ('<div style="margin-bottom:14px">' +
          '<div class="small muted" style="font-weight:700;margin-bottom:6px">Odcvičené cviky (' + exGroups.length + ')</div>' +
          exGroups.map(function (grp) {
            return '<div class="set-row" style="flex-direction:column;align-items:stretch;gap:4px">' +
              '<div class="row-between">' +
                '<strong>' + TOS.esc(grp.name) + '</strong>' +
                (grp.muscle ? '<span class="small muted">' + TOS.esc(grp.muscle) + '</span>' : '') +
              '</div>' +
              grp.sets.map(function (s) {
                const isTop = s.setType === 'Top Set';
                const unit = s.isTime ? ' s' : ' op.';
                const wArr = s.weightUp ? ('<span class="prog-arrow prog-weight">↑ +' + TOS.fmtCZ(s.deltaWeight, 2) + '\u00A0kg</span>') : '';
                const rArr = s.repsUp ? ('<span class="prog-arrow prog-reps">↑ +' + s.deltaReps + unit + '</span>') : '';
                let prBadge = '';
                if (s.isPR) {
                  if (mode === 'history') {
                    prBadge = s.isAllTimeBest
                      ? '<span class="badge badge-gold" title="PR dne & absolutní rekord">★ PR dne</span>'
                      : '<span class="badge badge-gold" title="Chronologické PR dosažené v tento den">PR dne</span>';
                  } else {
                    prBadge = '<span class="badge badge-gold">PR</span>';
                  }
                }
                return '<div class="row-between small tabular" style="padding:2px 0;gap:6px">' +
                  '<div class="row-wrap" style="gap:5px">' +
                    '<span class="badge ' + (isTop ? 'badge-gold' : 'badge-blue') + '" style="font-size:10px;padding:1px 5px">' + (isTop ? 'Top' : 'Back-off') + '</span>' +
                    '<span>' + TOS.esc(s.perfText) + '</span>' +
                    wArr + rArr + prBadge +
                  '</div>' +
                  (!s.isTime && s.e1rm > 0 ? '<span class="muted" style="white-space:nowrap;flex-shrink:0">1RM\u00A0' + TOS.fmtCZ(s.e1rm, 1) + '</span>' : '') +
                '</div>';
              }).join('') +
            '</div>';
          }).join('') +
        '</div>')
      : '<div class="setup-box" style="margin-top:0;margin-bottom:14px"><span class="small muted">Pro tento den nejsou zapsány žádné silové série.</span></div>';

    // Anatomická mapa zatížení svalů pro tento trénink
    const summaryHeat = (window.TOSBodyMap && sessionLogs.length > 0)
      ? window.TOSBodyMap.computeMuscleHeat(sessionLogs, { includeEndurance: false })
      : null;
    const summaryBodyMapHtml = summaryHeat
      ? ('<div style="margin-bottom:14px">' +
          '<div class="small muted" style="font-weight:700;margin-bottom:4px">Zatížené svaly v tomto tréninku</div>' +
          window.TOSBodyMap.renderBodyMapHtml(summaryHeat, {
            scaleMode: 'session',
            detailId: 'bm-summary-detail',
            compact: true
          }) +
        '</div>')
      : '';

    // Meta štítky v režimu history
    const metaBadgesHtml = mode === 'history'
      ? ('<div class="row-wrap" style="margin-bottom:10px">' +
          (uniqueDaySplits.length
            ? uniqueDaySplits.map(function (sp) { return '<span class="badge badge-blue">' + TOS.esc(sp) + '</span>'; }).join('')
            : (firstSplit ? '<span class="badge badge-blue">' + TOS.esc(firstSplit) + '</span>' : '')) +
          (firstGym ? '<span class="badge">' + TOS.esc(firstGym) + '</span>' : '') +
          (rdMeta ? '<span class="badge ' + rdMeta.cls + '">' + TOS.esc(rdMeta.lbl) + '</span>' : '') +
        '</div>')
      : '';

    // Spodní akce podle režimu
    let actionsHtml = '';
    let nextIdx = 0;
    let nextPhase = null;
    let prevHistDate = '';
    let nextHistDate = '';

    if (mode === 'finish') {
      const schedule = TOS.state.data.schedule || [];
      const curPhaseIdx = typeof o.phaseIdx === 'number' ? o.phaseIdx : (TOS.state.ui.currentPhaseIdx || 0);
      nextIdx = (curPhaseIdx + 1) % (schedule.length || 7);
      nextPhase = schedule[nextIdx];
      actionsHtml =
        '<button type="button" id="btn-finish-next" class="btn btn-green btn-block" style="margin-bottom:8px">Uložit a přepnout na ' + TOS.esc(nextPhase ? nextPhase.phase : ('F' + (nextIdx + 1))) + '</button>' +
        '<button type="button" id="btn-finish-stay" class="btn btn-ghost btn-block">Uložit a zůstat na ' + TOS.esc(o.phaseCode || ('F' + (curPhaseIdx + 1))) + '</button>';
    } else {
      const allDates = Array.from(new Set(enriched.map(function (l) { return l.date; }).filter(Boolean))).sort();
      const pos = allDates.indexOf(targetDate);
      prevHistDate = pos > 0 ? allDates[pos - 1] : '';
      nextHistDate = (pos >= 0 && pos < allDates.length - 1) ? allDates[pos + 1] : '';
      actionsHtml =
        '<div class="grid-2" style="margin-bottom:8px">' +
          '<button type="button" id="btn-sum-prev" class="btn btn-sm"' + (!prevHistDate ? ' disabled' : '') + '>← Předchozí' + (prevHistDate ? (' (' + TOS.formatDateShortCZ(prevHistDate) + ')') : '') + '</button>' +
          '<button type="button" id="btn-sum-next" class="btn btn-sm"' + (!nextHistDate ? ' disabled' : '') + '>Další' + (nextHistDate ? (' (' + TOS.formatDateShortCZ(nextHistDate) + ')') : '') + ' →</button>' +
        '</div>' +
        '<button type="button" id="btn-sum-close" class="btn btn-ghost btn-block">Zavřít</button>';
    }

    const sessionDurMin = TOS.getSessionDurationMin(targetDate, mode === 'finish');

    const html =
      metaBadgesHtml +
      '<div class="grid-3" style="margin-bottom:12px">' +
        '<div class="stat-box"><div class="stat-val">' + sessionLogs.length + '</div><div class="stat-lbl">Sérií</div></div>' +
        '<div class="stat-box"><div class="stat-val">' + sessionExCount + '</div><div class="stat-lbl">Cviků</div></div>' +
        '<div class="stat-box"><div class="stat-val" style="color:var(--gold)">' + sessionPRs + '</div><div class="stat-lbl">' + (mode === 'history' ? 'PR dne' : 'Nových PR') + '</div></div>' +
      '</div>' +
      '<div class="setup-box" style="margin-top:0;margin-bottom:12px">' +
        '<div><strong>Celková tonáž:</strong> <span class="tabular">' + Math.round(sessionTon).toLocaleString('cs-CZ') + ' kg</span>' +
          (sessionDurMin > 0 ? (' • <span class="tabular" style="color:var(--accent);font-weight:700">⏱ ' + sessionDurMin + ' min</span>') : '') +
        '</div>' +
        '<div style="margin-top:3px" class="tabular">Efektivní série (RIR ≤ 2): <strong>' + effectiveSetsCount + '/' + sessionLogs.length + '</strong>' +
          (avgDeltaE1rmPct !== null
            ? (' • Prům. Δ 1RM (' + comparedTopCount + ' cv.): <strong style="color:' + (avgDeltaE1rmPct >= 0 ? 'var(--green)' : 'var(--text-muted)') + '">' + (avgDeltaE1rmPct >= 0 ? '+' : '') + TOS.fmtCZ(avgDeltaE1rmPct, 1) + '\u00A0%</strong>')
            : ' • <span class="muted">Δ 1RM: první srovnání Top Setů</span>') +
        '</div>' +
      '</div>' +
      shiftsHtml +
      exercisesListHtml +
      summaryBodyMapHtml +
      actionsHtml;

    const modalTitle = mode === 'history'
      ? ('Souhrn tréninku — ' + TOS.formatDateCZ(targetDate))
      : ('Souhrn tréninku — ' + (o.phaseCode || firstSplit || TOS.formatDateCZ(targetDate)));

    TOS.openModal(modalTitle, html, function (bodyEl) {
      if (summaryHeat && window.TOSBodyMap) {
        window.TOSBodyMap.bindBodyMapInteractions(bodyEl, summaryHeat, 'bm-summary-detail');
      }
      if (mode === 'finish') {
        const triggerBgSync = function () {
          if (navigator.onLine && TOS.state.settings.apiUrl && TOS.state.settings.apiToken) {
            TOS.syncAll(true).then(function (res) {
              if (res && !res.ok && !res.offline && !res.busy) {
                TOS.toast('Uloženo, ale synchronizace selhala: ' + (res.error || 'zkus Sync'), 3500);
              }
            });
          }
        };
        const finBtn = bodyEl.querySelector('#btn-finish-next');
        if (finBtn) {
          finBtn.addEventListener('click', function () {
            if (o.phaseCode && typeof TOS.setPhaseFinishedToday === 'function') {
              TOS.setPhaseFinishedToday(o.phaseCode, true);
            }
            if (TOS._workoutUI) {
              TOS._workoutUI.doneDrawerOpen = false;
              TOS._workoutUI.doneDrawerClosedOnAllDone = false;
            }
            TOS.state.ui.currentPhaseIdx = nextIdx;
            TOS.save({ uiOnly: true });
            TOS.closeModal();
            TOS.renderActiveTab();
            TOS.toast('Přepnuto na ' + (nextPhase ? nextPhase.phase : ('F' + (nextIdx + 1))));
            triggerBgSync();
          });
        }
        const stayBtn = bodyEl.querySelector('#btn-finish-stay');
        if (stayBtn) {
          stayBtn.addEventListener('click', function () {
            if (o.phaseCode && typeof TOS.setPhaseFinishedToday === 'function') {
              TOS.setPhaseFinishedToday(o.phaseCode, true);
            }
            TOS.closeModal();
            TOS.renderActiveTab();
            TOS.toast('Trénink ' + (o.phaseCode || '') + ' uložen ✓');
            triggerBgSync();
          });
        }
      } else {
        const prevBtn = bodyEl.querySelector('#btn-sum-prev');
        const nextBtn = bodyEl.querySelector('#btn-sum-next');
        const closeBtn = bodyEl.querySelector('#btn-sum-close');
        if (prevBtn && prevHistDate) {
          prevBtn.addEventListener('click', function () {
            openWorkoutSummaryModal({ date: prevHistDate, mode: 'history' });
            const sh = document.querySelector('.modal-sheet');
            if (sh) sh.scrollTop = 0;
          });
        }
        if (nextBtn && nextHistDate) {
          nextBtn.addEventListener('click', function () {
            openWorkoutSummaryModal({ date: nextHistDate, mode: 'history' });
            const sh = document.querySelector('.modal-sheet');
            if (sh) sh.scrollTop = 0;
          });
        }
        if (closeBtn) {
          closeBtn.addEventListener('click', function () { TOS.closeModal(); });
        }
      }
    });
  }

  function openFinishWorkoutModal(phaseCode, splitKey, idx) {
    openWorkoutSummaryModal({
      date: TOS.todayISO(),
      mode: 'finish',
      phaseCode: phaseCode,
      splitKey: splitKey,
      phaseIdx: idx
    });
  }

  /* ==================== MODÁLY PRO ÚPRAVU SPLITŮ (REŽIM ✎ UPRAVIT) ==================== */

  function parseDefaultRepsFromExercise_(ex) {
    if (!ex) return '8–10';
    const raw = String(ex.targetSetsReps || '').trim();
    const m = raw.match(/[×xX*]\s*(.+)$/);
    if (m && m[1].trim()) return m[1].trim();
    return TOS.isTimeExercise(ex, null) ? '45 s' : '8–10';
  }

  function resolveDraftSplitForModal_(draft, phaseOrSplitId) {
    if (!draft || !draft.splits) return null;
    if (draft.splits[phaseOrSplitId]) return draft.splits[phaseOrSplitId];
    const ph = String(phaseOrSplitId || '').trim().toUpperCase();
    const ovId = (TOS.getDailySplitOverride && TOS.getDailySplitOverride(ph)) || '';
    if (ovId && draft.splits[ovId]) return draft.splits[ovId];
    const spId = draft.phaseMap ? draft.phaseMap[ph] : '';
    return spId ? (draft.splits[spId] || null) : null;
  }

  function openAddSplitItemModal(phaseOrSplitId, opts) {
    const o = opts || {};
    const draft = o.draft;
    const scope = o.scope === 'gym' ? 'gym' : 'all';
    const gymId = o.gymId || TOS.state.ui.activeGymId || '';
    const onAdded = typeof o.onAdded === 'function' ? o.onAdded : function () {};
    const onCancel = typeof o.onCancel === 'function' ? o.onCancel : null;
    const targetSp = resolveDraftSplitForModal_(draft, phaseOrSplitId);
    const titleLabel = targetSp ? targetSp.name : phaseOrSplitId;
    const splitKey = phaseOrSplitId === 'F1' ? 'Full Body (A)' : (phaseOrSplitId === 'F3' ? 'Upper' : (phaseOrSplitId === 'F6' ? 'Full Body (B)' : ''));
    const gym = gymId ? TOS.getGymById(gymId) : null;

    const allCatalog = (TOS.state.data.catalog || []).filter(function (c) { return !c.archived; }).slice().sort(function (a, b) {
      const aIn = TOS.isExerciseAvailableInGym(a, gymId) ? 0 : 1;
      const bIn = TOS.isExerciseAvailableInGym(b, gymId) ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      return String(a.name || '').localeCompare(String(b.name || ''), 'cs');
    });
    const muscles = Array.from(new Set(allCatalog.map(function (c) { return c.muscle; }).filter(Boolean))).sort(function (a, b) {
      return String(a).localeCompare(String(b), 'cs');
    });

    const scopeNote = (scope === 'gym' && gym)
      ? ('Nový cvik bude viditelný jen ve fitku <strong>' + TOS.esc(gym.name) + '</strong>.')
      : 'Nový cvik se přidá globálně pro všechna fitka.';

    const html =
      (onCancel ? '<button type="button" id="btn-split-add-back" class="btn btn-sm btn-ghost" style="min-height:36px;margin-bottom:8px">← Zpět do splitu</button>' : '') +
      '<div class="small muted" style="margin-bottom:8px">' + scopeNote + '</div>' +
      '<div class="grid-2" style="margin-bottom:8px">' +
        '<input id="split-add-search" class="input" placeholder="Hledat cvik...">' +
        '<select id="split-add-muscle" class="select">' +
          '<option value="">Všechny partie</option>' +
          muscles.map(function (m) {
            return '<option value="' + TOS.esc(m) + '">' + TOS.esc(m) + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div id="split-add-list" style="max-height:50vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div>' +
      '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:10px">' +
        '<button type="button" id="btn-split-add-new-ex" class="btn btn-primary btn-block">+ Vytvořit úplně nový cvik</button>' +
      '</div>';

    TOS.openModal('Přidat cvik — ' + titleLabel, html, function (bodyEl) {
      const listEl = bodyEl.querySelector('#split-add-list');
      const searchEl = bodyEl.querySelector('#split-add-search');
      const muscleEl = bodyEl.querySelector('#split-add-muscle');

      const backBtn = bodyEl.querySelector('#btn-split-add-back');
      if (backBtn && onCancel) {
        backBtn.addEventListener('click', function () { onCancel(); });
      }

      function pickExercise(ex) {
        if (!ex || !draft) return;
        const item = TOS.addDraftSplitItem(draft, phaseOrSplitId, {
          slotName: ex.pattern || ex.name,
          exerciseIds: [ex.id],
          targetSets: Math.max(1, TOS.parseTargetSetsCount(ex.targetSetsReps)),
          targetReps: parseDefaultRepsFromExercise_(ex),
          targetRir: ex.targetRir || 'RIR 1',
          note: ''
        }, scope, gymId);
        if (!o.keepOpenOnDone) TOS.closeModal();
        if (item) {
          onAdded(item);
          TOS.toast('Přidáno do splitu: ' + ex.name);
        }
      }

      function renderList() {
        const ql = (searchEl.value || '').trim().toLowerCase();
        const mf = muscleEl ? muscleEl.value : '';
        const filtered = allCatalog.filter(function (ex) {
          if (mf && ex.muscle !== mf) return false;
          return !ql ||
            String(ex.name || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.muscle || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.pattern || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.gymName || '').toLowerCase().indexOf(ql) !== -1;
        });
        listEl.innerHTML = filtered.slice(0, 60).map(function (ex) {
          const inGym = TOS.isExerciseAvailableInGym(ex, gymId);
          return '<button type="button" class="btn btn-sm" data-split-pick-ex="' + TOS.esc(ex.id) + '" style="justify-content:space-between;text-align:left;min-height:40px;' + (!inGym ? 'opacity:0.75' : '') + '">' +
            '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis"><strong>' + TOS.esc(ex.name) + '</strong> <span class="muted">(' + TOS.esc(ex.muscle || ex.pattern || '') + ')</span></span>' +
            '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '" style="flex-shrink:0">' +
              TOS.esc(ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : (ex.gymName || 'Stroj')) +
            '</span>' +
          '</button>';
        }).join('') || '<div class="muted small">Žádný cvik nenalezen.</div>';

        listEl.querySelectorAll('[data-split-pick-ex]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const ex = TOS.getCatalogById(btn.dataset.splitPickEx);
            pickExercise(ex);
          });
        });
      }

      renderList();
      searchEl.addEventListener('input', renderList);
      if (muscleEl) muscleEl.addEventListener('change', renderList);

      bodyEl.querySelector('#btn-split-add-new-ex').addEventListener('click', function () {
        openCreateExerciseModal(splitKey, function (newEx) {
          if (!newEx || !draft) return;
          const item = TOS.addDraftSplitItem(draft, phaseOrSplitId, {
            slotName: newEx.pattern || newEx.name,
            exerciseIds: [newEx.id],
            targetSets: Math.max(1, TOS.parseTargetSetsCount(newEx.targetSetsReps)),
            targetReps: parseDefaultRepsFromExercise_(newEx),
            targetRir: newEx.targetRir || 'RIR 1',
            note: ''
          }, scope, gymId);
          if (item) onAdded(item);
        });
      });
    });
  }

  function openEditSplitItemModal(phaseOrSplitId, itemUid, opts) {
    const o = opts || {};
    const draft = o.draft;
    const onSaved = typeof o.onSaved === 'function' ? o.onSaved : function () {};
    const onCancel = typeof o.onCancel === 'function' ? o.onCancel : null;
    const splitKey = phaseOrSplitId === 'F1' ? 'Full Body (A)' : (phaseOrSplitId === 'F3' ? 'Upper' : (phaseOrSplitId === 'F6' ? 'Full Body (B)' : ''));
    const sp = resolveDraftSplitForModal_(draft, phaseOrSplitId);
    const item = sp && Array.isArray(sp.items) ? sp.items.find(function (it) { return it && it.uid === itemUid; }) : null;
    if (!item) return;

    const gyms = TOS.state.data.gyms || [];
    const activeGymId = TOS.state.ui.activeGymId || '';
    let localExIds = Array.isArray(item.exerciseIds) ? item.exerciseIds.slice() : [];
    const initSetsRng = TOS.parseTargetSetsRange(item.targetSetsRaw || ((item.targetSetsMin && item.targetSetsMax) ? (item.targetSetsMin + '–' + item.targetSetsMax) : item.targetSets));
    const initSetsRaw = initSetsRng.raw;
    const initSsGroup = String(item.supersetGroup || '').trim().toUpperCase();

    const gymOptionsHtml =
      '<option value="" ' + (!item.onlyGymId ? 'selected' : '') + '>Všechna fitka</option>' +
      gyms.map(function (g) {
        return '<option value="' + TOS.esc(g.id) + '" ' + (item.onlyGymId === g.id ? 'selected' : '') + '>Jen ' + TOS.esc(g.name) + '</option>';
      }).join('');

    const html =
      (onCancel ? '<button type="button" id="se-back" class="btn btn-sm btn-ghost" style="min-height:36px;margin-bottom:8px">← Zpět do splitu</button>' : '') +
      '<div class="field"><label>Název slotu</label><input id="se-slot-name" class="input" value="' + TOS.esc(item.slotName || '') + '" placeholder="Např. Dřepový vzor"></div>' +
      '<div class="field"><label>Cílové série <span class="muted">(číslo nebo rozsah, např. 2–3)</span></label>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          ['1', '2', '2–3', '3', '4'].map(function (val) {
            return '<button type="button" class="btn btn-sm ' + (initSetsRaw === val ? 'btn-primary' : '') + '" data-se-sets-btn="' + val + '" style="min-width:40px;min-height:38px">' + val + '</button>';
          }).join('') +
          '<input id="se-sets" type="text" class="input tabular" style="width:76px;min-height:38px;text-align:center" value="' + TOS.esc(initSetsRaw) + '" placeholder="2–3">' +
        '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Opakování / čas</label><input id="se-reps" class="input" value="' + TOS.esc(item.targetReps || '') + '" placeholder="5–8 nebo 45 s"></div>' +
        '<div class="field"><label>Cílové RIR</label><input id="se-rir" class="input" value="' + TOS.esc(item.targetRir || '') + '" placeholder="RIR 1–2"></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Supersérie skupina</label><select id="se-ss-group" class="select">' +
          '<option value="" ' + (!initSsGroup ? 'selected' : '') + '>Bez supersérie</option>' +
          ['A', 'B', 'C', 'D'].map(function (g) {
            return '<option value="' + g + '" ' + (initSsGroup === g ? 'selected' : '') + '>Skupina ' + g + '</option>';
          }).join('') +
        '</select></div>' +
        '<div class="field"><label>Dostupnost</label><select id="se-only-gym" class="select">' + gymOptionsHtml + '</select></div>' +
      '</div>' +
      '<div class="field"><label>Poznámka slotu</label><input id="se-note" class="input" value="' + TOS.esc(item.note || '') + '" placeholder="Pauza, tempo, technický tip..."></div>' +
      '<div class="field" style="border-top:1px solid var(--border);padding-top:10px">' +
        '<label>Varianty cviku (první = výchozí)</label>' +
        '<div id="se-var-list" style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px"></div>' +
        '<input id="se-var-search" class="input" placeholder="Přidat další variantu z katalogu...">' +
        '<div id="se-var-candidates" style="max-height:170px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;margin-top:6px"></div>' +
        '<button type="button" id="se-var-new-ex" class="btn btn-sm btn-ghost btn-block" style="margin-top:8px">+ Vytvořit nový cvik jako variantu</button>' +
      '</div>' +
      '<button type="button" id="se-save" class="btn btn-green btn-block">Uložit změny slotu</button>';

    TOS.openModal('Upravit slot — ' + (item.slotName || item.uid), html, function (bodyEl) {
      const setsIn = bodyEl.querySelector('#se-sets');
      const varListEl = bodyEl.querySelector('#se-var-list');
      const varSearchEl = bodyEl.querySelector('#se-var-search');
      const varCandEl = bodyEl.querySelector('#se-var-candidates');

      function syncSetsBtns() {
        const curRaw = TOS.parseTargetSetsRange(setsIn.value).raw;
        bodyEl.querySelectorAll('[data-se-sets-btn]').forEach(function (b) {
          b.className = 'btn btn-sm ' + (b.dataset.seSetsBtn === curRaw ? 'btn-primary' : '');
        });
      }
      bodyEl.querySelectorAll('[data-se-sets-btn]').forEach(function (b) {
        b.addEventListener('click', function () {
          setsIn.value = b.dataset.seSetsBtn;
          syncSetsBtns();
        });
      });
      setsIn.addEventListener('input', syncSetsBtns);

      function renderVariants() {
        varListEl.innerHTML = localExIds.map(function (id, idx) {
          const ex = TOS.getCatalogById(id);
          const name = ex ? ex.name : id;
          const badge = ex ? (ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : (ex.gymName || 'Stroj')) : '';
          const isDef = idx === 0;
          const canRemove = localExIds.length > 1;
          return '<div class="split-var-row">' +
            '<div style="min-width:0;flex:1">' +
              '<div style="font-weight:700;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + TOS.esc(name) + '</div>' +
              '<div class="small muted">' + (isDef ? '<span style="color:var(--gold);font-weight:700">★ Výchozí</span>' : 'Alternativa') + (badge ? (' • ' + TOS.esc(badge)) : '') + '</div>' +
            '</div>' +
            '<div class="row" style="gap:4px;flex-shrink:0">' +
              (!isDef ? '<button type="button" class="btn btn-sm btn-ghost split-edit-btn" data-se-star="' + TOS.esc(id) + '" title="Nastavit jako výchozí" aria-label="Nastavit jako výchozí">★</button>' : '') +
              '<button type="button" class="btn btn-sm btn-ghost split-edit-btn split-edit-btn-danger" data-se-rm-var="' + TOS.esc(id) + '" ' + (!canRemove ? 'disabled' : '') + ' title="Odebrat variantu" aria-label="Odebrat variantu">✕</button>' +
            '</div>' +
          '</div>';
        }).join('') || '<div class="small muted">Bez přiřazených cviků — přidej alespoň jeden.</div>';

        varListEl.querySelectorAll('[data-se-star]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const id = btn.dataset.seStar;
            localExIds = [id].concat(localExIds.filter(function (x) { return x !== id; }));
            renderVariants();
            renderCandidates(varSearchEl.value);
          });
        });
        varListEl.querySelectorAll('[data-se-rm-var]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (localExIds.length <= 1) return;
            const id = btn.dataset.seRmVar;
            localExIds = localExIds.filter(function (x) { return x !== id; });
            renderVariants();
            renderCandidates(varSearchEl.value);
          });
        });
      }

      function renderCandidates(q) {
        const ql = (q || '').trim().toLowerCase();
        const used = new Set(localExIds);
        const list = (TOS.state.data.catalog || []).filter(function (ex) {
          if (ex.archived || used.has(ex.id)) return false;
          if (!ql) return false;
          return String(ex.name || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.muscle || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.gymName || '').toLowerCase().indexOf(ql) !== -1;
        }).sort(function (a, b) {
          const aIn = TOS.isExerciseAvailableInGym(a, activeGymId) ? 0 : 1;
          const bIn = TOS.isExerciseAvailableInGym(b, activeGymId) ? 0 : 1;
          if (aIn !== bIn) return aIn - bIn;
          return String(a.name || '').localeCompare(String(b.name || ''), 'cs');
        });
        if (!ql) {
          varCandEl.innerHTML = '';
          return;
        }
        varCandEl.innerHTML = list.slice(0, 20).map(function (ex) {
          return '<button type="button" class="btn btn-sm" data-se-add-var="' + TOS.esc(ex.id) + '" style="justify-content:space-between;text-align:left;min-height:36px">' +
            '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis">+ <strong>' + TOS.esc(ex.name) + '</strong></span>' +
            '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '" style="flex-shrink:0">' +
              TOS.esc(ex.resistanceType === 'Volna_Vaha' ? 'Volná' : (ex.gymName || 'Stroj')) +
            '</span>' +
          '</button>';
        }).join('') || '<div class="small muted">Žádný další cvik nenalezen.</div>';

        varCandEl.querySelectorAll('[data-se-add-var]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const id = btn.dataset.seAddVar;
            if (id && localExIds.indexOf(id) === -1) {
              localExIds.push(id);
              renderVariants();
              renderCandidates(varSearchEl.value);
            }
          });
        });
      }

      renderVariants();
      varSearchEl.addEventListener('input', function () { renderCandidates(varSearchEl.value); });

      bodyEl.querySelector('#se-var-new-ex').addEventListener('click', function () {
        // Zachovat dosavadní úpravy formuláře, aby se při vytvoření nového cviku neztratily
        const ssGroupEl = bodyEl.querySelector('#se-ss-group');
        const setsRng = TOS.parseTargetSetsRange(setsIn.value);
        const snapshotPatch = {
          slotName: bodyEl.querySelector('#se-slot-name').value.trim(),
          targetSets: setsRng.max,
          targetSetsRaw: setsRng.raw,
          targetReps: bodyEl.querySelector('#se-reps').value.trim(),
          targetRir: bodyEl.querySelector('#se-rir').value.trim(),
          supersetGroup: ssGroupEl ? ssGroupEl.value : '',
          note: bodyEl.querySelector('#se-note').value.trim(),
          onlyGymId: bodyEl.querySelector('#se-only-gym').value,
          exerciseIds: localExIds
        };
        TOS.updateDraftSplitItem(draft, phaseOrSplitId, itemUid, snapshotPatch);
        openCreateExerciseModal(splitKey, function (newEx) {
          if (newEx && newEx.id && item.exerciseIds.indexOf(newEx.id) === -1) {
            item.exerciseIds.push(newEx.id);
          }
          onSaved();
          setTimeout(function () {
            openEditSplitItemModal(phaseOrSplitId, itemUid, o);
          }, 0);
        });
      });

      const seBackBtn = bodyEl.querySelector('#se-back');
      if (seBackBtn && onCancel) {
        seBackBtn.addEventListener('click', function () { onCancel(); });
      }

      bodyEl.querySelector('#se-save').addEventListener('click', function () {
        if (!localExIds.length) return TOS.toast('Slot musí mít alespoň jeden cvik.');
        const ssGroupEl = bodyEl.querySelector('#se-ss-group');
        const setsRng = TOS.parseTargetSetsRange(setsIn.value);
        const ok = TOS.updateDraftSplitItem(draft, phaseOrSplitId, itemUid, {
          slotName: bodyEl.querySelector('#se-slot-name').value.trim(),
          targetSets: setsRng.max,
          targetSetsRaw: setsRng.raw,
          targetReps: bodyEl.querySelector('#se-reps').value.trim(),
          targetRir: bodyEl.querySelector('#se-rir').value.trim(),
          supersetGroup: ssGroupEl ? ssGroupEl.value : '',
          note: bodyEl.querySelector('#se-note').value.trim(),
          onlyGymId: bodyEl.querySelector('#se-only-gym').value,
          exerciseIds: localExIds
        });
        if (!ok) return;
        if (!o.keepOpenOnDone) TOS.closeModal();
        onSaved();
        if (!o.keepOpenOnDone) TOS.toast('Slot upraven (neuloženo — klikni ✓ Uložit)');
      });
    });
  }

  /* ==================== KNIHOVNA SPLITŮ & 1-TAP PŘEPÍNAČ ==================== */

  function openCreateSplitModal() {
    const splits = TOS.listSplits ? TOS.listSplits() : [];
    const copyOpts =
      '<option value="">Prázdný split (bez cviků)</option>' +
      splits.map(function (sp) {
        return '<option value="' + TOS.esc(sp.id) + '">Zkopírovat z: ' + TOS.esc(sp.name) + ' (' + sp.itemCount + ' cviků)</option>';
      }).join('');

    const html =
      '<div class="field"><label>Název splitu *</label><input id="cs-name" class="input" placeholder="Např. Upper — Priorita záda"></div>' +
      '<div class="field"><label>Výchozí obsah</label><select id="cs-copy-from" class="select">' + copyOpts + '</select></div>' +
      '<button type="button" id="cs-save" class="btn btn-green btn-block" style="min-height:40px">Vytvořit a upravit split</button>';

    TOS.openModal('Nový split do knihovny', html, function (bodyEl) {
      const nameIn = bodyEl.querySelector('#cs-name');
      const copySel = bodyEl.querySelector('#cs-copy-from');
      const saveBtn = bodyEl.querySelector('#cs-save');

      function submit() {
        const name = (nameIn.value || '').trim();
        if (!name) {
          TOS.toast('Zadej název splitu.');
          nameIn.focus();
          return;
        }
        const newId = TOS.createSplit(name, copySel.value);
        if (!newId) return;
        TOS.toast('Split vytvořen: ' + name);
        openSplitEditorModal(newId);
      }

      saveBtn.addEventListener('click', submit);
      nameIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
      setTimeout(function () { try { nameIn.focus(); } catch (e) {} }, 60);
    });
  }

  function openSplitNameModal(opts) {
    const o = opts || {};
    const isClone = o.mode === 'clone';
    const title = isClone ? 'Klonovat split' : 'Přejmenovat split';
    const btnLbl = isClone ? 'Klonovat split' : 'Uložit název';

    const html =
      '<div class="field"><label>Název splitu *</label><input id="sn-name" class="input" value="' + TOS.esc(o.defaultName || '') + '" placeholder="Název splitu"></div>' +
      '<button type="button" id="sn-save" class="btn btn-green btn-block" style="min-height:40px">' + btnLbl + '</button>';

    TOS.openModal(title, html, function (bodyEl) {
      const nameIn = bodyEl.querySelector('#sn-name');
      const saveBtn = bodyEl.querySelector('#sn-save');

      function submit() {
        const name = (nameIn.value || '').trim();
        if (!name) {
          TOS.toast('Zadej název splitu.');
          nameIn.focus();
          return;
        }
        if (isClone) {
          const newId = TOS.createSplit(name, o.sourceSplitId);
          if (!newId) return;
          TOS.closeModal();
          TOS.toast('Split naklonován: ' + name);
        } else {
          const res = TOS.renameSplit(o.splitId, name);
          if (!res || !res.ok) return;
          TOS.closeModal();
          TOS.toast('Split přejmenován');
        }
      }

      saveBtn.addEventListener('click', submit);
      nameIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
      setTimeout(function () { try { nameIn.focus(); nameIn.select(); } catch (e) {} }, 60);
    });
  }

  function openSplitEditorModal(splitId, opts) {
    const o = opts || {};
    const draft = o.draft || TOS.cloneTrainingSplitsForEdit();
    const dirty = !!o.dirty;
    const sp = draft && draft.splits ? draft.splits[splitId] : null;
    if (!sp) return;
    if (!Array.isArray(sp.items)) sp.items = [];

    const rowsHtml = sp.items.length
      ? sp.items.map(function (it, i) {
          const exIds = Array.isArray(it.exerciseIds) ? it.exerciseIds : [];
          const defEx = exIds[0] ? TOS.getCatalogById(exIds[0]) : null;
          const defName = defEx ? defEx.name : (exIds[0] || 'Bez cviku');
          const altCnt = Math.max(0, exIds.length - 1);
          const presc = (it.targetSets ? (it.targetSets + '\u00A0×\u00A0' + (it.targetReps || '—')) : '') + (it.targetRir ? (' • ' + it.targetRir) : '');
          const onlyGym = it.onlyGymId ? TOS.getGymById(it.onlyGymId) : null;
          return '<div class="split-edit-card">' +
            '<div class="split-edit-main">' +
              '<div class="row-wrap" style="gap:5px;margin-bottom:2px">' +
                '<span class="split-edit-idx tabular">' + (i + 1) + '.</span>' +
                '<strong style="font-size:13.5px">' + TOS.esc(it.slotName || it.uid) + '</strong>' +
                (onlyGym ? '<span class="badge badge-purple" style="font-size:10px;padding:1px 6px">Jen ' + TOS.esc(onlyGym.name) + '</span>' : '') +
              '</div>' +
              '<div class="small muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                TOS.esc(defName) + (altCnt > 0 ? (' <span class="badge" style="font-size:10px;padding:1px 5px">+' + altCnt + ' alt.</span>') : '') +
              '</div>' +
              (presc ? '<div class="small muted tabular" style="margin-top:2px">' + TOS.esc(presc) + '</div>' : '') +
            '</div>' +
            '<div class="split-edit-actions">' +
              '<button type="button" class="btn btn-sm btn-ghost split-edit-btn" data-sem-move="-1" data-sem-uid="' + TOS.esc(it.uid) + '" ' + (i === 0 ? 'disabled' : '') + ' aria-label="Posunout nahoru">▲</button>' +
              '<button type="button" class="btn btn-sm btn-ghost split-edit-btn" data-sem-move="1" data-sem-uid="' + TOS.esc(it.uid) + '" ' + (i === sp.items.length - 1 ? 'disabled' : '') + ' aria-label="Posunout dolů">▼</button>' +
              '<button type="button" class="btn btn-sm btn-ghost split-edit-btn" data-sem-edit="' + TOS.esc(it.uid) + '" aria-label="Upravit slot">✎</button>' +
              '<button type="button" class="btn btn-sm btn-ghost split-edit-btn split-edit-btn-danger" data-sem-del="' + TOS.esc(it.uid) + '" aria-label="Odebrat ze splitu">✕</button>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<div class="small muted" style="padding:10px 0">Split zatím neobsahuje žádné cviky. Přidej první přes tlačítko níže.</div>';

    const html =
      '<div class="small muted" style="margin-bottom:8px">' + sp.items.length + ' cviků' + (dirty ? ' • <strong style="color:var(--gold)">neuložené změny</strong>' : '') + '</div>' +
      '<div style="max-height:52vh;overflow-y:auto;padding-right:2px">' + rowsHtml + '</div>' +
      '<button type="button" id="btn-sem-add" class="btn btn-primary btn-block" style="margin-top:10px;min-height:38px">+ Přidat cvik</button>' +
      '<div class="grid-2" style="margin-top:10px">' +
        '<button type="button" id="btn-sem-cancel" class="btn btn-ghost" style="min-height:38px">Zrušit</button>' +
        '<button type="button" id="btn-sem-save" class="btn ' + (dirty ? 'btn-green' : 'btn-primary') + '" style="min-height:38px">✓ Uložit split</button>' +
      '</div>';

    TOS.openModal('Upravit split — ' + sp.name, html, function (bodyEl) {
      bodyEl.querySelectorAll('[data-sem-move]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const delta = parseInt(btn.dataset.semMove, 10) || 0;
          if (TOS.moveDraftSplitItem(draft, splitId, btn.dataset.semUid, delta, 'all', '')) {
            openSplitEditorModal(splitId, { draft: draft, dirty: true });
          }
        });
      });
      bodyEl.querySelectorAll('[data-sem-edit]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openEditSplitItemModal(splitId, btn.dataset.semEdit, {
            draft: draft,
            keepOpenOnDone: true,
            onSaved: function () { openSplitEditorModal(splitId, { draft: draft, dirty: true }); },
            onCancel: function () { openSplitEditorModal(splitId, { draft: draft, dirty: dirty }); }
          });
        });
      });
      bodyEl.querySelectorAll('[data-sem-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (TOS.removeDraftSplitItem(draft, splitId, btn.dataset.semDel, 'all', '')) {
            openSplitEditorModal(splitId, { draft: draft, dirty: true });
          }
        });
      });
      bodyEl.querySelector('#btn-sem-add').addEventListener('click', function () {
        openAddSplitItemModal(splitId, {
          draft: draft,
          scope: 'all',
          gymId: TOS.state.ui.activeGymId || '',
          keepOpenOnDone: true,
          onAdded: function () { openSplitEditorModal(splitId, { draft: draft, dirty: true }); },
          onCancel: function () { openSplitEditorModal(splitId, { draft: draft, dirty: dirty }); }
        });
      });
      bodyEl.querySelector('#btn-sem-cancel').addEventListener('click', function () {
        TOS.closeModal();
      });
      bodyEl.querySelector('#btn-sem-save').addEventListener('click', function () {
        const res = TOS.saveTrainingSplits(draft);
        if (!res || !res.ok) return;
        TOS.closeModal();
        const canSyncNow = !!(TOS.state.settings.apiUrl && TOS.state.settings.apiToken && navigator.onLine !== false);
        TOS.toast(canSyncNow ? 'Split uložen & odeslán do Sheetu' : 'Split uložen lokálně (čeká ve frontě)');
      });
    });
  }

  function openSwitchSplitModal(phaseCode) {
    const ph = String(phaseCode || '').trim().toUpperCase();
    const splits = TOS.listSplits ? TOS.listSplits() : [];
    const activeSplit = TOS.getActiveSplitForPhase ? TOS.getActiveSplitForPhase(ph) : null;
    const rawTs = TOS.state.settings && TOS.state.settings.trainingSplits;
    const assignedSplitId = (rawTs && rawTs.phaseMap && rawTs.phaseMap[ph])
      ? rawTs.phaseMap[ph]
      : (ph === 'F1' ? 'split_F1' : (ph === 'F3' ? 'split_F3' : (ph === 'F6' ? 'split_F6' : '')));
    let mode = 'today';

    const cardsHtml = splits.map(function (sp) {
      const isActive = activeSplit && activeSplit.id === sp.id;
      const isAssigned = assignedSplitId === sp.id;
      return '<button type="button" class="split-switch-card' + (isActive ? ' active' : '') + '" data-sw-pick="' + TOS.esc(sp.id) + '">' +
        '<div style="min-width:0;flex:1;text-align:left">' +
          '<div style="font-weight:700;font-size:14.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + TOS.esc(sp.name) + '</div>' +
          '<div class="small muted tabular">' + sp.itemCount + ' cviků • ' + sp.totalSets + ' sérií</div>' +
        '</div>' +
        '<div class="row" style="gap:4px;flex-shrink:0">' +
          (isActive ? '<span class="badge badge-green">Aktuální</span>' : (isAssigned ? '<span class="badge badge-blue">Výchozí</span>' : '')) +
        '</div>' +
      '</button>';
    }).join('');

    const html =
      '<div class="split-scope-toggle" style="margin-bottom:8px">' +
        '<button type="button" class="btn btn-sm btn-primary" data-sw-mode="today" style="min-height:36px">Jen pro dnešek</button>' +
        '<button type="button" class="btn btn-sm" data-sw-mode="permanent" style="min-height:36px">Trvale pro ' + TOS.esc(ph) + '</button>' +
      '</div>' +
      '<div id="sw-mode-hint" class="small muted" style="margin-bottom:10px">Zítra se fáze ' + TOS.esc(ph) + ' automaticky vrátí na výchozí split.</div>' +
      '<div style="display:flex;flex-direction:column;gap:7px;max-height:50vh;overflow-y:auto">' + cardsHtml + '</div>' +
      '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:10px">' +
        '<button type="button" id="btn-sw-manage" class="btn btn-ghost btn-block" style="min-height:38px">Spravovat splity v Katalogu →</button>' +
      '</div>';

    TOS.openModal('Přepnout split — ' + ph, html, function (bodyEl) {
      const hintEl = bodyEl.querySelector('#sw-mode-hint');
      bodyEl.querySelectorAll('[data-sw-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          mode = btn.dataset.swMode === 'permanent' ? 'permanent' : 'today';
          bodyEl.querySelectorAll('[data-sw-mode]').forEach(function (b) {
            b.className = 'btn btn-sm ' + (b.dataset.swMode === mode ? 'btn-primary' : '');
          });
          if (hintEl) {
            hintEl.textContent = mode === 'permanent'
              ? ('Změní výchozí split fáze ' + ph + ' a synchronizuje se přes list Nastaveni.')
              : ('Zítra se fáze ' + ph + ' automaticky vrátí na výchozí split.');
          }
        });
      });

      bodyEl.querySelectorAll('[data-sw-pick]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const sid = btn.dataset.swPick;
          const sp = splits.find(function (x) { return x.id === sid; });
          const name = sp ? sp.name : sid;
          if (mode === 'permanent') {
            const res = TOS.assignSplitToPhase(ph, sid);
            if (!res || !res.ok) return;
            TOS.closeModal();
            TOS.toast(ph + ' trvale přepnuta na ' + name);
          } else {
            TOS.setDailySplitOverride(ph, sid === assignedSplitId ? '' : sid);
            TOS.closeModal();
            TOS.renderActiveTab();
            TOS.toast(sid === assignedSplitId ? ('Vrácen výchozí split: ' + name) : ('Jen pro dnešek: ' + name));
          }
        });
      });

      const manageBtn = bodyEl.querySelector('#btn-sw-manage');
      if (manageBtn) {
        manageBtn.addEventListener('click', function () {
          TOS.closeModal();
          if (typeof TOS.openCatalogSplitsTab === 'function') {
            TOS.openCatalogSplitsTab();
          } else {
            TOS.switchTab('catalog');
          }
        });
      }
    });
  }

  TOS.openEnduranceLogModal = openEnduranceLogModal;
  TOS.openLogSetModal = openLogSetModal;
  TOS.openCreateExerciseModal = openCreateExerciseModal;
  TOS.openWorkoutSummaryModal = openWorkoutSummaryModal;
  TOS.openFinishWorkoutModal = openFinishWorkoutModal;
  TOS.openAddExtraExerciseModal = openAddExtraExerciseModal;
  TOS.openSlotVariantSheet = openSlotVariantSheet;
  TOS.openAddSplitItemModal = openAddSplitItemModal;
  TOS.openEditSplitItemModal = openEditSplitItemModal;
  TOS.openCreateSplitModal = openCreateSplitModal;
  TOS.openSplitNameModal = openSplitNameModal;
  TOS.openSplitEditorModal = openSplitEditorModal;
  TOS.openSwitchSplitModal = openSwitchSplitModal;
})();