(() => {
  const MP = (window.MiPatrimonio = window.MiPatrimonio || {});

  function buildSmoothPath(points, bounds = null) {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    const clampY = (y) => {
      if (!bounds) return y;
      return Math.max(bounds.minY, Math.min(bounds.maxY, y));
    };
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i === 0 ? i : i - 1];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  function renderEvolutionChart(containerEl, series, options = {}) {
    if (!containerEl) return;
    const { discreet = false, isLarge = false, onSaveFirstSnapshot = null } = options;
    const safeSeries = Array.isArray(series)
      ? series
          .filter((p) => p && Number.isFinite(Number(p.value)))
          .map((p) => ({ ...p, value: Number(p.value) }))
      : [];

    if (safeSeries.length < 2) {
      containerEl.onmouseleave = null;
      const hasOne = safeSeries.length === 1;
      containerEl.innerHTML = `
        <div class="chart-empty">
          <span>${hasOne
            ? 'Ya tienes 1 snapshot guardado. Guarda otro en una fecha distinta para ver la curva de evolución.'
            : 'Guarda al menos un <strong>Snapshot</strong> para ver la curva de evolución de tu patrimonio.'}</span>
          ${onSaveFirstSnapshot ? `<button type="button" class="btn-primary-pill" data-action="quick-snapshot">${hasOne ? 'Guardar otro Snapshot' : 'Guardar primer Snapshot'}</button>` : ''}
        </div>
      `;
      const quickBtn = containerEl.querySelector('[data-action="quick-snapshot"]');
      if (quickBtn && onSaveFirstSnapshot) {
        quickBtn.addEventListener('click', onSaveFirstSnapshot);
      }
      return;
    }

    const width = 560;
    const height = isLarge ? 200 : 140;
    const padLeft = 10;
    const padRight = 10;
    const padTop = 22;
    const padBottom = 24;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const values = safeSeries.map((p) => p.value);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const range = maxVal - minVal || Math.max(Math.abs(maxVal) * 0.1, 100);
    const yMin = minVal - range * 0.14;
    const yMax = maxVal + range * 0.14;

    const coords = safeSeries.map((item, i) => {
      const x = padLeft + (innerW * i) / (safeSeries.length - 1);
      const ratio = (item.value - yMin) / (yMax - yMin || 1);
      const y = padTop + innerH * (1 - ratio);
      return { ...item, x, y };
    });

    const linePath = buildSmoothPath(coords, { minY: padTop, maxY: height - padBottom });
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`;

    const isPositiveTrend = safeSeries[safeSeries.length - 1].value >= safeSeries[0].value;
    const strokeColor = isPositiveTrend ? '#10b981' : '#f43f5e';
    const gradId = `mpGrad_${Math.random().toString(36).slice(2, 8)}`;

    // Etiquetas discretas del eje X (primera, media si hay >=3, última)
    const labelIndices = safeSeries.length >= 4
      ? [0, Math.floor((safeSeries.length - 1) / 2), safeSeries.length - 1]
      : [0, safeSeries.length - 1];

    const xLabelsSvg = labelIndices
      .map((idx) => {
        const pt = coords[idx];
        const anchor = idx === 0 ? 'start' : (idx === safeSeries.length - 1 ? 'end' : 'middle');
        return `<text x="${pt.x.toFixed(1)}" y="${height - 4}" text-anchor="${anchor}" fill="var(--text-muted)" font-size="11" font-weight="600">${MP.utils.escapeHtml(pt.label)}</text>`;
      })
      .join('');

    const dotsSvg = coords
      .map((pt, i) => `
        <circle class="chart-dot" data-idx="${i}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${i === coords.length - 1 ? 4.5 : 3}" fill="${strokeColor}" stroke="var(--bg-surface)" stroke-width="2" />
        <circle class="chart-hit" data-idx="${i}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="16" fill="transparent" style="cursor: pointer;" />
      `)
      .join('');

    containerEl.innerHTML = `
      <div class="chart-tooltip tabular" aria-live="polite"></div>
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Evolución del patrimonio neto">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        <line x1="${padLeft}" y1="${padTop}" x2="${width - padRight}" y2="${padTop}" stroke="var(--border-subtle)" stroke-dasharray="3 4" />
        <line x1="${padLeft}" y1="${(padTop + height - padBottom) / 2}" x2="${width - padRight}" y2="${(padTop + height - padBottom) / 2}" stroke="var(--border-subtle)" stroke-dasharray="3 4" />
        <path d="${areaPath}" fill="url(#${gradId})" />
        <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
        ${xLabelsSvg}
        ${dotsSvg}
      </svg>
    `;

    const tooltip = containerEl.querySelector('.chart-tooltip');
    const svg = containerEl.querySelector('.chart-svg');
    const dots = Array.from(containerEl.querySelectorAll('.chart-dot'));
    const lastIdx = coords.length - 1;
    let activeIdx = -1;

    function getDefaultDotRadius(idx) {
      return idx === lastIdx ? '4.5' : '3';
    }

    function showPoint(idx) {
      const pt = coords[idx];
      if (!pt || !tooltip) return;
      tooltip.textContent = `${pt.fullLabel}: ${MP.utils.formatCurrency(pt.value, discreet)}`;
      tooltip.classList.add('is-visible');
      if (activeIdx !== idx) {
        if (activeIdx >= 0 && dots[activeIdx]) {
          dots[activeIdx].setAttribute('r', getDefaultDotRadius(activeIdx));
        }
        if (dots[idx]) {
          dots[idx].setAttribute('r', '5.5');
        }
        activeIdx = idx;
      }
    }

    function hideTooltip() {
      if (tooltip) tooltip.classList.remove('is-visible');
      if (activeIdx >= 0 && dots[activeIdx]) {
        dots[activeIdx].setAttribute('r', getDefaultDotRadius(activeIdx));
      }
      activeIdx = -1;
    }

    function getHitIndex(target) {
      if (!target) return -1;
      const hit = typeof target.closest === 'function' ? target.closest('.chart-hit') : null;
      if (!hit || !hit.dataset) return -1;
      const idx = Number(hit.dataset.idx);
      return Number.isInteger(idx) && idx >= 0 && idx < coords.length ? idx : -1;
    }

    if (svg) {
      svg.addEventListener('mouseover', (e) => {
        const idx = getHitIndex(e.target);
        if (idx !== -1) showPoint(idx);
      });
      svg.addEventListener('pointerdown', (e) => {
        const idx = getHitIndex(e.target);
        if (idx !== -1) showPoint(idx);
      });
      svg.addEventListener('click', (e) => {
        const idx = getHitIndex(e.target);
        if (idx !== -1) showPoint(idx);
      });
    }

    containerEl.onmouseleave = hideTooltip;
  }

  MP.charts = {
    renderEvolutionChart
  };
})();
