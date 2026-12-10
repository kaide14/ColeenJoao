import { wedding } from "./site-config.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config.js";

const byId = (id) => document.getElementById(id);
const setText = (selector, value) => {
  document.querySelectorAll(selector).forEach((element) => {
    element.textContent = value;
  });
};

function isPlaceholder(value) {
  return !value || /announced|to be added|placeholder/i.test(value);
}

function renderWeddingDetails() {
  setText("[data-wedding-date]", wedding.dateLabel);
  setText("[data-ceremony-venue]", wedding.ceremony.venue);
  setText("[data-ceremony-time]", wedding.ceremony.time);
  setText("[data-ceremony-address]", wedding.ceremony.address);
  setText("[data-reception-venue]", wedding.reception.venue);
  setText("[data-reception-time]", wedding.reception.time);
  setText("[data-reception-address]", wedding.reception.address);

  const mapLinks = [
    { selector: "[data-ceremony-map]", venue: wedding.ceremony },
    { selector: "[data-reception-map]", venue: wedding.reception }
  ];

  mapLinks.forEach(({ selector, venue }) => {
    const link = document.querySelector(selector);
    if (!link || isPlaceholder(venue.mapQuery)) return;
    link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.mapQuery)}`;
    link.hidden = false;
  });
}

function startCountdown() {
  const target = new Date(wedding.date).getTime();
  const units = {
    days: byId("countdown-days"),
    hours: byId("countdown-hours"),
    minutes: byId("countdown-minutes"),
    seconds: byId("countdown-seconds")
  };
  const caption = byId("countdown-caption");

  if (!Number.isFinite(target)) {
    caption.textContent = "Wedding date to be confirmed";
    return;
  }

  const update = () => {
    const remaining = target - Date.now();
    if (remaining <= 0) {
      Object.values(units).forEach((element) => { element.textContent = "00"; });
      caption.textContent = "Today is the day";
      return;
    }

    const seconds = Math.floor(remaining / 1000);
    units.days.textContent = String(Math.floor(seconds / 86400)).padStart(3, "0");
    units.hours.textContent = String(Math.floor((seconds % 86400) / 3600)).padStart(2, "0");
    units.minutes.textContent = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
    units.seconds.textContent = String(seconds % 60).padStart(2, "0");
  };

  update();
  window.setInterval(update, 1000);
}

async function playEnvelopeOpeningSound() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return;

  const audioContext = new AudioContextConstructor();
  await audioContext.resume();
  const duration = 0.58;
  const buffer = audioContext.createBuffer(1, Math.ceil(audioContext.sampleRate * duration), audioContext.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index += 1) {
    const progress = index / samples.length;
    samples[index] = (Math.random() * 2 - 1) * Math.sin(Math.PI * progress);
  }

  const source = audioContext.createBufferSource();
  const filter = audioContext.createBiquadFilter();
  const gain = audioContext.createGain();
  const startTime = audioContext.currentTime;
  const chimeNotes = [523.25, 659.25, 783.99];
  let soundsRemaining = chimeNotes.length + 1;
  const closeWhenFinished = () => {
    soundsRemaining -= 1;
    if (soundsRemaining === 0) audioContext.close();
  };

  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1050, startTime);
  filter.Q.setValueAtTime(0.7, startTime);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(0.055, startTime + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(audioContext.destination);
  source.addEventListener("ended", closeWhenFinished, { once: true });
  source.start(startTime);
  source.stop(startTime + duration);

  chimeNotes.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const chimeGain = audioContext.createGain();
    const noteStart = startTime + index * 0.1;
    const noteEnd = noteStart + 1.15;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, noteStart);
    oscillator.detune.setValueAtTime((index - 1) * 2, noteStart);
    chimeGain.gain.setValueAtTime(0.0001, noteStart);
    chimeGain.gain.linearRampToValueAtTime(0.022, noteStart + 0.025);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);
    oscillator.connect(chimeGain);
    chimeGain.connect(audioContext.destination);
    oscillator.addEventListener("ended", closeWhenFinished, { once: true });
    oscillator.start(noteStart);
    oscillator.stop(noteEnd);
  });
}

function setupEnvelopeOpening() {
  const scene = byId("opening-scene");
  if (!scene) return;
  const seal = byId("open-envelope");
  const navigationEntry = performance.getEntriesByType("navigation")[0];

  if (navigationEntry?.type === "reload") {
    history.scrollRestoration = "manual";
    const resetToEnvelope = () => {
      history.replaceState(history.state, "", `${window.location.pathname}${window.location.search}`);
      window.scrollTo(0, 0);
    };
    resetToEnvelope();
    window.addEventListener("pageshow", resetToEnvelope, { once: true });
  }

  const open = (moveFocus = true) => {
    scene.classList.add("is-open");
    document.documentElement.classList.remove("envelope-locked");
    seal.disabled = true;
    seal.setAttribute("aria-expanded", "true");
    seal.setAttribute("aria-label", "Invitation opened");
    if (moveFocus) byId("main").focus({ preventScroll: true });
  };

  const openForSectionLink = () => {
    const target = byId(window.location.hash.slice(1));
    if (!target || scene.contains(target)) return;
    open(false);
  };

  openForSectionLink();
  window.addEventListener("hashchange", openForSectionLink);

  seal.addEventListener("click", () => {
    const sound = playEnvelopeOpeningSound();
    open();
    sound.catch((error) => console.error("Could not play the envelope opening sound.", error));
  });
}

function setupMusicPlayer() {
  const trackTitle = "This I Promise You";
  const button = byId("music-toggle");
  const playButton = byId("music-play");
  const audio = byId("wedding-song");
  const status = byId("music-status");
  const stage = button?.closest(".vinyl-stage");
  const progress = byId("song-progress");
  const currentTime = byId("song-current-time");
  const duration = byId("song-duration");
  const volume = byId("song-volume");
  if (!button || !playButton || !audio || !status || !stage || !progress || !currentTime || !duration || !volume) return;
  let playbackAudioContext = null;
  let playbackVolume = null;

  const formatTime = (seconds) => {
    if (!Number.isFinite(seconds)) return "0:00";
    const wholeSeconds = Math.floor(Math.max(0, seconds));
    return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
  };

  const updateProgress = () => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
      progress.disabled = true;
      progress.max = "0";
      progress.value = "0";
      currentTime.textContent = "0:00";
      duration.textContent = "0:00";
      progress.style.setProperty("--range-progress", "0%");
      return;
    }

    progress.disabled = false;
    progress.max = String(audio.duration);
    progress.value = String(audio.currentTime);
    currentTime.textContent = formatTime(audio.currentTime);
    duration.textContent = formatTime(audio.duration);
    progress.style.setProperty("--range-progress", `${(audio.currentTime / audio.duration) * 100}%`);
  };

  const updatePlaybackState = (isPlaying, message) => {
    button.classList.toggle("is-playing", isPlaying);
    playButton.classList.toggle("is-playing", isPlaying);
    stage.classList.toggle("is-playing", isPlaying);
    button.setAttribute("aria-pressed", String(isPlaying));
    button.setAttribute("aria-label", `${isPlaying ? "Pause" : "Play"} ${trackTitle}`);
    playButton.setAttribute("aria-pressed", String(isPlaying));
    playButton.setAttribute("aria-label", `${isPlaying ? "Pause" : "Play"} ${trackTitle}`);
    status.textContent = message;
  };

  const ensurePlaybackAudioGraph = () => {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return false;
    if (playbackVolume) return true;

    playbackAudioContext = new AudioContextConstructor();
    const source = playbackAudioContext.createMediaElementSource(audio);
    playbackVolume = playbackAudioContext.createGain();
    source.connect(playbackVolume);
    playbackVolume.connect(playbackAudioContext.destination);
    playbackVolume.gain.value = Number(volume.value);
    audio.volume = 1;
    return true;
  };

  const setVolume = (level) => {
    if (ensurePlaybackAudioGraph()) {
      playbackVolume.gain.value = level;
      audio.volume = 1;
    } else {
      audio.volume = level;
    }
  };

  audio.volume = Number(volume.value);
  volume.style.setProperty("--range-progress", `${Number(volume.value) * 100}%`);
  volume.addEventListener("input", () => {
    const level = Number(volume.value);
    try {
      setVolume(level);
    } catch (error) {
      status.textContent = error instanceof Error ? `Volume control unavailable: ${error.message}` : "Volume control unavailable.";
      return;
    }
    volume.style.setProperty("--range-progress", `${level * 100}%`);
  });

  progress.addEventListener("input", () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = Number(progress.value);
  });

  const togglePlayback = async () => {
    if (!audio.paused) {
      audio.pause();
      return;
    }

    if (audio.ended) audio.currentTime = 0;
    try {
      if (ensurePlaybackAudioGraph() && playbackAudioContext.state === "suspended") {
        await playbackAudioContext.resume();
      }
      await audio.play();
    } catch (error) {
      updatePlaybackState(false, error instanceof Error ? `Could not play the song: ${error.message}` : "Could not play the song.");
    }
  };

  button.addEventListener("click", togglePlayback);
  playButton.addEventListener("click", togglePlayback);

  audio.addEventListener("play", () => updatePlaybackState(true, ""));
  audio.addEventListener("pause", () => {
    if (!audio.ended) updatePlaybackState(false, "");
  });
  audio.addEventListener("ended", () => {
    updatePlaybackState(false, "Song finished. Tap play to listen again.");
    updateProgress();
  });
  audio.addEventListener("loadedmetadata", updateProgress);
  audio.addEventListener("durationchange", updateProgress);
  audio.addEventListener("timeupdate", updateProgress);
  audio.addEventListener("error", () => updatePlaybackState(false, "The audio file could not be loaded."));
}

function setupRevealAnimations() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    items.forEach((item) => item.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      entry.target.classList.toggle("is-visible", entry.isIntersecting);
    });
  }, { threshold: 0.12 });
  items.forEach((item) => observer.observe(item));
}

function setupScrollUtilities() {
  const topButton = byId("scroll-top-button");
  const progressRing = byId("scroll-progress-ring-value");
  if (!topButton || !progressRing) return;
  const ringCircumference = 2 * Math.PI * 21;

  const updateScrollState = () => {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const scrollTop = Math.max(window.scrollY, document.documentElement.scrollTop);
    const percentage = scrollableHeight > 0 ? Math.min(100, Math.round((scrollTop / scrollableHeight) * 100)) : 0;
    progressRing.style.strokeDashoffset = String(ringCircumference * (1 - percentage / 100));

    const showTopButton = scrollTop > 400 && !document.documentElement.classList.contains("envelope-locked");
    topButton.classList.toggle("is-visible", showTopButton);
    topButton.setAttribute("aria-hidden", String(!showTopButton));
    topButton.tabIndex = showTopButton ? 0 : -1;
  };

  let updateScheduled = false;
  const scheduleUpdate = () => {
    if (updateScheduled) return;
    updateScheduled = true;
    window.requestAnimationFrame(() => {
      updateScheduled = false;
      updateScrollState();
    });
  };

  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate);
  topButton.addEventListener("click", () => {
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    window.scrollTo({ top: 0, behavior });
  });
  updateScrollState();
}

function setupRsvp() {
  const form = byId("rsvp-form");
  const status = byId("rsvp-status");
  const attendance = byId("attendance-status");
  const guestCount = byId("number-of-guests");
  const submitButton = byId("rsvp-submit");
  const endpoint = SUPABASE_URL ? `${SUPABASE_URL.replace(/\/$/, "")}/functions/v1/submit-rsvp` : "";
  let pendingSubmissionId = null;

  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;
  if (!configured) {
    status.textContent = "RSVP submissions will be available once the Supabase project is configured.";
    status.classList.add("form-status--notice");
    submitButton.disabled = true;
  }

  const syncGuestCount = () => {
    const declined = attendance.value === "declined";
    guestCount.disabled = declined;
    guestCount.required = !declined;
    guestCount.value = declined ? "0" : (guestCount.value === "0" ? "1" : guestCount.value);
  };
  attendance.addEventListener("change", syncGuestCount);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.className = "form-status";
    status.textContent = "";
    syncGuestCount();

    if (!form.reportValidity()) return;
    if (!configured) {
      status.textContent = "RSVP submissions are not configured yet. Please try again later.";
      status.classList.add("form-status--error");
      return;
    }

    const formData = new FormData(form);
    const payload = {
      guest_name: String(formData.get("guest_name") || "").trim(),
      attendance_status: String(formData.get("attendance_status") || ""),
      number_of_guests: Number(formData.get("number_of_guests")),
      guest_message: String(formData.get("guest_message") || "").trim(),
      website: String(formData.get("website") || ""),
      submission_id: pendingSubmissionId || crypto.randomUUID()
    };

    if (payload.guest_name.length < 2 || payload.guest_name.length > 120) {
      status.textContent = "Please enter a name between 2 and 120 characters.";
      status.classList.add("form-status--error");
      return;
    }
    if (!["attending", "declined"].includes(payload.attendance_status)) {
      status.textContent = "Please choose whether you’ll be attending.";
      status.classList.add("form-status--error");
      return;
    }
    if (payload.attendance_status === "declined") payload.number_of_guests = 0;
    if (payload.attendance_status === "attending" && (!Number.isInteger(payload.number_of_guests) || payload.number_of_guests < 1 || payload.number_of_guests > 50)) {
      status.textContent = "Please enter a whole number from 1 to 50.";
      status.classList.add("form-status--error");
      return;
    }
    if (payload.guest_message.length > 1000) {
      status.textContent = "Please keep your message to 1,000 characters or fewer.";
      status.classList.add("form-status--error");
      return;
    }

    pendingSubmissionId = payload.submission_id;
    submitButton.disabled = true;
    submitButton.classList.add("is-loading");
    submitButton.querySelector(".submit-label").textContent = "Sending…";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        throw new Error(result.error || `The RSVP could not be saved (HTTP ${response.status}).`);
      }

      form.reset();
      syncGuestCount();
      pendingSubmissionId = null;
      if (result.notificationSent === false) {
        status.textContent = "Your RSVP was saved, but the couple’s email notification could not be sent. Please contact them to make sure they see your response.";
        status.classList.add("form-status--notice");
      } else {
        status.textContent = "Thank you — your RSVP has been received. We can’t wait to celebrate with you!";
        status.classList.add("form-status--success");
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Something went wrong while sending your RSVP. Please try again.";
      status.classList.add("form-status--error");
    } finally {
      submitButton.disabled = !configured;
      submitButton.classList.remove("is-loading");
      submitButton.querySelector(".submit-label").textContent = "Send your RSVP";
    }
  });
}

renderWeddingDetails();
startCountdown();
setupEnvelopeOpening();
setupMusicPlayer();
setupRevealAnimations();
setupScrollUtilities();
setupRsvp();
