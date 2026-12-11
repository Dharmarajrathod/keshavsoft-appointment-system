(() => {
  const form = document.getElementById("registrationForm");
  const nameInput = document.getElementById("patientName");
  const mobileInput = document.getElementById("mobileNumber");
  const registerBtn = document.getElementById("registerBtn");
  const feedbackEl = document.getElementById("formFeedback");

  const tbody = document.getElementById("appointmentsTbody");
  const filterButtons = document.querySelectorAll(".filter-pill");

  const statTotal = document.getElementById("statTotal");
  const statWaiting = document.getElementById("statWaiting");
  const statCalled = document.getElementById("statCalled");
  const statCompleted = document.getElementById("statCompleted");

  const activeTokenEl = document.getElementById("activeToken");
  const activePatientEl = document.getElementById("activePatient");

  const wsStatusEl = document.getElementById("wsStatus");
  const wsStatusText = document.getElementById("wsStatusText");

  let currentState = {
    appointments: [],
    currentCalled: null,
    summary: { total: 0, waiting: 0, called: 0, completed: 0 }
  };
  let activeFilter = "All";

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showFeedback(message, type) {
    feedbackEl.textContent = message;
    feedbackEl.className = `form-feedback ${type}`;
  }

  function clearFeedback() {
    feedbackEl.textContent = "";
    feedbackEl.className = "form-feedback";
  }

  function renderState(state) {
    currentState = state;

    // Update summary counters
    statTotal.textContent = state.summary?.total ?? 0;
    statWaiting.textContent = state.summary?.waiting ?? 0;
    statCalled.textContent = state.summary?.called ?? 0;
    statCompleted.textContent = state.summary?.completed ?? 0;

    // Update active display banner
    if (state.currentCalled) {
      activeTokenEl.textContent = state.currentCalled.appointmentNumber;
      activePatientEl.textContent = `${state.currentCalled.patientName} · ${state.currentCalled.status}`;
    } else {
      activeTokenEl.textContent = "—";
      activePatientEl.textContent = "No patient currently called";
    }

    renderTable();
  }

  function renderTable() {
    const list = (currentState.appointments || []).filter((item) => {
      if (activeFilter === "All") return true;
      return item.status === activeFilter;
    });

    if (list.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" class="empty-state">
            ${activeFilter === "All"
              ? "No appointments registered yet. Add a patient on the left."
              : `No appointments with status "${escapeHtml(activeFilter)}".`}
          </td>
        </tr>
      `;
      return;
    }

    // Show newest or active items clearly; keep chronological order by pk
    const sorted = [...list].sort((a, b) => Number(a.pk) - Number(b.pk));

    tbody.innerHTML = sorted
      .map((apt) => {
        const isCalled = apt.status === "Called";
        const isCompleted = apt.status === "Completed";
        const callLabel = isCalled ? "Recall" : "Call";

        return `
          <tr class="${isCalled ? "row-called" : ""}">
            <td><span class="token-code">${escapeHtml(apt.appointmentNumber)}</span></td>
            <td class="patient-name-cell">${escapeHtml(apt.patientName)}</td>
            <td class="mobile-cell">${escapeHtml(apt.mobileNumber)}</td>
            <td><span class="status-badge status-${escapeHtml(apt.status)}">${escapeHtml(apt.status)}</span></td>
            <td>
              <div class="action-cell">
                <button
                  type="button"
                  class="btn btn-sm btn-call"
                  data-action="call"
                  data-pk="${apt.pk}"
                  ${isCompleted ? "disabled" : ""}
                >
                  ${callLabel}
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-complete"
                  data-action="complete"
                  data-pk="${apt.pk}"
                  ${isCompleted ? "disabled" : ""}
                >
                  Complete
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  async function fetchInitialState() {
    try {
      const res = await fetch("/api/appointments");
      if (!res.ok) throw new Error("Failed to load appointments.");
      const data = await res.json();
      renderState(data);
    } catch (err) {
      showFeedback(err.message || "Could not load appointments.", "error");
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFeedback();

    const patientName = nameInput.value.trim();
    const rawMobile = mobileInput.value.replace(/[\s\-+()]/g, "").trim();

    if (patientName.length < 2) {
      showFeedback("Please enter a valid patient name (at least 2 characters).", "error");
      nameInput.focus();
      return;
    }

    if (!/^[0-9]{10,15}$/.test(rawMobile)) {
      showFeedback("Please enter a valid 10 to 15 digit mobile number.", "error");
      mobileInput.focus();
      return;
    }

    registerBtn.disabled = true;

    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientName, mobileNumber: rawMobile })
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || "Registration failed.");
      }

      form.reset();
      nameInput.focus();
      showFeedback(
        `Registered ${payload.appointment.patientName} as ${payload.appointment.appointmentNumber}.`,
        "success"
      );

      if (payload.state) {
        renderState(payload.state);
      }
    } catch (err) {
      showFeedback(err.message || "Failed to register patient.", "error");
    } finally {
      registerBtn.disabled = false;
    }
  });

  tbody.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button || button.disabled) return;

    const action = button.dataset.action;
    const pk = button.dataset.pk;
    button.disabled = true;

    try {
      const endpoint = action === "call"
        ? `/api/appointments/${pk}/call`
        : `/api/appointments/${pk}/complete`;

      const res = await fetch(endpoint, { method: "POST" });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || "Status update failed.");
      }

      if (payload.state) {
        renderState(payload.state);
      }
    } catch (err) {
      showFeedback(err.message || "Could not update appointment status.", "error");
      button.disabled = false;
    }
  });

  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filter;
      filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
      renderTable();
    });
  });

  function connectWebSocket() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.addEventListener("open", () => {
      wsStatusEl.className = "conn-pill connected";
      wsStatusText.textContent = "Live Sync Connected";
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.state) {
          renderState(msg.state);
        }
      } catch {
        // Ignore malformed message
      }
    });

    ws.addEventListener("close", () => {
      wsStatusEl.className = "conn-pill disconnected";
      wsStatusText.textContent = "Reconnecting...";
      setTimeout(connectWebSocket, 2000);
    });
  }

  fetchInitialState();
  connectWebSocket();
})();
