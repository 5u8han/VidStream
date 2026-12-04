(function () {
  'use strict';

  function mount(parent) {
    var bar = document.createElement('div');
    bar.className = 'work-progress';
    bar.setAttribute('role', 'progressbar');
    bar.hidden = true;
    var fill = document.createElement('span');
    fill.className = 'work-progress-fill';
    var text = document.createElement('span');
    text.className = 'work-progress-text';
    bar.append(fill, text);
    parent.appendChild(bar);
    return {
      set: function (state) {
        if (!state) { bar.hidden = true; return; }
        var measured = Number.isFinite(state.value) && Number.isFinite(state.total) && state.total > 0;
        var percent = measured ? Math.min(100, Math.max(0, Math.floor(state.value / state.total * 100))) : null;
        bar.hidden = false;
        bar.classList.toggle('indeterminate', !measured);
        bar.classList.toggle('paused', Boolean(state.paused));
        bar.setAttribute('aria-label', state.label);
        var description = state.label + (percent === null ? '' : ' · ' + percent + '%');
        text.textContent = description;
        bar.setAttribute('aria-valuetext', description);
        if (measured) {
          bar.setAttribute('aria-valuenow', percent);
          fill.style.transform = 'scaleX(' + percent / 100 + ')';
        } else {
          bar.removeAttribute('aria-valuenow');
          fill.style.removeProperty('transform');
        }
      },
      clear: function () { bar.hidden = true; }
    };
  }

  function scan(data) {
    var progress = data?.progress;
    if (!progress) {
      if (data?.scanning || data?.queued?.length) return { label: 'Waiting to start indexing' };
      return data?.lastScan?.status === 'success' ? { label: 'Indexing complete', value: 1, total: 1 } : null;
    }
    var current = {
      discovering: ['Finding media', 'discovered'], checking: ['Checking files', 'examined'],
      processing: ['Processing files', 'processed'], reconciling: ['Checking catalog entries', 'reconciled']
    }[progress.phase] || ['Indexing', 'processed'];
    var count = Number(progress[current[1]]) || 0;
    var total = ['checking', 'processing'].includes(progress.phase) ? progress.discovered : null;
    var label = current[0] + ' · ' + count.toLocaleString() + (total > 0 ? ' / ' + total.toLocaleString() : '');
    if (progress.pauseState) label += progress.pauseState === 'paused' ? ' · Paused' : ' · Pausing';
    return { label: label, value: count, total: total, paused: Boolean(progress.pauseState) };
  }

  function repairs(data) {
    if (!data || (!data.running && !data.queued && !data.activePath)) return null;
    var label = (data.paused ? 'Repairs paused' : 'Media repairs') + ' · ' + (data.running || 0) + ' running · ' + (data.queued || 0) + ' queued';
    return { label: label, paused: data.paused && !data.running };
  }

  window.StreamProgress = { mount: mount, scan: scan, repairs: repairs };
})();
