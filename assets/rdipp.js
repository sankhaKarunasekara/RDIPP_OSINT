/* RDIPP OSINT shared UI: theme (System / Archival light / Carbon dark), map + ranked bars.
   Loaded synchronously in <head> so the saved theme is applied before first paint. */
(function () {
  const KEY = 'rdipp-theme';
  const root = document.documentElement;
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() { try { return localStorage.getItem(KEY); } catch (_) { return null; } }
  function apply(theme) {
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
    else delete root.dataset.theme;
  }
  apply(stored());

  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : !!(mq && mq.matches);
  const tok = name => getComputedStyle(root).getPropertyValue(name).trim();
  const listeners = [];
  const emit = () => { syncButton(); listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); };
  if (mq) (mq.addEventListener ? mq.addEventListener('change', () => { if (!stored()) emit(); }) : mq.addListener(() => { if (!stored()) emit(); }));

  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  let btn = null;
  function syncButton() {
    if (!btn) return;
    const d = isDark();
    btn.innerHTML = d ? SUN : MOON;
    const label = d ? 'Switch to Archival light' : 'Switch to Carbon dark';
    btn.setAttribute('aria-label', label);
    btn.title = label + (stored() ? '' : ' (following system)');
  }
  function toggle() {
    const next = isDark() ? 'light' : 'dark';
    // Returning to the system's own choice clears the override.
    const sys = mq && mq.matches ? 'dark' : 'light';
    try { if (next === sys) localStorage.removeItem(KEY); else localStorage.setItem(KEY, next); } catch (_) {}
    apply(next === sys ? null : next);
    emit();
  }
  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.topbar .nav');
    if (!nav) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle';
    btn.addEventListener('click', toggle);
    nav.appendChild(btn);
    syncButton();
  });

  /* ---------------- helpers ---------------- */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const pct = (v, t) => !t ? '' : (v / t * 100 >= 10 ? (v / t * 100).toFixed(0) : (v / t * 100).toFixed(1)) + '%';

  function tooltip() {
    let el = document.getElementById('tooltip');
    if (!el) { el = document.createElement('div'); el.id = 'tooltip'; el.className = 'map-tooltip'; document.body.appendChild(el); }
    return {
      show(ev, html) {
        el.innerHTML = html;
        el.style.display = 'block';
        const w = el.offsetWidth, h = el.offsetHeight;
        let x = ev.clientX + 14, y = ev.clientY + 14;
        if (x + w > window.innerWidth - 8) x = ev.clientX - w - 14;
        if (y + h > window.innerHeight - 8) y = ev.clientY - h - 14;
        el.style.left = x + 'px'; el.style.top = y + 'px';
      },
      hide() { el.style.display = 'none'; },
    };
  }

  /* ---------------- choropleth ---------------- */
  const RAMP = ['--b2', '--b3', '--b4', '--b5', '--b6'];
  const zoomState = new WeakMap();

  function binLabels(thresholds) {
    return thresholds.map((t, i) => {
      const next = thresholds[i + 1];
      if (next == null) return `${t.toLocaleString()}+`;
      return next - 1 === t ? `${t}` : `${t.toLocaleString()}–${(next - 1).toLocaleString()}`;
    });
  }

  /**
   * opts: { svg (element), geo, counts {geoName:n}, thresholds [5 lower bounds], selected geoName,
   *         unit ['source','sources'], legendEl, legendTitle, onClick(geoName) }
   */
  function choropleth(opts) {
    const { geo, counts, thresholds, selected, unit, onClick } = opts;
    if (!geo || !window.d3) return;
    const svgEl = opts.svg;
    const svg = d3.select(svgEl);
    const vb = svgEl.viewBox.baseVal;
    const W = vb.width, H = vb.height;
    const colors = RAMP.map(tok);
    const nodata = tok('--nodata');
    const bandOf = n => { if (!n) return -1; let b = 0; thresholds.forEach((t, i) => { if (n >= t) b = i; }); return b; };
    const fillOf = n => { const b = bandOf(n); return b < 0 ? nodata : colors[b]; };
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const onMap = new Set(geo.features.map(f => f.properties.name));
    const ranked = Object.entries(counts).filter(([k, n]) => n > 0 && onMap.has(k)).sort((a, b) => b[1] - a[1]);
    const rankOf = {}; ranked.forEach(([k], i) => { rankOf[k] = i + 1; });
    const tip = tooltip();

    svg.selectAll('*').remove();
    const proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [W - 10, H - 10]], { type: 'Sphere' });
    const path = d3.geoPath(proj);
    const g = svg.append('g');
    g.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
    g.append('path').attr('class', 'grat').attr('d', path(d3.geoGraticule10()));
    const countries = g.append('g').selectAll('path')
      .data(geo.features.filter(f => f.properties.name !== 'Antarctica'))
      .join('path')
      .attr('d', path)
      .attr('class', d => {
        const n = counts[d.properties.name] || 0;
        return 'country' + (n ? ' has' : '') + (d.properties.name === selected ? ' selected' : '');
      })
      .attr('fill', d => fillOf(counts[d.properties.name] || 0))
      .on('mousemove', (ev, d) => {
        const name = d.properties.name;
        const n = counts[name] || 0;
        const u = n === 1 ? unit[0] : unit[1];
        tip.show(ev, `<div class="tt-h"><i style="background:${fillOf(n)}"></i>${esc(name)}</div>` +
          (n ? `<div class="tt-r"><span>${u[0].toUpperCase() + u.slice(1)}</span><b>${n.toLocaleString()}</b></div>
               <div class="tt-r"><span>Share</span><b>${pct(n, total)}</b></div>
               <div class="tt-r"><span>Rank</span><b>#${rankOf[name]} of ${ranked.length}</b></div>
               <div class="tt-f">${name === selected ? 'Click to clear filter' : 'Click to filter'}</div>`
             : `<div class="tt-r"><span>No ${unit[1]} in selection</span></div>`));
      })
      .on('mouseleave', () => tip.hide())
      .on('click', (ev, d) => { if (counts[d.properties.name]) onClick && onClick(d.properties.name); });
    countries.filter('.selected').raise();

    // zoom & pan (drag; wheel with ⌘/Ctrl so the page still scrolls)
    const zoom = d3.zoom().scaleExtent([1, 8]).translateExtent([[0, 0], [W, H]])
      .filter(ev => ev.type === 'wheel' ? (ev.ctrlKey || ev.metaKey) : !ev.button)
      .on('zoom', ev => { g.attr('transform', ev.transform); zoomState.set(svgEl, ev.transform); });
    svg.call(zoom).on('dblclick.zoom', null);
    const prev = zoomState.get(svgEl);
    if (prev) svg.call(zoom.transform, prev);

    const wrap = svgEl.parentElement;
    let tools = wrap.querySelector('.map-tools');
    if (!tools) {
      tools = document.createElement('div');
      tools.className = 'map-tools';
      tools.innerHTML = '<button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="reset" aria-label="Reset view">⟲</button>';
      wrap.appendChild(tools);
    }
    tools.onclick = ev => {
      const b = ev.target.closest('button'); if (!b) return;
      const s = svg.transition().duration(250);
      if (b.dataset.z === 'in') s.call(zoom.scaleBy, 1.6);
      else if (b.dataset.z === 'out') s.call(zoom.scaleBy, 1 / 1.6);
      else s.call(zoom.transform, d3.zoomIdentity);
    };

    // stepped legend; hovering a step isolates that band on the map
    if (opts.legendEl) {
      const labels = binLabels(thresholds);
      opts.legendEl.innerHTML =
        `<span class="legend-title">${esc(opts.legendTitle || '')}</span>
         <div class="legend-ramp">
           <div class="legend-step nodata" data-b="-1"><i style="background:${nodata}"></i><span>None</span></div>
           ${labels.map((l, i) => `<div class="legend-step" data-b="${i}"><i style="background:${colors[i]}"></i><span>${l}</span></div>`).join('')}
         </div>
         <span class="legend-hint">Drag to pan · ⌘/Ctrl + scroll to zoom</span>`;
      opts.legendEl.querySelectorAll('.legend-step').forEach(step => {
        step.addEventListener('mouseenter', () => {
          const b = Number(step.dataset.b);
          countries.classed('dim', d => bandOf(counts[d.properties.name] || 0) !== b);
        });
        step.addEventListener('mouseleave', () => countries.classed('dim', false));
      });
    }
  }

  /* ---------------- ranked bars ---------------- */
  /** opts: { limit, total, selected, onClick(key), ranks:boolean } */
  function bars(el, counts, opts = {}) {
    const entries = Object.entries(counts).filter(([k]) => k && k !== 'undefined').sort((a, b) => b[1] - a[1]);
    const shown = opts.limit ? entries.slice(0, opts.limit) : entries;
    const total = opts.total ?? entries.reduce((a, [, v]) => a + v, 0);
    const max = shown.length ? shown[0][1] : 1;
    if (!shown.length) { el.innerHTML = '<div class="empty-note">No records in selection.</div>'; return; }
    el.innerHTML = (opts.title ? `<div class="bar-group-title">${esc(opts.title)}</div>` : '') + shown.map(([k, v], i) => {
      const cls = ['bar-row', opts.onClick ? 'clickable' : '', i === 0 && !opts.selected ? 'lead' : '', k === opts.selected ? 'selected' : ''].join(' ');
      return `<div class="${cls}" data-k="${esc(k)}" ${opts.onClick ? 'role="button" tabindex="0"' : ''} title="${esc(k)} · ${v.toLocaleString()} (${pct(v, total)})">
        <div class="bar-label">${opts.ranks ? `<span class="bar-rank">${String(i + 1).padStart(2, '0')}</span>` : ''}<span>${esc(k)}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(0.8, v / max * 100).toFixed(1)}%"></div></div>
        <div class="bar-val">${v.toLocaleString()}<small>${pct(v, total)}</small></div>
      </div>`;
    }).join('');
    if (opts.onClick) {
      el.querySelectorAll('.bar-row').forEach(row => {
        const go = () => opts.onClick(row.dataset.k);
        row.addEventListener('click', go);
        row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
    }
  }

  window.RDIPP = { tok, isDark, onTheme: fn => listeners.push(fn), esc, pct, choropleth, bars, tooltip };
})();
