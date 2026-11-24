import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceRoot = resolve(appRoot, '..');
const includedModules = [
  'Members',
  'FastAttendance',
  'WeeklySchedule',
  'SpecialEvents',
  'EventHistory',
  'Masterlist',
  'Statistics',
  'Reports',
  'Cleaners',
  'Settings',
  'Auditing'
];

let html = await readFile(resolve(sourceRoot, 'AttendanceDashboard.html'), 'utf8');
for (const moduleName of includedModules) {
  const moduleHtml = await readFile(resolve(sourceRoot, `${moduleName}.html`), 'utf8');
  html = html.replace(`<?!= include('${moduleName}'); ?>`, moduleHtml);
}

if (html.includes('<?!= include(')) throw new Error('A dashboard HTML include was not resolved.');

html = html.replace(
  /const runner = google\.script\.run\.withSuccessHandler\(resolve\)\.withFailureHandler\(reject\);\s*runner\[method\]\(\.\.\.args\);/,
  'window.attendanceApiReady.then(api => api(method, args)).then(resolve, reject);'
);
if (html.includes('google.script.run')) throw new Error('The Apps Script bridge was not replaced.');

html = html.replace(
  /const validPages = \[[\s\S]*?\];/,
  "const validPages = ['Dashboard', 'Members', 'Fast Attendance', 'Weekly Schedule', 'Event History', 'Masterlist', 'Statistics', 'Reports', 'Cleaners', 'Settings', 'Auditing'];"
);
html = html.replace(
  /(const validPages = \[[\s\S]*?\];[\s\S]*?)return 'Dashboard';/,
  "$1return 'Dashboard';"
);
html = html.replace(
  /  const _membersResizeObserver = new ResizeObserver\(\(\) => \{\r?\n    if \(state\.page === 'Members'\) renderMembersDirectory\(\);\r?\n  \}\);\r?\n  _membersResizeObserver\.observe\(document\.documentElement\);/,
  match => `  document.addEventListener('DOMContentLoaded', () => {\n${match}\n  });`
);

const bootstrap = `
  <script>
    window.attendanceApiReady = new Promise(resolve => { window.resolveAttendanceApi = resolve; });
    window.attendanceProfileReady = new Promise(resolve => { window.resolveAttendanceProfile = resolve; });
    window.attendanceAccessReady = new Promise(resolve => { window.resolveAttendanceAccess = resolve; });
  </script>`;
html = html.replace('</head>', `${bootstrap}\n</head>`);

html = html.replace('</body>', '<script type="module" src="/src/auth.js"></script>\n<script type="module" src="/src/pwa.js"></script>\n</body>');

await writeFile(resolve(appRoot, 'index.html'), html, 'utf8');
