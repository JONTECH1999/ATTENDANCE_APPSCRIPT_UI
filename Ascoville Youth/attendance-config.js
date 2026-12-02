(() => {
  const apiUrl = "https://ascoville-attendance.ascovilleyouthrecords2.workers.dev/api";
  const roles = ["secretary", "members", "operations", "auditor", "admin", "youth_attendance"];

  window.ascovilleApiCall = async (method, ...args) => {
    const roleUnlocks = {};
    for (const role of roles) {
      try {
        const key = `attendance-role-unlocked-${role}`;
        const cached = JSON.parse(sessionStorage.getItem(key) || "null");
        if (cached?.token && Date.parse(cached.expiresAt) > Date.now()) {
          roleUnlocks[role] = cached.token;
        } else if (cached) {
          sessionStorage.removeItem(key);
        }
      } catch (error) {
        console.warn("Attendance role access could not be read from this session:", error);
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
