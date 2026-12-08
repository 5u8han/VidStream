(function () {
  'use strict';

  function bytes(value) {
    if (value == null) return 'Unavailable';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (value >= 1000 && i < units.length - 1) { value /= 1000; i++; }
    return value.toFixed(i ? 1 : 0) + ' ' + units[i];
  }
  function percent(value) { return value == null ? 'Sampling…' : value.toFixed(1) + '%'; }
  function ratio(value, total) { return value == null || !total ? null : 100 * value / total; }
  function element(tag, parent, title) {
    var node = document.createElement(tag);
    if (title) node.textContent = title;
    parent.appendChild(node);
    return node;
  }

  function mount(parent, isOpen, isVisible, onConnection) {
    var root = element('div', parent), timer, disposed = false;
    root.className = 'dashboard-resources';
    root.setAttribute('aria-busy', 'true');
    var dials = element('dl', root);
    dials.className = 'dashboard-resource-dials';
    function dial(title) {
      var meter = element('div', dials);
      meter.className = 'dashboard-resource-dial';
      element('dt', meter, title);
      var value = element('dd', meter, '—');
      var detail = element('p', element('dd', meter));
      return function (measurement, description, scope) {
        var known = Number.isFinite(measurement);
        value.textContent = known ? Math.round(measurement) + '%' : '—';
        meter.style.setProperty('--dial-value', known ? Math.max(0, Math.min(100, measurement)) * 0.75 + '%' : '0%');
        detail.textContent = description;
        meter.title = scope;
      };
    }
    var cpuDial = dial('CPU');
    var memoryDial = dial('Memory');
    var error = element('p', root, 'Reading live counters…');
    error.setAttribute('role', 'status');
    var details = element('details', root);
    element('summary', details, 'All resource measurements');
    var grid = element('dl', details);
    grid.className = 'dashboard-resource-grid';
    var readout = element('div', root);
    readout.className = 'dashboard-resource-readout';
    details.appendChild(readout);
    var sampled = element('p', readout);
    var totals = element('p', readout);
    var notes = element('div', details);
    var metrics = [];

    function render(d) {
      cpuDial(d.cpu.workloadPercent, d.cpu.availableCores + (d.cpu.availableCores === 1 ? ' logical CPU' : ' logical CPUs'), d.cpu.workloadScope);
      var memoryTotal = d.memory.workloadLimitBytes || d.memory.hostTotalBytes;
      memoryDial(ratio(d.memory.workloadUsedBytes, memoryTotal),
        bytes(d.memory.workloadUsedBytes) + ' / ' + bytes(memoryTotal), d.memory.scope);
      var next = [
        ['Host CPU', percent(d.cpu.hostPercent), d.cpu.name, d.cpu.hostPercent],
        ['App CPU', percent(d.cpu.workloadPercent), d.cpu.workloadScope + ' · ' + d.cpu.availableCores + ' cores', d.cpu.workloadPercent],
        ['Host RAM', bytes(d.memory.hostUsedBytes) + ' / ' + bytes(d.memory.hostTotalBytes), d.memory.hostNote, ratio(d.memory.hostUsedBytes, d.memory.hostTotalBytes)],
        ['App RAM', bytes(d.memory.workloadUsedBytes) + (d.memory.workloadLimitBytes ? ' / ' + bytes(d.memory.workloadLimitBytes) : ''), d.memory.scope, ratio(d.memory.workloadUsedBytes, d.memory.workloadLimitBytes)],
        ['Disk read', rate(d.io?.readBytesPerSecond, d.io), d.io?.scope, d.io?.readBytesPerSecond, 'trend'],
        ['Disk write', rate(d.io?.writeBytesPerSecond, d.io), d.io?.scope, d.io?.writeBytesPerSecond, 'trend'],
        ['Network in', rate(d.network?.receiveBytesPerSecond, d.network), d.network?.scope, d.network?.receiveBytesPerSecond, 'trend'],
        ['Network out', rate(d.network?.sendBytesPerSecond, d.network), d.network?.scope, d.network?.sendBytesPerSecond, 'trend'],
        ['Storage free', bytes(d.disk?.availableBytes), bytes(d.disk?.totalBytes) + ' total on data volume', ratio(d.disk?.availableBytes, d.disk?.totalBytes)]
      ];
      d.gpu.forEach(function (gpu) {
        var detail = gpu.unifiedMemory ? 'Unified memory' : [gpu.powerWatts != null && gpu.powerWatts + ' W',
          gpu.temperatureC != null && gpu.temperatureC + ' °C'].filter(Boolean).join(' · ');
        next.push([gpu.name, gpu.utilizationPercent == null ? 'Unavailable' : percent(gpu.utilizationPercent), detail, gpu.utilizationPercent],
          [gpu.unifiedMemory ? 'GPU shared RAM' : 'VRAM', bytes(gpu.usedBytes) + (gpu.unifiedMemory ? '' : ' / ' + bytes(gpu.totalBytes)),
            gpu.memoryControllerPercent == null ? '' : percent(gpu.memoryControllerPercent) + ' memory controller load',
            gpu.unifiedMemory ? null : ratio(gpu.usedBytes, gpu.totalBytes)]);
      });
      if (!d.gpu.length) next.push(['GPU / VRAM', 'Unavailable', 'GPU telemetry is unavailable on this host.']);
      next.forEach(function (entry, i) {
        if (!metrics[i] || metrics[i].name !== entry[0]) {
          metrics[i]?.row.remove();
          var row = element('div', grid);
          if (grid.children[i] !== row) grid.insertBefore(row, grid.children[i]);
          var label = element('dt', row, entry[0]);
          var value = element('dd', row);
          var graph = element('div', row);
          graph.className = entry[4] === 'trend' ? 'dashboard-resource-trend' : 'dashboard-resource-gauge';
          graph.setAttribute('aria-hidden', 'true');
          var bars = Array.from({ length: entry[4] === 'trend' ? 12 : 1 }, function () { return element('i', graph); });
          metrics[i] = { row: row, name: label.textContent, value: value, graph: graph, bars: bars, samples: [], at: null };
        }
        var cells = metrics[i];
        cells.value.textContent = entry[1];
        cells.row.title = entry[2] || '';
        var measurement = entry[3];
        cells.graph.hidden = !Number.isFinite(measurement);
        if (cells.graph.hidden) return;
        if (entry[4] === 'trend') {
          if (cells.at === d.at) return;
          cells.at = d.at;
          if (cells.samples.length === cells.bars.length) cells.samples.shift();
          cells.samples.push(measurement);
          var peak = Math.max(1, ...cells.samples);
          var empty = cells.bars.length - cells.samples.length;
          cells.bars.forEach(function (bar, index) {
            var sample = cells.samples[index - empty];
            bar.style.setProperty('--measurement', sample === undefined ? '0%' : (10 + 90 * sample / peak) + '%');
          });
        } else {
          cells.bars[0].style.setProperty('--measurement', Math.max(0, Math.min(measurement, 100)) + '%');
        }
      });
      while (metrics.length > next.length) metrics.pop().row.remove();
      sampled.textContent = d.scope + ' · sampled ' + new Date(d.at).toLocaleTimeString();
      totals.textContent = 'Since ' + new Date(d.totals.since).toLocaleDateString() + ' · ' + bytes(d.totals.readBytes) + ' read · ' +
        bytes(d.totals.writtenBytes) + ' written · ' + bytes(d.totals.receivedBytes) + ' received · ' + bytes(d.totals.sentBytes) + ' sent';
      var lines = [];
      if (d.io) lines.push('Disk counters · ' + bytes(d.io.readBytes) + ' read · ' + bytes(d.io.writtenBytes) + ' written');
      if (d.network) lines.push('Network counters · ' + bytes(d.network.receivedBytes) + ' received · ' + bytes(d.network.sentBytes) + ' sent');
      notes.replaceChildren();
      lines.concat(next.filter(function (entry) { return entry[2]; }).map(function (entry) { return entry[0] + ' · ' + entry[2]; }), d.notes || [])
        .forEach(function (line) { element('p', notes, line); });
    }
    function rate(value, source) { return value == null ? (source ? 'Sampling…' : 'Unavailable') : bytes(value) + '/s'; }
    var controller = new AbortController();
    async function update() {
      if (disposed || !isOpen() || !root.isConnected) return;
      if (!document.hidden && (!isVisible || isVisible())) {
        try {
          var response = await fetch('/api/resources', { signal: controller.signal });
          if (!response.ok) throw Error('Server measurements are unavailable.');
          var data = await response.json();
          if (disposed || !root.isConnected) return;
          render(data);
          error.textContent = '';
          onConnection?.('live');
        } catch (reason) {
          if (!disposed) {
            error.textContent = reason.message;
            onConnection?.('offline');
          }
        } finally {
          root.removeAttribute('aria-busy');
        }
      }
      if (!disposed) timer = setTimeout(update, 5000);
    }
    void update();
    return function () { disposed = true; clearTimeout(timer); controller.abort(); };
  }
  window.StreamResources = { mount: mount, bytes: bytes };
})();
