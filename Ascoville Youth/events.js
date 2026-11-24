(() => {
  const status = document.querySelector("#events-status");
  const count = document.querySelector("#event-history-count");
  const list = document.querySelector("#event-history-list");

  function formatDateRange(value) {
    const raw = String(value || "").trim();
    const dates = raw.match(/\d{4}-\d{2}-\d{2}/g);
    if (!dates) return raw || "Date not recorded";
    const formatter = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC"
    });
    return dates.map((date) => formatter.format(new Date(`${date}T12:00:00Z`))).join(" – ");
  }

  async function loadEventHistory() {
    if (typeof window.ascovilleApiCall !== "function") {
      throw new Error("Event history is not configured.");
    }
    const result = await window.ascovilleApiCall("getYouthEventHistory");
    if (!Array.isArray(result)) {
      throw new Error("The event history service returned unexpected data.");
    }
    return result;
  }

  function createEventCard(event) {
    const card = document.createElement("article");
    card.className = "events-item";

    const heading = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = String(event.eventName || "Gathering");
    const date = document.createElement("time");
    date.className = "events-item-date";
    date.textContent = formatDateRange(event.dateRange || event.eventDate || event.startDate);
    date.dateTime = String(event.eventDate || event.startDate || "");
    heading.append(title, date);

    const metadata = document.createElement("div");
    metadata.className = "events-item-meta";
    const schedule = document.createElement("span");
    schedule.className = "events-schedule";
    const batchCount = Number(event.batchCount);
    schedule.textContent = Number.isFinite(batchCount) && batchCount > 0
      ? `${batchCount} ${batchCount === 1 ? "batch" : "batches"}`
      : String(event.scheduleName || "Gathering");
    const attendanceCount = Number(event.attendanceCount) || 0;
    const totalMarks = Number(event.totalMarks) || 0;
    const summary = document.createElement("p");
    summary.className = "events-attendance-count";
    summary.textContent = `${attendanceCount.toLocaleString()} member(s) with saved marks${totalMarks && totalMarks !== attendanceCount ? ` · ${totalMarks.toLocaleString()} marks` : ""}`;
    metadata.append(schedule, summary);

    card.append(heading, metadata);
    return card;
  }

  function renderEventHistory(events) {
    const orderedEvents = [...events].sort((a, b) => String(b.startDate || "").localeCompare(String(a.startDate || "")));
    count.textContent = `${orderedEvents.length.toLocaleString()} gathering(s)`;
    list.replaceChildren();

    if (!orderedEvents.length) {
      const empty = document.createElement("p");
      empty.className = "events-status";
      empty.textContent = "No past gatherings have attendance records yet.";
      list.appendChild(empty);
      return;
    }
    orderedEvents.forEach((event) => list.appendChild(createEventCard(event)));
  }

  window.YouthDeviceCache.load("events.history.d1", loadEventHistory, {
    onData(events) {
      renderEventHistory(events);
      status.hidden = true;
    },
    onRefreshError() {
      status.textContent = "Offline. Showing saved gathering history.";
      status.classList.remove("error");
      status.hidden = false;
    },
    onFresh() {
      status.hidden = true;
    }
  })
    .catch((error) => {
      console.error("Unable to load event history:", error);
      status.textContent = "Event history is temporarily unavailable. Please reload the page to try again.";
      status.classList.add("error");
      status.hidden = false;
    });
})();
