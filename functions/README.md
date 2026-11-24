# Attendance API Firebase Functions

Deploy the Node.js 22 HTTPS function after configuring these Firebase Functions secrets:

- `ATTENDANCE_SECRETARY_PASSWORD`
- `MEMBERS_PASSWORD`
- `ATTENDANCE_OPERATIONS_PASSWORD`
- `ATTENDANCE_AUDITOR_PASSWORD`
- `ATTENDANCE_ADMIN_PASSWORD`

Set these five role-password secrets before deploying. The attendance assistant features (`suggestFastAttendanceFromText` and `askAttendanceAI`) are unavailable unless an Anthropic API key is configured; the rest of the API does not require one. From the repository root, run `npm --prefix functions install`, `npm --prefix functions run build`, then `firebase deploy --only functions:attendanceApi`.
