(() => {
  const unlockStorageKey = "attendance-role-unlocked-youth_attendance";
  const elements = {
    message: document.querySelector("#attendance-message"),
    dateDisplay: document.querySelector("#attendance-selected-date"),
    event: document.querySelector("#attendance-event-select"),
    schedule: document.querySelector("#attendance-schedule-select"),
    scheduleDetails: document.querySelector("#attendance-schedule-details"),
    search: document.querySelector("#attendance-member-search"),
    attendedCount: document.querySelector("#attendance-attended-count"),
    historyButton: document.querySelector("#attendance-history-button"),
    historyDialog: document.querySelector("#attendance-history-dialog"),
    historySummary: document.querySelector("#attendance-history-summary"),
    historyList: document.querySelector("#attendance-history-list"),
    closeHistory: document.querySelector("#close-attendance-history"),
    roster: document.querySelector("#attendee-list"),
    unlockDialog: document.querySelector("#attendance-unlock-dialog"),
    unlockForm: document.querySelector("#attendance-unlock-form"),
    password: document.querySelector("#attendance-password"),
    unlockError: document.querySelector("#attendance-unlock-error"),
    cancelUnlock: document.querySelector("#cancel-attendance-unlock"),
    submitUnlock: document.querySelector("#submit-attendance-unlock")
  };
  const state = {
    members: [],
    events: [],
    records: [],
    marks: Object.create(null),
    failures: new Map(),
    saving: new Set(),
    selectedEventId: "",
    selectedScheduleId: "",
    selectedDate: manilaToday(),
    eventWasManuallySelected: false,
    scheduleWasManuallySelected: false,
    priorityEventId: "",
    priorityScheduleId: "",
    attendanceUnlocked: false,
    unlock: null,
    unlockPrompt: null,
    loading: false,
    loadError: "",
    requestId: 0
  };
  let unlockExpiryTimer = 0;

  function manilaToday() {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date());
    const value = (type) => parts.find((part) => part.type === type)?.value || "";
    return `${value("year")}-${value("month")}-${value("day")}`;
  }

  function attendanceCacheKey(date, eventId, scheduleId, authorizedAccess) {
    return `attendance:d1:${authorizedAccess ? "youth-attendance" : "public"}:${date}:${eventId || "all"}:${scheduleId || "all"}`;
  }

  function showMessage(message, type = "info") {
    elements.message.textContent = message;
    elements.message.className = `attendance-message${type === "info" ? " info" : type === "error" ? " error" : ""}`;
    elements.message.hidden = !message;
  }

  function expireUnlock() {
    state.unlock = null;
    state.attendanceUnlocked = false;
    try {
      sessionStorage.removeItem(unlockStorageKey);
    } catch (error) {
      console.warn("Expired attendance unlock could not be cleared:", error);
    }
    state.loadError = "Attendance page access expired. Enter the page password to continue.";
    renderRoster();
    void promptAttendancePassword().then((unlocked) => {
      if (unlocked) loadAttendance();
    });
  }

  function scheduleUnlockExpiry(expiresAt) {
    window.clearTimeout(unlockExpiryTimer);
    const delay = Date.parse(expiresAt) - Date.now();
    if (delay <= 0) {
      expireUnlock();
      return;
    }
    unlockExpiryTimer = window.setTimeout(() => {
      const current = readUnlock();
      if (current) scheduleUnlockExpiry(current.expiresAt);
      else expireUnlock();
    }, Math.min(delay + 25, 2_147_000_000));
  }

  function readUnlock() {
    if (state.unlock?.token && Date.parse(state.unlock.expiresAt) > Date.now()) {
      scheduleUnlockExpiry(state.unlock.expiresAt);
      return state.unlock;
    }
    let cached = null;
    try {
      cached = JSON.parse(sessionStorage.getItem(unlockStorageKey) || "null");
    } catch (error) {
      console.warn("Attendance unlock cache is unavailable:", error);
    }
    if (cached?.token && Date.parse(cached.expiresAt) > Date.now()) {
      state.unlock = cached;
      scheduleUnlockExpiry(cached.expiresAt);
      return cached;
    }
    if (cached) {
      try {
        sessionStorage.removeItem(unlockStorageKey);
      } catch (error) {
        console.warn("Expired attendance unlock could not be cleared:", error);
      }
    }
    state.unlock = null;
    return null;
  }

  async function apiCall(method, ...args) {
    try {
      if (typeof window.ascovilleApiCall !== "function") {
        throw new Error("Attendance is not configured. Contact the site administrator.");
      }
      return await window.ascovilleApiCall(method, ...args);
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error("Could not reach the attendance service. Check your connection and try again.");
      }
      throw error;
    }
  }

  function isPresent(status) {
    return /^(present|attended|on time)$/i.test(String(status || "").trim());
  }

  function isYouthMember(member) {
    const category = String(member.category || "").trim().toLowerCase();
    return ["junior", "senior"].includes(category);
  }

  function regularEvent(event) {
    const names = new Set(["prayer meeting", "worship service", "thanksgiving"]);
    const name = String(event.name || "").trim().toLowerCase().replace(/^weekly\s+/, "");
    const category = String(event.category || "").trim().toLowerCase().replace(/^weekly\s+/, "");
    return !/special\s*event/i.test(String(event.category || "")) &&
      (names.has(name) || names.has(category)) &&
      (event.schedules || []).some((schedule) => Boolean(schedule.dayOfWeek));
  }

  function eventsForDate(events, date) {
    return (events || []).map((event) => {
      const special = /special\s*event/i.test(String(event.category || ""));
      const isRegular = regularEvent(event);
      const schedules = (event.schedules || []).filter((schedule) => {
        if (isRegular) return Boolean(schedule.dayOfWeek);
        if (!special || schedule.dayOfWeek) return false;
        const scheduledDate = String(schedule.date || event.date || "").slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) && scheduledDate === date;
      });
      return { ...event, schedules };
    }).filter((event) => event.schedules.length);
  }

  function dateInputValue(date) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const value = (type) => parts.find((part) => part.type === type)?.value || "";
    return `${value("year")}-${value("month")}-${value("day")}`;
  }

  function formatAttendanceDate(date) {
    const [year, month, day] = date.split("-").map(Number);
    if (!year || !month || !day) return date;
    return new Intl.DateTimeFormat("en-PH", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  }

  function parseScheduleTime(value) {
    const match = String(value || "").trim().match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM)?$/i);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2] || 0);
    if (minute > 59) return null;
    if (match[3]) {
      if (hour < 1 || hour > 12) return null;
      if (match[3].toUpperCase() === "AM" && hour === 12) hour = 0;
      if (match[3].toUpperCase() === "PM" && hour < 12) hour += 12;
    } else if (hour > 23) {
      return null;
    }
    return { hour, minute };
  }

  function manilaScheduleStart(date, time) {
    const hour = String(time.hour).padStart(2, "0");
    const minute = String(time.minute).padStart(2, "0");
    return new Date(`${date}T${hour}:${minute}:00+08:00`);
  }

  function scheduleOccurrence(event, schedule, now) {
    const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const scheduledDay = String(schedule.dayOfWeek || "").trim().toLowerCase();
    const weekdayIndex = weekdays.findIndex((day) =>
      day.toLowerCase() === scheduledDay || day.slice(0, 3).toLowerCase() === scheduledDay
    );
    const time = parseScheduleTime(schedule.time);
    if (!time) return null;
    const currentDate = dateInputValue(now);
    const [currentYear, currentMonth, currentDay] = currentDate.split("-").map(Number);
    const currentWeekday = new Date(Date.UTC(currentYear, currentMonth - 1, currentDay, 12)).getUTCDay();
    let start;
    if (weekdayIndex >= 0) {
      const daysSince = (currentWeekday - weekdayIndex + 7) % 7;
      const occurrenceDate = dateInputValue(new Date(Date.UTC(currentYear, currentMonth - 1, currentDay - daysSince, 12)));
      start = manilaScheduleStart(occurrenceDate, time);
    } else {
      const date = String(schedule.date || event.date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > currentDate) return null;
      start = manilaScheduleStart(date, time);
      if (Number.isNaN(start.getTime()) || dateInputValue(start) !== date) return null;
    }
    return { start };
  }

  function lastScheduleOccurrence(event, now) {
    return (event.schedules || [])
      .map((schedule) => {
        const occurrence = scheduleOccurrence(event, schedule, now);
        return occurrence ? { schedule, start: occurrence.start } : null;
      })
      .filter(Boolean)
      .sort((first, second) => second.start - first.start)[0] || null;
  }

  function latestScheduleOccurrence(events, now) {
    let latest = null;
    (events || []).forEach((event) => {
      (event.schedules || []).forEach((schedule) => {
        const occurrence = scheduleOccurrence(event, schedule, now);
        if (occurrence && dateInputValue(occurrence.start) <= dateInputValue(now) &&
            (!latest || occurrence.start > latest.start)) {
          latest = { event, schedule, start: occurrence.start };
        }
      });
    });
    return latest;
  }

  function attendanceDateForSchedule(event, schedule, now) {
    const occurrence = schedule && scheduleOccurrence(event, schedule, now);
    const fallbackDate = String(schedule?.date || event?.date || state.selectedDate || manilaToday()).slice(0, 10);
    const date = occurrence ? dateInputValue(occurrence.start) : fallbackDate;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= manilaToday() ? date : manilaToday();
  }

  function selectedEvent() {
    return state.events.find((event) => String(event.eventId) === String(state.selectedEventId));
  }

  function selectedSchedule() {
    return selectedEvent()?.schedules.find((schedule) =>
      String(schedule.scheduleId) === String(state.selectedScheduleId)
    );
  }

  function renderEventOptions(previousEventId, previousScheduleId) {
    elements.event.replaceChildren(new Option("Choose an event...", ""));
    state.events.forEach((event) => {
      const suffix = event.category ? ` (${event.category})` : "";
      elements.event.add(new Option(`${event.name}${suffix}`, event.eventId));
    });
    const previousEventExists = state.events.some((event) =>
      String(event.eventId) === String(previousEventId)
    );
    const priorityEventExists = state.events.some((event) =>
      String(event.eventId) === String(state.priorityEventId)
    );
    const latest = latestScheduleOccurrence(state.events, new Date());
    const manuallySelectedContext = state.eventWasManuallySelected || state.scheduleWasManuallySelected;
    const userChoseDifferentEvent = previousEventExists &&
      String(previousEventId) !== String(state.priorityEventId) &&
      manuallySelectedContext;
    state.selectedEventId = priorityEventExists && !userChoseDifferentEvent
      ? state.priorityEventId
      : manuallySelectedContext && previousEventExists
        ? previousEventId
        : latest?.event.eventId || state.events[0]?.eventId || "";
    elements.event.value = state.selectedEventId;
    const preferredScheduleId = String(state.selectedEventId) === String(state.priorityEventId)
      ? state.priorityScheduleId
      : String(latest?.event.eventId) === String(state.selectedEventId)
        ? latest.schedule.scheduleId
        : "";
    renderScheduleOptions(previousScheduleId, preferredScheduleId);
  }

  function renderScheduleOptions(previousScheduleId, preferredScheduleId = "") {
    const event = selectedEvent();
    elements.schedule.replaceChildren(new Option(event ? "Choose a schedule..." : "Choose an event first", ""));
    elements.schedule.disabled = !event;
    if (event) {
      event.schedules.forEach((schedule) => {
        const details = [];
        const name = String(schedule.name || "").trim();
        const dayOrDate = String(schedule.dayOfWeek || schedule.date || "").trim();
        const time = String(schedule.time || "").trim();
        if (name && name !== "Schedule") details.push(name);
        if (dayOrDate && !details.some((value) => value.toLowerCase() === dayOrDate.toLowerCase())) {
          details.push(dayOrDate);
        }
        if (time && !details.some((value) => value.toLowerCase() === time.toLowerCase())) {
          details.push(time);
        }
        elements.schedule.add(new Option(details.filter(Boolean).join(" · ") || "Schedule", schedule.scheduleId));
      });
    }

    const schedules = event?.schedules || [];
    const previousScheduleExists = state.scheduleWasManuallySelected && schedules.some((schedule) =>
      String(schedule.scheduleId) === String(previousScheduleId)
    );
    const preferredScheduleExists = schedules.some((schedule) =>
      String(schedule.scheduleId) === String(preferredScheduleId)
    );
    const latest = event && !previousScheduleExists && !preferredScheduleExists
      ? lastScheduleOccurrence(event, new Date())
      : null;
    state.selectedScheduleId = previousScheduleExists
      ? previousScheduleId
      : preferredScheduleExists
        ? preferredScheduleId
        : latest?.schedule.scheduleId || schedules[0]?.scheduleId || "";
    elements.schedule.value = state.selectedScheduleId;
    state.selectedDate = attendanceDateForSchedule(event, selectedSchedule(), new Date());
    rebuildMarks();
    renderContextDetails();
    renderRoster();
  }

  function rebuildMarks() {
    state.marks = Object.create(null);
    const context = currentContext();
    if (!context.eventId || !context.scheduleId) return;
    state.records.filter((record) =>
      String(record.eventId) === context.eventId &&
      String(record.scheduleId) === context.scheduleId &&
      String(record.eventDate || record.date || "").slice(0, 10) === context.date &&
      isPresent(record.status)
    ).forEach((record) => {
      state.marks[String(record.memberId)] = "Present";
    });
  }

  function currentContext() {
    return {
      eventId: String(elements.event.value || ""),
      scheduleId: String(elements.schedule.value || ""),
      date: state.selectedDate
    };
  }

  function attendanceContextReady(context = currentContext()) {
    return Boolean(context.eventId && context.scheduleId && context.date) &&
      scheduleMatchesDate(selectedSchedule(), context.date) &&
      context.date <= manilaToday();
  }

  function currentBatchAttendees() {
    const context = currentContext();
    const attendedIds = new Set(state.records.filter((record) =>
      String(record.eventId) === context.eventId &&
      String(record.scheduleId) === context.scheduleId &&
      String(record.eventDate || record.date || "").slice(0, 10) === context.date &&
      isPresent(record.status)
    ).map((record) => String(record.memberId)));
    const membersById = new Map(state.members
      .filter(isYouthMember)
      .map((member) => [String(member.memberId), member]));
    return [...attendedIds]
      .map((memberId) => membersById.get(memberId))
      .filter(Boolean)
      .sort((first, second) => String(first.name || "").localeCompare(String(second.name || "")));
  }

  function renderAttendanceSummary() {
    const contextReady = attendanceContextReady();
    const dataReady = !state.loading && !state.loadError && contextReady;
    elements.attendedCount.textContent = dataReady ? String(currentBatchAttendees().length) : "—";
    elements.historyButton.disabled = state.loading || Boolean(state.loadError) || !contextReady;
    elements.historyButton.title = "View attendees for this batch";
  }

  function selectedBatchLabel() {
    const event = selectedEvent();
    const schedule = selectedSchedule();
    const scheduleLabel = [
      schedule?.name && schedule.name !== "Schedule" ? schedule.name : "",
      schedule?.dayOfWeek || "",
      schedule?.time || ""
    ].filter(Boolean).join(" · ");
    return [
      event?.name || "",
      scheduleLabel,
      formatAttendanceDate(state.selectedDate)
    ].filter(Boolean).join(" · ");
  }

  function renderAttendanceHistory() {
    const batchLabel = selectedBatchLabel();
    elements.historySummary.textContent = batchLabel;
    elements.historyList.replaceChildren();
    const attendees = currentBatchAttendees();
    if (!attendees.length) {
      elements.historyList.appendChild(emptyMessage("No youth members are marked present for this batch yet."));
      return;
    }
    attendees.forEach((member) => {
      const row = document.createElement("article");
      row.className = "attendance-history-row";
      row.setAttribute("role", "listitem");
      const name = document.createElement("strong");
      name.textContent = member.name || "Name not recorded";
      const details = document.createElement("small");
      details.textContent = [member.category || "Youth", batchLabel, "Present"].join(" · ");
      row.append(name, details);
      elements.historyList.appendChild(row);
    });
  }

  function openAttendanceHistory() {
    if (!attendanceContextReady()) return;
    renderAttendanceHistory();
    elements.historyDialog.showModal();
  }

  function contextKey(context, memberId) {
    return `${context.eventId}|${context.scheduleId}|${context.date}|${memberId}`;
  }

  function weekdayName(date) {
    const [year, month, day] = date.split("-").map(Number);
    if (!year || !month || !day) return "";
    return new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" })
      .format(new Date(Date.UTC(year, month - 1, day, 12)));
  }

  function scheduleMatchesDate(schedule, date) {
    if (schedule?.dayOfWeek) {
      const scheduledDay = String(schedule.dayOfWeek).trim().toLowerCase();
      const selectedDay = weekdayName(date).toLowerCase();
      return scheduledDay === selectedDay || scheduledDay === selectedDay.slice(0, 3);
    }
    const scheduleDate = String(schedule?.date || selectedEvent()?.date || "").slice(0, 10);
    return Boolean(scheduleDate && scheduleDate === date);
  }

  function renderContextDetails() {
    const event = selectedEvent();
    const schedule = selectedSchedule();
    const date = state.selectedDate;
    elements.dateDisplay.textContent = `Attendance date: ${formatAttendanceDate(date)}`;
    if (!event || !schedule) {
      elements.scheduleDetails.textContent = "Select an event and schedule to begin.";
      return;
    }
    const parts = [date, schedule.dayOfWeek ? `Repeats ${schedule.dayOfWeek}` : "One-time"];
    if (schedule.time) parts.push(schedule.time);
    const location = schedule.location || event.location;
    if (location) parts.push(location);
    if (!scheduleMatchesDate(schedule, date)) {
      parts.unshift(`Choose a ${schedule.dayOfWeek || "scheduled"} attendance date`);
    }
    elements.scheduleDetails.textContent = parts.join(" · ");
  }

  function filteredMembers() {
    const query = String(elements.search.value || "").trim().toLowerCase();
    return state.members.filter((member) => {
      const searchable = `${member.memberId || ""} ${member.name || ""} ${member.contactNumber || ""}`.toLowerCase();
      return isYouthMember(member) && searchable.includes(query);
    });
  }

  function renderRoster() {
    elements.roster.replaceChildren();
    renderAttendanceSummary();
    if (state.loading) {
      elements.roster.setAttribute("aria-busy", "true");
      elements.roster.appendChild(emptyMessage("Loading attendance roster..."));
      return;
    }
    elements.roster.removeAttribute("aria-busy");
    if (state.loadError) {
      elements.roster.appendChild(emptyMessage(state.loadError));
      return;
    }
    const rows = filteredMembers();
    if (!state.members.length) {
      elements.roster.appendChild(emptyMessage("No Junior or Senior youth members are available."));
      return;
    }
    const context = currentContext();
    const contextReady = attendanceContextReady(context);

    if (!context.eventId || !context.scheduleId) {
      elements.roster.appendChild(emptyMessage("Choose an event and schedule to view the check-in roster."));
      return;
    }
    if (!contextReady) {
      elements.roster.appendChild(emptyMessage(context.date > manilaToday()
        ? "Attendance cannot be recorded for a future date."
        : `This schedule does not occur on ${context.date}. Choose a matching date or schedule.`));
      return;
    }
    if (!rows.length) {
      elements.roster.appendChild(emptyMessage("No Junior or Senior members match your search."));
      return;
    }
    const fragment = document.createDocumentFragment();
    rows.forEach((member) => fragment.appendChild(renderMemberRow(member, context)));
    elements.roster.appendChild(fragment);
  }

  function emptyMessage(message) {
    const paragraph = document.createElement("p");
    paragraph.className = "attendance-empty";
    paragraph.textContent = message;
    return paragraph;
  }

  function renderMemberRow(member, context) {
    const row = document.createElement("article");
    row.className = "attendance-row";
    row.setAttribute("role", "listitem");
    const name = String(member.name || "Name not recorded");
    const initials = document.createElement("span");
    initials.className = "attendance-avatar";
    initials.textContent = name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase() || "M";
    const person = document.createElement("div");
    person.className = "attendance-person";
    const nameElement = document.createElement("strong");
    nameElement.textContent = name;
    const metadata = document.createElement("div");
    metadata.className = "attendance-person-meta";
    [
      [member.memberId, "id"],
      [member.category, "category"],
      [member.membershipStatus, "status"],
      [member.committees, "committee"]
    ].forEach(([value, kind]) => {
      if (!value) return;
      const item = document.createElement("span");
      item.className = `attendance-meta-${kind}`;
      item.textContent = String(value);
      metadata.appendChild(item);
    });
    person.append(nameElement, metadata);

    const memberId = String(member.memberId || "");
    const key = contextKey(context, memberId);
    const isSaving = state.saving.has(key);
    const failed = state.failures.has(key);
    const present = Boolean(state.marks[memberId]);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `attendance-mark${present ? " is-present" : ""}${isSaving ? " is-saving" : ""}${failed ? " is-failed" : ""}`;
    button.disabled = isSaving;
    button.setAttribute("aria-pressed", String(present));
    button.textContent = isSaving ? "Saving..." : failed ? "Retry save" : present ? "Clear mark" : "Present";
    button.addEventListener("click", () => toggleAttendance(memberId));
    row.append(initials, person, button);
    return row;
  }

  async function loadAttendance(requestedDate = state.selectedDate) {
    const requestId = ++state.requestId;
    const previousEventId = state.selectedEventId;
    const previousScheduleId = state.selectedScheduleId;
    const today = manilaToday();
    let date = requestedDate || today;
    if (date > today) {
      date = today;
      showMessage("The selected attendance date cannot be in the future; it was reset to today.", "error");
    }
    state.selectedDate = date;
    state.members = [];
    state.records = [];
    state.marks = Object.create(null);
    state.attendanceUnlocked = false;
    state.loading = true;
    state.loadError = "";
    renderRoster();
    const unlock = readUnlock();
    const authorizedAccess = Boolean(unlock);
    const cacheKey = attendanceCacheKey(date, previousEventId, previousScheduleId, authorizedAccess);
    let selectionChanged = false;
    try {
      await window.YouthDeviceCache.load(
        cacheKey,
        () => apiCall("getYouthAttendanceData", date, previousEventId, previousScheduleId),
        {
          onData(result, { fromCache }) {
            if (requestId !== state.requestId) return;
            state.members = result.members || [];
            state.events = eventsForDate(result.events || [], date);
            state.records = result.records || [];
            state.attendanceUnlocked = Boolean(result.attendanceUnlocked);
            state.priorityEventId = result.priorityEventId || "";
            state.priorityScheduleId = result.priorityScheduleId || "";
            renderEventOptions(previousEventId, previousScheduleId);
            selectionChanged = String(state.selectedEventId) !== String(previousEventId) ||
              String(state.selectedScheduleId) !== String(previousScheduleId);
            state.loading = false;
            state.loadError = "";
            renderRoster();
            if (!state.events.length) {
              showMessage("No scheduled events are available for this date.", "info");
            } else if (fromCache) {
              showMessage("Showing saved attendance while checking for updates.", "info");
            } else {
              showMessage("");
            }
          },
          onRefreshError() {
            if (requestId === state.requestId) {
              showMessage("Offline. Showing saved attendance data.", "info");
            }
          },
          onFresh() {
            if (requestId !== state.requestId) return;
            showMessage(state.events.length
              ? ""
              : "No scheduled events are available for this date.", "info");
          }
        },
        {
          privateData: authorizedAccess,
          authorized: authorizedAccess,
          cacheIf: result => !authorizedAccess || Boolean(result.attendanceUnlocked)
        }
      );
      if (requestId !== state.requestId) return;
      if (selectionChanged) {
        await loadAttendance(state.selectedDate);
        return;
      }
    } catch (error) {
      if (requestId !== state.requestId) return;
      state.loadError = error.message || "Unable to load attendance data.";
      showMessage(state.loadError, "error");
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        renderRoster();
      }
    }
  }

  function promptAttendancePassword() {
    if (state.unlockPrompt) return state.unlockPrompt;
    elements.unlockError.textContent = "";
    elements.password.value = "";
    elements.unlockDialog.showModal();
    elements.password.focus();
    state.unlockPrompt = new Promise((resolve) => {
      let settled = false;
      const finish = (authorized) => {
        if (settled) return;
        settled = true;
        elements.unlockForm.removeEventListener("submit", onSubmit);
        elements.cancelUnlock.removeEventListener("click", onCancel);
        elements.unlockDialog.removeEventListener("cancel", onCancel);
        elements.submitUnlock.disabled = false;
        elements.unlockDialog.close();
        resolve(authorized);
      };
      const onCancel = (event) => {
        if (event) event.preventDefault();
        finish(false);
      };
      const onSubmit = async (event) => {
        event.preventDefault();
        elements.submitUnlock.disabled = true;
        elements.unlockError.textContent = "";
        try {
          const result = await apiCall("authorizeAttendanceRole", "youth_attendance", elements.password.value);
          if (!result?.token || !result?.expiresAt) throw new Error("The unlock response was incomplete.");
          state.unlock = { token: result.token, expiresAt: result.expiresAt };
          scheduleUnlockExpiry(state.unlock.expiresAt);
          try {
            sessionStorage.setItem(unlockStorageKey, JSON.stringify(state.unlock));
          } catch (error) {
            console.warn("Attendance unlock will last only until this page is closed:", error);
          }
          elements.password.value = "";
          finish(true);
        } catch (error) {
          elements.unlockError.textContent = error.message || "Unable to unlock attendance recording.";
          elements.submitUnlock.disabled = false;
          elements.password.focus();
        }
      };
      elements.unlockForm.addEventListener("submit", onSubmit);
      elements.cancelUnlock.addEventListener("click", onCancel);
      elements.unlockDialog.addEventListener("cancel", onCancel);
    });
    return state.unlockPrompt.finally(() => {
      state.unlockPrompt = null;
    });
  }

  async function ensureAttendancePageAccess() {
    if (state.attendanceUnlocked && readUnlock()) return true;
    if (!readUnlock() && !await promptAttendancePassword()) return false;
    await loadAttendance();
    return state.attendanceUnlocked;
  }

  async function toggleAttendance(memberId) {
    const current = currentContext();
    const key = contextKey(current, memberId);
    const failed = state.failures.get(key);
    if (failed) {
      await saveAttendance(failed.context, memberId, failed.status);
      return;
    }
    if (!current.eventId || !current.scheduleId || !scheduleMatchesDate(selectedSchedule(), current.date)) {
      showMessage("Choose a valid event, schedule, and date before marking attendance.", "error");
      return;
    }
    if ((!state.attendanceUnlocked || !readUnlock()) && !await ensureAttendancePageAccess()) return;
    const context = currentContext();
    const status = state.marks[memberId] ? "Absent" : "Present";
    await saveAttendance(context, memberId, status);
  }

  async function saveAttendance(context, memberId, status) {
    const key = contextKey(context, memberId);
    state.saving.add(key);
    if (context.date === state.selectedDate &&
        context.eventId === elements.event.value &&
        context.scheduleId === elements.schedule.value) {
      if (status === "Present") state.marks[memberId] = "Present";
      else delete state.marks[memberId];
    }
    renderRoster();
    try {
      const result = await apiCall("saveYouthAttendance", context.eventId, context.scheduleId, context.date, [
        { memberId, status }
      ]);
      state.failures.delete(key);
      if (context.date === state.selectedDate) {
        state.records = state.records.filter((record) =>
          !(String(record.eventId) === context.eventId &&
            String(record.scheduleId) === context.scheduleId &&
            String(record.memberId) === memberId &&
            String(record.eventDate || record.date || "").slice(0, 10) === context.date)
        );
        if (status === "Present") {
          state.records.push({
            eventId: context.eventId,
            scheduleId: context.scheduleId,
            memberId,
            status: "Present",
            eventDate: context.date
          });
        }
        rebuildMarks();
        const unlock = readUnlock();
        if (unlock && state.attendanceUnlocked) {
          void window.YouthDeviceCache.save(
            attendanceCacheKey(context.date, context.eventId, context.scheduleId, true),
            {
              members: state.members,
              events: state.events,
              records: state.records,
              priorityEventId: state.priorityEventId,
              priorityScheduleId: state.priorityScheduleId,
              attendanceUnlocked: true
            },
            { privateData: true, authorized: true }
          );
        }
      }
      showMessage(result?.message || "Attendance saved.", "success");
    } catch (error) {
      state.failures.set(key, { context, status });
      showMessage(`${error.message || "Unable to save attendance."} Your change is retained; choose Retry save to try again.`, "error");
    } finally {
      state.saving.delete(key);
      renderRoster();
    }
  }

  elements.event.addEventListener("change", () => {
    state.selectedEventId = elements.event.value;
    state.eventWasManuallySelected = true;
    state.scheduleWasManuallySelected = false;
    state.selectedScheduleId = "";
    renderScheduleOptions();
    loadAttendance(state.selectedDate);
  });
  elements.schedule.addEventListener("change", () => {
    state.selectedScheduleId = elements.schedule.value;
    state.scheduleWasManuallySelected = true;
    state.selectedDate = attendanceDateForSchedule(selectedEvent(), selectedSchedule(), new Date());
    rebuildMarks();
    renderContextDetails();
    renderRoster();
    loadAttendance(state.selectedDate);
  });
  elements.historyButton.addEventListener("click", openAttendanceHistory);
  elements.closeHistory.addEventListener("click", () => elements.historyDialog.close());
  elements.search.addEventListener("input", renderRoster);

  async function openAttendancePage() {
    if (!readUnlock()) {
      state.loading = false;
      state.loadError = "Enter the attendance page password to view this roster.";
      renderRoster();
      if (!await promptAttendancePassword()) return;
    }
    await loadAttendance();
  }

  void openAttendancePage();
})();
