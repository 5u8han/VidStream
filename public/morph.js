(function () {
  'use strict';
  var controls = new WeakMap();
  var motionDisabled = matchMedia('(prefers-reduced-motion: reduce)');

  function duration() {
    var root = document.documentElement;
    if (motionDisabled.matches || root.matches('[data-glass-motion="none"], [data-effects="off"], [data-lightweight]')) return 0;
    var value = getComputedStyle(root).getPropertyValue('--glass-duration').trim();
    var amount = parseFloat(value);
    return Number.isFinite(amount) ? Math.max(0, amount * (value.endsWith('ms') ? 1 : 1000)) : 380;
  }

  function feedback(trigger) {
    var time = duration();
    var graphic = trigger?.querySelector('svg');
    if (!time || !graphic) return;
    var preset = document.documentElement.dataset.glassMotion;
    var initial = { opacity: .4, transform: preset === 'fade' ? 'none' : preset === 'slide' ? 'translateY(3px)' : 'scale(.72)' };
    graphic.animate([initial, { opacity: 1, transform: 'none' }], { duration: time, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }

  function mount(trigger, alignment = 'end') {
    if (controls.has(trigger)) return controls.get(trigger);
    var slot = document.createElement('div');
    slot.className = 'morph-slot';
    if (trigger.dataset.toolbarPart) {
      slot.dataset.toolbarPart = trigger.dataset.toolbarPart;
      delete trigger.dataset.toolbarPart;
    }
    var surface = document.createElement('div');
    surface.className = 'morph-surface';
    var head = document.createElement('div');
    head.className = 'morph-head';
    var extras = document.createElement('div');
    extras.className = 'morph-extras';
    extras.inert = true;
    trigger.before(slot);
    head.append(trigger);
    surface.append(extras);
    slot.append(head, surface);
    var content, options, timer, observer;

    function property(name, value) { surface.style.setProperty('--morph-' + name, value + 'px'); }
    function layout() {
      var anchor = head.getBoundingClientRect();
      var width = Math.min(options.width, document.documentElement.clientWidth - 16);
      var left = { start: anchor.left, center: anchor.left + (anchor.width - width) / 2, end: anchor.right - width }[alignment];
      left = Math.max(8, Math.min(left, document.documentElement.clientWidth - width - 8));
      var top = anchor.bottom + 5;
      property('top', top);
      property('width', width);
      property('left', left);
      property('origin', Math.max(0, Math.min(width, anchor.left + anchor.width / 2 - left)));
      var available = Math.max(36, innerHeight - top - 8);
      property('available', available);
      property('min-height', Math.min(options.minHeight, available));
    }
    function cleanup() {
      if (surface.classList.contains('open') || !surface.classList.contains('morph-active')) return;
      surface.classList.remove('morph-active');
      slot.classList.remove('morph-attached');
      window.dispatchEvent(new Event('stream:morph-change'));
    }
    function open(panel, width, minHeight = 0) {
      clearTimeout(timer);
      if (content && content !== panel) {
        content.classList.remove('morph-pane');
        content.remove();
      }
      options = { width: width, minHeight: minHeight };
      content = panel;
      content.classList.add('morph-pane');
      content.inert = false;
      surface.append(content);
      slot.classList.add('morph-attached');
      surface.classList.add('morph-active');
      layout();
      extras.inert = false;
      trigger.classList.add('morph-trigger');
      trigger.setAttribute('aria-expanded', 'true');
      void surface.offsetWidth;
      surface.classList.add('open');
      window.dispatchEvent(new Event('stream:morph-change'));
      observer?.disconnect();
      observer = new ResizeObserver(function () {
        if (surface.classList.contains('open')) layout();
      });
      observer.observe(content);
      observer.observe(head);
      window.addEventListener('resize', layout);
      window.addEventListener('stream:dock-layout', layout);
    }
    function close() {
      if (!surface.classList.contains('open')) return;
      trigger.setAttribute('aria-expanded', 'false');
      extras.inert = true;
      content.inert = true;
      surface.classList.remove('open');
      observer?.disconnect();
      window.removeEventListener('resize', layout);
      window.removeEventListener('stream:dock-layout', layout);
      var time = duration();
      if (time) timer = setTimeout(cleanup, time);
      else cleanup();
    }
    trigger.classList.add('morph-trigger');
    var controller = { slot: slot, surface: surface, extras: extras, open: open, close: close };
    controls.set(trigger, controller);
    return controller;
  }
  function disclosure(trigger, panel, width, onOpen) {
    var morph = mount(trigger);
    var expanded = false;
    trigger.setAttribute('aria-controls', panel.id);
    trigger.setAttribute('aria-expanded', 'false');
    function close(restoreFocus) {
      expanded = false;
      morph.close();
      document.removeEventListener('pointerdown', outside);
      morph.slot.removeEventListener('keydown', escape);
      window.removeEventListener('stream:dock-layout', visible);
      if (restoreFocus) trigger.focus({ preventScroll: true });
    }
    function outside(event) {
      if (!morph.slot.contains(event.target)) close(false);
    }
    function escape(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    }
    function visible() {
      if (!trigger.getClientRects().length) close(false);
    }
    trigger.addEventListener('click', function () {
      if (expanded) { close(true); return; }
      expanded = true;
      morph.open(panel, width);
      document.addEventListener('pointerdown', outside);
      morph.slot.addEventListener('keydown', escape);
      window.addEventListener('stream:dock-layout', visible);
      onOpen?.();
    });
    return morph;
  }
  window.StreamMorph = { mount: mount, disclosure: disclosure, duration: duration, feedback: feedback,
    get: function (trigger) { return controls.get(trigger); } };
})();
