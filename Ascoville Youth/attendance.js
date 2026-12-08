(() => {
  const unlockStorageKey = "attendance-role-unlocked-youth_attendance";
  const d1QuotaMessage = "Attendance is temporarily unavailable right now. It will be available again at 8:00 AM Philippine time (UTC+8). Please try again then.";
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
    memberHistoryDialog: document.querySelector("#attendance-member-history-dialog"),
    memberHistoryTitle: document.querySelector("#attendance-member-history-title"),
    memberHistorySummary: document.querySelector("#attendance-member-history-summary"),
    memberHistoryList: document.querySelector("#attendance-member-history-list"),
    closeMemberHistory: document.querySelector("#close-attendance-member-history"),
    roster: document.querySelector("#attendee-list"),
    unlockDialog: document.querySelector("#attendance-unlock-dialog"),
    unlockForm: document.querySelector("#attendance-unlock-form"),
    password: document.querySelector("#attendance-password"),
    passwordVisibility: document.querySelector("#attendance-password-visibility"),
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
      localStorage.removeItem(unlockStorageKey);
    } catch (error) {
      console.warn("Expired persistent attendance unlock could not be cleared:", error);
    }
    try {
      sessionStorage.removeItem(unlockStorageKey);
    } catch (error) {
      console.warn("Expired session attendance unlock could not be cleared:", error);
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
      cached = JSON.parse(localStorage.getItem(unlockStorageKey) || "null");
    } catch (error) {
      console.warn("Persistent attendance unlock is unavailable:", error);
    }
    if (!cached) {
      try {
        cached = JSON.parse(sessionStorage.getItem(unlockStorageKey) || "null");
        if (cached) {
          try {
            localStorage.setItem(unlockStorageKey, JSON.stringify(cached));
            sessionStorage.removeItem(unlockStorageKey);
          } catch (error) {
            console.warn("Attendance unlock will remain limited to this session:", error);
          }
        }
      } catch (error) {
        console.warn("Attendance unlock cache is unavailable:", error);
      }
    }
    if (cached?.token && Date.parse(cached.expiresAt) > Date.now()) {
      state.unlock = cached;
      scheduleUnlockExpiry(cached.expiresAt);
      return cached;
    }
    if (cached) {
      try {
        localStorage.removeItem(unlockStorageKey);
      } catch (error) {
        console.warn("Expired persistent attendance unlock could not be cleared:", error);
      }
      try {
        sessionStorage.removeItem(unlockStorageKey);
      } catch (error) {
        console.warn("Expired session attendance unlock could not be cleared:", error);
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
      if (error instanceof Error && /D1_ERROR:.*daily row read limit/i.test(error.message)) {
        throw new Error(d1QuotaMessage);
      }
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
      return { ...event, allSchedules: event.schedules || [], schedules };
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

  function preferredGatheringOccurrence(events, now) {
    const candidates = [];
    (events || []).forEach((event) => {
      (event.schedules || []).forEach((schedule) => {
        const occurrence = scheduleOccurrence(event, schedule, now);
        if (!occurrence) return;
        const weekday = String(schedule.dayOfWeek || "").trim().toLowerCase();
        const isRecurring = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
          .some((day) => day === weekday || day.slice(0, 3) === weekday);
        const starts = isRecurring
          ? [-7, 0, 7].map((days) => new Date(occurrence.start.getTime() + days * 24 * 60 * 60 * 1000))
          : [occurrence.start];

        starts.forEach((start) => {
          const endTime = parseScheduleTime(schedule.endTime);
          const end = endTime
            ? manilaScheduleStart(dateInputValue(start), endTime)
            : new Date(start.getTime() + 2 * 60 * 60 * 1000);
          if (end <= start) end.setTime(end.getTime() + 24 * 60 * 60 * 1000);
          candidates.push({
            event,
            schedule,
            start,
            active: start <= now && now < end
          });
        });
      });
    });

    const today = dateInputValue(now);
    const todaysCandidates = candidates.filter((item) => dateInputValue(item.start) === today);
    const relevantCandidates = todaysCandidates.length ? todaysCandidates : candidates;
    const current = relevantCandidates.filter((item) => item.active).sort((a, b) => b.start - a.start)[0];
    const previous = relevantCandidates.filter((item) => !item.active && item.start <= now)
      .sort((a, b) => b.start - a.start)[0];
    const upcoming = relevantCandidates.filter((item) => item.start > now)
      .sort((a, b) => a.start - b.start)[0];
    return current || previous || upcoming || null;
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
        if (occurrence && occurrence.start <= now &&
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
    elements.event.disabled = false;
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
    const now = new Date();
    const preferred = preferredGatheringOccurrence(state.events, now);
    const latest = latestScheduleOccurrence(state.events, now);
    const manuallySelectedContext = state.eventWasManuallySelected || state.scheduleWasManuallySelected;
    const preferredEventExists = preferred && state.events.some((event) =>
      String(event.eventId) === String(preferred.event.eventId)
    );
    state.selectedEventId = manuallySelectedContext && previousEventExists
      ? previousEventId
      : preferredEventExists
        ? preferred.event.eventId
        : priorityEventExists
          ? state.priorityEventId
          : latest?.event.eventId || state.events[0]?.eventId || "";
    elements.event.value = state.selectedEventId;
    const preferredScheduleId = preferredEventExists &&
      String(preferred.event.eventId) === String(state.selectedEventId)
      ? preferred.schedule.scheduleId
      : String(state.selectedEventId) === String(state.priorityEventId)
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
    const range = attendanceOccurrenceRange(selectedEvent(), context.date);
    state.records.filter((record) =>
      isRecordInOccurrenceOrSelectedDate(record, context, range) &&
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

  function shiftAttendanceDate(date, days) {
    const value = new Date(`${date}T12:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }

  function attendanceOccurrenceRange(event, date) {
    const names = [event?.name, event?.category]
      .map((value) => String(value || "").trim().toLowerCase());
    if (names.some((name) => name.startsWith("special") || /special\s*event|day\s*\d/i.test(name))) {
      return { startDate: date, endDate: shiftAttendanceDate(date, 1) };
    }

    let startDay;
    let spanDays;
    if (names.some((name) => /^(?:weekly\s+)?prayer\s*meeting/.test(name))) {
      startDay = 3;
      spanDays = 1;
    } else if (names.some((name) => /^(?:weekly\s+)?worship\s*service/.test(name))) {
      startDay = 6;
      spanDays = 1;
    } else if (names.some((name) => /^(?:weekly\s+)?thanksgiving(?:\s+service)?/.test(name))) {
      startDay = 6;
      spanDays = 2;
    } else {
      return { startDate: date, endDate: shiftAttendanceDate(date, 1) };
    }

    const dayOfWeek = new Date(`${date}T12:00:00Z`).getUTCDay();
    const startDate = shiftAttendanceDate(date, -((dayOfWeek - startDay + 7) % 7));
    return { startDate, endDate: shiftAttendanceDate(startDate, spanDays) };
  }

  function isRecordInOccurrenceOrSelectedDate(record, context, range) {
    const recordDate = String(record.eventDate || record.date || "").slice(0, 10);
    return String(record.eventId) === context.eventId &&
      ((recordDate >= range.startDate && recordDate < range.endDate) || recordDate === context.date);
  }

  function currentBatchAttendees() {
    const context = currentContext();
    const range = attendanceOccurrenceRange(selectedEvent(), context.date);
    const attendedIds = new Set(state.records.filter((record) =>
      isRecordInOccurrenceOrSelectedDate(record, context, range) &&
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
    elements.historyButton.title = "View all attendees for this gathering, including other schedules";
  }

  function selectedEventOccurrenceLabel() {
    const event = selectedEvent();
    let range = attendanceOccurrenceRange(event, state.selectedDate);
    if (state.selectedDate < range.startDate || state.selectedDate >= range.endDate) {
      range = {
        startDate: state.selectedDate,
        endDate: shiftAttendanceDate(state.selectedDate, 1)
      };
    }
    const lastDate = shiftAttendanceDate(range.endDate, -1);
    const dateLabel = range.startDate === lastDate
      ? formatAttendanceDate(range.startDate)
      : `${formatAttendanceDate(range.startDate)} – ${formatAttendanceDate(lastDate)}`;
    return [
      event?.name || "",
      "All schedules",
      dateLabel
    ].filter(Boolean).join(" · ");
  }

  function renderAttendanceHistory() {
    const occurrenceLabel = selectedEventOccurrenceLabel();
    elements.historySummary.textContent = occurrenceLabel;
    elements.historyList.replaceChildren();
    const attendees = currentBatchAttendees();
    if (!attendees.length) {
      elements.historyList.appendChild(emptyMessage("No youth members are marked present for this event occurrence yet."));
      return;
    }
    attendees.forEach((member) => {
      const row = document.createElement("article");
      row.className = "attendance-history-row";
      row.setAttribute("role", "listitem");
      const name = document.createElement("strong");
      name.textContent = member.name || "Name not recorded";
      const details = document.createElement("small");
      details.textContent = [member.category || "Youth", occurrenceLabel, "Present"].join(" · ");
      row.append(name, details);
      elements.historyList.appendChild(row);
    });
  }

  function showMemberAttendanceHistory(member) {
    const context = currentContext();
    const event = selectedEvent();
    const range = attendanceOccurrenceRange(event, context.date);
    const memberId = String(member.memberId || "");
    const batches = new Map();
    state.records.filter((record) =>
      isRecordInOccurrenceOrSelectedDate(record, context, range) &&
      String(record.memberId) === memberId &&
      isPresent(record.status)
    ).forEach((record) => {
      const date = String(record.eventDate || record.date || "").slice(0, 10);
      const scheduleId = String(record.scheduleId || "");
      const key = `${date}|${scheduleId}`;
      if (!batches.has(key)) batches.set(key, { ...record, eventDate: date, scheduleId });
    });

    elements.memberHistoryTitle.textContent = `Attendance details · ${member.name || memberId}`;
    elements.memberHistorySummary.textContent = selectedEventOccurrenceLabel();
    elements.memberHistoryList.replaceChildren();
    if (!batches.size) {
      elements.memberHistoryList.appendChild(emptyMessage("No saved Present batches were found for this gathering."));
      elements.memberHistoryDialog.showModal();
      return;
    }

    [...batches.values()]
      .sort((first, second) => first.eventDate.localeCompare(second.eventDate) ||
        String(first.scheduleId).localeCompare(String(second.scheduleId)))
      .forEach((record) => {
        const schedule = (event?.allSchedules || event?.schedules || []).find((item) =>
          String(item.scheduleId) === String(record.scheduleId)
        );
        const batchLabel = [
          schedule?.name && schedule.name !== "Schedule" ? schedule.name : "",
          schedule?.dayOfWeek || "",
          schedule?.time || ""
        ].filter(Boolean).join(" · ") || "Schedule name unavailable";
        const row = document.createElement("article");
        row.className = "attendance-member-history-row";
        row.setAttribute("role", "listitem");
        const date = document.createElement("strong");
        date.textContent = formatAttendanceDate(record.eventDate);
        const batch = document.createElement("span");
        batch.textContent = batchLabel;
        const status = document.createElement("span");
        status.className = "attendance-member-history-status";
        status.textContent = "Present";
        row.append(date, batch, status);
        elements.memberHistoryList.appendChild(row);
      });
    elements.memberHistoryDialog.showModal();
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
    const actions = document.createElement("div");
    actions.className = "attendance-row-actions";
    const historyButton = document.createElement("button");
    historyButton.type = "button";
    historyButton.className = "attendance-member-history-trigger";
    historyButton.title = `View saved schedule batches for ${name}`;
    historyButton.setAttribute("aria-label", historyButton.title);
    historyButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 2.64-6.36L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>';
    historyButton.addEventListener("click", () => showMemberAttendanceHistory(member));
    actions.append(historyButton, button);
    row.append(initials, person, actions);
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
          onRefreshError(error) {
            if (requestId === state.requestId) {
              const quotaReached = error instanceof Error && error.message === d1QuotaMessage;
              showMessage(
                quotaReached ? d1QuotaMessage : "Offline. Showing saved attendance data.",
                quotaReached ? "error" : "info"
              );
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
      if (state.loadError === d1QuotaMessage) {
        elements.event.replaceChildren(new Option("Unavailable right now", ""));
        elements.event.disabled = true;
        elements.schedule.replaceChildren(new Option("Try again at 8:00 AM", ""));
        elements.schedule.disabled = true;
      }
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
    elements.password.type = "password";
    elements.passwordVisibility.setAttribute("aria-pressed", "false");
    elements.passwordVisibility.setAttribute("aria-label", "Show password");
    elements.passwordVisibility.title = "Show password";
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
            localStorage.setItem(unlockStorageKey, JSON.stringify(state.unlock));
          } catch (error) {
            console.warn("Persistent attendance unlock is unavailable; saving for this session:", error);
            try {
              sessionStorage.setItem(unlockStorageKey, JSON.stringify(state.unlock));
            } catch (sessionError) {
              console.warn("Attendance unlock could not be saved in browser storage:", sessionError);
            }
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
  elements.closeMemberHistory.addEventListener("click", () => elements.memberHistoryDialog.close());
  elements.search.addEventListener("input", renderRoster);
  elements.passwordVisibility.addEventListener("click", () => {
    const visible = elements.password.type === "password";
    elements.password.type = visible ? "text" : "password";
    elements.passwordVisibility.setAttribute("aria-pressed", String(visible));
    elements.passwordVisibility.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    elements.passwordVisibility.title = visible ? "Hide password" : "Show password";
  });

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
