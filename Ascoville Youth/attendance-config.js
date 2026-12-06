(() => {
  const apiUrl = "https://ascoville-attendance.ascovilleyouthrecords2.workers.dev/api";
  const roles = ["secretary", "members", "operations", "auditor", "admin", "youth_attendance"];

  window.ascovilleApiCall = async (method, ...args) => {
    const roleUnlocks = {};
    for (const role of roles) {
      const key = `attendance-role-unlocked-${role}`;
      const storage = role === "youth_attendance" ? localStorage : sessionStorage;
      let cached = null;
      try {
        cached = JSON.parse(storage.getItem(key) || "null");
      } catch (error) {
        console.warn(`${role} access could not be read from its browser storage:`, error);
      }
      if (!cached && role === "youth_attendance") {
        try {
          cached = JSON.parse(sessionStorage.getItem(key) || "null");
          if (cached) {
            try {
              localStorage.setItem(key, JSON.stringify(cached));
              sessionStorage.removeItem(key);
            } catch (error) {
              console.warn("Youth Attendance unlock will remain limited to this session:", error);
            }
          }
        } catch (error) {
          console.warn("Youth Attendance session access could not be read:", error);
        }
      }
      if (cached?.token && Date.parse(cached.expiresAt) > Date.now()) {
        roleUnlocks[role] = cached.token;
      } else if (cached) {
        try {
          storage.removeItem(key);
        } catch (error) {
          console.warn(`Expired ${role} access could not be cleared:`, error);
        }
        if (role === "youth_attendance") {
          try {
            sessionStorage.removeItem(key);
          } catch (error) {
            console.warn("Expired Youth Attendance session access could not be cleared:", error);
          }
        }
      }
    }

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method, args, roleUnlocks })
    });
    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error(`The ${method} request returned an invalid response: ${error.message}`);
    }
    if (!response.ok || result?.error) {
      throw new Error(result?.error || `${method} request failed (${response.status}).`);
    }
    return result;
  };
})();
