(function () {
  'use strict';

  function mount(create, icon, formatTime, playback) {
    var root = create('div', { class: 'player-timeline', role: 'group', 'aria-label': 'Video playback controls', hidden: true });
    var play = create('button', { type: 'button', class: 'icon-btn' });
    var mute = create('button', { type: 'button', class: 'icon-btn player-timeline-mute' }, icon('volume'));
    var ruler = create('div', { class: 'player-timeline-ruler' });
    var range = create('input', { type: 'range', min: '0', max: '1', step: 'any', value: '0', tabindex: '0', 'aria-label': 'Playback timeline' });
    var elapsed = create('span', { class: 'player-timeline-time', 'aria-hidden': 'true' });
    var total = create('span', { class: 'player-timeline-time', 'aria-hidden': 'true' });
    ruler.appendChild(range);
    root.append(play, mute, elapsed, ruler, total);
    setAppearance('invisible');

    var video = null;
    var listeners;
    var standby = null;
    var preparation = null;
    var queued = null;
    var seekTimer = 0;
    var paintFrame = 0;
    var nextTransferAt = 0;
    var lastInput = 0;
    var standbyUnavailable = false;
    var audioVolume = 1;
    var retiring = null;
    var fadeFrame = 0;
    var fadeTimer = 0;
    var seekSeconds = 3;
    var loopVisual = 'fade';
    var loopAudible = false;
    var loopSound = 'boop';
    var loopCueTimer = 0;
    var loopAudio = null;
    var loopNoise = null;
    var loopVoice = null;
    var lastPlaybackTime = 0;
    var ignoreLoopUntil = 0;
    var directSeek = false;
    var transferInterval = 130;
    var settleDelay = 150;
    var audioPreroll = 70;

    function duration() {
      return Number.isFinite(video?.duration) && video.duration > 0 ? video.duration : 0;
    }

    function setAppearance(value) {
      root.dataset.appearance = value === 'visible' ? 'visible' : 'invisible';
    }

    function setSeekSeconds(seconds) {
      seekSeconds = Number.isFinite(seconds) ? Math.max(.25, Math.min(15, seconds)) : 3;
    }

    function clearLoopCue() {
      clearTimeout(loopCueTimer);
      loopCueTimer = 0;
      delete root.dataset.loopCue;
    }

    function setLoopFeedback(options = {}) {
      if (['swipe', 'swoosh', 'fade', 'none'].includes(options.visual) && loopVisual !== options.visual) {
        loopVisual = options.visual;
        clearLoopCue();
      }
      if (['boop', 'pop', 'swoosh'].includes(options.sound) && loopSound !== options.sound) {
        loopSound = options.sound;
        stopLoopSound();
      }
      if (typeof options.audible !== 'boolean') return;
      loopAudible = options.audible;
      if (loopAudible && navigator.userActivation?.isActive) unlockLoopAudio();
      if (!loopAudible && loopAudio) {
        stopLoopSound();
        void loopAudio.close().catch(function () {});
        loopAudio = loopNoise = null;
      }
    }

    function setLoopCue(enabled) {
      setLoopFeedback({ visual: enabled ? 'fade' : 'none' });
    }

    function unlockLoopAudio() {
      if (!loopAudible || loopAudio?.state === 'running') return;
      var Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      try {
        loopAudio ||= new Audio();
        void loopAudio.resume().catch(function () {});
      } catch (_) {}
    }

    function unlockOnInput(event) {
      if (event.isTrusted && !event.repeat) unlockLoopAudio();
    }

    ['click', 'keydown', 'touchend'].forEach(function (event) {
      document.addEventListener(event, unlockOnInput, { capture: true, passive: true });
    });
    document.addEventListener('change', unlockOnInput);

    function stopLoopSound() {
      if (!loopVoice) return;
      loopVoice.stop();
      loopVoice = null;
    }

    function playLoopSound(loopInterval) {
      if (!loopAudible || loopAudio?.state !== 'running' || video.muted || !audioVolume) return;
      var length = Math.min(loopSound === 'swoosh' ? .18 : loopSound === 'pop' ? .06 : .13, loopInterval * .72 / 1000);
      if (length < .02) return;
      stopLoopSound();
      var now = loopAudio.currentTime;
      var end = now + length;
      var output = loopAudio.createGain();
      var source, filter;
      if (loopSound === 'swoosh') {
        if (!loopNoise) {
          loopNoise = loopAudio.createBuffer(1, Math.ceil(loopAudio.sampleRate * .18), loopAudio.sampleRate);
          var samples = loopNoise.getChannelData(0);
          for (var i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        }
        source = loopAudio.createBufferSource();
        source.buffer = loopNoise;
        filter = loopAudio.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(520, now);
        filter.frequency.exponentialRampToValueAtTime(2400, end);
        source.connect(filter).connect(output);
      } else {
        source = loopAudio.createOscillator();
        source.type = loopSound === 'pop' ? 'triangle' : 'sine';
        source.frequency.setValueAtTime(loopSound === 'pop' ? 380 : 640, now);
        source.frequency.exponentialRampToValueAtTime(loopSound === 'pop' ? 105 : 300, end);
        source.connect(output);
      }
      var gain = Math.max(.001, audioVolume * (loopSound === 'swoosh' ? .17 : .09));
      output.gain.setValueAtTime(.0001, now);
      output.gain.linearRampToValueAtTime(gain, now + Math.min(.024, length / 3));
      output.gain.exponentialRampToValueAtTime(.0001, end);
      output.connect(loopAudio.destination);
      source.onended = function () {
        if (loopVoice === source) loopVoice = null;
        source.disconnect();
        filter?.disconnect();
        output.disconnect();
      };
      loopVoice = source;
      source.start(now);
      source.stop(end);
    }

    function loopFeedbackEnabled() {
      return loopVisual !== 'none' || loopAudible;
    }

    function observePlaybackTime() {
      if (loopFeedbackEnabled() && video.loop && !video.seeking && !video.paused) lastPlaybackTime = video.currentTime;
    }

    function checkNaturalLoop() {
      var previousTime = lastPlaybackTime;
      lastPlaybackTime = 0;
      var now = performance.now();
      if (!loopFeedbackEnabled() || !video.loop || video.paused || directSeek || preparation || queued !== null ||
          document.hidden || stagingBlocked(video) || video.ontimeupdate || video.currentTime > .02 || now < ignoreLoopUntil) return;
      var length = duration();
      var played = video.played;
      var sampleWindow = Math.max(.3, .35 * video.playbackRate);
      if (!length || !played.length || played.end(played.length - 1) < length - .02 ||
          (length > sampleWindow && previousTime < length - sampleWindow)) return;
      var loopInterval = 1000 * length / Math.max(.1, video.playbackRate);
      playLoopSound(loopInterval);
      if (loopVisual === 'none' || loopCueTimer) return;
      var cueDuration = Math.min(700, loopInterval * .6);
      root.parentElement.style.setProperty('--loop-cue-duration', cueDuration + 'ms');
      root.parentElement.style.setProperty('--loop-cue-strength', String(Math.min(.9, loopInterval / 440)));
      root.dataset.loopCue = loopVisual;
      loopCueTimer = setTimeout(clearLoopCue, cueDuration);
    }

    function stepSize() {
      return Math.min(seekSeconds, duration() / 5);
    }

    function stagingBlocked(media) {
      return media.webkitDisplayingFullscreen || playback.stagingBlocked?.(media);
    }

    function paintPosition() {
      var length = duration();
      var time = queued ?? preparation?.time ?? video?.currentTime ?? 0;
      range.disabled = !length;
      range.max = String(length || 1);
      range.value = String(time);
      var timeText = formatTime(Math.floor(time));
      var durationText = length ? formatTime(length) : '–:––';
      range.setAttribute('aria-valuetext', timeText + ' of ' + durationText);
      elapsed.textContent = timeText;
      total.textContent = durationText;
      ruler.style.setProperty('--played', (length ? time / length * 100 : 0) + '%');
      var buffered = 0;
      for (var i = 0; length && i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= time && video.buffered.end(i) >= time) {
          buffered = video.buffered.end(i);
          break;
        }
      }
      ruler.style.setProperty('--buffered', (length ? buffered / length * 100 : 0) + '%');
    }

    function refreshPosition() {
      if (paintFrame) return;
      paintFrame = requestAnimationFrame(function () {
        paintFrame = 0;
        paintPosition();
      });
    }

    function paintAudio(muted, volume) {
      audioVolume = volume;
      var label = muted ? 'Unmute video' : 'Mute video';
      mute.title = label + ' (M)';
      mute.setAttribute('aria-label', label);
      mute.classList.toggle('is-muted', muted);
      if (muted || !volume) {
        stopRetiringAudio();
        stopLoopSound();
      }
    }

    function paintPlayback() {
      var paused = !video || video.paused || video.ended;
      var label = paused ? 'Play video' : 'Pause video';
      play.title = label + ' (Space)';
      play.setAttribute('aria-label', label);
      if (play.dataset.paused !== String(paused)) {
        play.dataset.paused = String(paused);
        play.innerHTML = icon(paused ? 'play' : 'pause');
      }
      playback.state?.(paused);
    }

    function targetTime() {
      return queued ?? preparation?.time ?? video.currentTime;
    }

    function resetStandby() {
      if (!standby) return;
      standby.pause();
      standby.removeAttribute('src');
      standby.load();
      standby.remove();
      standby = null;
    }

    function scheduleSeek(delay) {
      if (seekTimer || queued === null || preparation || retiring) return;
      seekTimer = setTimeout(function () {
        seekTimer = 0;
        flushSeek();
      }, delay);
    }

    function stopRetiringAudio() {
      if (!retiring) return;
      cancelAnimationFrame(fadeFrame);
      clearTimeout(fadeTimer);
      var previous = retiring;
      retiring = null;
      previous.muted = true;
      previous.pause();
      playback.retire(previous);
      scheduleSeek(0);
    }

    function fadePreviousAudio(previous, volume) {
      retiring = previous;
      var start = performance.now();
      fadeTimer = setTimeout(stopRetiringAudio, 210);
      function fade(now) {
        var amount = Math.max(0, Math.min(1, (now - start - 120) / 90));
        if (amount === 1) {
          stopRetiringAudio();
          return;
        }
        previous.volume = Math.min(volume, audioVolume * .45) * (1 - amount);
        fadeFrame = requestAnimationFrame(fade);
      }
      fadeFrame = requestAnimationFrame(fade);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopRetiringAudio();
        stopLoopSound();
        clearLoopCue();
        lastPlaybackTime = 0;
      }
    });

    function clearPreparation(request) {
      clearTimeout(request.timeout);
      clearTimeout(request.preroll);
      request.listeners.abort();
    }

    function pauseSeek() {
      stopRetiringAudio();
      stopLoopSound();
      clearLoopCue();
      lastPlaybackTime = 0;
      if (!preparation) return;
      var request = preparation;
      preparation = null;
      clearPreparation(request);
      request.player.muted = true;
      request.player.pause();
      queued ??= request.time;
      scheduleSeek(0);
    }

    function finishPreparation(request, future) {
      clearPreparation(request);
      if (preparation !== request) return;
      preparation = null;
      var previous = video;
      if (!future || previous !== request.previous || previous.paused ||
          previous.src !== request.source || stagingBlocked(previous)) {
        request.player.muted = true;
        request.player.pause();
        queued ??= request.time;
        standbyUnavailable ||= !future;
        if (standbyUnavailable) resetStandby();
        scheduleSeek(0);
        refreshPosition();
        return;
      }

      future.style.cssText = previous.style.cssText;
      future.defaultPlaybackRate = previous.defaultPlaybackRate;
      future.playbackRate = previous.playbackRate;
      future.loop = previous.loop;
      future.poster = previous.poster;
      future.dataset.sourceKind = previous.dataset.sourceKind;
      future._streamItem = previous._streamItem;
      var tailVolume = Math.min(.45, previous.volume * .45);
      var overlap = !future.muted && !previous.muted && future.volume > 0 && future.volume <= .001 && tailVolume > 0;
      future.classList.remove('player-cue');
      future.removeAttribute('aria-hidden');
      previous.classList.add('player-cue');
      previous.setAttribute('aria-hidden', 'true');
      if (overlap) {
        previous.volume = tailVolume;
        fadePreviousAudio(previous, tailVolume);
      } else {
        previous.muted = true;
        previous.pause();
        playback.retire(previous);
      }
      standby = previous;
      watchMedia(future);
      playback.promote(future);
      nextTransferAt = performance.now() + transferInterval;
      scheduleSeek(transferInterval);
    }

    function prepareSeek(time) {
      if (!standby) {
        standby = document.createElement('video');
        standby.playsInline = true;
        standby.preload = 'auto';
        standby.className = 'player-cue';
        standby.setAttribute('aria-hidden', 'true');
        video.after(standby);
      }
      var candidate = standby;
      var source = video.src;
      var request = preparation = {
        previous: video, player: candidate, source: source, time: time, listeners: new AbortController()
      };
      var options = { signal: request.listeners.signal };
      var sought = false;
      var starting = false;
      candidate.loop = false;
      candidate.muted = true;
      candidate.volume = Math.min(video.volume, .001);
      candidate.playbackRate = video.playbackRate;

      function ready() {
        if (preparation !== request || candidate.readyState < 1) return;
        if (!sought) {
          sought = true;
          candidate.currentTime = Math.min(time, Math.max(0, candidate.duration - .05));
        }
        if (starting || candidate.seeking || candidate.readyState < 3) return;
        starting = true;
        candidate.play().then(function () {
          if (preparation !== request) return;
          candidate.muted = request.previous.muted;
          return candidate.play().then(function () {
            if (preparation !== request) return;
            if (!candidate.muted && candidate.volume > 0 && candidate.volume <= .001) {
              request.preroll = setTimeout(function () { finishPreparation(request, candidate); }, audioPreroll);
            } else finishPreparation(request, candidate);
          });
        }).catch(function () { finishPreparation(request, null); });
      }

      ['loadedmetadata', 'seeked', 'canplay'].forEach(function (event) {
        candidate.addEventListener(event, ready, options);
      });
      candidate.addEventListener('error', function () { finishPreparation(request, null); }, options);
      request.timeout = setTimeout(function () { finishPreparation(request, null); }, 6000);
      if (candidate.src !== source) candidate.src = source;
      else ready();
    }

    function flushSeek() {
      var length = duration();
      if (!length || queued === null || preparation) return;
      var blocked = stagingBlocked(video);
      if (video.paused || video.ended || blocked || video.ontimeupdate ||
          !video.src || standbyUnavailable) {
        if (video.seeking) return;
        var remaining = settleDelay - (performance.now() - lastInput);
        if ((standbyUnavailable || blocked) && !video.paused && remaining > 0) {
          scheduleSeek(remaining);
          return;
        }
        var time = queued;
        queued = null;
        video.currentTime = Math.min(length, time);
        directSeek = video.seeking;
        ignoreLoopUntil = performance.now() + 250;
        refreshPosition();
        return;
      }
      var wait = nextTransferAt - performance.now();
      if (wait > 0) {
        scheduleSeek(wait);
        return;
      }
      var target = queued;
      queued = null;
      prepareSeek(target);
    }

    function seekTo(time) {
      var length = duration();
      if (!length) return;
      if (loopCueTimer) clearLoopCue();
      stopLoopSound();
      queued = Math.max(0, Math.min(length, time));
      lastInput = performance.now();
      refreshPosition();
      scheduleSeek(0);
    }

    function seekStep(direction) {
      if (!video) return false;
      seekTo(targetTime() + direction * stepSize());
      return true;
    }

    function togglePlayback() {
      if (!video) return;
      var active = video;
      if (active.paused || active.ended) {
        active.play().catch(function () {
          if (video === active) playback.failed();
        });
      } else {
        stopRetiringAudio();
        active.pause();
      }
    }

    play.onclick = togglePlayback;
    mute.onclick = playback.toggleMute;
    range.oninput = function () { seekTo(Number(range.value)); };
    range.addEventListener('pointerdown', function () { root.dataset.inputKind = 'pointer'; });
    range.addEventListener('focusout', function () { delete root.dataset.inputKind; });
    range.addEventListener('keydown', function (event) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      root.dataset.inputKind = 'keyboard';
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        seekStep(event.key === 'ArrowLeft' ? -1 : 1);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        playback.changeVolume(event.key === 'ArrowUp' ? 1 : -1);
      } else if (event.key === ' ') {
        event.preventDefault();
        if (!event.repeat) togglePlayback();
      }
    });
    ruler.addEventListener('wheel', function (event) {
      if (!duration() || event.ctrlKey || event.metaKey) return;
      var delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      if (document.activeElement === range) root.dataset.inputKind = 'pointer';
      if (event.deltaMode === 1) delta *= 16;
      if (event.deltaMode === 2) delta *= 100;
      var step = Math.max(-1, Math.min(1, delta / 100)) * Math.min(3, duration() / 5);
      seekTo(targetTime() + step);
    }, { passive: false });

    function watchMedia(media) {
      listeners?.abort();
      if (video && media && video !== media) ignoreLoopUntil = performance.now() + 250;
      video = media;
      directSeek = false;
      lastPlaybackTime = 0;
      root.hidden = !media;
      if (!media) { paintPlayback(); return; }
      listeners = new AbortController();
      ['loadedmetadata', 'durationchange', 'timeupdate', 'progress', 'seeked', 'emptied'].forEach(function (event) {
        media.addEventListener(event, refreshPosition, { signal: listeners.signal });
      });
      media.addEventListener('timeupdate', observePlaybackTime, { signal: listeners.signal });
      media.addEventListener('seeking', checkNaturalLoop, { signal: listeners.signal });
      media.addEventListener('seeked', function () { directSeek = false; scheduleSeek(0); }, { signal: listeners.signal });
      media.addEventListener('emptied', function () {
        lastPlaybackTime = 0;
        directSeek = false;
        clearLoopCue();
        stopLoopSound();
      }, { signal: listeners.signal });
      media.addEventListener('pause', pauseSeek, { signal: listeners.signal });
      ['play', 'pause', 'ended', 'emptied'].forEach(function (event) {
        media.addEventListener(event, paintPlayback, { signal: listeners.signal });
      });
      paintPosition();
      paintPlayback();
    }

    function setMedia(media) {
      if (preparation) {
        clearPreparation(preparation);
        preparation = null;
      }
      clearTimeout(seekTimer);
      cancelAnimationFrame(paintFrame);
      seekTimer = paintFrame = nextTransferAt = 0;
      queued = null;
      standbyUnavailable = false;
      ignoreLoopUntil = 0;
      clearLoopCue();
      delete root.dataset.inputKind;
      stopRetiringAudio();
      stopLoopSound();
      resetStandby();
      watchMedia(media);
    }

    return { root: root, setMedia: setMedia, setAppearance: setAppearance, setLoopCue: setLoopCue,
      setLoopFeedback: setLoopFeedback, setSeekSeconds: setSeekSeconds,
      seekStep: seekStep, togglePlayback: togglePlayback, paintAudio: paintAudio };
  }

  window.StreamPlayerTimeline = { mount: mount };
})();
