(() => {
  const heroEl = document.getElementById("displayHero");
  const tokenEl = document.getElementById("displayToken");
  const patientEl = document.getElementById("displayPatient");
  const statusEl = document.getElementById("displayStatus");
  const calledTimeEl = document.getElementById("displayCalledTime");
  const waitingQueueList = document.getElementById("waitingQueueList");

  const waitingCountEl = document.getElementById("displayWaitingCount");
  const completedCountEl = document.getElementById("displayCompletedCount");
  const screensCountEl = document.getElementById("connectedScreensCount");
  const liveClockEl = document.getElementById("liveClock");

  const wsStatusEl = document.getElementById("wsStatus");
  const wsStatusText = document.getElementById("wsStatusText");
  const soundToggleBtn = document.getElementById("soundToggleBtn");

  let audioCtx = null;
  let soundEnabled = false;
  let lastAnnouncedKey = null;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function updateClock() {
    liveClockEl.textContent = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  /**
   * Unlock Web Audio API on user gesture to respect browser autoplay policies.
   */
  async function ensureAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      try {
        await audioCtx.resume();
      } catch {
        return null;
      }
    }
    return audioCtx;
  }

  /**
   * Synthesize a crisp two-tone clinic notification chime (E5 -> A5).
   */
  async function playNotificationChime() {
    if (!soundEnabled) return;

    const ctx = await ensureAudioContext();
    if (!ctx || ctx.state !== "running") return;

    const now = ctx.currentTime;
    const notes = [
      { freq: 659.25, start: 0.0, duration: 0.24 },
      { freq: 880.0, start: 0.22, duration: 0.42 }
    ];

    notes.forEach(({ freq, start, duration }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.22, now + start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    });
  }

  soundToggleBtn.addEventListener("click", async () => {
    soundEnabled = true;
    await ensureAudioContext();
    soundToggleBtn.classList.add("active");
    soundToggleBtn.textContent = "Sound On · Test Chime";
    playNotificationChime();
  });

  function triggerCallHighlight() {
    heroEl.classList.remove("flash-call");
    // Trigger reflow to restart highlight animation
    void heroEl.offsetWidth;
    heroEl.classList.add("flash-call");
    setTimeout(() => heroEl.classList.remove("flash-call"), 2400);
  }

  function renderDisplay(state, { shouldAlert = false } = {}) {
    const current = state.currentCalled || null;
    const waiting = state.waitingQueue || [];
    const summary = state.summary || { waiting: 0, completed: 0 };

    waitingCountEl.textContent = summary.waiting ?? 0;
    completedCountEl.textContent = summary.completed ?? 0;

    if (current) {
      tokenEl.textContent = current.appointmentNumber;
      patientEl.textContent = current.patientName;
      statusEl.textContent = `Status: ${current.status}`;
      statusEl.className = "display-status-pill";
      calledTimeEl.textContent = current.calledAt
        ? `Called at ${formatTime(current.calledAt)}`
        : "";

      const callKey = `${current.pk}:${current.calledAt}`;
      if (shouldAlert && callKey !== lastAnnouncedKey) {
        lastAnnouncedKey = callKey;
        triggerCallHighlight();
        playNotificationChime();
      } else if (!lastAnnouncedKey) {
        // Record initial recovered state without playing a surprise chime on page refresh
        lastAnnouncedKey = callKey;
      }
    } else {
      tokenEl.textContent = "—";
      patientEl.textContent = "Waiting for Next Call";
      statusEl.textContent = "Status: Standby";
      statusEl.className = "display-status-pill idle";
      calledTimeEl.textContent = "";
      lastAnnouncedKey = null;
    }

    if (waiting.length === 0) {
      waitingQueueList.innerHTML = `<span class="display-time">No patients currently waiting.</span>`;
    } else {
      waitingQueueList.innerHTML = waiting
        .slice(0, 6)
        .map(
          (apt) => `
            <div class="queue-chip">
              <span class="queue-chip-token">${escapeHtml(apt.appointmentNumber)}</span>
              <span class="queue-chip-name">${escapeHtml(apt.patientName)}</span>
            </div>
          `
        )
        .join("");
    }
  }

  /**
   * Recover current active appointment immediately on page load/refresh via REST,
   * before WebSocket finishes handshaking.
   */
  async function recoverCurrentState() {
    try {
      const res = await fetch("/api/current");
      if (!res.ok) return;
      const data = await res.json();
      renderDisplay(data, { shouldAlert: false });
    } catch {
      // WebSocket sync will retry automatically
    }
  }

  function connectWebSocket() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.addEventListener("open", () => {
      wsStatusEl.className = "conn-pill connected";
      wsStatusText.textContent = "Live Connected";
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (typeof msg.connectedClients === "number") {
          screensCountEl.textContent = msg.connectedClients;
        }
        if (msg.state) {
          const isNewCall = msg.type === "APPOINTMENT_CALLED";
          renderDisplay(msg.state, { shouldAlert: isNewCall });
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.addEventListener("close", () => {
      wsStatusEl.className = "conn-pill disconnected";
      wsStatusText.textContent = "Reconnecting...";
      setTimeout(connectWebSocket, 2000);
    });
  }

  updateClock();
  setInterval(updateClock, 1000);
  recoverCurrentState();
  connectWebSocket();
})();
