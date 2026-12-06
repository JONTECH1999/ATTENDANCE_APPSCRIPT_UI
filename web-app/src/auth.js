window.downloadMasterlistWorkbook = async members => {
  const { downloadMasterlistWorkbook } = await import('./masterlist-export.js');
  return downloadMasterlistWorkbook(members);
};

const roles = ['secretary', 'members', 'operations', 'auditor', 'admin'];
const labels = {
  secretary: 'Secretary',
  members: 'Members',
  operations: 'Operations Officer',
  auditor: 'Auditor',
  admin: 'Admin'
};
const unlockExpiryTimers = new Map();
let accessPromptPromise = null;
let accessDeclined = false;

function notifyRoleAccessChanged(eventName, role) {
  window.clearAttendanceApiCache?.();
  window.dispatchEvent(new CustomEvent(eventName, { detail: { role } }));
}

function scheduleUnlockExpiry(role, cached) {
  clearTimeout(unlockExpiryTimers.get(role));
  const delay = Date.parse(cached.expiresAt) - Date.now();
  if (delay <= 0) {
    localStorage.removeItem(`attendance-role-unlocked-${role}`);
    notifyRoleAccessChanged('attendance-role-locked', role);
    return;
  }
  unlockExpiryTimers.set(role, window.setTimeout(() => {
    let current;
    try {
      current = JSON.parse(localStorage.getItem(`attendance-role-unlocked-${role}`) || 'null');
    } catch (error) {
      console.warn('Edit authorization cache is unavailable:', error);
      return;
    }
    if (current?.token !== cached.token) return;
    if (Date.parse(current.expiresAt) <= Date.now()) {
      localStorage.removeItem(`attendance-role-unlocked-${role}`);
      notifyRoleAccessChanged('attendance-role-locked', role);
      return;
    }
    scheduleUnlockExpiry(role, current);
  }, Math.min(delay + 25, 2_147_000_000)));
}

window.attendanceProfile = null;
window.resolveAttendanceProfile(null);
window.setPublicDashboardMode?.(true);
document.documentElement.classList.remove('auth-pending');

function storedUnlock(role) {
  const key = `attendance-role-unlocked-${role}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached?.token && Date.parse(cached.expiresAt) > Date.now()) {
      scheduleUnlockExpiry(role, cached);
      return cached;
    }
    if (cached) notifyRoleAccessChanged('attendance-role-locked', role);
    localStorage.removeItem(key);
    return null;
  } catch (error) {
    console.warn('Edit authorization cache is unavailable:', error);
    return null;
  }
}

try {
  // Remove obsolete page-session tokens from versions that used sessionStorage.
  for (const role of roles) sessionStorage.removeItem(`attendance-role-unlocked-${role}`);
} catch (error) {
  console.warn('Previous attendance role tokens could not be cleared:', error);
}
try {
  localStorage.removeItem('attendance-dashboard-cache-v1');
  localStorage.removeItem('attendance-gathering-cache-v4');
} catch (error) {
  console.warn('Previous attendance dashboard data could not be cleared:', error);
}
window.clearAttendanceApiCache?.();

function requestAttendanceAccess() {
  if (roles.some(role => storedUnlock(role))) return Promise.resolve(true);
  if (accessDeclined) return Promise.resolve(false);
  if (!accessPromptPromise) {
    accessPromptPromise = (async () => {
      let promptError = '';
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const password = await window.openAttendanceAccessModal(promptError);
        if (!password) {
          accessDeclined = true;
          return false;
        }
        try {
          const result = await window.attendanceApiCall('authorizeAttendanceAccess', [password]);
          if (!result?.unlocks || !Object.keys(result.unlocks).length) {
            throw new Error('The access authorization response was invalid.');
          }
          const unlockedRoles = Object.entries(result.unlocks);
          for (const [role, unlock] of unlockedRoles) {
            if (!roles.includes(role) || !unlock?.token || !unlock?.expiresAt) {
              throw new Error('The access authorization response was invalid.');
            }
            localStorage.setItem(`attendance-role-unlocked-${role}`, JSON.stringify(unlock));
            scheduleUnlockExpiry(role, unlock);
            notifyRoleAccessChanged('attendance-role-unlocked', role);
          }
          showToast(`${unlockedRoles.map(([role]) => labels[role]).join(' / ')} access enabled on this browser.`, 'success');
          return true;
        } catch (error) {
          promptError = error.message || 'Access authorization failed.';
        }
      }
      accessDeclined = true;
      showToast(promptError, 'error');
      return false;
    })().finally(() => {
      accessPromptPromise = null;
    });
  }
  return accessPromptPromise;
}

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const useSupabaseApi = !apiBaseUrl && Boolean(supabaseUrl);
const attendanceApiUrl = apiBaseUrl
  ? `${apiBaseUrl}/api`
  : `${supabaseUrl}/functions/v1/attendance-api`;

window.attendanceApiCall = async (method, args) => {
  if (useSupabaseApi && !supabaseAnonKey) {
    throw new Error('Supabase API is selected but its public anon key is not configured.');
  }
  const roleUnlocks = {};
  for (const role of roles) {
    try {
      const unlock = storedUnlock(role);
      if (unlock) roleUnlocks[role] = unlock.token;
    } catch (error) {
      console.warn('Edit authorization cache is unavailable:', error);
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (useSupabaseApi) {
    headers.apikey = supabaseAnonKey;
    headers.Authorization = `Bearer ${supabaseAnonKey}`;
  }
  const response = await fetch(attendanceApiUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ method, args: args || [], roleUnlocks })
  });
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error(`The ${method} request returned an invalid response: ${error.message}`);
  }
  if (!response.ok) throw new Error(data?.error || `The ${method} request failed (${response.status}).`);
  if (data && typeof data === 'object' && data.error) throw new Error(data.error);
  return data;
};
window.ensureAttendanceAccess = () => {
  accessDeclined = false;
  return requestAttendanceAccess();
};
window.hasAttendanceAccess = () => roles.some(role => storedUnlock(role));
window.resolveAttendanceApi(window.attendanceApiCall);
window.resolveAttendanceAccess?.(true);

window.attendanceUnlock = async requiredRole => {
  if (!roles.includes(requiredRole)) {
    showToast('That editing role is not recognized.', 'error');
    return false;
  }
  const key = `attendance-role-unlocked-${requiredRole}`;
  try {
    if (storedUnlock(requiredRole) || requiredRole !== 'admin' && storedUnlock('admin')) return true;
  } catch (error) {
    console.warn('Edit authorization cache is unavailable:', error);
  }

  let promptError = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const password = await window.openAttendancePasswordModal(labels[requiredRole], promptError);
    if (password === null) return false;
    try {
      const result = await window.attendanceApiCall('authorizeAttendanceRole', [requiredRole, password]);
      if (!result?.token || !result?.expiresAt) throw new Error('The editing authorization response was invalid.');
      localStorage.setItem(key, JSON.stringify({
        token: result.token,
        expiresAt: result.expiresAt
      }));
      accessDeclined = false;
      scheduleUnlockExpiry(requiredRole, result);
      notifyRoleAccessChanged('attendance-role-unlocked', requiredRole);
      showToast(`${labels[requiredRole]} editing enabled on this browser.`, 'success');
      return true;
    } catch (error) {
      promptError = error.message || 'Editing authorization failed.';
      if (attempt === 2) {
        showToast(promptError, 'error');
        return false;
      }
    }
  }
  return false;
};

document.getElementById('profile-button')?.setAttribute('title', 'Unlock role access');

window.uploadAttendanceFile = async (upload, file) => {
  const signedUrl = upload?.signedUrl;
  if (!signedUrl) throw new Error('The file upload URL is missing.');
  const response = await fetch(signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
      'Cache-Control': 'private, max-age=31536000'
    },
    body: file
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `The file upload failed (${response.status}).`);
  }
};
