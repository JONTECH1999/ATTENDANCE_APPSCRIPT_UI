(() => {
  const status = document.querySelector("#cleaners-status");
  const latestList = document.querySelector("#cleaner-latest-list");
  const historyList = document.querySelector("#cleaner-history-list");

  function showEmptyMessage(container, message) {
    const empty = document.createElement("p");
    empty.className = "cleaners-empty";
    empty.textContent = message;
    container.replaceChildren(empty);
  }

  function normalizeName(name) {
    return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function formatDate(value) {
    if (!value) return "Date not available";
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const date = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(date);
  }

  function groupAssignments(assignments) {
    const groupsByKey = new Map();
    assignments.forEach((assignment) => {
      const eventDate = String(assignment.eventDate || "");
      const eventLabel = String(assignment.eventLabel || "Cleaner assignment");
      const key = `${eventDate}|||${eventLabel}`;
      if (!groupsByKey.has(key)) {
        groupsByKey.set(key, { eventDate, eventLabel, names: [] });
      }
      groupsByKey.get(key).names.push(String(assignment.memberName || assignment.memberId || "Unnamed youth"));
    });
    return [...groupsByKey.values()].sort((a, b) => b.eventDate.localeCompare(a.eventDate));
  }

  function createEventRow(group, latestNames) {
    const row = document.createElement("article");
    row.className = "cleaners-event";

    const date = document.createElement("time");
    date.className = "cleaners-event-date";
    date.textContent = formatDate(group.eventDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(group.eventDate)) date.dateTime = group.eventDate;

    const details = document.createElement("div");
    details.className = "cleaners-event-details";

    const label = document.createElement("strong");
    label.className = "cleaners-event-label";
    label.textContent = group.eventLabel;

    const names = document.createElement("div");
    names.className = "cleaners-name-list";
    group.names.forEach((name) => {
      const person = document.createElement("span");
      person.className = "cleaners-person";
      person.textContent = name;
      if (latestNames.has(normalizeName(name))) person.classList.add("is-latest");
      names.appendChild(person);
    });

    details.append(label, names);
    row.append(date, details);
    return row;
  }

  function renderAssignments(assignments) {
    const groups = groupAssignments(assignments);
    latestList.replaceChildren();
    historyList.replaceChildren();

    if (!groups.length) {
      showEmptyMessage(latestList, "No cleaner assignments recorded yet.");
      showEmptyMessage(historyList, "No earlier cleaner assignments recorded yet.");
      return;
    }

    const latestNames = new Set(groups[0].names.map(normalizeName));
    latestList.appendChild(createEventRow(groups[0], latestNames));

    const earlierGroups = groups.slice(1);
    if (!earlierGroups.length) {
      showEmptyMessage(historyList, "No earlier cleaner assignments recorded yet.");
      return;
    }
    earlierGroups.forEach((group) => historyList.appendChild(createEventRow(group, latestNames)));
  }

  async function loadAssignments() {
    if (typeof window.ascovilleApiCall !== "function") {
      throw new Error("Cleaner assignments are not configured.");
    }
    const result = await window.ascovilleApiCall("getCleanerAssignments");
    if (!Array.isArray(result)) {
      throw new Error("The cleaner service returned unexpected data.");
    }
    return result;
  }

  window.YouthDeviceCache.load("cleaners.assignments.d1", loadAssignments, {
    onData(assignments) {
      renderAssignments(assignments);
      status.hidden = true;
    },
    onRefreshError() {
      status.textContent = "Offline. Showing saved cleaner assignments.";
      status.classList.remove("error");
      status.hidden = false;
    },
    onFresh() {
      status.hidden = true;
    }
  })
    .catch((error) => {
      console.error("Unable to load cleaner assignments:", error);
      status.textContent = "Cleaner assignments are temporarily unavailable. Please reload the page to try again.";
      status.classList.add("error");
      status.hidden = false;
    });
})();
