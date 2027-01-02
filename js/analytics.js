/**
 * Training OS v2.1 — Záložky Progres (Síla + Vytrvalost + Statistiky + PR + Kalendář + Zóny), Katalog a Sync/Nastavení
 */
(function () {
  'use strict';

  const local = {
    analyticsSub: 'strength', // strength | endurance | stats | pr
    gymFilter: 'active',      // 'active' | 'all' | 'free' | '<gymId>'
    selectedMachineKey: '',
    machineSort: 'muscle',    // 'muscle' | 'recent'
    selectedChartIdx: -1,
    strengthWindowDays: 0,    // 0 = Vše, 90, 30
    showAllStrengthHist: false,
    showAllEndHist: false,
    vo2Scope: 'f4',           // 'f4' | 'all'
    selectedEfIdx: -1,
    efPhaseFilter: 'z2',      // 'z2' (výchozí) | 'vo2' | 'all'
    efChartMode: 'ef',        // 'ef' | 'drift'
    efMin30: true,            // výchozí zapnuto (jen >= 30 min)
    endScope: 'plan',         // 'plan' (výchozí F2/F4/F5) | 'all' (vč. Extra)
    endHistOnlyExtra: false,
    pendingImport: null,
    pendingImportTimer: null,
    statsWindowDays: 7,       // 7 (výchozí týdenní objem) | 30 | 0 (vše)
    bodyMapIncludeEndurance: false,
    selectedBodyZone: '',
    lastStatsHeatMap: null,
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(), // 0-11
    calToday: TOS.todayISO(),
    calSelectedDate: TOS.todayISO(),
    catalogSub: 'exercises',  // 'exercises' | 'splits'
    splitDeleteArmId: '',
    splitDeleteArmTimer: null,
    catSearch: '',
    catMuscle: '',
    catGymFilter: 'active',   // 'active' | 'all' | 'free' | '<gymId>'
    catShowArchived: false
  };

  /* ==================== HELPERY PRO FILTROVÁNÍ ==================== */

  function resolveGymFilter(filterVal, logs) {
    if (filterVal === 'all') return logs;
    if (filterVal === 'free') {
      return logs.filter(function (l) { return l.resistanceType === 'Volna_Vaha'; });
    }
    const targetGymId = filterVal === 'active' ? TOS.state.ui.activeGymId : filterVal;
    if (!targetGymId) return logs;
    return logs.filter(function (l) {
      return l.resistanceType === 'Volna_Vaha' || !l.gymId || l.gymId === targetGymId;
    });
  }

  function renderGymFilterChips(currentVal, attrName) {
    const activeGym = TOS.getActiveGym();
    const gyms = TOS.state.data.gyms || [];
    const items = [
      { val: 'active', lbl: activeGym ? ('Aktivní (' + activeGym.name + ')') : 'Aktivní fitko' },
      { val: 'all', lbl: 'Všechna fitka' },
      { val: 'free', lbl: 'Jen volné váhy' }
    ];
    gyms.forEach(function (g) {
      if (!activeGym || g.id !== activeGym.id) {
        items.push({ val: g.id, lbl: g.name });
      }
    });
    return '<div class="scroll-strip">' +
      items.map(function (it) {
        return '<button type="button" class="chip ' + (currentVal === it.val ? 'active' : '') + '" ' + attrName + '="' + TOS.esc(it.val) + '">' + TOS.esc(it.lbl) + '</button>';
      }).join('') +
      '</div>';
  }

  function formatYTick(val, range) {
    if (range < 8) return TOS.fmtCZ(val, 1);
    return String(Math.round(val));
  }

  /* ==================== SDÍLENÝ SVG SPOJNICOVÝ GRAF (SÍLA & EF) ==================== */

  function buildLineChartSVG(cfg) {
    const points = cfg.points || [];
    const W = cfg.width || 420;
    const H = cfg.height || 200;
    const padL = cfg.padL !== undefined ? cfg.padL : 38;
    const padR = cfg.padR !== undefined ? cfg.padR : 14;
    const padT = cfg.padT !== undefined ? cfg.padT : 16;
    const padB = cfg.padB !== undefined ? cfg.padB : 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const minV = cfg.minV;
    const maxV = cfg.maxV;
    const range = maxV - minV || 1;
    const activeIdx = cfg.activeIdx;
    const primary = cfg.primary;
    const secondary = cfg.secondary || null;

    function xAt(i) {
      if (points.length === 1) return padL + plotW / 2;
      return padL + (i / (points.length - 1)) * plotW;
    }
    function yAt(v) {
      return padT + plotH - ((v - minV) / range) * plotH;
    }

    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';

    // Horizontální mřížka (4 linky)
    for (let g = 0; g <= 3; g++) {
      const val = minV + (range * (3 - g)) / 3;
      const y = padT + (plotH * g) / 3;
      const yLbl = cfg.formatY ? cfg.formatY(val, range) : formatYTick(val, range);
      svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="#27344a" stroke-dasharray="3,3" stroke-width="1"/>';
      svg += '<text x="' + (padL - 6) + '" y="' + (y + 4).toFixed(1) + '" fill="#94a3b8" font-size="11" text-anchor="end">' + yLbl + '</text>';
    }

    // Volitelná sekundární křivka
    if (secondary && points.length > 1) {
      const d2 = points.map(function (p, i) {
        return (i === 0 ? 'M' : 'L') + xAt(i).toFixed(1) + ',' + yAt(secondary.getVal(p)).toFixed(1);
      }).join(' ');
      svg += '<path d="' + d2 + '" fill="none" stroke="' + secondary.stroke + '" stroke-width="' + (secondary.strokeWidth || 2) + '"' +
        (secondary.dashArray ? (' stroke-dasharray="' + secondary.dashArray + '"') : '') +
        (secondary.opacity !== undefined ? (' opacity="' + secondary.opacity + '"') : '') + '/>';
    }

    // Volitelná vodorovná referenční linie (např. Cíl ≤ 5 % u Drift %)
    if (cfg.refLine && isFinite(cfg.refLine.value)) {
      const ry = yAt(cfg.refLine.value);
      if (ry >= padT - 4 && ry <= H - padB + 4) {
        svg += '<line x1="' + padL + '" y1="' + ry.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + ry.toFixed(1) + '" stroke="' + (cfg.refLine.stroke || '#f59e0b') + '" stroke-width="1.3" stroke-dasharray="4,3" opacity="0.85"/>';
        if (cfg.refLine.label) {
          svg += '<text x="' + (W - padR) + '" y="' + Math.max(padT + 10, ry - 4).toFixed(1) + '" fill="' + (cfg.refLine.stroke || '#f59e0b') + '" font-size="10.5" font-weight="700" text-anchor="end">' + TOS.esc(cfg.refLine.label) + '</text>';
        }
      }
    }

    // Primární křivka
    if (points.length > 1) {
      const d1 = points.map(function (p, i) {
        return (i === 0 ? 'M' : 'L') + xAt(i).toFixed(1) + ',' + yAt(primary.getVal(p)).toFixed(1);
      }).join(' ');
      svg += '<path d="' + d1 + '" fill="none" stroke="' + primary.stroke + '" stroke-width="' + (primary.strokeWidth || 2.6) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    }

    // Vertikální vodící linka vybraného bodu
    const selX = xAt(activeIdx);
    svg += '<line x1="' + selX.toFixed(1) + '" y1="' + padT + '" x2="' + selX.toFixed(1) + '" y2="' + (H - padB) + '" stroke="' + (cfg.guideStroke || primary.stroke) + '" stroke-width="1" stroke-dasharray="2,2" opacity="0.5"/>';

    // Body + celovýškové dotykové sloupce + popisky osy X bez překryvu
    const colW = points.length > 1 ? Math.max(18, Math.min(44, plotW / (points.length - 1))) : plotW;
    const labelStep = Math.max(1, Math.ceil(points.length / 5));
    const lastX = xAt(points.length - 1);
    let lastDrawnX = -999;
    points.forEach(function (p, i) {
      const x = xAt(i);
      const y1 = yAt(primary.getVal(p));
      const isSel = i === activeIdx;

      if (secondary) {
        const y2 = yAt(secondary.getVal(p));
        svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y2.toFixed(1) + '" r="' + (isSel ? '4.5' : '3') + '" fill="' + (secondary.dotFill || secondary.stroke) + '"/>';
      }
      const r1 = primary.getDotRadius ? primary.getDotRadius(p, isSel) : (isSel ? '6' : '4');
      const f1 = primary.getDotFill ? primary.getDotFill(p) : primary.stroke;
      const sw1 = primary.getDotStrokeWidth ? primary.getDotStrokeWidth(p, isSel) : '1.8';
      const s1 = isSel ? '#ffffff' : '#0b0f17';
      svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y1.toFixed(1) + '" r="' + r1 + '" fill="' + f1 + '" stroke="' + s1 + '" stroke-width="' + sw1 + '"/>';
      const rectX = Math.max(padL, x - colW / 2);
      const rectW = Math.max(12, Math.min(W - padR, x + colW / 2) - rectX);
      svg += '<rect class="chart-point-hit" ' + cfg.hitAttr + '="' + i + '" x="' + rectX.toFixed(1) + '" y="' + padT + '" width="' + rectW.toFixed(1) + '" height="' + plotH + '" fill="transparent"/>';

      const isLast = i === points.length - 1;
      const wantLbl = i === 0 || isLast || (i % labelStep === 0 && (lastX - x) >= 48);
      if (wantLbl && (x - lastDrawnX >= 44 || isLast)) {
        const anchor = i === 0 && points.length > 1 ? 'start' : (isLast && points.length > 1 ? 'end' : 'middle');
        svg += '<text x="' + x.toFixed(1) + '" y="' + (H - 8) + '" fill="#94a3b8" font-size="11" text-anchor="' + anchor + '">' + TOS.esc(TOS.formatDateShortCZ(p.date)) + '</text>';
        lastDrawnX = x;
      }
    });

    svg += '</svg>';
    return svg;
  }

  /* ==================== INTERAKTIVNÍ SVG GRAF VÝVOJE SÍLY ==================== */

  function buildStrengthSVG(points, isPureBW, usesBW, selectedIdx, isTime) {
    if (!points.length) {
      return '<div class="muted small" style="padding:18px 0;text-align:center">Pro tento cvik zatím nejsou žádné Top Sety.</div>';
    }

    const activeIdx = (selectedIdx >= 0 && selectedIdx < points.length) ? selectedIdx : (points.length - 1);
    const hasAddedWeight = !!isTime && points.some(function (p) { return p.weight > 0; });
    const hasZeroAdded = hasAddedWeight && points.some(function (p) { return p.weight === 0; });
    const showSecondary = isTime ? hasAddedWeight : !isPureBW;
    const hasZeroNonBw = !isTime && !isPureBW && !usesBW && showSecondary && points.some(function (p) { return p.weight === 0; });
    const getPrimaryVal = function (p) { return (isTime || isPureBW) ? p.reps : p.e1rm; };
    const getSecondaryVal = function (p) { return isTime ? p.weight : (usesBW ? p.effectiveWeight : p.weight); };
    const primaryVals = points.map(getPrimaryVal);
    const secondaryVals = showSecondary ? points.map(getSecondaryVal) : [];
    const allVals = primaryVals.filter(function (v) { return v > 0; })
      .concat(secondaryVals.filter(function (v) { return ((isTime && hasZeroAdded) || hasZeroNonBw) ? v >= 0 : v > 0; }));
    let minV = Math.min.apply(null, allVals);
    let maxV = Math.max.apply(null, allVals);
    if (!isFinite(minV) || !isFinite(maxV)) { minV = 0; maxV = 10; }
    if (minV === maxV) {
      minV = Math.max(0, minV - 5);
      maxV = maxV + 5;
    } else {
      const margin = (maxV - minV) * 0.12;
      minV = Math.max(0, minV - margin);
      maxV = maxV + margin;
    }

    const svg = buildLineChartSVG({
      points: points,
      activeIdx: activeIdx,
      width: 420,
      height: 200,
      minV: minV,
      maxV: maxV,
      formatY: formatYTick,
      guideStroke: '#60a5fa',
      hitAttr: 'data-str-pt',
      primary: {
        getVal: getPrimaryVal,
        stroke: '#3b82f6',
        strokeWidth: 2.6,
        getDotFill: function (p) { return p.isAllTimeBest ? '#f59e0b' : '#3b82f6'; },
        getDotRadius: function (p, isSel) { return isSel ? '6.5' : (p.isAllTimeBest ? '5' : '4'); },
        getDotStrokeWidth: function (p, isSel) { return isSel ? '2' : '1.5'; }
      },
      secondary: showSecondary ? {
        getVal: getSecondaryVal,
        stroke: '#f59e0b',
        strokeWidth: 2,
        dashArray: '5,4',
        opacity: 0.85,
        dotFill: '#f59e0b'
      } : null
    });

    const selPt = points[activeIdx];
    const tooltipHtml = selPt
      ? '<div class="chart-tooltip tabular">' +
          '<span><strong>' + TOS.formatDateCZ(selPt.date) + '</strong> • ' + TOS.esc(selPt.perfText) + '</span>' +
          '<span>' +
            (isTime
              ? ('<strong>' + selPt.reps + '\u00A0s</strong>' + (selPt.weight > 0 ? (' (+' + TOS.fmtCZ(selPt.weight, 2) + '\u00A0kg)') : ''))
              : (isPureBW
                ? ('<strong>' + selPt.reps + '\u00A0op.</strong>')
                : ('1RM <strong>' + TOS.fmtCZ(selPt.e1rm, 1) + '\u00A0kg</strong>' + (usesBW ? (' (celk. ' + TOS.fmtCZ(selPt.effectiveWeight, 1) + '\u00A0kg)') : '')))) +
            (selPt.isAllTimeBest ? ' <span style="color:var(--gold)">★ PR</span>' : '') +
          '</span>' +
        '</div>'
      : '';

    const legend = isTime
      ? '<div class="row-wrap small muted" style="margin-top:6px"><span style="color:#3b82f6">━ Výdrž (s)</span>' + (hasAddedWeight ? '<span style="color:#f59e0b">┅ Přidaná zátěž (kg)</span>' : '') + '<span style="color:#f59e0b">● PR</span><span>(klepni na bod pro detail)</span></div>'
      : (isPureBW
        ? '<div class="row-wrap small muted" style="margin-top:6px"><span style="color:#3b82f6">● Opakování (Top Set)</span><span style="color:#f59e0b">● PR</span><span>(klepni na bod pro detail)</span></div>'
        : '<div class="row-wrap small muted" style="margin-top:6px"><span style="color:#3b82f6">━ Odhad 1RM (kg)</span><span style="color:#f59e0b">┅ ' + (usesBW ? 'BW + zátěž (kg)' : 'Pracovní váha (kg)') + '</span><span style="color:#f59e0b">● PR</span></div>');

    return '<div class="chart-wrap">' + svg + '</div>' + tooltipHtml + legend;
  }

  /* ==================== INTERAKTIVNÍ SVG GRAF AEROBNÍ EFEKTIVITY (EF = W/HR) ==================== */

  function buildEfSVG(points, selectedIdx) {
    if (!points.length) {
      return '<div class="setup-box" style="margin:8px 0 2px;text-align:center">' +
        'Pro zvolený filtr zatím nejsou žádné vytrvalostní aktivity s watty a tepem. ' +
        'Zkus přepnout filtr fáze, vypnout „Jen ≥ 30 min“ nebo zapsat aktivitu s Avg W a Avg HR.' +
      '</div>';
    }

    const activeIdx = (selectedIdx >= 0 && selectedIdx < points.length) ? selectedIdx : (points.length - 1);
    const vals = points.map(function (p) { return p.efVal; });
    let minV = Math.min.apply(null, vals);
    let maxV = Math.max.apply(null, vals);
    if (minV === maxV) {
      minV = Math.max(0, minV - 0.15);
      maxV = maxV + 0.15;
    } else {
      const m = (maxV - minV) * 0.15;
      minV = Math.max(0, minV - m);
      maxV = maxV + m;
    }
    if (maxV - minV === 0) maxV = minV + 0.1;

    const svg = buildLineChartSVG({
      points: points,
      activeIdx: activeIdx,
      width: 420,
      height: 185,
      minV: minV,
      maxV: maxV,
      formatY: function (val) { return TOS.fmtCZ(val, 2, true); },
      guideStroke: '#34d399',
      hitAttr: 'data-ef-pt',
      primary: {
        getVal: function (p) { return p.efVal; },
        stroke: '#10b981',
        strokeWidth: 2.6,
        getDotFill: function () { return '#10b981'; },
        getDotRadius: function (p, isSel) { return isSel ? '6' : '4'; },
        getDotStrokeWidth: function () { return '1.8'; }
      }
    });

    const sel = points[activeIdx];
    let tip = '';
    if (sel) {
      const powerText = sel.npWatts > 0
        ? ('NP\u00A0' + sel.npWatts + '\u00A0W' + (sel.avgWatts > 0 && sel.avgWatts !== sel.npWatts ? (' / Avg\u00A0' + sel.avgWatts + '\u00A0W') : ''))
        : ('Avg\u00A0' + sel.avgWatts + '\u00A0W');
      const driftText = sel.decouplingPct !== null ? (' • Drift\u00A0' + TOS.fmtCZ(sel.decouplingPct, 1, true) + '\u00A0%') : '';
      tip = '<div class="chart-tooltip tabular">' +
        '<span><strong>' + TOS.formatDateCZ(sel.date) + '</strong> • ' + TOS.esc(sel.detail || sel.type) + '</span>' +
        '<span><strong>EF\u00A0' + TOS.fmtCZ(sel.efVal, 2, true) + '</strong> • ' + TOS.esc(powerText) + ' • ' + sel.avgHr + '\u00A0bpm' + TOS.esc(driftText) + '</span>' +
      '</div>';
    }

    return '<div class="chart-wrap">' + svg + '</div>' + tip;
  }

  /* ==================== INTERAKTIVNÍ SVG GRAF AEROBNÍHO DECOUPLINGU (DRIFT %) ==================== */

  function buildDriftSVG(points, selectedIdx) {
    if (!points.length) {
      return '<div class="setup-box" style="margin:8px 0 2px;text-align:center">' +
        'Pro zvolený filtr zatím nejsou žádné aktivity s naměřeným aerobním driftem (Pa:Hr %).' +
      '</div>';
    }

    const activeIdx = (selectedIdx >= 0 && selectedIdx < points.length) ? selectedIdx : (points.length - 1);
    const vals = points.map(function (p) { return p.decouplingPct; });
    let minV = Math.min(0, Math.min.apply(null, vals));
    let maxV = Math.max(6, Math.max.apply(null, vals));
    const pad = Math.max(0.8, (maxV - minV) * 0.14);
    minV = Math.floor((minV - (minV < 0 ? pad * 0.5 : 0)) * 2) / 2;
    maxV = Math.ceil((maxV + pad) * 2) / 2;
    if (maxV - minV < 2) maxV = minV + 2;

    const driftDotColor = function (d) {
      return d <= 5 ? '#10b981' : (d <= 8 ? '#f59e0b' : '#ef4444');
    };

    const svg = buildLineChartSVG({
      points: points,
      activeIdx: activeIdx,
      width: 420,
      height: 185,
      minV: minV,
      maxV: maxV,
      formatY: function (val) { return TOS.fmtCZ(val, 1) + ' %'; },
      guideStroke: '#f59e0b',
      hitAttr: 'data-ef-pt',
      refLine: {
        value: 5,
        stroke: '#10b981',
        label: 'Cíl ≤ 5 %'
      },
      primary: {
        getVal: function (p) { return p.decouplingPct; },
        stroke: '#60a5fa',
        strokeWidth: 2.3,
        getDotFill: function (p) { return driftDotColor(p.decouplingPct); },
        getDotRadius: function (p, isSel) { return isSel ? '6' : '4.2'; },
        getDotStrokeWidth: function () { return '1.8'; }
      }
    });

    const sel = points[activeIdx];
    let tip = '';
    if (sel) {
      const powerText = sel.npWatts > 0
        ? ('NP\u00A0' + sel.npWatts + '\u00A0W')
        : (sel.avgWatts > 0 ? ('Avg\u00A0' + sel.avgWatts + '\u00A0W') : '');
      const efText = sel.efVal > 0 ? (' • EF\u00A0' + TOS.fmtCZ(sel.efVal, 2, true)) : '';
      const hrText = sel.avgHr > 0 ? (' • ' + sel.avgHr + '\u00A0bpm') : '';
      const dCol = driftDotColor(sel.decouplingPct);
      tip = '<div class="chart-tooltip tabular">' +
        '<span><strong>' + TOS.formatDateCZ(sel.date) + '</strong> • ' + TOS.esc(sel.detail || sel.type) + '</span>' +
        '<span><strong style="color:' + dCol + '">Drift\u00A0' + TOS.fmtCZ(sel.decouplingPct, 1, true) + '\u00A0%</strong>' + (powerText ? (' • ' + TOS.esc(powerText)) : '') + hrText + efText + '</span>' +
      '</div>';
    }

    return '<div class="chart-wrap">' + svg + '</div>' + tip;
  }

  function renderEnduranceHistoryItemMetrics(a) {
    const ftp = Math.max(0, TOS.toNum(TOS.state.settings && TOS.state.settings.ftp));
    const facts = [];
    if (a.durationMin > 0) facts.push(a.durationMin + '\u00A0min');
    if (a.avgWatts > 0 && a.npWatts > 0 && a.npWatts !== a.avgWatts) {
      facts.push(a.avgWatts + '\u00A0W (NP\u00A0' + a.npWatts + '\u00A0W)');
    } else if (a.avgWatts > 0) {
      facts.push(a.avgWatts + '\u00A0W');
    } else if (a.npWatts > 0) {
      facts.push('NP\u00A0' + a.npWatts + '\u00A0W');
    }
    if (a.avgHr > 0) facts.push(a.avgHr + '\u00A0bpm');
    const pForIf = a.npWatts > 0 ? a.npWatts : a.avgWatts;
    if (pForIf > 0 && ftp > 0) {
      facts.push('IF\u00A0' + Math.round((pForIf / ftp) * 100) + '\u00A0%');
    } else if (a.avgCadence > 0 && pForIf <= 0) {
      facts.push(a.avgCadence + (a.sportCode === 'run' ? '\u00A0SPM' : '\u00A0RPM'));
    }

    const pills = [];
    if (a.ef > 0) pills.push('<span class="badge badge-green tabular">EF\u00A0' + TOS.fmtCZ(a.ef, 2, true) + '</span>');
    if (a.decouplingPct !== null) {
      const cls = a.decouplingPct <= 5 ? 'badge-green' : (a.decouplingPct <= 8 ? 'badge-gold' : 'badge-red');
      pills.push('<span class="badge ' + cls + ' tabular">Drift\u00A0' + TOS.fmtCZ(a.decouplingPct, 1, true) + '\u00A0%</span>');
    }
    const isIntense = String(a.phase || '').toUpperCase() === 'F4' || a.z5Min >= 2;
    if (a.z5Min > 0 && (isIntense || a.z5Min >= 1)) {
      const z5Cls = (a.z5Min >= 10 && a.z5Min <= 16)
        ? 'badge-green'
        : (a.z5Min < 10 ? 'badge-gold' : (a.z5Min > 20 ? 'badge-red' : 'badge-blue'));
      pills.push('<span class="badge ' + z5Cls + ' tabular">Z5+\u00A0' + TOS.fmtCZ(a.z5Min, 1, true) + '\u00A0min</span>');
    }
    if (isIntense && a.hrrc > 0) {
      pills.push('<span class="badge badge-purple tabular">HRRc\u00A0' + a.hrrc + '\u00A0bpm</span>');
    }

    let out = '';
    if (facts.length) {
      out += '<div class="end-hist-facts small muted tabular">' + TOS.esc(facts.join(' • ')) + '</div>';
    } else if (a.value) {
      out += '<div class="end-hist-facts small muted tabular">' + TOS.esc(a.value) + '</div>';
    }
    if (pills.length) {
      out += '<div class="row-wrap">' + pills.join('') + '</div>';
    }
    return out;
  }

  /* ==================== PODZÁLOŽKY PROGRESU ==================== */

  function renderSubStrength(allLogs) {
    const filtered = resolveGymFilter(local.gymFilter, allLogs);
    const scoredLogs = filtered.filter(function (l) { return (l.score || 0) > 0; });

    const byKey = {};
    scoredLogs.forEach(function (l) {
      const k = l.machineKey || l.exerciseName;
      if (!byKey[k]) {
        byKey[k] = { key: k, muscle: l.muscle || 'Ostatní', split: l.split || '', count: 0, daySet: new Set(), dayCount: 0, logs: [] };
      }
      byKey[k].count++;
      if (l.date) byKey[k].daySet.add(l.date);
      byKey[k].logs.push(l);
    });
    Object.keys(byKey).forEach(function (k) {
      byKey[k].dayCount = byKey[k].daySet.size;
    });

    const keys = Object.values(byKey).sort(function (a, b) {
      if (a.muscle !== b.muscle) return a.muscle.localeCompare(b.muscle, 'cs');
      return a.key.localeCompare(b.key, 'cs');
    });

    if (!keys.length) {
      return renderGymFilterChips(local.gymFilter, 'data-agym') +
        '<div class="card"><p class="muted small" style="margin:0">Pro zvolený filtr zatím nejsou žádné zapsané série.</p></div>';
    }

    if (!local.selectedMachineKey || !byKey[local.selectedMachineKey]) {
      const bestDefault = keys.slice().sort(function (a, b) { return (b.dayCount - a.dayCount) || (b.count - a.count); })[0];
      local.selectedMachineKey = bestDefault ? bestDefault.key : keys[0].key;
      local.selectedChartIdx = -1;
      local.showAllStrengthHist = false;
    }

    const activeGroup = byKey[local.selectedMachineKey];
    const dailyBestMap = {};
    activeGroup.logs.forEach(function (l) {
      const cur = dailyBestMap[l.date];
      const lScore = l.score || 0;
      const cScore = cur ? (cur.score || 0) : -1;
      if (!cur || lScore > cScore ||
          (lScore === cScore && ((l.isAllTimeBest && !cur.isAllTimeBest) ||
            (!!l.isAllTimeBest === !!cur.isAllTimeBest && l.setType === 'Top Set' && cur.setType !== 'Top Set') ||
            (!!l.isAllTimeBest === !!cur.isAllTimeBest && l.setType === cur.setType)))) {
        dailyBestMap[l.date] = l;
      }
    });
    const allSeries = Object.keys(dailyBestMap).sort().map(function (d) { return dailyBestMap[d]; });
    const today = TOS.todayISO();
    const series = local.strengthWindowDays > 0
      ? allSeries.filter(function (p) {
          const d = TOS.daysBetween(p.date, today);
          return d !== null && d >= 0 && d < local.strengthWindowDays;
        })
      : allSeries;
    const windowWasEmpty = local.strengthWindowDays > 0 && series.length === 0 && allSeries.length > 0;
    const displaySeries = series.length ? series : allSeries;
    const isTime = displaySeries.length > 0 && displaySeries.every(function (p) { return p.isTime; });
    const isPureBW = !isTime && displaySeries.length > 0 && displaySeries.every(function (p) { return p.isBW; });
    const usesBW = !isTime && displaySeries.some(function (p) { return p.usesBW; });
    const hasTimeWeight = isTime && displaySeries.some(function (p) { return p.weight > 0; });

    const first = displaySeries[0];
    const latest = displaySeries[displaySeries.length - 1];
    const best = allSeries.reduce(function (m, p) {
      return (p.score || 0) >= (m.score || 0) ? p : m;
    }, allSeries[0]);

    const delta = displaySeries.length > 1
      ? Math.round((((isTime && !hasTimeWeight) || isPureBW ? (latest.reps - first.reps) : (latest.score - first.score))) * 10) / 10
      : 0;
    const spanDays = displaySeries.length > 1 ? Math.max(1, TOS.daysBetween(first.date, latest.date) || 1) : 0;
    const monthlyTrend = spanDays >= 14 ? Math.round((delta / spanDays) * 30 * 10) / 10 : null;
    const deltaUnit = hasTimeWeight ? '\u00A0b.' : (isTime ? '\u00A0s' : (isPureBW ? '\u00A0op.' : '\u00A0kg'));
    const trendUnit = hasTimeWeight ? 'b./měs.' : (isTime ? 's/měs.' : (isPureBW ? 'op./měs.' : 'kg/měs.'));

    keys.forEach(function (k) {
      k.lastDate = k.logs.length ? String(k.logs[k.logs.length - 1].date || '') : '';
    });

    let optionsHtml = '';
    if (local.machineSort === 'recent') {
      keys.slice().sort(function (a, b) {
        if (b.lastDate !== a.lastDate) return b.lastDate.localeCompare(a.lastDate);
        return a.key.localeCompare(b.key, 'cs');
      }).forEach(function (k) {
        const dtStr = k.lastDate ? (' • ' + TOS.formatDateShortCZ(k.lastDate)) : '';
        optionsHtml += '<option value="' + TOS.esc(k.key) + '" ' + (k.key === local.selectedMachineKey ? 'selected' : '') + '>' +
          TOS.esc(k.key) + ' (' + k.dayCount + '×' + dtStr + ')</option>';
      });
    } else {
      const musclesOrder = {};
      keys.forEach(function (k) {
        if (!musclesOrder[k.muscle]) musclesOrder[k.muscle] = [];
        musclesOrder[k.muscle].push(k);
      });
      Object.keys(musclesOrder).sort(function (a, b) { return a.localeCompare(b, 'cs'); }).forEach(function (m) {
        optionsHtml += '<optgroup label="' + TOS.esc(m) + '">';
        musclesOrder[m].forEach(function (k) {
          optionsHtml += '<option value="' + TOS.esc(k.key) + '" ' + (k.key === local.selectedMachineKey ? 'selected' : '') + '>' +
            TOS.esc(k.key) + ' (' + k.dayCount + '×)</option>';
        });
        optionsHtml += '</optgroup>';
      });
    }

    const plateau = TOS.detectExercisePlateau(local.selectedMachineKey);

    let html = renderGymFilterChips(local.gymFilter, 'data-agym');
    html +=
      '<div class="card">' +
        '<div class="field" style="margin-bottom:10px">' +
          '<div class="row-between" style="margin-bottom:5px;gap:6px;flex-wrap:wrap">' +
            '<div class="row" style="gap:6px">' +
              '<label style="margin:0">Vyber stroj / cvik</label>' +
              (plateau && plateau.isPlateau ? '<span class="badge badge-plateau">Plateau 3×</span>' : '') +
            '</div>' +
            '<div class="row" style="gap:4px">' +
              '<button type="button" class="chip ' + (local.machineSort !== 'recent' ? 'active' : '') + '" style="font-size:11.5px" data-msort="muscle">Podle partií</button>' +
              '<button type="button" class="chip ' + (local.machineSort === 'recent' ? 'active' : '') + '" style="font-size:11.5px" data-msort="recent">Poslední cvičené</button>' +
            '</div>' +
          '</div>' +
          '<select id="an-machine-sel" class="select">' + optionsHtml + '</select>' +
        '</div>' +
        '<div class="grid-3" style="margin-bottom:10px">' +
          '<div class="stat-box"><div class="stat-val">' + (isTime ? (latest.reps + '\u00A0s' + (latest.weight > 0 ? (' +' + TOS.fmtCZ(latest.weight, 2) + '\u00A0kg') : '')) : (isPureBW ? (latest.reps + '\u00A0op.') : (TOS.fmtCZ(latest.e1rm, 1) + '\u00A0kg'))) + '</div><div class="stat-lbl">Poslední ' + (isTime ? 'výdrž' : (isPureBW ? 'výkon' : '1RM')) + '</div></div>' +
          '<div class="stat-box"><div class="stat-val" style="color:var(--gold)">' + (isTime ? (best.reps + '\u00A0s' + (best.weight > 0 ? (' +' + TOS.fmtCZ(best.weight, 2) + '\u00A0kg') : '')) : (isPureBW ? (best.reps + '\u00A0op.') : (TOS.fmtCZ(best.e1rm, 1) + '\u00A0kg'))) + '</div><div class="stat-lbl">Absolutní PR</div></div>' +
          '<div class="stat-box"><div class="stat-val" style="color:' + (delta >= 0 ? 'var(--green)' : 'var(--red)') + '">' + (delta >= 0 ? '+' : '') + TOS.fmtCZ(delta, 1) + deltaUnit + '</div><div class="stat-lbl" style="white-space:nowrap">' + (monthlyTrend !== null ? ('Trend\u00A0' + (monthlyTrend >= 0 ? '+' : '') + TOS.fmtCZ(monthlyTrend, 1) + '\u00A0' + trendUnit) : 'Změna v okně') + '</div></div>' +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:6px">' +
          [{ d: 30, l: '30 dní' }, { d: 90, l: '90 dní' }, { d: 0, l: 'Vše' }].map(function (o) {
            return '<button type="button" class="chip ' + (local.strengthWindowDays === o.d ? 'active' : '') + '" style="font-size:12px" data-strwin="' + o.d + '">' + o.l + '</button>';
          }).join('') +
        '</div>' +
        (windowWasEmpty ? '<div class="small muted" style="margin-bottom:6px;color:var(--gold)">Za posledních ' + local.strengthWindowDays + ' dní bez záznamu — zobrazuji celou historii.</div>' : '') +
        buildStrengthSVG(displaySeries, isPureBW, usesBW, local.selectedChartIdx, isTime) +
      '</div>';

    const hasTop = activeGroup.logs.some(function (l) { return l.setType === 'Top Set'; });
    const topDates = new Set(activeGroup.logs.filter(function (l) { return l.setType === 'Top Set'; }).map(function (l) { return l.date; }));
    const histList = hasTop
      ? activeGroup.logs.filter(function (l) {
          return l.setType === 'Top Set' || l.isAllTimeBest || (!topDates.has(l.date) && dailyBestMap[l.date] && dailyBestMap[l.date].id === l.id);
        })
      : activeGroup.logs;
    const hasNonTop = histList.some(function (l) { return l.setType !== 'Top Set'; });
    const reversedLogs = histList.slice().reverse();
    const visibleLogs = local.showAllStrengthHist ? reversedLogs : reversedLogs.slice(0, 15);

    html += '<div class="section-label">Historie ' + (hasNonTop ? 'nejlepších sérií' : 'Top Setů') + ' (' + reversedLogs.length + ') — klikni pro úpravu</div>';
    html += '<div class="card" style="padding:8px 12px">';
    visibleLogs.forEach(function (l) {
      const rUnit = l.isTime ? ' s' : ' op.';
      const wArrow = l.weightUp
        ? ('<span class="prog-arrow prog-weight" title="Minule ' + (l.prevWeight !== null ? (TOS.fmtCZ(l.prevWeight, 2) + '\u00A0kg') : '—') + '">↑ +' + TOS.fmtCZ(l.deltaWeight, 2) + '\u00A0kg</span>')
        : '';
      const rArrow = l.repsUp
        ? ('<span class="prog-arrow prog-reps" title="Minule ' + (l.prevReps !== null ? (l.prevReps + rUnit) : '—') + '">↑ +' + l.deltaReps + rUnit + '</span>')
        : '';
      const isTopRow = l.setType === 'Top Set';
      html +=
        '<div class="set-row ' + (isTopRow ? 'top-set' : 'backoff-set') + (l.isProgress ? ' is-progress' : '') + '" style="cursor:pointer" data-hist-edit="' + TOS.esc(l.id) + '">' +
          '<div>' +
            '<div class="row-wrap">' +
              '<span class="small muted tabular">' + TOS.formatDateCZ(l.date) + '</span>' +
              (!isTopRow ? '<span class="badge badge-blue">BO</span>' : '') +
              '<strong class="tabular">' + TOS.esc(l.perfText) + '</strong>' +
              wArrow +
              rArrow +
              (l.isAllTimeBest ? '<span class="badge badge-gold">PR</span>' : '') +
              (!wArrow && !rArrow && l.isProgress ? '<span class="badge badge-green">↑ Progres</span>' : '') +
            '</div>' +
            (l.setupNote ? '<div class="small muted" style="margin-top:2px">' + TOS.esc(l.setupNote) + '</div>' : '') +
          '</div>' +
          (!l.isTime && !l.isBW ? '<div class="small muted tabular" style="text-align:right;white-space:nowrap;flex-shrink:0">1RM<br><strong>' + TOS.fmtCZ(l.e1rm, 1) + '\u00A0kg</strong></div>' : '') +
        '</div>';
    });
    if (reversedLogs.length > 15) {
      html += '<button type="button" id="btn-toggle-all-hist" class="btn btn-sm btn-ghost btn-block" style="margin-top:8px">' +
        (local.showAllStrengthHist ? 'Zobrazit jen posledních 15' : ('Zobrazit celou historii (' + reversedLogs.length + ')')) +
      '</button>';
    }
    html += '</div>';

    return html;
  }

  function classifyEnduranceBucket(a) {
    if (TOS.isExtraActivity(a)) return 'extra';
    const ph = String(a.phase || '').toUpperCase();
    const t = String(a.type || '').toLowerCase();
    const d = String(a.detail || '').toLowerCase();
    if (ph === 'F2' || t === 'z2' || d.indexOf('zóna 2') !== -1 || d.indexOf('zona 2') !== -1 || /\bz2\b/.test(d)) {
      return 'z2';
    }
    if (ph === 'F5' || t.indexOf('flush') !== -1 || d.indexOf('flush') !== -1 || d.indexOf('regenera') !== -1) {
      return 'flush';
    }
    if (ph === 'F4' || t.indexOf('vo2') !== -1 || t.indexOf('tempo') !== -1 ||
      d.indexOf('vo2') !== -1 || d.indexOf('interval') !== -1 || d.indexOf('tempo') !== -1) {
      return 'vo2';
    }
    return 'other';
  }

  function renderSubEndurance() {
    const today = TOS.todayISO();
    const acts = (TOS.state.data.activityLogs || []).filter(function (a) {
      return String(a.type || '').toLowerCase().indexOf('big3') === -1;
    }).map(function (a) {
      const m = TOS.parseEnduranceMetrics(a);
      return Object.assign({}, a, m, { bucket: classifyEnduranceBucket(a) });
    }).sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date));
    });

    const volActs = acts.filter(function (a) {
      if (a.sportCode === 'kompenzace' || String(a.phase || '').toUpperCase() === 'F7') return false;
      if (local.endScope === 'plan' && TOS.isExtraActivity(a)) return false;
      return true;
    });

    const last7 = volActs.filter(function (a) {
      const d = TOS.daysBetween(a.date, today);
      return d !== null && d >= 0 && d < 7;
    });
    const last30 = volActs.filter(function (a) {
      const d = TOS.daysBetween(a.date, today);
      return d !== null && d >= 0 && d < 30;
    });

    const min7 = last7.reduce(function (acc, a) { return acc + (a.durationMin || 0); }, 0);
    const min30 = last30.reduce(function (acc, a) { return acc + (a.durationMin || 0); }, 0);
    const vo2_30 = last30.filter(function (a) { return String(a.phase || '').toUpperCase() === 'F4' || a.bucket === 'vo2'; }).length;

    // ===== Dedikovaný modul Aerobní efektivita (EF) =====
    const eligibleEf = acts.filter(function (a) {
      return a.avgHr > 0 && (a.avgWatts > 0 || a.npWatts > 0);
    });

    const filteredEf = eligibleEf.filter(function (a) {
      if (local.efMin30 && a.durationMin < 30) return false;
      if (local.efPhaseFilter === 'z2' && a.bucket !== 'z2') return false;
      if (local.efPhaseFilter === 'vo2' && a.bucket !== 'vo2') return false;
      return true;
    }).map(function (a) {
      return Object.assign({}, a, { efVal: TOS.computeActivityEf(a) });
    }).filter(function (a) { return a.efVal > 0; });

    const latestEf = filteredEf.length ? filteredEf[filteredEf.length - 1].efVal : 0;

    // Průměr za posledních 30 dní vs. předchozích 30 dní (30–59 dní)
    const efCurr30 = filteredEf.filter(function (p) {
      const d = TOS.daysBetween(p.date, today);
      return d !== null && d >= 0 && d < 30;
    });
    const efPrev30 = filteredEf.filter(function (p) {
      const d = TOS.daysBetween(p.date, today);
      return d !== null && d >= 30 && d < 60;
    });
    const avg30 = efCurr30.length
      ? TOS.round2(efCurr30.reduce(function (s, p) { return s + p.efVal; }, 0) / efCurr30.length)
      : 0;
    const avgPrev30 = efPrev30.length
      ? TOS.round2(efPrev30.reduce(function (s, p) { return s + p.efVal; }, 0) / efPrev30.length)
      : 0;
    const efTrendPct = (avg30 > 0 && avgPrev30 > 0)
      ? Math.round(((avg30 - avgPrev30) / avgPrev30) * 1000) / 10
      : null;

    // Průměrný srdeční drift (Pa:Hr %) pro Z2 aktivity za posledních 30 dní
    const z2DriftActs = acts.filter(function (a) {
      if (a.bucket !== 'z2' || a.decouplingPct === null) return false;
      const d = TOS.daysBetween(a.date, today);
      if (d === null || d < 0 || d >= 30) return false;
      if (local.efMin30 && a.durationMin < 30) return false;
      return true;
    });
    const avgZ2Drift = z2DriftActs.length
      ? TOS.round1(z2DriftActs.reduce(function (s, a) { return s + a.decouplingPct; }, 0) / z2DriftActs.length)
      : null;
    const driftColor = avgZ2Drift === null ? 'var(--text)' : (avgZ2Drift <= 5 ? 'var(--green)' : (avgZ2Drift <= 8 ? 'var(--gold)' : 'var(--red)'));

    const driftSeries = acts.filter(function (a) {
      if (a.decouplingPct === null) return false;
      if (local.efMin30 && a.durationMin < 30) return false;
      if (local.efPhaseFilter === 'z2' && a.bucket !== 'z2') return false;
      if (local.efPhaseFilter === 'vo2' && a.bucket !== 'vo2') return false;
      return true;
    }).map(function (a) {
      return Object.assign({}, a, { efVal: TOS.computeActivityEf(a) });
    });
    const isDriftChart = local.efChartMode === 'drift';

    let html =
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
          '<div class="row" style="gap:6px">' +
            '<h3 class="card-title">' + (isDriftChart ? 'Aerobní decoupling (Drift)' : 'Aerobní efektivita (EF)') + '</h3>' +
            (!isDriftChart ? '<span class="badge badge-green">NP / HR</span>' : '') +
          '</div>' +
          '<div class="seg-mini" role="tablist" aria-label="Přepínač grafu">' +
            '<button type="button" class="seg-mini-btn' + (!isDriftChart ? ' active' : '') + '" data-ef-mode="ef">EF</button>' +
            '<button type="button" class="seg-mini-btn' + (isDriftChart ? ' active' : '') + '" data-ef-mode="drift">Drift\u00A0%</button>' +
          '</div>' +
        '</div>' +
        '<div class="scroll-strip" style="margin-bottom:6px">' +
          [{ id: 'z2', lbl: 'Z2 (F2)' }, { id: 'vo2', lbl: 'VO2max / Tempo (F4)' }, { id: 'all', lbl: 'Vše s watty' }].map(function (f) {
            return '<button type="button" class="chip ' + (local.efPhaseFilter === f.id ? 'active' : '') + '" data-ef-phase="' + f.id + '">' + f.lbl + '</button>';
          }).join('') +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:10px">' +
          '<button type="button" class="chip ' + (local.efMin30 ? 'active-gold' : '') + '" style="font-size:12px" id="btn-ef-min30">' + (local.efMin30 ? '✓ ' : '') + 'Jen ≥ 30 min</button>' +
        '</div>' +
        '<div class="grid-3" style="margin-bottom:8px">' +
          '<div class="stat-box"><div class="stat-val" style="color:var(--green)">' + (latestEf ? TOS.fmtCZ(latestEf, 2, true) : '—') + '</div><div class="stat-lbl">Poslední EF</div></div>' +
          '<div class="stat-box">' +
            '<div class="stat-val">' + (avg30 ? TOS.fmtCZ(avg30, 2, true) : '—') + '</div>' +
            '<div class="stat-lbl">Ø 30 dní' +
              (efTrendPct !== null ? (' <strong style="color:' + (efTrendPct >= 0 ? 'var(--green)' : 'var(--red)') + '">(' + (efTrendPct >= 0 ? '+' : '') + TOS.fmtCZ(efTrendPct, 1) + '\u00A0%)</strong>') : '') +
            '</div>' +
          '</div>' +
          '<div class="stat-box"><div class="stat-val" style="color:' + driftColor + '">' + (avgZ2Drift !== null ? (TOS.fmtCZ(avgZ2Drift, 1, true) + '\u00A0%') : '—') + '</div><div class="stat-lbl">Ø Drift Z2 (30d)</div></div>' +
        '</div>' +
        (isDriftChart ? buildDriftSVG(driftSeries, local.selectedEfIdx) : buildEfSVG(filteredEf, local.selectedEfIdx)) +
      '</div>';

    // ===== Karta VO2max stimul (F4) — selektivní metriky z Intervals.icu (Z5_Min, Max_HR, HRRc, Avg_Cadence) =====
    const vo2AllCandidates = acts.filter(function (a) {
      return String(a.phase || '').toUpperCase() === 'F4' || a.z5Min >= 2;
    }).slice().reverse();
    const vo2F4Only = vo2AllCandidates.filter(function (a) {
      return String(a.phase || '').toUpperCase() === 'F4';
    });
    const effVo2Scope = vo2F4Only.length === 0 ? 'all' : local.vo2Scope;
    const vo2All = effVo2Scope === 'all' ? vo2AllCandidates : vo2F4Only;

    if (vo2AllCandidates.length > 0) {
      const z5BadgeClass = function (z5) {
        if (z5 >= 10 && z5 <= 16) return 'badge-green';
        if (z5 < 10) return 'badge-gold';
        if (z5 > 20) return 'badge-red';
        return 'badge-blue';
      };
      const z5Color = function (z5) {
        if (z5 >= 10 && z5 <= 16) return 'var(--green)';
        if (z5 < 10) return 'var(--gold)';
        if (z5 > 20) return 'var(--red)';
        return 'var(--accent)';
      };
      const fmt1CZ = function (v) { return TOS.fmtCZ(v, 1, true); };
      const isTestActivity = function (a) {
        return /\b(ramp|ftp)\s*test\b/i.test(String((a && (a.detail || a.type)) || ''));
      };
      const nonTestVo2 = vo2All.filter(function (a) { return !isTestActivity(a); });
      const latestVo2 = nonTestVo2[0] || vo2All[0];
      const z5Samples = nonTestVo2.filter(function (a) { return a.z5Min > 0; }).slice(0, 5);
      const avgZ5 = z5Samples.length
        ? TOS.round1(z5Samples.reduce(function (s, a) { return s + a.z5Min; }, 0) / z5Samples.length)
        : 0;

      const hrrcValText = latestVo2.hrrc > 0
        ? (latestVo2.hrrc + '\u00A0bpm')
        : (latestVo2.maxHr > 0 ? (latestVo2.maxHr + '\u00A0bpm') : '—');
      const hrrcLblText = (latestVo2.hrrc <= 0 && latestVo2.maxHr > 0) ? 'Poslední Max TF' : 'Poslední HRRc';
      const hrrcValStyle = latestVo2.hrrc > 0 ? ' style="color:var(--purple)"' : '';

      const vo2RowsHtml = vo2All.slice(0, 8).map(function (a) {
        const isTest = isTestActivity(a);
        const z5Badge = a.z5Min > 0
          ? ('<span class="badge ' + (isTest ? '' : z5BadgeClass(a.z5Min)) + ' tabular">Z5+\u00A0' + fmt1CZ(a.z5Min) + '\u00A0min</span>')
          : '<span class="badge tabular">Z5+ —</span>';
        const metaParts = [];
        if (a.npWatts > 0) metaParts.push('NP\u00A0' + a.npWatts + '\u00A0W');
        else if (a.avgWatts > 0) metaParts.push('Avg\u00A0' + a.avgWatts + '\u00A0W');
        else if (a.avgCadence > 0) metaParts.push(a.avgCadence + (a.sportCode === 'run' ? '\u00A0SPM' : '\u00A0RPM'));
        if (a.maxHr > 0) metaParts.push('Max\u00A0' + a.maxHr + '\u00A0bpm');
        if (a.hrrc > 0) metaParts.push('HRRc\u00A0' + a.hrrc + '\u00A0bpm');
        if (!metaParts.length && a.durationMin > 0) metaParts.push(a.durationMin + '\u00A0min');

        const barPct = a.z5Min > 0 ? Math.min(100, Math.max(4, Math.round((a.z5Min / 20) * 100))) : 0;
        const barCol = a.z5Min > 0 ? (isTest ? 'var(--text-dim)' : z5Color(a.z5Min)) : 'var(--border)';

        return '<div class="vo2-row" data-end-edit="' + TOS.esc(a.id) + '">' +
          '<div class="vo2-row-top">' +
            '<div class="vo2-row-title-wrap">' +
              '<span class="small muted tabular">' + TOS.formatDateShortCZ(a.date) + '</span>' +
              TOS.renderActivityPhaseBadge(a) +
              (isTest ? '<span class="badge">Test</span>' : '') +
              '<strong class="vo2-row-title">' + TOS.esc(a.detail || a.sport || a.type) + '</strong>' +
            '</div>' +
            z5Badge +
          '</div>' +
          (metaParts.length ? ('<div class="vo2-row-meta small muted tabular">' + TOS.esc(metaParts.join(' • ')) + '</div>') : '') +
          '<div class="vo2-bar-track" title="Škála 0–20 min (značky 10 a 16 min)">' +
            '<div class="vo2-bar-fill" style="width:' + barPct + '%;background:' + barCol + '"></div>' +
            '<span class="vo2-tick" style="left:50%"></span>' +
            '<span class="vo2-tick" style="left:80%"></span>' +
          '</div>' +
        '</div>';
      }).join('');

      html +=
        '<div class="card">' +
          '<div class="row-between" style="margin-bottom:6px;gap:8px;flex-wrap:wrap">' +
            '<h3 class="card-title">VO2max stimul (F4)</h3>' +
            '<span class="badge">Cíl Z5+: 10–16 min</span>' +
          '</div>' +
          (vo2F4Only.length > 0 && vo2AllCandidates.length > vo2F4Only.length
            ? '<div class="row-wrap" style="margin-bottom:8px;gap:5px">' +
                '<button type="button" class="chip ' + (effVo2Scope === 'f4' ? 'active' : '') + '" style="font-size:12px" data-vo2-scope="f4">Jen F4 (' + vo2F4Only.length + ')</button>' +
                '<button type="button" class="chip ' + (effVo2Scope === 'all' ? 'active' : '') + '" style="font-size:12px" data-vo2-scope="all">Vše Z5+ ≥ 2m (' + vo2AllCandidates.length + ')</button>' +
              '</div>'
            : '') +
          '<div class="grid-3" style="margin-bottom:8px">' +
            '<div class="stat-box"><div class="stat-val" style="color:' + (latestVo2.z5Min > 0 ? z5Color(latestVo2.z5Min) : 'var(--text)') + '">' + (latestVo2.z5Min > 0 ? (fmt1CZ(latestVo2.z5Min) + ' min') : '—') + '</div><div class="stat-lbl">Poslední Z5+</div></div>' +
            '<div class="stat-box"><div class="stat-val" style="color:' + (avgZ5 > 0 ? z5Color(avgZ5) : 'var(--text)') + '">' + (z5Samples.length ? (fmt1CZ(avgZ5) + ' min') : '—') + '</div><div class="stat-lbl">Ø Z5+ (posl. 5×)</div></div>' +
            '<div class="stat-box"><div class="stat-val"' + hrrcValStyle + '>' + TOS.esc(hrrcValText) + '</div><div class="stat-lbl">' + TOS.esc(hrrcLblText) + '</div></div>' +
          '</div>' +
          '<div class="small muted" style="margin-bottom:8px">Pozn.: U intervalů 30/15 může HR Z5+ podhodnocovat čas ve VO2max kvůli pomalejší kinetice tepu.</div>' +
          vo2RowsHtml +
        '</div>';
    }

    // 30denní rozpad podle disciplín (zobrazeno při ≥ 2 disciplínách nebo v režimu Vše vč. Extra)
    const sportMap30 = {};
    last30.forEach(function (a) {
      const code = a.sportCode || TOS.resolveActivitySport(a);
      if (code === 'big3' || code === 'kompenzace') return;
      if (!sportMap30[code]) {
        sportMap30[code] = { code: code, label: TOS.getSportMeta(code).label, mins: 0, count: 0 };
      }
      sportMap30[code].mins += a.durationMin || 0;
      sportMap30[code].count += 1;
    });
    const sportBreakdown30 = Object.values(sportMap30).sort(function (a, b) {
      if (b.mins !== a.mins) return b.mins - a.mins;
      return b.count - a.count;
    });
    const showBreakdown30 = sportBreakdown30.length >= 2 || (local.endScope === 'all' && sportBreakdown30.length >= 1);

    // Přehled objemu vytrvalosti (Plán F2/F4/F5 vs. Vše vč. Extra)
    html +=
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
          '<h3 class="card-title">Objem vytrvalosti</h3>' +
          '<div class="row" style="gap:4px">' +
            '<button type="button" class="chip ' + (local.endScope === 'plan' ? 'active' : '') + '" style="font-size:12px" data-end-scope="plan">Plán (F2/F4/F5)</button>' +
            '<button type="button" class="chip ' + (local.endScope === 'all' ? 'active' : '') + '" style="font-size:12px" data-end-scope="all">Vše vč. Extra</button>' +
          '</div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="stat-box"><div class="stat-val">' + min7 + '\u00A0m</div><div class="stat-lbl">Objem 7 dní</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + TOS.fmtCZ(min30 / 60, 1) + '\u00A0h</div><div class="stat-lbl">Objem 30 dní</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + vo2_30 + '×</div><div class="stat-lbl">VO2max (30d)</div></div>' +
        '</div>' +
        (showBreakdown30
          ? '<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border)">' +
              '<div class="small muted" style="margin-bottom:5px">Disciplíny za 30 dní:</div>' +
              '<div class="row-wrap" style="gap:6px">' +
                sportBreakdown30.map(function (sp) {
                  return '<span class="badge tabular"><strong>' + TOS.esc(sp.label) + '</strong> ' + sp.mins + ' min (' + sp.count + '×)</span>';
                }).join('') +
              '</div>' +
            '</div>'
          : '') +
      '</div>';

    // Týdenní vytrvalostní objem (posledních 8 týdnů) + 3pásmové rozložení intenzity za 28 dní a Load
    const vt1 = TOS.toNum(TOS.state.settings.vt1 || 132);
    let polLowCount = 0;
    let polMidCount = 0;
    let polHighCount = 0;
    let polLowMin = 0;
    let polMidMin = 0;
    let polHighMin = 0;
    let polLoad28 = 0;
    const wkMap = {};
    volActs.forEach(function (a) {
      if (!a.date) return;
      const dAgo = TOS.daysBetween(a.date, today);
      if (dAgo !== null && dAgo >= 0 && dAgo < 28) {
        const dur = a.durationMin || 0;
        if (dur > 0 || a.load > 0) {
          const phUp = String(a.phase || '').toUpperCase();
          const isHigh = phUp === 'F4' || a.z5Min >= 2 || (a.avgHr > 0 && a.avgHr > (vt1 + 15));
          const isMid = !isHigh && a.avgHr > vt1 && a.avgHr <= (vt1 + 15);
          if (isHigh) {
            polHighCount++;
            polHighMin += dur;
          } else if (isMid) {
            polMidCount++;
            polMidMin += dur;
          } else {
            polLowCount++;
            polLowMin += dur;
          }
        }
        if (a.load > 0) polLoad28 += a.load;
      }
      const wk = TOS.getISOWeekInfo(a.date).key;
      if (!wk) return;
      if (!wkMap[wk]) wkMap[wk] = { key: wk, mins: 0, count: 0, vo2: 0, load: 0 };
      wkMap[wk].mins += a.durationMin || 0;
      wkMap[wk].count++;
      if (a.load > 0) wkMap[wk].load += a.load;
      if (String(a.type || '').toLowerCase().indexOf('vo2') !== -1 || a.phase === 'F4') wkMap[wk].vo2++;
    });
    const weeks = [];
    const seenEndWks = {};
    for (let wi = 7; wi >= 0; wi--) {
      const refIso = TOS.shiftDateISO(today, -7 * wi);
      const wkInfo = TOS.getISOWeekInfo(refIso);
      if (wkInfo && wkInfo.key && !seenEndWks[wkInfo.key]) {
        seenEndWks[wkInfo.key] = true;
        weeks.push(wkMap[wkInfo.key] || { key: wkInfo.key, mins: 0, count: 0, vo2: 0, load: 0 });
      }
    }
    const maxMins = weeks.reduce(function (m, w) { return Math.max(m, w.mins); }, 1);
    const hasAnyEndWeekData = weeks.some(function (w) { return w.mins > 0; });
    const polTotalCount = polLowCount + polMidCount + polHighCount;
    const polTotalMin = polLowMin + polMidMin + polHighMin;
    let polLowPct = 0;
    let polMidPct = 0;
    let polHighPct = 0;
    if (polTotalMin > 0 || polTotalCount > 0) {
      const useMins = polTotalMin > 0;
      const denom = useMins ? polTotalMin : polTotalCount;
      const buckets = useMins
        ? [{ c: polLowMin }, { c: polMidMin }, { c: polHighMin }]
        : [{ c: polLowCount }, { c: polMidCount }, { c: polHighCount }];
      const rawPcts = buckets.map(function (b) { return b.c > 0 ? Math.round((b.c / denom) * 100) : 0; });
      const sumP = rawPcts[0] + rawPcts[1] + rawPcts[2];
      if (sumP !== 100) {
        let bestI = 0;
        for (let bi = 1; bi < 3; bi++) {
          if (buckets[bi].c > buckets[bestI].c) bestI = bi;
        }
        rawPcts[bestI] += (100 - sumP);
      }
      polLowPct = rawPcts[0];
      polMidPct = rawPcts[1];
      polHighPct = rawPcts[2];
    }

    html += '<div class="card">' +
      '<div class="row-between" style="margin-bottom:10px;gap:6px;flex-wrap:wrap">' +
        '<h3 class="card-title">Týdenní vytrvalostní objem (8 týdnů)</h3>' +
        '<span class="badge badge-green">Cíl: ≥\u00A0120\u00A0min</span>' +
      '</div>';
    if (polTotalCount > 0) {
      html +=
        '<div class="pol-box">' +
          '<div class="row-between small tabular" style="flex-wrap:wrap;gap:4px">' +
            '<span class="muted">Rozložení intenzity (28 dní)</span>' +
            '<span>' +
              '<strong style="color:var(--green)">Z1–Z2 ' + polLowPct + ' % (' + polLowCount + '×)</strong>' +
              ' • <strong style="color:var(--gold)">Z3 ' + polMidPct + ' % (' + polMidCount + '×)</strong>' +
              ' • <strong style="color:#f97316">Z4–Z5 ' + polHighPct + ' % (' + polHighCount + '×)</strong>' +
              (polLoad28 > 0 ? (' • Load ' + Math.round(polLoad28)) : '') +
            '</span>' +
          '</div>' +
          '<div class="pol-bar">' +
            (polLowPct > 0 ? '<div class="pol-low" style="width:' + polLowPct + '%"></div>' : '') +
            (polMidPct > 0 ? '<div class="pol-mid" style="width:' + polMidPct + '%"></div>' : '') +
            (polHighPct > 0 ? '<div class="pol-high" style="width:' + polHighPct + '%"></div>' : '') +
          '</div>' +
        '</div>';
    }
    if (!hasAnyEndWeekData) {
      html += '<div class="small muted">Zatím nejsou zapsané žádné vytrvalostní aktivity (F2 / F4 / F5).</div>';
    } else {
      weeks.slice().reverse().forEach(function (w) {
        const pct = w.mins > 0 ? Math.max(5, Math.round((w.mins / maxMins) * 100)) : 0;
        const wkLbl = TOS.formatWeekLabelCZ ? TOS.formatWeekLabelCZ(w.key, today) : w.key;
        html +=
          '<div class="hbar-row">' +
            '<div class="hbar-head">' +
              '<strong>' + TOS.esc(wkLbl) + '</strong>' +
              '<span class="tabular"><strong>' + w.mins + '\u00A0min</strong> (' + w.count + '×)' +
                (w.vo2 ? (' • ' + w.vo2 + '× VO2') : '') +
                (w.load > 0 ? (' • Load ' + Math.round(w.load)) : '') +
              '</span>' +
            '</div>' +
            '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct + '%;background:' + (w.mins >= 120 ? 'var(--green)' : 'var(--gold)') + '"></div></div>' +
          '</div>';
      });
    }
    html += '</div>';

    // Historie aktivit řízená sjednoceným přepínačem (Plán vs. Vše vč. Extra) + volitelným filtrem Jen Extra
    const planActs = acts.filter(function (a) { return !TOS.isExtraActivity(a); });
    const extraCount = acts.length - planActs.length;
    const histActs = (local.endHistOnlyExtra && extraCount > 0)
      ? acts.filter(function (a) { return TOS.isExtraActivity(a); })
      : (local.endScope === 'plan' ? planActs : acts);

    html += '<div class="row-between" style="margin:12px 2px 6px;gap:8px;flex-wrap:wrap">' +
      '<div class="section-label" style="margin:0">Historie aktivit (' + histActs.length + ') — klikni pro úpravu / přiřazení fáze</div>' +
      (extraCount > 0
        ? '<button type="button" id="btn-end-only-extra" class="chip ' + (local.endHistOnlyExtra ? 'active' : '') + '" style="font-size:12px">Jen Extra (' + extraCount + ')</button>'
        : '') +
    '</div>';
    html += '<div class="card" style="padding:8px 12px">';
    if (!histActs.length) {
      html += '<div class="small muted">Pro zvolený filtr zatím bez záznamů.</div>';
    } else {
      const revHist = histActs.slice().reverse();
      const visHist = local.showAllEndHist ? revHist : revHist.slice(0, 25);
      visHist.forEach(function (a) {
        const isEx = TOS.isExtraActivity(a);
        html +=
          '<div class="set-row" style="cursor:pointer;border-left:3px solid ' + (isEx ? 'var(--border)' : 'var(--gold)') + ';flex-direction:column;align-items:stretch;gap:5px" data-end-edit="' + TOS.esc(a.id) + '">' +
            '<div class="row-between">' +
              '<div class="row-wrap">' + TOS.renderActivityPhaseBadge(a) + TOS.renderActivitySportBadge(a) + '<span class="small muted tabular">' + TOS.formatDateCZ(a.date) + '</span><strong>' + TOS.esc(a.detail || a.type) + '</strong></div>' +
              '<span class="small muted">✎</span>' +
            '</div>' +
            renderEnduranceHistoryItemMetrics(a) +
            (a.note ? '<div class="small muted">' + TOS.esc(a.note) + '</div>' : '') +
          '</div>';
      });
      if (revHist.length > 25) {
        html += '<button type="button" id="btn-toggle-all-end-hist" class="btn btn-sm btn-ghost btn-block" style="margin-top:8px">' +
          (local.showAllEndHist ? 'Zobrazit jen posledních 25' : ('Zobrazit celou historii (' + revHist.length + ')')) +
        '</button>';
      }
    }
    html += '</div>';

    // Sbalený přehled živých Watt/HR zón sjednocený s F4 protokoly
    const st = TOS.state.settings;
    const ftp = Math.max(100, Math.round(TOS.toNum(st.ftp || 265)));
    const map = Math.max(150, Math.round(TOS.toNum(st.map || 360)));
    const z4TopW = Math.round(ftp * 1.05);
    const liveZones = [
      { z: 'Z1 Regenerace', w: '< ' + Math.round(ftp * 0.55) + '\u00A0W', hr: '< ' + Math.round(vt1 * 0.85) + '\u00A0bpm', note: 'Flush & aktivní obnova (F5)' },
      { z: 'Z2 Základní', w: Math.round(ftp * 0.55) + '–' + Math.round(ftp * 0.75) + '\u00A0W', hr: Math.round(vt1 * 0.85) + '–' + Math.round(vt1) + '\u00A0bpm', note: 'FatMax / stabilní tep pod VT1 (F2)' },
      { z: 'Z3 Tempo', w: (Math.round(ftp * 0.75) + 1) + '–' + Math.round(ftp * 0.90) + '\u00A0W', hr: (Math.round(vt1) + 1) + '–' + Math.round(vt1 * 1.1) + '\u00A0bpm', note: 'Aerobic tempo' },
      { z: 'Z4 Práh', w: (Math.round(ftp * 0.90) + 1) + '–' + z4TopW + '\u00A0W', hr: (Math.round(vt1 * 1.1) + 1) + '–' + Math.round(vt1 * 1.21) + '\u00A0bpm', note: 'Laktátový práh' },
      { z: 'Z5 VO2max', w: (z4TopW + 1) + '–' + map + '\u00A0W', hr: '> ' + Math.round(vt1 * 1.21) + '\u00A0bpm', note: '4×4: 108–114 % FTP (' + Math.round(ftp * 1.08) + '–' + Math.round(ftp * 1.14) + '\u00A0W) • 30/15 & 30/30: 100 % MAP (' + map + '\u00A0W)' }
    ];
    html +=
      '<div class="card">' +
        '<details>' +
          '<summary class="small tabular" style="font-weight:700;cursor:pointer">Wattové & tepové zóny • FTP ' + ftp + '\u00A0W • MAP ' + map + '\u00A0W • VT1 ' + Math.round(vt1) + '</summary>' +
          '<div style="margin-top:8px">' +
            liveZones.map(function (lz) {
              return '<div style="padding:7px 0;border-bottom:1px solid var(--border)">' +
                '<div class="row-between" style="gap:8px;flex-wrap:wrap"><strong class="small">' + TOS.esc(lz.z) + '</strong><span class="small tabular"><strong>' + TOS.esc(lz.w) + '</strong> • <span style="white-space:nowrap">' + TOS.esc(lz.hr) + '</span></span></div>' +
                '<div class="small muted">' + TOS.esc(lz.note) + '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</details>' +
      '</div>';

    return html;
  }

  function renderSubStats(allLogs) {
    const rec = TOS.getRecoveryStatus();
    const today = TOS.todayISO();

    const scopedLogs = local.statsWindowDays > 0
      ? allLogs.filter(function (l) {
          const d = TOS.daysBetween(l.date, today);
          return d !== null && d >= 0 && d < local.statsWindowDays;
        })
      : allLogs;

    const badgeLvl = function (lvl) {
      return lvl === 'green' ? 'badge-green' : (lvl === 'gold' ? 'badge-gold' : (lvl === 'red' ? 'badge-red' : ''));
    };

    // 1. Karta Hybridní regenerace (48h / 72h+) + Frekvence
    let html =
      '<div class="card">' +
        '<h3 class="card-title" style="margin-bottom:10px">Hybridní stav regenerace (48h / 72h+)</h3>' +
        '<div class="grid-2" style="margin-bottom:10px">' +
          '<div class="stat-box">' +
            '<div class="small muted">Upper Body</div>' +
            '<div style="font-weight:700;margin:2px 0">' + (rec.upper.days !== null ? (TOS.formatDaysAgoCZ(rec.upper.days) + ' (' + TOS.formatDateShortCZ(rec.upper.date) + ')') : '—') + '</div>' +
            '<span class="badge ' + badgeLvl(rec.upper.level) + '">' + TOS.esc(rec.upper.label) + '</span>' +
          '</div>' +
          '<div class="stat-box">' +
            '<div class="small muted">Lower / CNS' + (rec.lower.source ? (' • ' + TOS.esc(rec.lower.source)) : '') + '</div>' +
            '<div style="font-weight:700;margin:2px 0">' + (rec.lower.days !== null ? (TOS.formatDaysAgoCZ(rec.lower.days) + ' (' + TOS.formatDateShortCZ(rec.lower.date) + ')') : '—') + '</div>' +
            '<span class="badge ' + badgeLvl(rec.lower.level) + '">' + TOS.esc(rec.lower.label) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="stat-box"><div class="stat-val">' + rec.weeklyCounts.thisWeek + '</div><div class="stat-lbl">Tento týden</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + rec.weeklyCounts.lastWeek + '</div><div class="stat-lbl">Minulý týden</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + rec.weeklyCounts.twoWeeksAgo + '</div><div class="stat-lbl">Před 2 týdny</div></div>' +
        '</div>' +
        (rec.lastSession ? '<div class="small muted" style="margin-top:8px">Poslední silový trénink: <strong>' + TOS.formatDateCZ(rec.lastSession.date) + '</strong>' + (rec.lastSession.split ? (' • ' + TOS.esc(rec.lastSession.split)) : '') + (rec.lastSession.gymName ? (' • ' + TOS.esc(rec.lastSession.gymName)) : '') + '</div>' : '') +
      '</div>';

    // 2. Týdenní tonáž a týdenní frekvence (posledních 8 týdnů)
    const weekMap = {};
    allLogs.forEach(function (l) {
      if (!l.weekKey) return;
      if (!weekMap[l.weekKey]) weekMap[l.weekKey] = { key: l.weekKey, tonnage: 0, sessions: 0, sets: 0 };
      weekMap[l.weekKey].tonnage += l.tonnage || 0;
      weekMap[l.weekKey].sets++;
      if (l.isUniqueSession) weekMap[l.weekKey].sessions++;
    });
    const weeks = [];
    const seenStrWks = {};
    for (let wi = 7; wi >= 0; wi--) {
      const refIso = TOS.shiftDateISO(today, -7 * wi);
      const wkInfo = TOS.getISOWeekInfo(refIso);
      if (wkInfo && wkInfo.key && !seenStrWks[wkInfo.key]) {
        seenStrWks[wkInfo.key] = true;
        weeks.push(weekMap[wkInfo.key] || { key: wkInfo.key, tonnage: 0, sessions: 0, sets: 0 });
      }
    }
    const maxTon = weeks.reduce(function (m, w) { return Math.max(m, w.tonnage); }, 1);
    const hasAnyStrWeek = weeks.some(function (w) { return w.sets > 0; });

    html += '<div class="card">' +
      '<div class="row-between" style="margin-bottom:10px;gap:6px;flex-wrap:wrap">' +
        '<h3 class="card-title">Týdenní tonáž & frekvence (8 týdnů)</h3>' +
        '<span class="badge badge-green">Cíl: ≥\u00A03×/týd.</span>' +
      '</div>';
    if (!hasAnyStrWeek) {
      html += '<div class="small muted">Zatím bez dat.</div>';
    } else {
      weeks.slice().reverse().forEach(function (w) {
        const pct = w.tonnage > 0 ? Math.max(4, Math.round((w.tonnage / maxTon) * 100)) : 0;
        const wkLbl = TOS.formatWeekLabelCZ ? TOS.formatWeekLabelCZ(w.key, today) : w.key;
        html +=
          '<div class="hbar-row">' +
            '<div class="hbar-head">' +
              '<strong>' + TOS.esc(wkLbl) + '</strong>' +
              '<span class="tabular">' + Math.round(w.tonnage).toLocaleString('cs-CZ') + '\u00A0kg • <strong>' + w.sessions + '×</strong> trénink (' + w.sets + ' sér.)</span>' +
            '</div>' +
            '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct + '%;background:' + (w.sessions >= 3 ? 'var(--green)' : 'var(--accent)') + '"></div></div>' +
          '</div>';
      });
    }
    html += '</div>';

    // 3. Filtr časového okna (výchozí: Posledních 7 dní pro smysluplný týdenní objem)
    html +=
      '<div class="scroll-strip">' +
        [{ d: 7, l: 'Posledních 7 dní' }, { d: 30, l: 'Posledních 30 dní' }, { d: 0, l: 'Celá historie' }].map(function (o) {
          return '<button type="button" class="chip ' + (local.statsWindowDays === o.d ? 'active' : '') + '" data-swin="' + o.d + '">' + o.l + '</button>';
        }).join('') +
      '</div>';

    const statsPeriodLbl = local.statsWindowDays === 7 ? '7 dní' : (local.statsWindowDays === 30 ? '30 dní' : 'Vše');
    const periodBadgeHtml = '<span class="badge stats-period-badge">' + statsPeriodLbl + '</span>';

    // 3.0 Anatomická SVG mapa zatížení svalů (s frakčním objemem synergistů a volitelnou vytrvalostí)
    if (window.TOSBodyMap) {
      const scopedActivities = local.bodyMapIncludeEndurance
        ? (TOS.state.data.activityLogs || []).filter(function (a) {
            if (!local.statsWindowDays) return true;
            const d = TOS.daysBetween(a.date, today);
            return d !== null && d >= 0 && d < local.statsWindowDays;
          })
        : [];
      const bmScale = local.statsWindowDays === 7 ? 'week' : 'relative';
      local.lastStatsHeatMap = window.TOSBodyMap.computeMuscleHeat(scopedLogs, {
        includeEndurance: local.bodyMapIncludeEndurance,
        activityLogs: scopedActivities
      });
      html +=
        '<div class="card" id="bm-stats-card">' +
          '<div class="row-between" style="margin-bottom:6px;gap:8px;flex-wrap:wrap">' +
            '<div class="row" style="gap:6px">' +
              '<h3 class="card-title">Mapa zatížení svalů</h3>' +
              periodBadgeHtml +
            '</div>' +
            '<button type="button" class="chip ' + (local.bodyMapIncludeEndurance ? 'active-gold' : '') + '" style="font-size:12px" id="btn-bm-endurance">' +
              (local.bodyMapIncludeEndurance ? '✓ ' : '') + '+ Vytrvalost' +
            '</button>' +
          '</div>' +
          window.TOSBodyMap.renderBodyMapHtml(local.lastStatsHeatMap, {
            scaleMode: bmScale,
            selectedZone: local.selectedBodyZone,
            detailId: 'bm-stats-detail'
          }) +
        '</div>';
    }

    // 3a. Karta A — Vyváženost tréninku (3 poměrové lišty)
    const PUSH_PATTERNS = ['Horizontální tlak', 'Vertikální tlak', 'Tlakový vzor (ramena)', 'Alternativní tlak'];
    const PULL_PATTERNS = ['Vertikální tah', 'Horizontální tah'];
    let pushSets = 0, pullSets = 0, quadSets = 0, hamSets = 0, triSets = 0, biSets = 0;
    scopedLogs.forEach(function (l) {
      const pat = l.catalogPattern || '';
      if (PUSH_PATTERNS.indexOf(pat) !== -1) pushSets++;
      else if (PULL_PATTERNS.indexOf(pat) !== -1) pullSets++;
      if (l.muscle === 'Kvadricepsy') quadSets++;
      else if (l.muscle === 'Hamstringy') hamSets++;
      else if (l.muscle === 'Triceps') triSets++;
      else if (l.muscle === 'Biceps') biSets++;
    });

    function renderBalanceRow(title, leftLbl, leftCnt, rightLbl, rightCnt) {
      const tot = leftCnt + rightCnt;
      if (tot === 0) {
        return '<div class="balance-item">' +
          '<div class="row-between"><strong class="small">' + TOS.esc(title) + '</strong><span class="badge">Bez dat v období</span></div>' +
          '<div class="balance-bar"><div class="balance-mid"></div></div>' +
          '<div class="row-between small muted"><span>' + TOS.esc(leftLbl) + ': 0</span><span>' + TOS.esc(rightLbl) + ': 0</span></div>' +
        '</div>';
      }
      const leftPct = Math.round((leftCnt / tot) * 100);
      const rightPct = 100 - leftPct;
      let statusCls = 'badge-red', statusTxt = 'Nerovnováha';
      if (leftPct >= 45 && leftPct <= 55) { statusCls = 'badge-green'; statusTxt = 'Vyvážené'; }
      else if (leftPct >= 38 && leftPct <= 62) { statusCls = 'badge-gold'; statusTxt = 'Mírná převaha'; }

      return '<div class="balance-item">' +
        '<div class="row-between" style="gap:6px">' +
          '<strong class="small">' + TOS.esc(title) + '</strong>' +
          '<div class="row" style="gap:6px"><span class="small muted tabular">' + leftPct + ' : ' + rightPct + '</span><span class="badge ' + statusCls + '">' + statusTxt + '</span></div>' +
        '</div>' +
        '<div class="balance-bar">' +
          '<div style="width:' + leftPct + '%;background:var(--accent)"></div>' +
          '<div style="width:' + rightPct + '%;background:var(--gold)"></div>' +
          '<div class="balance-mid"></div>' +
        '</div>' +
        '<div class="row-between small muted tabular">' +
          '<span>' + TOS.esc(leftLbl) + ': <strong style="color:var(--text)">' + leftCnt + '</strong> sér.</span>' +
          '<span>' + TOS.esc(rightLbl) + ': <strong style="color:var(--text)">' + rightCnt + '</strong> sér.</span>' +
        '</div>' +
      '</div>';
    }

    html +=
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px;gap:6px">' +
          '<h3 class="card-title">Vyváženost tréninku</h3>' +
          periodBadgeHtml +
        '</div>' +
        renderBalanceRow('Tlaky vs. Tahy (vícekloubové)', 'Tlaky', pushSets, 'Tahy', pullSets) +
        renderBalanceRow('Kvadricepsy vs. Hamstringy', 'Kvadricepsy', quadSets, 'Hamstringy', hamSets) +
        renderBalanceRow('Triceps vs. Biceps', 'Triceps', triSets, 'Biceps', biSets) +
      '</div>';

    // 3b. Karta — HIT audit intenzity (RIR: Víceklouby RIR 1–2 vs. Izolace RIR 0–1)
    function buildRirAuditBlock(title, refText, subset, isCompound) {
      const counts = { r0: 0, r1: 0, r2: 0, r3: 0 };
      subset.forEach(function (l) {
        if (l.rir === undefined || l.rir === null || String(l.rir).trim() === '') return;
        const n = parseInt(String(l.rir).trim(), 10);
        if (isNaN(n)) return;
        if (n <= 0) counts.r0++;
        else if (n === 1) counts.r1++;
        else if (n === 2) counts.r2++;
        else counts.r3++;
      });
      const tot = counts.r0 + counts.r1 + counts.r2 + counts.r3;
      if (tot === 0) {
        return '<div style="margin-bottom:12px">' +
          '<div class="row-between"><strong class="small">' + TOS.esc(title) + '</strong><span class="small muted">Bez záznamů s RIR</span></div>' +
          '<div class="small muted">' + TOS.esc(refText) + '</div>' +
        '</div>';
      }
      const inTargetCnt = isCompound ? (counts.r1 + counts.r2) : (counts.r0 + counts.r1);
      const targetPct = Math.round((inTargetCnt / tot) * 100);
      const r0Pct = Math.round((counts.r0 / tot) * 100);
      const targetLbl = isCompound ? 'v cíli (RIR 1–2)' : 'v cíli (RIR 0–1)';
      const badgeCls = targetPct >= 70 ? 'badge-green' : (targetPct >= 45 ? 'badge-gold' : 'badge-blue');
      const segs = [
        { cnt: counts.r0, col: 'var(--red)', lbl: 'RIR 0' },
        { cnt: counts.r1, col: 'var(--gold)', lbl: 'RIR 1' },
        { cnt: counts.r2, col: 'var(--accent)', lbl: 'RIR 2' },
        { cnt: counts.r3, col: 'var(--green)', lbl: 'RIR 3+' }
      ];
      return '<div style="margin-bottom:14px">' +
        '<div class="row-between" style="gap:6px;flex-wrap:wrap">' +
          '<strong class="small">' + TOS.esc(title) + ' (' + tot + ' sér.)</strong>' +
          '<div class="row-wrap" style="gap:5px">' +
            '<span class="badge ' + badgeCls + ' tabular">' + targetPct + ' % ' + targetLbl + '</span>' +
            (isCompound && r0Pct > 25 ? '<span class="badge badge-red tabular">' + r0Pct + ' % RIR 0!</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="small muted" style="margin-top:2px">' + TOS.esc(refText) + '</div>' +
        '<div class="rir-seg-bar">' +
          segs.map(function (sg) {
            if (!sg.cnt) return '';
            return '<div style="width:' + ((sg.cnt / tot) * 100).toFixed(1) + '%;background:' + sg.col + '" title="' + sg.lbl + ': ' + sg.cnt + '"></div>';
          }).join('') +
        '</div>' +
        '<div class="rir-legend tabular">' +
          segs.map(function (sg) {
            return '<span><span class="rir-dot" style="background:' + sg.col + '"></span>' + sg.lbl + ': <strong style="color:var(--text)">' + sg.cnt + '</strong></span>';
          }).join('') +
        '</div>' +
      '</div>';
    }

    const compoundLogs = scopedLogs.filter(function (l) { return (l.cnsPriority !== undefined ? l.cnsPriority : 99) <= 7; });
    const isoLogs = scopedLogs.filter(function (l) { return (l.cnsPriority !== undefined ? l.cnsPriority : 99) > 7; });

    html +=
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px;gap:6px">' +
          '<h3 class="card-title">HIT audit intenzity (RIR)</h3>' +
          periodBadgeHtml +
        '</div>' +
        buildRirAuditBlock('Vícekloubové cviky', 'Cíl HIT: RIR 1–2 (ochrana CNS)', compoundLogs, true) +
        buildRirAuditBlock('Izolace & kompenzace', 'Cíl HIT: RIR 0–1', isoLogs, false) +
      '</div>';

    // 4. Sjednocený rozpad efektivního objemu podle svalových zón (ze stejného frakčního modelu jako Mapa těla)
    if (local.lastStatsHeatMap) {
      const zoneItems = Object.values(local.lastStatsHeatMap)
        .filter(function (z) { return z.score > 0; })
        .map(function (z) {
          const strScore = z.hasEnduranceContrib
            ? TOS.round1(Object.values(z.contributors || {}).filter(function (c) { return !c.isEndurance; }).reduce(function (s, c) { return s + (c.score || 0); }, 0))
            : z.score;
          const endScore = z.hasEnduranceContrib ? TOS.round1(Math.max(0, z.score - strScore)) : 0;
          return { z: z, strScore: strScore, endScore: endScore };
        })
        .sort(function (a, b) {
          if (b.strScore !== a.strScore) return b.strScore - a.strScore;
          return b.z.score - a.z.score;
        });
      const maxZone = zoneItems.reduce(function (mx, it) { return Math.max(mx, it.z.score || 0); }, 1);
      html += '<div class="card"><details>' +
        '<summary style="font-weight:700;font-size:14.5px;cursor:pointer">Efektivní objem podle partií (' + zoneItems.length + ' zón)' +
          (local.statsWindowDays === 7 ? ' <span class="small muted" style="font-weight:400;white-space:nowrap">• Cíl:\u00A06–14\u00A0ef.\u00A0sér.</span>' : '') +
        '</summary><div style="margin-top:10px">';
      zoneItems.forEach(function (it) {
        const z = it.z;
        const strScore = it.strScore;
        const endScore = it.endScore;
        const totalPct = Math.max(5, Math.min(100, Math.round((z.score / maxZone) * 100)));
        const strPct = z.score > 0 ? Math.round((strScore / z.score) * totalPct) : 0;
        const endPct = Math.max(0, totalPct - strPct);
        let barColor = 'var(--accent)';
        if (local.statsWindowDays === 7) {
          if (strScore >= 6 && strScore <= 14) barColor = 'var(--green)';
          else if (strScore > 14) barColor = 'var(--gold)';
        }
        html +=
          '<div class="hbar-row">' +
            '<div class="hbar-head"><span>' + TOS.esc(z.label) + '</span><span class="tabular"><strong>' + TOS.fmtCZ(strScore, 1) + '</strong> ef. sér.' +
              (endScore > 0 ? (' <span style="color:#fb923c">(+' + TOS.fmtCZ(endScore, 1) + ' kardio)</span>') : '') +
              ' <span class="muted">(' + z.directSets + ' přím.)</span></span></div>' +
            '<div class="hbar-track" style="display:flex">' +
              (strPct > 0 ? ('<div class="hbar-fill" style="width:' + strPct + '%;background:' + barColor + (endPct > 0 ? ';border-top-right-radius:0;border-bottom-right-radius:0' : '') + '"></div>') : '') +
              (endPct > 0 ? ('<div class="hbar-fill" style="width:' + endPct + '%;background:#f97316' + (strPct > 0 ? ';border-top-left-radius:0;border-bottom-left-radius:0' : '') + '"></div>') : '') +
            '</div>' +
          '</div>';
      });
      if (!zoneItems.length) html += '<div class="small muted">Žádné série v tomto období.</div>';
      html += '</div></details></div>';
    }

    return html;
  }

  function renderSubPR(allLogs) {
    const filtered = resolveGymFilter(local.gymFilter, allLogs);
    const bestByKey = {};
    filtered.forEach(function (l) {
      const k = l.machineKey || l.exerciseName;
      const sc = l.score || 0;
      if (sc <= 0) return;
      const cur = bestByKey[k];
      const curSc = cur ? (cur.score || 0) : -1;
      if (!cur || sc > curSc || (sc === curSc && l.date >= cur.date)) {
        bestByKey[k] = l;
      }
    });

    const grouped = {};
    Object.values(bestByKey).forEach(function (l) {
      const m = l.muscle || 'Ostatní';
      if (!grouped[m]) grouped[m] = [];
      grouped[m].push(l);
    });

    let html = renderGymFilterChips(local.gymFilter, 'data-agym');
    const muscles = Object.keys(grouped).sort(function (a, b) { return a.localeCompare(b, 'cs'); });
    if (!muscles.length) {
      return html + '<div class="card"><p class="muted small" style="margin:0">Zatím nejsou evidována žádná PR pro zvolený filtr.</p></div>';
    }

    muscles.forEach(function (m) {
      html += '<div class="section-label">' + TOS.esc(m) + '</div>';
      html += '<div class="card" style="padding:8px 12px">';
      grouped[m].sort(function (a, b) { return (a.machineKey || a.exerciseName || '').localeCompare(b.machineKey || b.exerciseName || '', 'cs'); }).forEach(function (pr) {
        const disp = pr.machineKey || pr.exerciseName || 'Cvik';
        html +=
          '<div class="set-row top-set" style="cursor:pointer" data-pr-jump="' + TOS.esc(disp) + '" title="Zobrazit vývoj síly v grafu">' +
            '<div style="min-width:0">' +
              '<div style="font-weight:700">' + TOS.esc(disp) + '</div>' +
              '<div class="small muted tabular">' + TOS.esc(pr.perfText) + ' • ' + TOS.formatDateCZ(pr.date) + '</div>' +
            '</div>' +
            '<div style="text-align:right;flex-shrink:0">' +
              '<span class="badge badge-gold tabular" style="white-space:nowrap">' + (pr.isTime ? ((pr.weight > 0 ? ('+' + TOS.fmtCZ(pr.weight, 2) + '\u00A0kg × ') : '') + pr.reps + '\u00A0s') : (pr.isBW ? (pr.reps + '\u00A0op.') : ('1RM\u00A0' + TOS.fmtCZ(pr.e1rm, 1) + '\u00A0kg'))) + '</span>' +
            '</div>' +
          '</div>';
      });
      html += '</div>';
    });

    return html;
  }

  function renderSubCalendar(allLogs) {
    const actLogs = TOS.state.data.activityLogs || [];
    const big3Set = new Set(TOS.state.data.big3Dates || []);
    const y = local.calYear;
    const m = local.calMonth;
    const monthNames = ['Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen', 'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'];
    const today = TOS.todayISO();

    const dayInfo = {};
    function ensureDay(iso) {
      if (!dayInfo[iso]) dayInfo[iso] = { strength: [], activities: [], big3: false };
      return dayInfo[iso];
    }
    allLogs.forEach(function (l) { if (l.date) ensureDay(l.date).strength.push(l); });
    actLogs.forEach(function (a) {
      if (!a.date) return;
      const d = ensureDay(a.date);
      if (String(a.type).toLowerCase().indexOf('big3') !== -1) d.big3 = true;
      else d.activities.push(a);
    });
    big3Set.forEach(function (iso) { ensureDay(iso).big3 = true; });

    const firstDay = new Date(y, m, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(y, m + 1, 0).getDate();

    const nowObj = new Date();
    const isCurrentMonth = (y === nowObj.getFullYear() && m === nowObj.getMonth() && local.calSelectedDate === today);

    // Týdenní Hybrid Scorecard pro aktuální ISO týden
    const curWk = TOS.getISOWeekInfo(today).key;
    const wkStrengthCount = allLogs.filter(function (l) {
      return l.isUniqueSession && l.weekKey === curWk;
    }).length;
    let wkZ2Min = 0;
    let wkZ5Min = 0;
    actLogs.forEach(function (a) {
      if (!a.date || TOS.getISOWeekInfo(a.date).key !== curWk) return;
      const t = String(a.type || '').toLowerCase();
      if (t.indexOf('big3') !== -1) return;
      const pm = TOS.parseEnduranceMetrics(a);
      const ph = String(a.phase || '').toUpperCase();
      if (ph === 'F2' || ph === 'F5' || t.indexOf('z2') !== -1 || t.indexOf('flush') !== -1) {
        wkZ2Min += pm.durationMin || 0;
      }
      if (pm.z5Min > 0) wkZ5Min += pm.z5Min;
    });
    wkZ5Min = TOS.round1(wkZ5Min);
    let wkBig3Count = 0;
    Object.keys(dayInfo).forEach(function (iso) {
      if (dayInfo[iso].big3 && TOS.getISOWeekInfo(iso).key === curWk) wkBig3Count++;
    });
    const showBig3 = !!(TOS.state.settings && TOS.state.settings.showBig3);
    const wkZ5Color = (wkZ5Min >= 10 && wkZ5Min <= 16) ? 'var(--green)' : (wkZ5Min > 0 ? 'var(--gold)' : 'var(--text-muted)');

    let html =
      '<div class="card" style="padding:10px 12px">' +
        '<div class="row-between" style="margin-bottom:6px">' +
          '<strong class="small">Tento týden (Hybrid Scorecard)</strong>' +
          '<span class="small muted tabular">' + TOS.esc(curWk) + '</span>' +
        '</div>' +
        '<div class="scorecard-grid' + (showBig3 ? '' : ' scorecard-3') + ' tabular">' +
          '<div class="stat-box"><div class="stat-val" style="color:' + (wkStrengthCount >= 3 ? 'var(--green)' : 'var(--text)') + '">' + wkStrengthCount + '/3</div><div class="stat-lbl">Síla</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + Math.round(wkZ2Min) + '\u00A0m</div><div class="stat-lbl">Zóna 2</div></div>' +
          '<div class="stat-box"><div class="stat-val" style="color:' + wkZ5Color + '">' + TOS.fmtCZ(wkZ5Min, 1) + '\u00A0m</div><div class="stat-lbl">VO2 Z5+</div></div>' +
          (showBig3 ? '<div class="stat-box"><div class="stat-val" style="color:' + (wkBig3Count >= 5 ? 'var(--green)' : 'var(--text)') + '">' + wkBig3Count + '/7</div><div class="stat-lbl">Big 3</div></div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:8px">' +
          '<button type="button" class="btn btn-sm cal-nav-btn" id="cal-prev">←</button>' +
          '<div class="row" style="gap:6px">' +
            '<strong style="font-size:16px">' + monthNames[m] + ' ' + y + '</strong>' +
            (!isCurrentMonth ? '<button type="button" class="btn btn-sm btn-ghost" id="cal-today" style="font-size:12px">Dnes</button>' : '') +
          '</div>' +
          '<button type="button" class="btn btn-sm cal-nav-btn" id="cal-next">→</button>' +
        '</div>' +
        '<div class="cal-grid">' +
          ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map(function (d) { return '<div class="cal-dow">' + d + '</div>'; }).join('');

    for (let i = 0; i < startOffset; i++) {
      html += '<div class="cal-cell empty"></div>';
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      const info = dayInfo[iso];
      const isSelected = iso === local.calSelectedDate;
      const dots = [];
      if (info && info.strength.length) dots.push('<span class="cal-dot" style="background:var(--accent)" title="Síla"></span>');
      if (info && info.activities.length) {
        const seenActPh = new Set();
        info.activities.forEach(function (a) {
          const isEx = TOS.isExtraActivity(a);
          const ph = isEx ? 'EXTRA' : String(a.phase || '').toUpperCase();
          const phKey = (ph === 'F2' || ph === 'F4' || ph === 'F5' || ph === 'F7') ? ph : 'EXTRA';
          if (seenActPh.has(phKey)) return;
          seenActPh.add(phKey);
          const col = phKey === 'F2' ? 'var(--green)'
            : (phKey === 'F4' ? 'var(--red)'
              : (phKey === 'F5' ? '#38bdf8'
                : (phKey === 'F7' ? 'var(--purple)' : 'var(--gold)')));
          dots.push('<span class="cal-dot" style="background:' + col + '" title="' + TOS.esc(phKey === 'EXTRA' ? 'Extra aktivita' : phKey) + '"></span>');
        });
      }
      if (showBig3 && info && info.big3) dots.push('<span class="cal-dot" style="background:#a3e635" title="McGill Big 3"></span>');

      html +=
        '<button type="button" class="cal-cell ' + (iso === today ? 'today ' : '') + (isSelected ? 'selected' : '') + '" data-cal-day="' + iso + '" style="cursor:pointer">' +
          '<span class="tabular" style="font-weight:' + (info ? '700' : '400') + '">' + day + '</span>' +
          '<div class="cal-dots">' + dots.join('') + '</div>' +
        '</button>';
    }
    html +=
        '</div>' +
        '<div class="row-wrap small muted" style="margin-top:10px;gap:6px 10px">' +
          '<span><span class="cal-dot" style="background:var(--accent);display:inline-block"></span> Síla</span>' +
          '<span><span class="cal-dot" style="background:var(--green);display:inline-block"></span> F2</span>' +
          '<span><span class="cal-dot" style="background:var(--red);display:inline-block"></span> F4</span>' +
          '<span><span class="cal-dot" style="background:#38bdf8;display:inline-block"></span> F5</span>' +
          '<span><span class="cal-dot" style="background:var(--purple);display:inline-block"></span> F7</span>' +
          '<span><span class="cal-dot" style="background:var(--gold);display:inline-block"></span> Extra</span>' +
          (showBig3 ? '<span><span class="cal-dot" style="background:#a3e635;display:inline-block"></span> Big 3</span>' : '') +
        '</div>' +
      '</div>';

    // Detail vybraného dne (s plnou možností editace/mazání!)
    const sel = dayInfo[local.calSelectedDate];
    const isPastOrToday = local.calSelectedDate <= today;
    html += '<div class="section-label">Detail dne — ' + TOS.formatDateCZ(local.calSelectedDate) + ' (klepni na položku pro úpravu)</div>';
    html += '<div class="card">';

    if (sel && sel.big3) {
      html += '<div class="set-row" style="cursor:pointer;border-left:3px solid var(--green)" id="cal-toggle-b3"><strong>McGill Big 3</strong><span class="badge badge-green">Splněno (zrušit)</span></div>';
    } else if (showBig3 && isPastOrToday) {
      html += '<button type="button" id="cal-toggle-b3" class="btn btn-sm btn-ghost btn-block" style="margin-bottom:8px">+ Dopsat McGill Big 3 pro tento den</button>';
    }
    if (isPastOrToday) {
      html += '<button type="button" id="cal-add-act" class="btn btn-sm btn-ghost btn-block" style="margin-top:6px;margin-bottom:8px">+ Přidat aktivitu / kardio</button>';
    }

    if (!sel || (!sel.strength.length && !sel.activities.length && !sel.big3)) {
      html += '<div class="small muted">V tento den není žádný záznam.</div>';
    } else {
      sel.activities.forEach(function (a) {
        const isEx = TOS.isExtraActivity(a);
        html +=
          '<div class="set-row" style="cursor:pointer;border-left:3px solid ' + (isEx ? 'var(--border)' : 'var(--gold)') + ';flex-direction:column;align-items:stretch;gap:5px" data-cal-edit-act="' + TOS.esc(a.id) + '">' +
            '<div class="row-between"><div class="row-wrap">' + TOS.renderActivityPhaseBadge(a) + TOS.renderActivitySportBadge(a) + '<strong>' + TOS.esc(a.detail || a.type) + '</strong></div><span class="small muted">✎</span></div>' +
            renderEnduranceHistoryItemMetrics(a) +
            (a.note ? '<div class="small muted">' + TOS.esc(a.note) + '</div>' : '') +
          '</div>';
      });
      if (sel.strength.length) {
        const dayTon = sel.strength.reduce(function (acc, l) { return acc + (l.tonnage || 0); }, 0);
        const gymName = Array.from(new Set(sel.strength.map(function (s) { return s.gymName; }).filter(Boolean))).join(', ');
        const splitName = Array.from(new Set(sel.strength.map(function (s) { return s.split; }).filter(Boolean))).join(' + ');
        html +=
          '<div class="row-between" style="margin:10px 0 6px;gap:8px">' +
            '<div style="min-width:0">' +
              '<strong>Silový trénink' + (splitName ? (' • ' + TOS.esc(splitName)) : '') + (gymName ? (' • ' + TOS.esc(gymName)) : '') + '</strong>' +
              '<div class="small muted tabular">' + sel.strength.length + ' sér. • ' + Math.round(dayTon).toLocaleString('cs-CZ') + ' kg</div>' +
            '</div>' +
            '<button type="button" class="btn btn-sm btn-primary" data-open-summary="' + TOS.esc(local.calSelectedDate) + '">Souhrn</button>' +
          '</div>';
        sel.strength.forEach(function (s) {
          const isTop = s.setType === 'Top Set';
          html +=
            '<div class="set-row ' + (isTop ? 'top-set' : 'backoff-set') + '" style="cursor:pointer" data-cal-edit-set="' + TOS.esc(s.id) + '">' +
              '<div>' +
                '<div style="font-weight:600">' + TOS.esc(s.exerciseName) + '</div>' +
                '<div class="small muted tabular">' + TOS.esc(s.setType) + ' • ' + TOS.esc(s.perfText) + (s.e1rm ? (' • 1RM ' + TOS.fmtCZ(s.e1rm, 1) + '\u00A0kg') : '') + '</div>' +
              '</div>' +
              '<div class="row">' +
                (s.isPR ? '<span class="badge badge-gold">PR</span>' : '') +
                (s.isProgress ? '<span class="badge badge-green">↑</span>' : '') +
                '<span class="small muted">✎</span>' +
              '</div>' +
            '</div>';
        });
      }
    }
    html += '</div>';

    // Poslední tréninkové dny
    const recentDates = Array.from(new Set(allLogs.map(function (l) { return l.date; }))).sort().reverse().slice(0, 12);
    if (recentDates.length) {
      html += '<div class="section-label">Poslední silové tréninky</div><div class="card" style="padding:8px 12px">';
      recentDates.forEach(function (iso) {
        const sets = dayInfo[iso] ? dayInfo[iso].strength : [];
        const ton = sets.reduce(function (a, b) { return a + (b.tonnage || 0); }, 0);
        const sp = sets[0] ? sets[0].split : '';
        const g = sets[0] ? sets[0].gymName : '';
        html +=
          '<div class="set-row" style="cursor:pointer" data-jump-date="' + iso + '">' +
            '<div><strong>' + TOS.formatDateCZ(iso) + '</strong><div class="small muted">' + TOS.esc(sp) + (g ? (' • ' + TOS.esc(g)) : '') + '</div></div>' +
            '<div class="row" style="gap:8px">' +
              '<div class="small muted tabular" style="text-align:right">' + sets.length + ' sér.<br><strong>' + Math.round(ton).toLocaleString('cs-CZ') + ' kg</strong></div>' +
              '<button type="button" class="btn btn-sm btn-ghost" data-open-summary="' + iso + '">Souhrn</button>' +
            '</div>' +
          '</div>';
      });
      html += '</div>';
    }

    return html;
  }

  /* ==================== HLAVNÍ RENDER ZÁLOŽKY PROGRES ==================== */

  function openEditStrengthById(logId) {
    const log = TOS.state.data.strengthLogs.find(function (l) { return l.id === logId; });
    if (!log || typeof TOS.openLogSetModal !== 'function') return;
    const ex = TOS.getCatalogById(log.exerciseId) || {
      id: log.exerciseId,
      name: log.exerciseName,
      resistanceType: log.resistanceType,
      gymId: log.gymId,
      muscle: log.muscle,
      metricType: log.metricType
    };
    TOS.openLogSetModal(ex, { editLog: log, slotId: log.slotId || '' });
  }

  let resetAnalyticsScrollNextRender = false;

  function renderAnalytics(container) {
    if (local.analyticsSub === 'zones') local.analyticsSub = 'endurance';
    TOS._activeAnalyticsSub = local.analyticsSub;
    if (typeof TOS.updateTopbar === 'function') TOS.updateTopbar();
    const prevScrollY = window.scrollY || window.pageYOffset || 0;
    const allLogs = TOS.getEnrichedLogs();
    const tabs = [
      { id: 'strength', lbl: 'Vývoj síly' },
      { id: 'endurance', lbl: 'Vytrvalost' },
      { id: 'stats', lbl: 'Statistiky' },
      { id: 'pr', lbl: 'Síň slávy (PR)' }
    ];

    let html = '<div class="subtab-bar" role="tablist" aria-label="Sekce Progresu">' +
      tabs.map(function (t) {
        const isAct = local.analyticsSub === t.id;
        return '<button type="button" role="tab" aria-selected="' + (isAct ? 'true' : 'false') + '" class="subtab-btn' + (isAct ? ' active' : '') + '" data-asub="' + t.id + '">' + t.lbl + '</button>';
      }).join('') +
      '</div>';

    if (local.analyticsSub === 'endurance') html += renderSubEndurance();
    else if (local.analyticsSub === 'stats') html += renderSubStats(allLogs);
    else if (local.analyticsSub === 'pr') html += renderSubPR(allLogs);
    else html += renderSubStrength(allLogs);

    container.innerHTML = html;

    const activeSubChip = container.querySelector('.subtab-bar .subtab-btn.active[data-asub]');
    if (activeSubChip) TOS.centerChipHorizontally(activeSubChip);
    if (resetAnalyticsScrollNextRender) {
      resetAnalyticsScrollNextRender = false;
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (prevScrollY > 0) {
      window.scrollTo({ top: prevScrollY, behavior: 'instant' });
    }

    // Event listenery
    container.querySelectorAll('[data-asub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.analyticsSub = btn.dataset.asub;
        resetAnalyticsScrollNextRender = true;
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-agym]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.gymFilter = btn.dataset.agym;
        local.selectedChartIdx = -1;
        renderAnalytics(container);
      });
    });

    const mSel = container.querySelector('#an-machine-sel');
    if (mSel) {
      mSel.addEventListener('change', function () {
        local.selectedMachineKey = mSel.value;
        local.selectedChartIdx = -1;
        local.showAllStrengthHist = false;
        renderAnalytics(container);
      });
    }

    container.querySelectorAll('[data-msort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.machineSort = btn.dataset.msort === 'recent' ? 'recent' : 'muscle';
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-vo2-scope]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.vo2Scope = btn.dataset.vo2Scope === 'all' ? 'all' : 'f4';
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-str-pt]').forEach(function (pt) {
      pt.addEventListener('click', function () {
        local.selectedChartIdx = parseInt(pt.dataset.strPt, 10);
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-ef-pt]').forEach(function (pt) {
      pt.addEventListener('click', function () {
        local.selectedEfIdx = parseInt(pt.dataset.efPt, 10);
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-ef-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.efChartMode = btn.dataset.efMode === 'drift' ? 'drift' : 'ef';
        local.selectedEfIdx = -1;
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-ef-phase]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.efPhaseFilter = btn.dataset.efPhase;
        local.selectedEfIdx = -1;
        renderAnalytics(container);
      });
    });

    const efMin30Btn = container.querySelector('#btn-ef-min30');
    if (efMin30Btn) {
      efMin30Btn.addEventListener('click', function () {
        local.efMin30 = !local.efMin30;
        local.selectedEfIdx = -1;
        renderAnalytics(container);
      });
    }

    const toggleAllHist = container.querySelector('#btn-toggle-all-hist');
    if (toggleAllHist) {
      toggleAllHist.addEventListener('click', function () {
        local.showAllStrengthHist = !local.showAllStrengthHist;
        renderAnalytics(container);
      });
    }

    const toggleAllEndHist = container.querySelector('#btn-toggle-all-end-hist');
    if (toggleAllEndHist) {
      toggleAllEndHist.addEventListener('click', function () {
        local.showAllEndHist = !local.showAllEndHist;
        renderAnalytics(container);
      });
    }

    container.querySelectorAll('[data-pr-jump]').forEach(function (el) {
      el.addEventListener('click', function () {
        local.selectedMachineKey = el.dataset.prJump;
        local.selectedChartIdx = -1;
        local.analyticsSub = 'strength';
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-hist-edit]').forEach(function (el) {
      el.addEventListener('click', function () { openEditStrengthById(el.dataset.histEdit); });
    });

    container.querySelectorAll('[data-end-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        const act = (TOS.state.data.activityLogs || []).find(function (a) { return a.id === el.dataset.endEdit; });
        if (act && typeof TOS.openEnduranceLogModal === 'function') TOS.openEnduranceLogModal({ editActivity: act });
      });
    });

    container.querySelectorAll('[data-end-scope]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.endScope = btn.dataset.endScope === 'all' ? 'all' : 'plan';
        local.endHistOnlyExtra = false;
        local.showAllEndHist = false;
        renderAnalytics(container);
      });
    });

    const endOnlyExtraBtn = container.querySelector('#btn-end-only-extra');
    if (endOnlyExtraBtn) {
      endOnlyExtraBtn.addEventListener('click', function () {
        local.endHistOnlyExtra = !local.endHistOnlyExtra;
        local.showAllEndHist = false;
        renderAnalytics(container);
      });
    }

    container.querySelectorAll('[data-strwin]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.strengthWindowDays = parseInt(btn.dataset.strwin, 10);
        local.selectedChartIdx = -1;
        renderAnalytics(container);
      });
    });

    container.querySelectorAll('[data-swin]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.statsWindowDays = parseInt(btn.dataset.swin, 10);
        renderAnalytics(container);
      });
    });

    const bmEndBtn = container.querySelector('#btn-bm-endurance');
    if (bmEndBtn) {
      bmEndBtn.addEventListener('click', function () {
        local.bodyMapIncludeEndurance = !local.bodyMapIncludeEndurance;
        renderAnalytics(container);
      });
    }
    const bmCard = container.querySelector('#bm-stats-card');
    if (bmCard && window.TOSBodyMap && local.lastStatsHeatMap) {
      window.TOSBodyMap.bindBodyMapInteractions(bmCard, local.lastStatsHeatMap, 'bm-stats-detail', function (zid) {
        local.selectedBodyZone = zid;
      });
    }
  }

  /* ==================== ZÁLOŽKA KATALOG CVIKŮ ==================== */

  function openExerciseDetailModal(ex) {
    const mKey = ex.machineKey || TOS.computeMachineKey(ex.resistanceType, ex.gymName, ex.name);
    const history = TOS.getEnrichedLogs().filter(function (l) { return l.machineKey === mKey; }).reverse();
    const gyms = TOS.state.data.gyms || [];
    const muscles = (TOS.MUSCLES || []).slice();
    if (ex.muscle && muscles.indexOf(ex.muscle) === -1) muscles.unshift(ex.muscle);
    const patterns = (TOS.PATTERNS || []).slice();
    if (ex.pattern && patterns.indexOf(ex.pattern) === -1) patterns.unshift(ex.pattern);

    const curMetric = TOS.isTimeExercise(ex) ? 'time' : 'reps';
    const currentSlotIds = TOS.getSlotIdsForExercise(ex.id);
    const allSlots = TOS.state.data.planSlots || [];
    const slotsByPhase = { F1: [], F3: [], F6: [] };
    allSlots.forEach(function (sl) {
      if (slotsByPhase[sl.phase]) slotsByPhase[sl.phase].push(sl);
    });
    const phaseLabels = { F1: 'F1 — Full Body (A)', F3: 'F3 — Upper', F6: 'F6 — Full Body (B)' };
    const slotGroupsHtml = ['F1', 'F3', 'F6'].map(function (ph) {
      const list = slotsByPhase[ph] || [];
      if (!list.length) return '';
      return '<div style="margin-bottom:8px">' +
        '<div class="small muted" style="font-weight:700;margin-bottom:4px">' + phaseLabels[ph] + '</div>' +
        '<div class="row-wrap" style="gap:5px">' +
          list.map(function (sl) {
            const chk = currentSlotIds.indexOf(sl.slotId) !== -1 ? 'checked' : '';
            const isDef = sl.defaultExerciseId === ex.id;
            return '<label class="chip" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;font-size:12px" title="' + (isDef ? 'Výchozí cvik slotu — nejdřív změň výchozí variantu ve slotu' : '') + '">' +
              '<input type="checkbox" name="ed-slot" value="' + TOS.esc(sl.slotId) + '" ' + chk + (isDef ? ' disabled' : '') + '> ' +
              TOS.esc(sl.slotName || sl.slotId) + (isDef ? ' <span class="muted">(Výchozí)</span>' : '') +
            '</label>';
          }).join('') +
        '</div>' +
      '</div>';
    }).join('');

    const html =
      '<div class="row-wrap" style="margin-bottom:10px">' +
        '<span class="badge">' + TOS.esc(ex.id) + '</span>' +
        '<span class="badge">CNS #' + (ex.cnsPriority || 99) + '</span>' +
        (curMetric === 'time' ? '<span class="badge badge-blue">Izometrie (s)</span>' : '') +
        (ex.archived ? '<span class="badge" style="background:rgba(148,163,184,0.18);color:var(--text-muted)">Archivováno</span>' : '') +
      '</div>' +
      '<div class="field"><label>Název cviku</label><input id="ed-name" class="input" value="' + TOS.esc(ex.name || '') + '"></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Typ odporu</label><select id="ed-res" class="select">' +
          '<option value="Stroj/Kladka" ' + (ex.resistanceType !== 'Volna_Vaha' ? 'selected' : '') + '>Stroj / Kladka</option>' +
          '<option value="Volna_Vaha" ' + (ex.resistanceType === 'Volna_Vaha' ? 'selected' : '') + '>Volná váha</option>' +
        '</select></div>' +
        '<div class="field" id="ed-gym-wrap" style="' + (ex.resistanceType === 'Volna_Vaha' ? 'display:none' : '') + '"><label>Posilovna</label><select id="ed-gym" class="select">' +
          '<option value="">— Bez fitka —</option>' +
          gyms.map(function (g) { return '<option value="' + TOS.esc(g.id) + '" ' + (g.id === ex.gymId ? 'selected' : '') + '>' + TOS.esc(g.name) + '</option>'; }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Svalová partie</label><select id="ed-muscle" class="select">' +
          muscles.map(function (m) { return '<option value="' + TOS.esc(m) + '" ' + (m === ex.muscle ? 'selected' : '') + '>' + TOS.esc(m) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>Pohybový vzor (CNS)</label><select id="ed-pattern" class="select">' +
          patterns.map(function (p) { return '<option value="' + TOS.esc(p) + '" ' + (p === ex.pattern ? 'selected' : '') + '>' + TOS.esc(p) + '</option>'; }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label>Typ metriky</label>' +
        '<div class="grid-2">' +
          '<button type="button" class="btn btn-sm ' + (curMetric !== 'time' ? 'btn-primary' : '') + '" data-ed-metric="reps">Opakování</button>' +
          '<button type="button" class="btn btn-sm ' + (curMetric === 'time' ? 'btn-primary' : '') + '" data-ed-metric="time">Výdrž (s)</button>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Určeno pro split</label>' +
        '<div class="row-wrap">' +
          ['Full Body (A)', 'Upper', 'Full Body (B)', 'Lower', 'Abs'].map(function (sp) {
            const chk = (Array.isArray(ex.targetSplits) && ex.targetSplits.indexOf(sp) !== -1) || ex.split === sp ? 'checked' : '';
            return '<label class="chip" style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" name="ed-sp" value="' + sp + '" ' + chk + '> ' + sp + '</label>';
          }).join('') +
        '</div>' +
      '</div>' +
      (slotGroupsHtml
        ? '<details style="margin-bottom:12px"' + (currentSlotIds.length ? ' open' : '') + '>' +
            '<summary class="small" style="font-weight:700;cursor:pointer;color:var(--text-muted)">Zařazení ve slotech (Plan_Sloty)' + (currentSlotIds.length ? (' — ' + currentSlotIds.length + '×') : '') + '</summary>' +
            '<div style="margin-top:8px">' + slotGroupsHtml + '</div>' +
          '</details>'
        : '') +
      '<div class="field"><label>Nastavení stroje (trvalé v katalogu)</label><input id="ed-setup" class="input" value="' + TOS.esc(ex.machineSetup || '') + '" placeholder="Sedák, opěrka, pozice kladky..."></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label id="ed-sr-lbl">' + (curMetric === 'time' ? 'Cílové série × čas' : 'Cílové série × op.') + '</label><input id="ed-sr" class="input" value="' + TOS.esc(ex.targetSetsReps || '') + '"></div>' +
        '<div class="field"><label>Cílové RIR</label><input id="ed-rir" class="input" value="' + TOS.esc(ex.targetRir || '') + '"></div>' +
      '</div>' +
      '<div class="field"><label>Vlastní pauza (s) <span class="muted">(lokálně pro tento cvik)</span></label>' +
        '<input id="ed-rest" class="input tabular" type="number" min="0" step="5" value="' + TOS.esc((TOS.state.settings.exerciseRestSec || {})[ex.id] || '') + '" placeholder="Výchozí (' + (((ex.cnsPriority !== undefined ? ex.cnsPriority : 99) <= 7) ? (TOS.state.settings.restCompound || 150) : (TOS.state.settings.restIso || 75)) + ' s)">' +
      '</div>' +
      '<div class="field"><label>Krok zátěže (DP & ±) <span class="muted">(lokálně pro tento cvik)</span></label>' +
        '<div class="ex-rest-chips">' +
          [{ val: 0, lbl: 'Auto' }, { val: 1.25, lbl: '1,25\u00A0kg' }, { val: 2.5, lbl: '2,5\u00A0kg' }, { val: 5, lbl: '5\u00A0kg' }].map(function (so) {
            const curStep = TOS.toNum(((TOS.state.settings.exerciseWeightStep || {})[ex.id]) || 0);
            const isAct = Math.abs(so.val - curStep) < 0.001;
            return '<button type="button" class="chip' + (isAct ? ' active' : '') + '" data-ed-wstep="' + so.val + '" style="min-height:36px">' + so.lbl + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Biomechanická poznámka</label><textarea id="ed-bio" class="textarea">' + TOS.esc(ex.biomechanics || '') + '</textarea></div>' +
      '<div class="field"><label>Bezpečnostní protokol</label><input id="ed-safe" class="input" value="' + TOS.esc(ex.safetyProtocol || '') + '"></div>' +
      '<button type="button" id="ed-save" class="btn btn-green btn-block" style="margin-bottom:8px">Uložit změny do katalogu</button>' +
      '<div class="grid-2" style="margin-bottom:10px">' +
        '<button type="button" id="ed-dup" class="btn btn-sm">Duplikovat cvik (jiné fitko)</button>' +
        '<button type="button" id="ed-arch" class="btn btn-sm ' + (ex.archived ? 'btn-primary' : 'btn-danger') + '">' + (ex.archived ? 'Obnovit z archivu' : 'Archivovat cvik') + '</button>' +
      '</div>' +
      (history.length ? '<button type="button" id="ed-jump-graph" class="btn btn-sm btn-ghost btn-block" style="margin-bottom:12px">Graf vývoje síly →</button>' : '') +
      '<div class="small muted" style="font-weight:700;margin-bottom:6px">Poslední záznamy (' + history.length + ')</div>' +
      (history.slice(0, 8).map(function (h) {
        return '<div class="set-row ' + (h.setType === 'Top Set' ? 'top-set' : 'backoff-set') + '" style="cursor:pointer" data-ed-hist-id="' + TOS.esc(h.id) + '">' +
          '<span>' + TOS.formatDateShortCZ(h.date) + ' • ' + TOS.esc(h.setType) + '</span>' +
          '<div class="row" style="gap:6px"><strong class="tabular">' + TOS.esc(h.perfText) + '</strong><span class="small muted">✎</span></div>' +
        '</div>';
      }).join('') || '<div class="small muted">Zatím žádná historie.</div>');

    TOS.openModal(ex.name, html, function (bodyEl) {
      let chosenMetric = curMetric;
      let chosenWeightStep = TOS.toNum(((TOS.state.settings.exerciseWeightStep || {})[ex.id]) || 0);
      const resSel = bodyEl.querySelector('#ed-res');
      const gymWrap = bodyEl.querySelector('#ed-gym-wrap');
      const srLbl = bodyEl.querySelector('#ed-sr-lbl');

      bodyEl.querySelectorAll('[data-ed-wstep]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          chosenWeightStep = parseFloat(btn.dataset.edWstep) || 0;
          bodyEl.querySelectorAll('[data-ed-wstep]').forEach(function (b) {
            b.classList.toggle('active', Math.abs((parseFloat(b.dataset.edWstep) || 0) - chosenWeightStep) < 0.001);
          });
        });
      });

      resSel.addEventListener('change', function () {
        gymWrap.style.display = resSel.value === 'Volna_Vaha' ? 'none' : 'block';
      });

      bodyEl.querySelectorAll('[data-ed-metric]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          chosenMetric = btn.dataset.edMetric === 'time' ? 'time' : 'reps';
          bodyEl.querySelectorAll('[data-ed-metric]').forEach(function (b) {
            b.classList.toggle('btn-primary', b.dataset.edMetric === chosenMetric);
          });
          if (srLbl) srLbl.textContent = chosenMetric === 'time' ? 'Cílové série × čas' : 'Cílové série × op.';
        });
      });

      bodyEl.querySelector('#ed-save').addEventListener('click', function () {
        const splits = Array.from(bodyEl.querySelectorAll('input[name="ed-sp"]:checked')).map(function (el) { return el.value; });
        const slotIds = Array.from(bodyEl.querySelectorAll('input[name="ed-slot"]:checked')).map(function (el) { return el.value; });
        const newName = bodyEl.querySelector('#ed-name').value.trim();
        const newRes = resSel.value;
        const newGymId = newRes === 'Volna_Vaha' ? '' : bodyEl.querySelector('#ed-gym').value;
        const newGymObj = gyms.find(function (g) { return g.id === newGymId; });
        const newGymName = newRes === 'Volna_Vaha' ? '' : (newGymObj ? newGymObj.name : '');
        const newMKey = TOS.computeMachineKey(newRes, newGymName, newName || ex.name);

        if (newName && newName !== ex.name && newRes === ex.resistanceType && newGymId === (ex.gymId || '')) {
          (TOS.state.data.strengthLogs || []).forEach(function (l) {
            if (l.exerciseId === ex.id || l.machineKey === mKey) {
              l.exerciseName = newName;
              if (newMKey) l.machineKey = newMKey;
            }
          });
        }

        TOS.updateExerciseSetup(ex.id, {
          name: newName,
          resistanceType: newRes,
          gymId: newGymId,
          muscle: bodyEl.querySelector('#ed-muscle').value,
          pattern: bodyEl.querySelector('#ed-pattern').value,
          metricType: chosenMetric,
          targetSplits: splits,
          slotIds: slotIds,
          machineSetup: bodyEl.querySelector('#ed-setup').value.trim(),
          targetSetsReps: bodyEl.querySelector('#ed-sr').value.trim(),
          targetRir: bodyEl.querySelector('#ed-rir').value.trim(),
          biomechanics: bodyEl.querySelector('#ed-bio').value.trim(),
          safetyProtocol: bodyEl.querySelector('#ed-safe').value.trim()
        });
        const restIn = bodyEl.querySelector('#ed-rest');
        const rawRest = restIn ? Number(restIn.value) : 0;
        if (restIn) TOS.setRestForExercise(ex.id, restIn.value);
        if (typeof TOS.setWeightStepForExercise === 'function') TOS.setWeightStepForExercise(ex.id, chosenWeightStep);
        TOS.closeModal();
        if (rawRest > 0 && rawRest < 15) {
          TOS.toast('Katalog aktualizován (pauza navýšena na min. 15 s)');
        } else {
          TOS.toast('Katalog aktualizován');
        }
      });

      const jumpGraphBtn = bodyEl.querySelector('#ed-jump-graph');
      if (jumpGraphBtn) {
        jumpGraphBtn.addEventListener('click', function () {
          local.analyticsSub = 'strength';
          const actGymId = local.gymFilter === 'active' ? TOS.state.ui.activeGymId : local.gymFilter;
          const hiddenByGym = (local.gymFilter === 'free' && ex.resistanceType !== 'Volna_Vaha') ||
            (local.gymFilter !== 'all' && local.gymFilter !== 'free' && ex.resistanceType !== 'Volna_Vaha' && ex.gymId && actGymId && ex.gymId !== actGymId);
          if (hiddenByGym) local.gymFilter = 'all';
          local.selectedMachineKey = mKey;
          local.selectedChartIdx = -1;
          TOS.closeModal();
          TOS.switchTab('analytics');
        });
      }

      bodyEl.querySelectorAll('[data-ed-hist-id]').forEach(function (row) {
        row.addEventListener('click', function () {
          openEditStrengthById(row.dataset.edHistId);
        });
      });

      bodyEl.querySelector('#ed-dup').addEventListener('click', function () {
        if (typeof TOS.openCreateExerciseModal === 'function') {
          TOS.openCreateExerciseModal(ex.split || 'Upper', null, { templateExercise: ex });
        }
      });

      bodyEl.querySelector('#ed-arch').addEventListener('click', function () {
        const nextArch = !ex.archived;
        TOS.updateExerciseSetup(ex.id, { archived: nextArch });
        TOS.closeModal();
        TOS.toast(nextArch ? 'Cvik archivován (historie zachována)' : 'Cvik obnoven z archivu');
      });
    });
  }

  function renderCatalogList(container) {
    const catalog = TOS.state.data.catalog || [];
    const targetGymId = local.catGymFilter === 'active' ? TOS.state.ui.activeGymId : local.catGymFilter;
    const q = local.catSearch.toLowerCase();

    const archivedCount = catalog.filter(function (ex) { return !!ex.archived; }).length;
    const activeTotal = catalog.length - archivedCount;

    const filtered = catalog.filter(function (ex) {
      if (!local.catShowArchived && ex.archived) return false;
      if (local.catGymFilter === 'free' && ex.resistanceType !== 'Volna_Vaha') return false;
      if (local.catGymFilter !== 'all' && local.catGymFilter !== 'free' && targetGymId) {
        if (ex.resistanceType !== 'Volna_Vaha' && ex.gymId && ex.gymId !== targetGymId) return false;
      }
      if (local.catMuscle && ex.muscle !== local.catMuscle) return false;
      if (q) {
        const hay = [ex.name, ex.muscle, ex.pattern, ex.machineSetup, ex.gymName].filter(Boolean).join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (!!a.archived !== !!b.archived) return a.archived ? 1 : -1;
      if ((a.cnsPriority || 99) !== (b.cnsPriority || 99)) return (a.cnsPriority || 99) - (b.cnsPriority || 99);
      return a.name.localeCompare(b.name, 'cs');
    });

    const titleEl = container.querySelector('#cat-count-title');
    if (titleEl) {
      titleEl.textContent = 'Katalog cviků (' + filtered.length + ' / ' + (local.catShowArchived ? catalog.length : activeTotal) + ')';
    }
    const archBtn = container.querySelector('#cat-toggle-arch');
    if (archBtn) {
      archBtn.className = 'chip ' + (local.catShowArchived ? 'active' : '');
      archBtn.textContent = (local.catShowArchived ? '✓ ' : '') + 'Zobrazit archivované' + (archivedCount ? (' (' + archivedCount + ')') : '');
    }

    const listEl = container.querySelector('#cat-list-wrap');
    if (!listEl) return;

    let html = '';
    if (!filtered.length) {
      html = '<div class="card"><p class="small muted" style="margin:0">Žádný cvik neodpovídá filtru.</p></div>';
    } else {
      filtered.forEach(function (ex) {
        const mKey = ex.machineKey || TOS.computeMachineKey(ex.resistanceType, ex.gymName, ex.name);
        const lastTop = TOS.getLastSetForMachine(mKey, 'Top Set');
        const isTime = TOS.isTimeExercise(ex);
        html +=
          '<div class="ex-card" style="cursor:pointer' + (ex.archived ? ';opacity:0.68' : '') + '" data-open-ex="' + TOS.esc(ex.id) + '">' +
            '<div class="row-between" style="align-items:flex-start">' +
              '<div>' +
                '<div class="row-wrap" style="margin-bottom:4px">' +
                  '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '">' +
                    (ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : TOS.esc(ex.gymName || 'Stroj')) +
                  '</span>' +
                  (ex.muscle ? '<span class="badge">' + TOS.esc(ex.muscle) + '</span>' : '') +
                  (isTime ? '<span class="badge badge-blue">⏱ Výdrž</span>' : '') +
                  (ex.archived ? '<span class="badge" style="background:rgba(148,163,184,0.18);color:var(--text-muted)">Archivováno</span>' : '') +
                  (ex.targetSplits && ex.targetSplits.length ? '<span class="badge">' + TOS.esc(ex.targetSplits.join(', ')) + '</span>' : '') +
                '</div>' +
                '<div style="font-weight:700">' + TOS.esc(ex.name) + '</div>' +
              '</div>' +
              '<span class="small muted" style="white-space:nowrap;flex-shrink:0">Upravit →</span>' +
            '</div>' +
            (ex.machineSetup ? '<div class="setup-box"><strong>Nastavení:</strong> ' + TOS.esc(ex.machineSetup) + '</div>' : '') +
            '<div class="ghost-line">' +
              (lastTop ? ('<span>Poslední Top: <strong class="tabular">' + TOS.esc(lastTop.perfText) + '</strong> (' + TOS.formatDateShortCZ(lastTop.date) + ')</span>') : '<span>Bez záznamu</span>') +
            '</div>' +
          '</div>';
      });
    }

    listEl.innerHTML = html;
    listEl.querySelectorAll('[data-open-ex]').forEach(function (card) {
      card.addEventListener('click', function () {
        const ex = TOS.getCatalogById(card.dataset.openEx);
        if (ex) openExerciseDetailModal(ex);
      });
    });
  }

  function resetSplitDeleteArming() {
    if (local.splitDeleteArmTimer) {
      clearTimeout(local.splitDeleteArmTimer);
      local.splitDeleteArmTimer = null;
    }
    local.splitDeleteArmId = '';
  }

  function renderCatalogSplits(subContainer, fullContainer) {
    const splits = TOS.listSplits ? TOS.listSplits() : [];
    const ts = (TOS.state.settings && TOS.state.settings.trainingSplits && TOS.state.settings.trainingSplits.phaseMap)
      ? TOS.state.settings.trainingSplits.phaseMap
      : { F1: 'split_F1', F3: 'split_F3', F6: 'split_F6' };

    const phasesHtml = ['F1', 'F3', 'F6'].map(function (ph) {
      const curId = ts[ph] || (splits[0] ? splits[0].id : '');
      const optsHtml = splits.map(function (sp) {
        return '<option value="' + TOS.esc(sp.id) + '" ' + (sp.id === curId ? 'selected' : '') + '>' + TOS.esc(sp.name) + '</option>';
      }).join('');
      return '<div class="split-phase-row">' +
        '<span class="split-phase-lbl"><strong>' + ph + '</strong> <span class="muted small">• Síla</span></span>' +
        '<select class="select split-phase-select" data-assign-phase="' + ph + '" aria-label="Split pro fázi ' + ph + '">' +
          optsHtml +
        '</select>' +
      '</div>';
    }).join('');

    const cardsHtml = splits.map(function (sp) {
      const assigned = Array.isArray(sp.assignedPhases) ? sp.assignedPhases : [];
      const badgesHtml = assigned.length
        ? assigned.map(function (ph) { return '<span class="badge badge-blue">' + TOS.esc(ph) + '</span>'; }).join('')
        : '<span class="badge">Neaktivní</span>';

      const previewNames = (sp.items || []).slice(0, 5).map(function (it) {
        if (it.slotName) return it.slotName;
        const firstExId = Array.isArray(it.exerciseIds) ? it.exerciseIds[0] : '';
        const cat = firstExId ? TOS.getCatalogById(firstExId) : null;
        return cat ? cat.name : firstExId;
      }).filter(Boolean);
      const previewMore = (sp.items || []).length > 5 ? (' +' + ((sp.items || []).length - 5)) : '';
      const canDelete = assigned.length === 0 && splits.length > 1;
      const isArmed = local.splitDeleteArmId === sp.id;

      return '<div class="card split-lib-card">' +
        '<div class="row-between" style="align-items:flex-start;gap:8px">' +
          '<strong style="font-size:15px;min-width:0;word-break:break-word">' + TOS.esc(sp.name) + '</strong>' +
          '<div class="row" style="gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">' + badgesHtml + '</div>' +
        '</div>' +
        '<div class="small muted tabular" style="margin-top:4px">' + sp.itemCount + ' cviků • ' + sp.totalSets + ' sérií</div>' +
        (previewNames.length
          ? '<div class="split-lib-preview small muted">' + TOS.esc(previewNames.join(' • ') + previewMore) + '</div>'
          : '<div class="split-lib-preview small muted">Prázdný split — přidej cviky přes ✎ Upravit.</div>') +
        '<div class="split-lib-actions">' +
          '<button type="button" class="btn btn-sm btn-primary" data-spl-edit="' + TOS.esc(sp.id) + '">✎ Upravit</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-spl-clone="' + TOS.esc(sp.id) + '">⧉ Klonovat</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-spl-rename="' + TOS.esc(sp.id) + '">Přejmenovat</button>' +
          (canDelete
            ? '<button type="button" class="btn btn-sm btn-ghost ' + (isArmed ? 'btn-danger-armed' : 'split-edit-btn-danger') + '" data-spl-del="' + TOS.esc(sp.id) + '" aria-label="Smazat split">' + (isArmed ? 'Opravdu smazat?' : '🗑') + '</button>'
            : '') +
        '</div>' +
      '</div>';
    }).join('');

    subContainer.innerHTML =
      '<div class="card" style="margin-bottom:10px">' +
        '<h3 class="card-title" style="margin-bottom:8px">Aktivní plán fází</h3>' +
        '<div class="split-phase-list">' + phasesHtml + '</div>' +
        '<div class="small muted" style="margin-top:8px">Trvalé přiřazení se synchronizuje do listu Nastaveni. Pro jednorázovou změnu použij <strong>⇄ Split</strong> v Dnes.</div>' +
      '</div>' +
      '<div class="row-between" style="margin-bottom:8px">' +
        '<h3 class="card-title">Knihovna splitů (' + splits.length + ')</h3>' +
        '<button type="button" id="btn-cat-new-split" class="btn btn-sm btn-primary" style="min-height:36px">+ Nový split</button>' +
      '</div>' +
      cardsHtml;

    subContainer.querySelectorAll('[data-assign-phase]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        const ph = sel.dataset.assignPhase;
        const sid = sel.value;
        const res = TOS.assignSplitToPhase(ph, sid);
        if (res && res.ok) {
          const chosen = TOS.listSplits().find(function (s) { return s.id === sid; });
          renderCatalog(fullContainer);
          TOS.toast(ph + ' přepnuta na ' + (chosen ? chosen.name : sid));
        }
      });
    });

    const newSplitBtn = subContainer.querySelector('#btn-cat-new-split');
    if (newSplitBtn) {
      newSplitBtn.addEventListener('click', function () {
        resetSplitDeleteArming();
        if (typeof TOS.openCreateSplitModal === 'function') TOS.openCreateSplitModal();
      });
    }

    subContainer.querySelectorAll('[data-spl-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        resetSplitDeleteArming();
        if (typeof TOS.openSplitEditorModal === 'function') TOS.openSplitEditorModal(btn.dataset.splEdit);
      });
    });

    subContainer.querySelectorAll('[data-spl-clone]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        resetSplitDeleteArming();
        const sid = btn.dataset.splClone;
        const sp = splits.find(function (x) { return x.id === sid; });
        if (sp && typeof TOS.openSplitNameModal === 'function') {
          TOS.openSplitNameModal({
            mode: 'clone',
            sourceSplitId: sid,
            defaultName: sp.name + ' (kopie)'
          });
        }
      });
    });

    subContainer.querySelectorAll('[data-spl-rename]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        resetSplitDeleteArming();
        const sid = btn.dataset.splRename;
        const sp = splits.find(function (x) { return x.id === sid; });
        if (sp && typeof TOS.openSplitNameModal === 'function') {
          TOS.openSplitNameModal({
            mode: 'rename',
            splitId: sid,
            defaultName: sp.name
          });
        }
      });
    });

    subContainer.querySelectorAll('[data-spl-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const sid = btn.dataset.splDel;
        if (local.splitDeleteArmId !== sid) {
          resetSplitDeleteArming();
          local.splitDeleteArmId = sid;
          btn.textContent = 'Opravdu smazat?';
          btn.classList.remove('split-edit-btn-danger');
          btn.classList.add('btn-danger-armed');
          local.splitDeleteArmTimer = setTimeout(function () {
            local.splitDeleteArmId = '';
            local.splitDeleteArmTimer = null;
            if (TOS.state.ui.activeTab === 'catalog' && local.catalogSub === 'splits') {
              renderCatalogSplits(subContainer, fullContainer);
            }
          }, 3500);
          return;
        }
        resetSplitDeleteArming();
        const res = TOS.deleteSplit(sid);
        if (res && res.ok) {
          renderCatalog(fullContainer);
          TOS.toast('Split smazán');
        } else if (res && res.reason === 'assigned') {
          TOS.toast('Nelze smazat split přiřazený k aktivní fázi');
        } else {
          TOS.toast('Nelze smazat poslední split');
        }
      });
    });
  }

  function renderCatalog(container) {
    const catalog = TOS.state.data.catalog || [];
    const activeExCount = catalog.filter(function (c) { return !c.archived; }).length;
    const splitsCount = TOS.listSplits ? TOS.listSplits().length : 0;
    const sub = local.catalogSub === 'splits' ? 'splits' : 'exercises';
    TOS._activeCatalogSub = sub;
    if (typeof TOS.updateTopbar === 'function') TOS.updateTopbar();

    const subToggleHtml =
      '<div class="catalog-sub-toggle">' +
        '<button type="button" class="chip ' + (sub === 'exercises' ? 'active' : '') + '" data-cat-sub="exercises">Cviky (' + activeExCount + ')</button>' +
        '<button type="button" class="chip ' + (sub === 'splits' ? 'active' : '') + '" data-cat-sub="splits">Splity (' + splitsCount + ')</button>' +
      '</div>';

    if (sub === 'splits') {
      container.innerHTML = subToggleHtml + '<div id="cat-splits-wrap"></div>';
      container.querySelectorAll('[data-cat-sub]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          local.catalogSub = btn.dataset.catSub === 'splits' ? 'splits' : 'exercises';
          resetSplitDeleteArming();
          renderCatalog(container);
        });
      });
      renderCatalogSplits(container.querySelector('#cat-splits-wrap'), container);
      return;
    }

    const muscles = Array.from(new Set(catalog.filter(function (c) { return local.catShowArchived || !c.archived; }).map(function (c) { return c.muscle; }).filter(Boolean))).sort(function (a, b) {
      return a.localeCompare(b, 'cs');
    });

    // Shell se vykreslí jen jednou — input #cat-search tak nikdy neztratí focus při psaní!
    container.innerHTML =
      subToggleHtml +
      '<div class="row-between" style="margin-bottom:10px">' +
        '<h2 id="cat-count-title" class="card-title">Katalog cviků (' + catalog.length + ')</h2>' +
        '<div class="row">' +
          '<button type="button" id="cat-add-gym" class="btn btn-sm">+ Fitko</button>' +
          '<button type="button" id="cat-add-ex" class="btn btn-sm btn-primary">+ Cvik</button>' +
        '</div>' +
      '</div>' +
      renderGymFilterChips(local.catGymFilter, 'data-cgym') +
      '<div class="grid-2" style="margin-bottom:8px">' +
        '<input id="cat-search" class="input" placeholder="Hledat cvik..." value="' + TOS.esc(local.catSearch) + '">' +
        '<select id="cat-muscle" class="select">' +
          '<option value="">Všechny partie</option>' +
          muscles.map(function (m) {
            return '<option value="' + TOS.esc(m) + '" ' + (local.catMuscle === m ? 'selected' : '') + '>' + TOS.esc(m) + '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px">' +
        '<button type="button" id="cat-toggle-arch" class="chip" style="font-size:12px">Zobrazit archivované</button>' +
      '</div>' +
      '<div id="cat-list-wrap"></div>';

    renderCatalogList(container);

    container.querySelectorAll('[data-cat-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.catalogSub = btn.dataset.catSub === 'splits' ? 'splits' : 'exercises';
        resetSplitDeleteArming();
        renderCatalog(container);
      });
    });
    container.querySelector('#cat-add-gym').addEventListener('click', function () { TOS.openQuickGymModal(); });
    container.querySelector('#cat-add-ex').addEventListener('click', function () {
      if (typeof TOS.openCreateExerciseModal === 'function') {
        TOS.openCreateExerciseModal('Upper');
      }
    });
    container.querySelector('#cat-toggle-arch').addEventListener('click', function () {
      local.catShowArchived = !local.catShowArchived;
      renderCatalogList(container);
    });
    container.querySelectorAll('[data-cgym]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.catGymFilter = btn.dataset.cgym;
        renderCatalog(container);
      });
    });
    let catSearchTimer = null;
    container.querySelector('#cat-search').addEventListener('input', function (e) {
      local.catSearch = e.target.value;
      if (catSearchTimer) clearTimeout(catSearchTimer);
      catSearchTimer = setTimeout(function () {
        catSearchTimer = null;
        renderCatalogList(container);
      }, 150);
    });
    container.querySelector('#cat-muscle').addEventListener('change', function (e) {
      local.catMuscle = e.target.value;
      renderCatalogList(container);
    });
  }

  /* ==================== ZÁLOŽKA SYNC & NASTAVENÍ ==================== */

  function renderSettings(container) {
    const s = TOS.state.settings;
    const ui = TOS.state.ui;
    const outbox = TOS.state.outbox || [];
    const lastSyncText = ui.lastSyncAt ? new Date(ui.lastSyncAt).toLocaleString('cs-CZ') : 'Zatím neproběhla';

    let html = '';

    if (!s.apiToken) {
      html +=
        '<div class="setup-box" style="margin-bottom:12px;border-left-color:var(--gold)">' +
          '<strong>Chybí API Token:</strong> Z bezpečnostních důvodů není token uložený v kódu. Zadej svůj token níže a klikni na „Uložit připojení & otestovat“ (uloží se pouze lokálně v tvém zařízení).' +
        '</div>';
    }

    html +=
      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title">Synchronizace s Master Sheetem</h2>' +
            '<div class="small muted">Poslední sync: ' + TOS.esc(lastSyncText) + '</div>' +
          '</div>' +
          '<span class="badge ' + (outbox.length ? 'badge-gold' : 'badge-green') + '" style="white-space:nowrap;flex-shrink:0">' +
            (outbox.length ? (outbox.length + ' čeká ve frontě') : 'Vše synchronizováno') +
          '</span>' +
        '</div>' +
        (window.__tosWaitingSw
          ? '<button type="button" id="set-sw-update" class="btn btn-green btn-block" style="margin-bottom:10px">Aktualizovat aplikaci (nová verze připravena)</button>'
          : '') +
        '<div class="grid-3" style="margin-bottom:12px">' +
          '<div class="stat-box"><div class="stat-val">' + TOS.state.data.gyms.length + '</div><div class="stat-lbl">Posilovny</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + TOS.state.data.catalog.length + '</div><div class="stat-lbl">Cviky</div></div>' +
          '<div class="stat-box"><div class="stat-val">' + TOS.state.data.strengthLogs.length + '</div><div class="stat-lbl">Série v logu</div></div>' +
        '</div>' +
        (outbox.length > 0
          ? '<div class="grid-2">' +
              '<button type="button" id="set-sync-now" class="btn btn-primary">Synchronizovat vše</button>' +
              '<button type="button" id="set-push-only" class="btn">Odeslat frontu (' + outbox.length + ')</button>' +
            '</div>'
          : '<button type="button" id="set-sync-now" class="btn btn-primary btn-block">Synchronizovat vše</button>') +
        '<button type="button" id="set-sync-intervals" class="btn btn-gold btn-block" style="margin-top:8px">Stáhnout z Intervals.icu (14 dní)</button>' +
      '</div>';

    // Připojení API (sbaleno, pokud už je token nastaven)
    html +=
      '<div class="card">' +
        '<details' + (!s.apiToken ? ' open' : '') + '>' +
          '<summary style="font-weight:700;font-size:15px">Google Apps Script API v2.7.7' + (s.apiToken ? ' <span class="badge badge-green" style="margin-left:6px">Připojeno</span>' : '') + '</summary>' +
          '<div style="margin-top:10px">' +
            '<div class="field"><label>Web App URL (/exec)</label><input id="set-url" class="input" value="' + TOS.esc(s.apiUrl) + '"></div>' +
            '<div class="field"><label>API Token (uloží se jen lokálně)</label><input id="set-token" class="input" type="password" placeholder="Zadej svůj tajný API token" value="' + TOS.esc(s.apiToken) + '"></div>' +
            '<button type="button" id="set-save-api" class="btn btn-green btn-block">Uložit připojení & otestovat</button>' +
          '</div>' +
        '</details>' +
      '</div>';

    // Kalibrace zón, tělesné váhy, pauzovače a zvuku
    html +=
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px;gap:8px">' +
          '<h3 class="card-title">Kalibrace výkonu & Časovače</h3>' +
          '<span class="badge badge-green" style="white-space:nowrap;flex-shrink:0">Sync: Nastaveni</span>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="field"><label>Indoor FTP (W)</label><input id="set-ftp" class="input tabular" type="number" value="' + s.ftp + '"></div>' +
          '<div class="field"><label>MAP (W)</label><input id="set-map" class="input tabular" type="number" value="' + s.map + '"></div>' +
          '<div class="field"><label>VT1 (bpm)</label><input id="set-vt1" class="input tabular" type="number" value="' + s.vt1 + '"></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="field"><label>Váha těla (kg)</label><input id="set-bw" class="input tabular" type="number" step="0.5" value="' + TOS.getBodyWeightKg() + '"></div>' +
          '<div class="field"><label>Pauza těžké (s)</label><input id="set-rc" class="input tabular" type="number" value="' + s.restCompound + '"></div>' +
          '<div class="field"><label>Pauza izolace (s)</label><input id="set-ri" class="input tabular" type="number" value="' + s.restIso + '"></div>' +
        '</div>' +
        '<label class="row small" style="margin-bottom:8px;cursor:pointer">' +
          '<input id="set-bw-override" type="checkbox" ' + (s.bodyWeightManualOverride ? 'checked' : '') + ' style="width:18px;height:18px">' +
          '<span>Ruční váha (nepřepisovat automaticky z Intervals.icu)</span>' +
        '</label>' +
        '<div class="small muted" style="margin-bottom:10px">Váha těla slouží k výpočtu systémové váhy (SW) u dipů/shybů v RAMP/PAPE zahřívání i pro 1RM.</div>' +
        '<div class="row-between" style="margin-bottom:8px">' +
          '<label class="row small" style="cursor:pointer;min-height:36px"><input id="set-sound" type="checkbox" ' + (s.sound ? 'checked' : '') + ' style="width:18px;height:18px"> Zvukové signály</label>' +
          '<label class="row small" style="cursor:pointer;min-height:36px"><input id="set-voice" type="checkbox" ' + (s.voice ? 'checked' : '') + ' style="width:18px;height:18px"> Český hlas</label>' +
        '</div>' +
        '<label class="row small" style="margin-bottom:10px;cursor:pointer;min-height:36px">' +
          '<input id="set-show-big3" type="checkbox" ' + (s.showBig3 ? 'checked' : '') + ' style="width:18px;height:18px">' +
          '<span>Zobrazovat McGill Big 3 (lokální nastavení)</span>' +
        '</label>' +
        '<button type="button" id="set-save-cal" class="btn btn-primary btn-block">Uložit nastavení</button>' +
      '</div>';

    // Offline fronta & Záloha dat
    html +=
      '<div class="card">' +
        '<h3 class="card-title" style="margin-bottom:10px">Záloha & Údržba</h3>' +
        '<div class="grid-2" style="margin-bottom:8px">' +
          '<button type="button" id="set-export" class="btn btn-sm">Exportovat JSON</button>' +
          '<label class="btn btn-sm" style="cursor:pointer">Importovat JSON<input id="set-import" type="file" accept="application/json" style="display:none"></label>' +
        '</div>' +
        (local.pendingImport
          ? '<div class="setup-box" style="margin-bottom:8px;border-color:rgba(239,68,68,0.5);background:rgba(239,68,68,0.08)">' +
              '<div class="small" style="margin-bottom:6px">Nahradí lokální data a vymaže nevyřízenou frontu:</div>' +
              '<button type="button" id="set-import-confirm" class="btn btn-sm btn-danger-armed btn-block" style="min-height:36px;margin-bottom:6px">Klikni znovu pro potvrzení importu (' + TOS.esc(local.pendingImport.fileName) + ')</button>' +
              '<button type="button" id="set-import-cancel" class="btn btn-sm btn-ghost btn-block" style="min-height:36px">Zrušit</button>' +
            '</div>'
          : '') +
        (outbox.length > 0
          ? '<details style="margin-bottom:8px"' + (outbox.some(function (it) { return !!(it && it._lastError); }) ? ' open' : '') + '><summary>Detail čekající fronty (' + outbox.length + ')</summary>' +
            '<div style="margin-top:6px">' +
              outbox.map(function (it, idx) {
                let desc = '';
                if (it.action === 'update_settings' && it.settings) {
                  desc = 'Kalibrace (FTP ' + it.settings.ftp + ' W, MAP ' + it.settings.map + ' W)';
                } else if (it.exerciseName) {
                  desc = it.exerciseName + (it.weight !== undefined ? (' ' + it.weight + '×' + it.reps) : '');
                } else {
                  desc = it.detail || it.name || it.id || '';
                }
                const errLine = it._lastError
                  ? '<div class="small" style="color:var(--red);margin-top:2px">' + TOS.esc(it._lastError) + (it._failCount > 1 ? (' (' + it._failCount + '×)') : '') + '</div>'
                  : '';
                return '<div class="set-row" style="padding:6px 8px">' +
                  '<div class="small" style="min-width:0"><div><span class="badge">' + TOS.esc(it.action || 'item') + '</span> ' + TOS.esc(desc) + '</div>' + errLine + '</div>' +
                  '<button type="button" class="btn btn-sm btn-ghost" data-drop-outbox="' + idx + '" data-drop-opid="' + TOS.esc(it._opId || '') + '" aria-label="Odstranit položku z fronty">×</button>' +
                '</div>';
              }).join('') +
            '</div></details>' +
            '<button type="button" id="set-clear-outbox" class="btn btn-sm btn-danger btn-block" style="margin-bottom:8px">Vymazat celou uvízlou frontu (' + outbox.length + ')</button>'
          : '') +
        '<button type="button" id="set-reset-cache" class="btn btn-sm btn-ghost btn-block">Znovu načíst čistá data ze Sheetu</button>' +
      '</div>';

    container.innerHTML = html;

    // Event listenery
    const swUpdateBtn = container.querySelector('#set-sw-update');
    if (swUpdateBtn) {
      swUpdateBtn.addEventListener('click', function () {
        if (typeof window.__tosApplySwUpdate === 'function') window.__tosApplySwUpdate();
      });
    }
    container.querySelector('#set-sync-now').addEventListener('click', async function () {
      TOS.toast('Synchronizuji...');
      await TOS.syncAll(false);
      if (TOS.state.ui.activeTab === 'settings') renderSettings(container);
    });
    const pushOnlyBtn = container.querySelector('#set-push-only');
    if (pushOnlyBtn) {
      pushOnlyBtn.addEventListener('click', async function () {
        await TOS.pushOutbox(false);
        if (TOS.state.ui.activeTab === 'settings') renderSettings(container);
      });
    }
    const ivSyncBtn = container.querySelector('#set-sync-intervals');
    if (ivSyncBtn) {
      ivSyncBtn.addEventListener('click', async function () {
        ivSyncBtn.disabled = true;
        const origTxt = ivSyncBtn.textContent;
        ivSyncBtn.textContent = 'Stahuji z Intervals.icu...';
        try {
          await TOS.syncIntervals(14);
        } finally {
          ivSyncBtn.disabled = false;
          ivSyncBtn.textContent = origTxt;
        }
      });
    }
    container.querySelector('#set-save-api').addEventListener('click', async function () {
      TOS.state.settings.apiUrl = container.querySelector('#set-url').value.trim();
      TOS.state.settings.apiToken = container.querySelector('#set-token').value.trim();
      TOS.save({ uiOnly: true });
      await TOS.syncAll(false);
      if (TOS.state.ui.activeTab === 'settings') renderSettings(container);
    });
    const showBig3Cb = container.querySelector('#set-show-big3');
    if (showBig3Cb) {
      showBig3Cb.addEventListener('change', function () {
        TOS.state.settings.showBig3 = showBig3Cb.checked;
        TOS.save({ uiOnly: true });
        TOS.toast(showBig3Cb.checked ? 'McGill Big 3 zobrazeno' : 'McGill Big 3 skryto');
      });
    }
    const origBwSetting = TOS.getBodyWeightKg();
    container.querySelector('#set-save-cal').addEventListener('click', function () {
      const nextBw = Math.max(35, TOS.round1(TOS.toNum(container.querySelector('#set-bw').value) || 96));
      let bwOverride = container.querySelector('#set-bw-override').checked;
      if (Math.abs(nextBw - origBwSetting) >= 0.05 && !bwOverride) {
        bwOverride = true;
      }
      TOS.updateSettings({
        ftp: Math.max(100, Math.round(TOS.toNum(container.querySelector('#set-ftp').value) || 265)),
        map: Math.max(150, Math.round(TOS.toNum(container.querySelector('#set-map').value) || 360)),
        vt1: Math.max(90, Math.round(TOS.toNum(container.querySelector('#set-vt1').value) || 132)),
        bodyWeightKg: nextBw,
        bodyWeightManualOverride: bwOverride,
        restCompound: Math.max(30, Math.round(TOS.toNum(container.querySelector('#set-rc').value) || 150)),
        restIso: Math.max(20, Math.round(TOS.toNum(container.querySelector('#set-ri').value) || 75)),
        sound: container.querySelector('#set-sound').checked,
        voice: container.querySelector('#set-voice').checked
      });
      const canSyncNow = !!(TOS.state.settings.apiUrl && TOS.state.settings.apiToken && navigator.onLine !== false);
      TOS.toast(canSyncNow ? 'Nastavení uloženo & odesláno do Sheetu' : 'Nastavení uloženo lokálně (čeká ve frontě)');
    });
    container.querySelector('#set-export').addEventListener('click', function () {
      const exportObj = JSON.parse(JSON.stringify(TOS.state));
      if (exportObj.settings) exportObj.settings.apiToken = '';
      const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'training-os-backup-' + TOS.todayISO() + '.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      TOS.toast('Záloha stažena (bez API tokenu)');
    });

    function armDangerButton(btn, armedText, origText, timeoutMs, onConfirm) {
      let armTimer = null;
      btn.addEventListener('click', function () {
        if (btn.dataset.armed === '1') {
          if (armTimer) { clearTimeout(armTimer); armTimer = null; }
          delete btn.dataset.armed;
          btn.classList.remove('btn-danger-armed');
          btn.textContent = origText;
          onConfirm();
          return;
        }
        btn.dataset.armed = '1';
        btn.classList.add('btn-danger-armed');
        btn.textContent = armedText;
        armTimer = setTimeout(function () {
          armTimer = null;
          if (!btn.isConnected) return;
          delete btn.dataset.armed;
          btn.classList.remove('btn-danger-armed');
          btn.textContent = origText;
        }, timeoutMs);
      });
    }

    container.querySelector('#set-import').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !parsed.data || !parsed.settings) throw new Error('Neplatný formát zálohy');
          if (local.pendingImportTimer) { clearTimeout(local.pendingImportTimer); local.pendingImportTimer = null; }
          local.pendingImport = { parsed: parsed, fileName: file.name };
          local.pendingImportTimer = setTimeout(function () {
            local.pendingImportTimer = null;
            if (!local.pendingImport) return;
            local.pendingImport = null;
            if (TOS.state.ui.activeTab === 'settings') renderSettings(container);
          }, 6000);
          renderSettings(container);
        } catch (err) {
          TOS.toast('Chyba importu: ' + err.message, 3500);
        } finally {
          e.target.value = '';
        }
      };
      reader.readAsText(file);
    });

    const importCancelBtn = container.querySelector('#set-import-cancel');
    if (importCancelBtn) {
      importCancelBtn.addEventListener('click', function () {
        if (local.pendingImportTimer) { clearTimeout(local.pendingImportTimer); local.pendingImportTimer = null; }
        local.pendingImport = null;
        renderSettings(container);
      });
    }

    const importConfirmBtn = container.querySelector('#set-import-confirm');
    if (importConfirmBtn) {
      importConfirmBtn.addEventListener('click', function () {
        const pending = local.pendingImport;
        if (local.pendingImportTimer) { clearTimeout(local.pendingImportTimer); local.pendingImportTimer = null; }
        local.pendingImport = null;
        if (!pending || !pending.parsed) return;
        const prevTab = TOS.state.ui.activeTab;
        const prevToken = TOS.state.settings.apiToken;
        const prevUrl = TOS.state.settings.apiUrl;
        if (typeof TOS.cancelPendingUndoDeletes === 'function') TOS.cancelPendingUndoDeletes();
        TOS._mutationSeq++;
        TOS.state = TOS.normalizeState(pending.parsed);
        if (!TOS.state.settings.apiToken && prevToken) TOS.state.settings.apiToken = prevToken;
        if (!TOS.state.settings.apiUrl && prevUrl) TOS.state.settings.apiUrl = prevUrl;
        TOS.state.outbox = [];
        TOS.state.ui.syncStatus = 'online';
        TOS.state.ui.activeTab = prevTab || 'settings';
        const pauseUntil = Date.now() + 10 * 60 * 1000;
        TOS.state.ui.pauseAutoPullUntil = pauseUntil;
        TOS._pauseAutoPullUntil = pauseUntil;
        TOS.save();
        TOS.renderAll();
        TOS.toast('Záloha bezpečně obnovena (auto-sync pozastaven na 10 min)', 4500);
      });
    }

    container.querySelectorAll('[data-drop-outbox]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const opId = btn.dataset.dropOpid || '';
        const i = parseInt(btn.dataset.dropOutbox, 10);
        let removed = false;
        if (opId) {
          const before = TOS.state.outbox.length;
          TOS.state.outbox = TOS.state.outbox.filter(function (it) { return !it || it._opId !== opId; });
          removed = TOS.state.outbox.length < before;
        } else if (!isNaN(i) && i >= 0 && i < TOS.state.outbox.length) {
          TOS.state.outbox.splice(i, 1);
          removed = true;
        }
        if (removed) {
          const hasRemErr = TOS.state.outbox.some(function (it) { return !!(it && it._lastError); });
          TOS.state.ui.syncStatus = TOS.state.outbox.length ? (hasRemErr ? 'error' : 'pending') : 'online';
          TOS.save({ uiOnly: true });
          renderSettings(container);
          TOS.toast('Položka odstraněna z fronty');
        }
      });
    });

    const clearOutBtn = container.querySelector('#set-clear-outbox');
    if (clearOutBtn) {
      const curLen = TOS.state.outbox.length;
      armDangerButton(clearOutBtn, 'Klikni znovu pro potvrzení (' + curLen + ')', clearOutBtn.textContent, 4000, function () {
        TOS.state.outbox = [];
        TOS.state.ui.syncStatus = 'online';
        TOS.save({ uiOnly: true });
        renderSettings(container);
        TOS.toast('Fronta vymazána');
      });
    }

    const resetCacheBtn = container.querySelector('#set-reset-cache');
    if (resetCacheBtn) {
      let rcArmTimer = null;
      const rcOrigText = resetCacheBtn.textContent;
      resetCacheBtn.addEventListener('click', async function () {
        if (!navigator.onLine) {
          TOS.toast('Jsi offline — nelze obnovit data ze Sheetu.', 3200);
          return;
        }
        if (TOS.state.outbox.length > 0) {
          TOS.toast('Nejdřív odešli nebo smaž čekající frontu.', 3200);
          return;
        }
        if (resetCacheBtn.dataset.armed === '1') {
          if (rcArmTimer) { clearTimeout(rcArmTimer); rcArmTimer = null; }
          delete resetCacheBtn.dataset.armed;
          resetCacheBtn.classList.remove('btn-danger-armed');
          resetCacheBtn.textContent = rcOrigText;
          const res = await TOS.pullFromServer(false);
          if (res && res.ok) {
            renderSettings(container);
          }
          return;
        }
        resetCacheBtn.dataset.armed = '1';
        resetCacheBtn.classList.add('btn-danger-armed');
        resetCacheBtn.textContent = 'Klikni znovu pro potvrzení';
        rcArmTimer = setTimeout(function () {
          rcArmTimer = null;
          if (!resetCacheBtn.isConnected) return;
          delete resetCacheBtn.dataset.armed;
          resetCacheBtn.classList.remove('btn-danger-armed');
          resetCacheBtn.textContent = rcOrigText;
        }, 4000);
      });
    }
  }

  function renderCalendarTab(container) {
    const realToday = TOS.todayISO();
    if (local.calToday !== realToday) {
      const wasOnPrevToday = local.calSelectedDate === local.calToday;
      local.calToday = realToday;
      if (wasOnPrevToday) {
        const m = realToday.match(/^(\d{4})-(\d{2})-/);
        if (m) {
          local.calYear = parseInt(m[1], 10);
          local.calMonth = parseInt(m[2], 10) - 1;
        }
        local.calSelectedDate = realToday;
      }
    }
    const allLogs = TOS.getEnrichedLogs();
    container.innerHTML = renderSubCalendar(allLogs);

    const prevM = container.querySelector('#cal-prev');
    const nextM = container.querySelector('#cal-next');
    const todayBtn = container.querySelector('#cal-today');
    if (prevM) {
      prevM.addEventListener('click', function () {
        local.calMonth--;
        if (local.calMonth < 0) { local.calMonth = 11; local.calYear--; }
        renderCalendarTab(container);
      });
    }
    if (nextM) {
      nextM.addEventListener('click', function () {
        local.calMonth++;
        if (local.calMonth > 11) { local.calMonth = 0; local.calYear++; }
        renderCalendarTab(container);
      });
    }
    if (todayBtn) {
      todayBtn.addEventListener('click', function () {
        const now = new Date();
        local.calYear = now.getFullYear();
        local.calMonth = now.getMonth();
        local.calSelectedDate = TOS.todayISO();
        renderCalendarTab(container);
      });
    }

    container.querySelectorAll('[data-cal-day]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.calSelectedDate = btn.dataset.calDay;
        renderCalendarTab(container);
      });
    });

    const calB3 = container.querySelector('#cal-toggle-b3');
    if (calB3) {
      calB3.addEventListener('click', function () {
        const iso = local.calSelectedDate;
        const done = (TOS.state.data.big3Dates || []).indexOf(iso) !== -1 ||
          (TOS.state.data.activityLogs || []).some(function (a) {
            return a.date === iso && String(a.type || '').toLowerCase().indexOf('big3') !== -1;
          });
        if (done) {
          TOS.deleteActivity('', iso, 'big3');
          TOS.toast('Big 3 zrušeno (' + TOS.formatDateShortCZ(iso) + ')', 4500, {
            label: 'Zpět',
            onClick: function () {
              TOS.logActivity({
                id: 'big3_' + iso,
                date: iso,
                type: 'big3',
                phase: 'Big3',
                detail: 'McGill Big 3 (zapsáno z kalendáře)',
                value: 'hotovo'
              });
              TOS.toast('Big 3 obnoveno');
            }
          });
        } else {
          TOS.logActivity({
            id: 'big3_' + iso,
            date: iso,
            type: 'big3',
            phase: 'Big3',
            detail: 'McGill Big 3 (zapsáno z kalendáře)',
            value: 'hotovo'
          });
          TOS.toast('Big 3 dopsáno pro ' + TOS.formatDateShortCZ(iso));
        }
      });
    }

    const calAddAct = container.querySelector('#cal-add-act');
    if (calAddAct) {
      calAddAct.addEventListener('click', function () {
        if (typeof TOS.openEnduranceLogModal === 'function') {
          TOS.openEnduranceLogModal({
            date: local.calSelectedDate,
            phase: 'F2'
          });
        }
      });
    }

    container.querySelectorAll('[data-cal-edit-set]').forEach(function (el) {
      el.addEventListener('click', function () { openEditStrengthById(el.dataset.calEditSet); });
    });

    container.querySelectorAll('[data-cal-edit-act]').forEach(function (el) {
      el.addEventListener('click', function () {
        const act = (TOS.state.data.activityLogs || []).find(function (a) { return a.id === el.dataset.calEditAct; });
        if (act && typeof TOS.openEnduranceLogModal === 'function') TOS.openEnduranceLogModal({ editActivity: act });
      });
    });

    container.querySelectorAll('[data-open-summary]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (typeof TOS.openWorkoutSummaryModal === 'function') {
          TOS.openWorkoutSummaryModal({ date: btn.dataset.openSummary, mode: 'history' });
        }
      });
    });

    container.querySelectorAll('[data-jump-date]').forEach(function (el) {
      el.addEventListener('click', function () {
        const iso = el.dataset.jumpDate;
        const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) {
          local.calYear = parseInt(m[1], 10);
          local.calMonth = parseInt(m[2], 10) - 1;
          local.calSelectedDate = iso;
          renderCalendarTab(container);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
  }

  TOS.openCatalogSplitsTab = function () {
    local.catalogSub = 'splits';
    resetSplitDeleteArming();
    TOS.switchTab('catalog');
  };

  TOS.registerView('calendar', renderCalendarTab);
  TOS.registerView('analytics', renderAnalytics);
  TOS.registerView('catalog', renderCatalog);
  TOS.registerView('settings', renderSettings);
})();
