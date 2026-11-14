'use strict';
// TV panel for the heat-recovery unit. Reads /api/hrv every 5 s and can only
// start or stop the household's own boost script through /api/hrv/boost.
(() => {
  const $ = id => document.getElementById(id);
  const state = { power: null, length: null, data: null, busy: false };
  const fmt = (value, digits = 0) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits).replace('.', ',') : '–';
  const time = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }); };

  function message(text, kind = '') { const el = $('message'); el.textContent = text || ''; el.className = kind; }

  function chip(text, kind) { const el = document.createElement('span'); el.className = `chip ${kind || ''}`; el.textContent = text; return el; }

  function options(container, values, selected, key) {
    const focusedValue = document.activeElement?.parentElement === container ? document.activeElement.dataset.value : null;
    container.replaceChildren(...values.map(value => {
      const button = document.createElement('button');
      button.dataset.nav = ''; button.dataset.value = value;
      button.textContent = key === 'power' ? `${value} %` : `${value} min`;
      if (value === selected) button.classList.add('selected');
      button.addEventListener('click', () => { state[key] = value; render(state.data); });
      return button;
    }));
    if (focusedValue) container.querySelector(`[data-value="${CSS.escape(focusedValue)}"]`)?.focus();
  }

  function render(data) {
    if (!data) return;
    state.data = data;
    $('title').textContent = data.name || 'Rekuperace';
    const power = typeof data.power === 'number' ? Math.max(0, Math.min(100, data.power)) : 0;
    $('power').textContent = fmt(data.power);
    $('power-bar').style.width = `${power}%`;
    $('target-mark').style.left = `calc(${typeof data.target === 'number' ? Math.max(0, Math.min(100, data.target)) : 0}% - .12vw)`;
    $('target').textContent = `cíl ${fmt(data.target)} %`;
    $('source').textContent = data.source ? `Řídí: ${data.source}${data.limit && data.limit !== data.source ? ` · strop ${data.limit}` : ''}` : 'Řídící zdroj neznámý';
    $('reason').textContent = data.reason || '';

    $('chips').replaceChildren(
      chip(`Automatika ${data.auto === true ? 'zapnutá' : data.auto === false ? 'vypnutá' : '?'}`, data.auto === true ? 'on' : 'off'),
      chip(`Řízení z HA ${data.haControl === true ? 'zapnuté' : data.haControl === false ? 'vypnuté' : '?'}`, data.haControl === true ? 'on' : 'off'),
      ...(data.shower ? [chip('Sprchování', 'req')] : []),
    );

    $('co2').textContent = fmt(data.co2);
    $('humidity').textContent = `${fmt(data.humidity)} %`;
    $('humidity-min').textContent = `min 24 h ${fmt(data.humidityMin)} %`;
    $('hood').textContent = `${fmt(data.hood?.power)} W`;
    $('hood-state').textContent = data.hood?.running ? 'běží' : 'neběží';
    $('water').textContent = `${fmt(data.waterTemperature, 1)} °C`;
    $('outdoor').textContent = `venku ${fmt(data.outdoorTemperature, 1)} °C`;

    const requests = Array.isArray(data.requests) ? data.requests : [];
    $('requests').replaceChildren(...(requests.length ? requests.map(item => chip(`${item.label} · ${item.percent} %`, 'req')) : [chip('Žádný zvýšený požadavek')]));

    const boost = data.boost || {};
    if (state.power === null || !boost.powerOptions?.includes(state.power)) state.power = boost.power;
    if (state.length === null || !boost.lengthOptions?.includes(state.length)) state.length = boost.length;
    options($('power-options'), boost.powerOptions || [], state.power, 'power');
    options($('length-options'), boost.lengthOptions || [], state.length, 'length');
    const status = $('boost-state');
    status.textContent = boost.active ? `běží${boost.finishesAt ? ` do ${time(boost.finishesAt)}` : ''}` : 'nečinný';
    status.className = `boost-state${boost.active ? ' active' : ''}`;
    $('start').disabled = state.busy || !state.power || !state.length;
    $('stop').disabled = state.busy || !boost.active;
    $('updated').textContent = data.updatedAt ? `aktualizováno ${time(data.updatedAt)}` : '';
    if (!document.activeElement || document.activeElement === document.body) $('start').focus();
  }

  async function load() {
    try {
      const response = await fetch('/api/hrv', { credentials: 'same-origin', cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Stav rekuperace není dostupný.');
      if (!state.busy && document.getElementById('message').className === 'error') message('');
      render(body);
    } catch (error) { message(error.message, 'error'); }
  }

  async function send(payload, ok) {
    if (state.busy) return;
    state.busy = true; render(state.data); message('Odesílám…');
    try {
      const response = await fetch('/api/hrv/boost', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Povel se nepodařilo odeslat.');
      message(ok, 'ok');
    } catch (error) { message(error.message, 'error'); }
    finally { state.busy = false; setTimeout(load, 1200); }
  }

  $('start').addEventListener('click', () => send({ action: 'start', power: state.power, length: state.length }, `Boost ${state.power} % na ${state.length} min spuštěn.`));
  $('stop').addEventListener('click', () => send({ action: 'stop' }, 'Boost zastaven.'));

  // Spatial navigation for the TV remote: arrows move focus to the nearest control in that direction.
  document.addEventListener('keydown', event => {
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = dirs[event.key];
    if (!dir) return;
    const items = [...document.querySelectorAll('[data-nav]')].filter(el => !el.disabled);
    const current = items.includes(document.activeElement) ? document.activeElement : null;
    event.preventDefault();
    if (!current) { items[0]?.focus(); return; }
    const a = current.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of items) {
      if (el === current) continue;
      const b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 4) continue;
      const across = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
      const score = along + across * 2.5;
      if (score < bestScore) { best = el; bestScore = score; }
    }
    best?.focus();
  });

  load();
  setInterval(load, 5000);
})();
