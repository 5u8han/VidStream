(function () {
  'use strict';

  var key = 'stream-glass-appearance';
  var root = document.documentElement;
  var dark = matchMedia('(prefers-color-scheme: dark)');
  var ranges = {
    transparency: [0, 85],
    glare: [0, 100],
    frost: [0, 24],
    refraction: [0, 100],
    speed: [50, 200]
  };
  var choices = {
    theme: ['light', 'dark', 'system'],
    palette: ['original', 'storm', 'dune', 'polar'],
    motion: ['spring', 'fade', 'slide', 'none'],
    logo: ['turn', 'flare', 'ripple', 'none']
  };

  function defaults(theme) {
    return { version: 1, theme: theme, palette: 'original', glass: true, transparency: resolvedTheme(theme) === 'light' ? 32 : 43,
      glare: 36, frost: 13, refraction: 46, motion: 'spring', speed: 100, logo: 'flare' };
  }

  function resolvedTheme(theme) {
    return theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme;
  }

  function validate(value) {
    if (!value || Array.isArray(value) || value.version !== 1 || typeof value.glass !== 'boolean') throw Error('Choose a VidStream appearance profile (version 1).');
    var result = { version: 1, glass: value.glass };
    Object.keys(choices).forEach(function (name) {
      var option = name === 'palette' && value.palette === undefined ? 'original' : value[name];
      if (!choices[name].includes(option)) throw Error('Unsupported appearance value: ' + name + '.');
      result[name] = option;
    });
    Object.keys(ranges).forEach(function (name) {
      var limits = ranges[name];
      if (!Number.isInteger(value[name]) || value[name] < limits[0] || value[name] > limits[1]) throw Error('Appearance value out of range: ' + name + '.');
      result[name] = value[name];
    });
    return result;
  }

  function initial() {
    try { var saved = localStorage.getItem(key); if (saved) return validate(JSON.parse(saved)); } catch (_) {}
    var theme = root.dataset.theme;
    return defaults(theme ? (['light-table', 'contact-sheet'].includes(theme) ? 'light' : 'dark') : 'system');
  }

  function apply(profile) {
    var theme = resolvedTheme(profile.theme);
    var changed = theme !== root.dataset.glassTheme || profile.palette !== root.dataset.glassPalette;
    root.dataset.theme = theme === 'dark' ? 'darkroom' : 'light-table';
    root.dataset.glassTheme = theme;
    root.dataset.glassPalette = profile.palette;
    root.dataset.glassOn = String(profile.glass);
    root.dataset.glassMotion = profile.motion;
    root.dataset.glassLogo = profile.logo;
    root.style.setProperty('--glass-opacity', (100 - profile.transparency) + '%');
    root.style.setProperty('--glass-frost', profile.frost + 'px');
    root.style.setProperty('--glass-glare', profile.glare + '%');
    root.style.setProperty('--glass-refraction', profile.refraction + '%');
    root.style.setProperty('--glass-duration', Math.round(38000 / profile.speed) + 'ms');
    if (changed) window.dispatchEvent(new Event('stream:appearance-change'));
  }

  var profile = initial();
  apply(profile);
  dark.addEventListener('change', function () { if (profile.theme === 'system') apply(profile); });

  function save(next) {
    profile = validate(next);
    apply(profile);
    try { localStorage.setItem(key, JSON.stringify(profile)); return true; }
    catch (_) { return false; }
  }

  function element(parent, type, content, className) {
    var node = document.createElement(type);
    if (content) node.textContent = content;
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  }

  function mount(parent) {
    var surface = element(parent, 'section', '', 'settings-card glass-appearance');
    element(surface, 'h3', 'Appearance');
    var layout = element(surface, 'div', '', 'glass-appearance-grid');
    var optics = element(layout, 'div');
    var motion = element(layout, 'div');
    var refresh = [];
    var notice = element(surface, 'p', '', 'settings-status');
    notice.setAttribute('role', 'status');

    function update(next, message) {
      var persisted = save(next);
      refresh.forEach(function (paint) { paint(); });
      notice.textContent = persisted ? (message || '') : 'Applied for this tab. Browser storage is unavailable.';
    }
    function set(name, value) {
      update(Object.assign({}, profile, { [name]: value }));
    }
    function select(group, name, label, labels) {
      var row = element(group, 'label', '', 'glass-field');
      element(row, 'span', label);
      var input = element(row, 'select');
      choices[name].forEach(function (value, index) { input.add(new Option(labels[index], value)); });
      input.onchange = function () { set(name, input.value); };
      refresh.push(function () { input.value = profile[name]; });
    }
    function slider(group, name, label, unit) {
      var row = element(group, 'label', '', 'glass-field glass-field-slider');
      element(row, 'span', label);
      var output = element(row, 'output');
      output.setAttribute('aria-hidden', 'true');
      var input = element(row, 'input');
      input.type = 'range';
      input.min = ranges[name][0];
      input.max = ranges[name][1];
      input.setAttribute('aria-label', label);
      input.oninput = function () { set(name, Number(input.value)); };
      refresh.push(function () {
        input.value = profile[name];
        output.value = profile[name] + unit;
        input.setAttribute('aria-valuetext', output.value);
        input.disabled = group === optics && !profile.glass;
      });
    }
    select(optics, 'theme', 'Base theme', ['Light', 'Dark', 'System']);
    select(optics, 'palette', 'Color palette', ['Original', 'Storm · Orange', 'Dune · Yellow', 'Polar · Red']);
    var glass = element(optics, 'label', 'Glass surfaces', 'glass-field');
    var checkbox = element(glass, 'input');
    checkbox.type = 'checkbox';
    checkbox.onchange = function () { set('glass', checkbox.checked); };
    refresh.push(function () { checkbox.checked = profile.glass; });
    slider(optics, 'transparency', 'Transparency', '%');
    slider(optics, 'glare', 'Glare', '%');
    slider(optics, 'frost', 'Frost', ' px');
    slider(optics, 'refraction', 'Light refraction', '%');
    select(motion, 'motion', 'Menu animation', ['Spring', 'Fade', 'Slide', 'None']);
    slider(motion, 'speed', 'Animation speed', '%');
    select(motion, 'logo', 'Logo hover', ['Turn', 'Flare', 'Ripple', 'None']);
    var preview = element(motion, 'button', '', 'glass-logo-preview settings-small-button');
    preview.type = 'button';
    var logo = document.querySelector('.reference-mark')?.cloneNode(true);
    if (logo) preview.append(logo);
    preview.append(document.createTextNode('Preview logo'));
    preview.onclick = function () {
      preview.getAnimations({ subtree: true }).forEach(function (animation) {
        if (animation.animationName?.startsWith('glass-logo')) animation.cancel();
      });
      preview.classList.remove('glass-preview-active');
      void preview.offsetWidth;
      preview.classList.add('glass-preview-active');
    };
    preview.addEventListener('animationend', function () { preview.classList.remove('glass-preview-active'); });
    var example = element(motion, 'p', '', 'settings-footnote');
    var logoExamples = {
      turn: 'The logo tilts and settles back into place.',
      flare: 'The edges briefly brighten as the logo lifts.',
      ripple: 'A soft ring spreads outward from the logo.',
      none: 'The logo stays still.'
    };
    refresh.push(function () { example.textContent = logoExamples[profile.logo]; });

    var actions = element(surface, 'div', '', 'glass-profile-actions');
    var exportButton = element(actions, 'button', 'Export profile', 'settings-small-button');
    exportButton.type = 'button';
    exportButton.onclick = function () {
      var url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2) + '\n'], { type: 'application/json' }));
      var link = document.createElement('a');
      link.download = 'vidstream-appearance.json';
      link.href = url;
      link.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    };
    var importButton = element(actions, 'button', 'Import profile', 'settings-small-button');
    importButton.type = 'button';
    var file = element(actions, 'input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    importButton.onclick = function () { file.click(); };
    file.onchange = async function () {
      var selected = file.files[0];
      file.value = '';
      if (!selected) return;
      try {
        if (selected.size > 8192) throw Error('Appearance profiles must be smaller than 8 KB.');
        var next = validate(JSON.parse(await selected.text()));
        update(next, 'Appearance profile imported.');
      } catch (error) {
        notice.textContent = error instanceof SyntaxError ? 'This file is not valid appearance JSON.' : error.message;
      }
    };
    var reset = element(actions, 'button', 'Reset appearance', 'settings-small-button');
    reset.type = 'button';
    reset.onclick = function () { update(defaults(profile.theme), 'Appearance restored to its defaults.'); };
    refresh.forEach(function (paint) { paint(); });
  }

  window.StreamAppearance = { mount: mount };
})();
