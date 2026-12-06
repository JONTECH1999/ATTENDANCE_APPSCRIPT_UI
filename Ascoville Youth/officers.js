(() => {
  const status = document.querySelector("#officers-status");
  const groupsContainer = document.querySelector("#officers-groups");
  const officerPhotoFiles = {
    "bro. aljon alonzo": "./images/officers/aljon.jpg",
    "bro. dhave tuliao": "./images/officers/dave.jpg",
    "bro. exur gundaya": "./images/officers/exur.jpg",
    "sis. careline m. igay": "./images/officers/careline.jpg",
    "sis. celestina m. igay": "./images/officers/celestina.jpg",
    "sis. florwyn nicole formilleza": "./images/officers/florwyn.jpg",
    "sis. angelica alborte": "./images/officers/angelica.jpg",
    "sis. hyacinth tomias": "./images/officers/hyacinth.jpg",
    "bro. earl john oasan": "./images/officers/earl-john.jpg",
    "sis. madel sabandeja": "./images/officers/madel.jpg"
  };
  const officerPhotoFilesById = {
    "e96bd6a0-cf9b-4757-b634-aebee99ad2fe": "./images/officers/jaira.jpg"
  };

  function initials(name) {
    return String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase() || "?";
  }

  function formatPositionTitle(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
      .replace(/\bVp\b/g, "VP");
  }

  function getPositionLines(value) {
    const title = formatPositionTitle(value);
    if (/^Admin (?:Records|Membership|Communication)$/i.test(title)) {
      return { title, qualifier: "(Secretary)" };
    }
    const vicePresidentQualifier = title.match(/^(?:VP|Vice President)\s*\(?\s*(Internal|External)\s*\)?$/i);
    if (vicePresidentQualifier) {
      return {
        title: "Vice President",
        qualifier: `(${vicePresidentQualifier[1].toLowerCase() === "internal" ? "Internal" : "External"})`
      };
    }
    return { title, qualifier: "" };
  }

  function groupOfficers(officers) {
    const groups = new Map();
    officers.forEach((officer) => {
      const title = String(officer.title || "Other Positions").trim() || "Other Positions";
      if (!groups.has(title)) {
        const order = Number(officer.titleOrder);
        groups.set(title, {
          title,
          titleOrder: Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER,
          officers: []
        });
      }
      groups.get(title).officers.push(officer);
    });

    return [...groups.values()]
      .sort((a, b) => a.titleOrder - b.titleOrder || a.title.localeCompare(b.title))
      .map((group) => ({
        ...group,
        officers: group.officers.sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0))
      }));
  }

  function createOfficerCard(officer, positionTitle) {
    const name = String(officer.fullName || "").trim();
    const card = document.createElement("article");
    card.className = `officer-card${name ? "" : " is-open"}`;

    const photo = document.createElement("div");
    photo.className = "officer-photo";
    const initialsText = document.createElement("span");
    initialsText.className = "officer-photo-fallback";
    initialsText.textContent = initials(name);
    photo.appendChild(initialsText);

    const photoUrl = String(
      officer.photoUrl || officerPhotoFilesById[officer.id] || officerPhotoFiles[name.toLowerCase()] || ""
    ).trim();
    if (photoUrl) {
      const image = document.createElement("img");
      image.className = "officer-photo-image";
      image.src = photoUrl;
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error", () => image.remove(), { once: true });
      photo.appendChild(image);
    }

    const nameplate = document.createElement("div");
    const position = getPositionLines(positionTitle);
    nameplate.className = `officer-nameplate${position.qualifier ? " has-qualifier" : ""}`;
    const officerName = document.createElement("strong");
    officerName.textContent = name || "Position open";
    const role = document.createElement("span");
    role.textContent = name ? position.title : "Awaiting appointment";
    nameplate.append(officerName, role);
    if (name && position.qualifier) {
      const qualifier = document.createElement("span");
      qualifier.className = "officer-role-qualifier";
      qualifier.textContent = position.qualifier;
      nameplate.appendChild(qualifier);
    }

    card.append(photo, nameplate);
    return card;
  }

  function renderOfficers(officers) {
    groupsContainer.replaceChildren();
    if (!officers.length) {
      const empty = document.createElement("p");
      empty.className = "officers-empty";
      empty.textContent = "No officers are listed for this locale yet.";
      groupsContainer.appendChild(empty);
      return;
    }

    groupOfficers(officers).forEach((group) => {
      const section = document.createElement("section");
      section.className = "officers-group";

      const cards = document.createElement("div");
      cards.className = "officers-cards";
      group.officers.forEach((officer) => cards.appendChild(createOfficerCard(officer, group.title)));
      section.appendChild(cards);
      groupsContainer.appendChild(section);
    });
  }

  async function loadOfficers() {
    if (typeof window.ascovilleApiCall !== "function") {
      throw new Error("The officers service is not configured.");
    }
    const result = await window.ascovilleApiCall("getOfficers");
    if (!Array.isArray(result)) {
      throw new Error("The officers service returned unexpected data.");
    }
    return result;
  }

  window.YouthDeviceCache.load("officers.lineup.d1", loadOfficers, {
    onData(officers) {
      renderOfficers(officers);
      status.hidden = true;
    },
    onRefreshError() {
      status.textContent = "Offline. Showing the saved officers lineup.";
      status.classList.remove("error");
      status.hidden = false;
    },
    onFresh() {
      status.hidden = true;
    }
  })
    .catch((error) => {
      console.error("Unable to load officers:", error);
      status.textContent = "The officers lineup is temporarily unavailable. Please reload the page to try again.";
      status.classList.add("error");
      status.hidden = false;
    });
})();
