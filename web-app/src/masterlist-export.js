import ExcelJS from 'exceljs';

const columnDefinitions = [
  { header: 'NO.', key: 'number', width: 7 },
  { header: 'CHURCH STATUS', key: 'membershipStatus', width: 24 },
  { header: 'LAST NAME', key: 'lastName', width: 22 },
  { header: 'FIRST NAME', key: 'firstName', width: 22 },
  { header: 'MIDDLE NAME (IF N/A, LEAVE IT BLANK)', key: 'middleName', width: 22 },
  { header: 'NAME', key: 'name', width: 32 },
  { header: 'CONTACT NUMBER', key: 'contactNumber', width: 18 },
  { header: 'GENDER', key: 'gender', width: 14 },
  { header: 'BAPTISMAL DATE', key: 'baptismalDate', width: 16 },
  { header: 'YEARS IN CHURCH', key: 'yearsInChurch', width: 14 },
  { header: 'SOCIO-ECONOMIC STATUS', key: 'socioEconomicStatus', width: 24 },
  { header: 'CONDITION', key: 'condition', width: 26 },
  { header: 'CHURCH COMMITTEE', key: 'committees', width: 28 },
  { header: 'MULTIPLE COMMITTEE', key: 'multipleCommittee', width: 28 },
  { header: 'FORMER KNC / MCGI TEENS BEFORE BAPTIZED?', key: 'formerKnc', width: 24 },
  { header: 'BIRTH DATE', key: 'birthday', width: 16 },
  { header: 'AGE', key: 'age', width: 12 },
  { header: 'FULL ADDRESS', key: 'address', width: 38 },
  { header: 'YOUTH WITH BAPTIZED PARENT/S', key: 'parentBaptismStatus', width: 26 },
  { header: 'MCGI FB ONLINE COMMUNITY', key: 'fbOnlineCommunity', width: 28 },
  { header: 'MCGI.TV', key: 'mcgiTv', width: 16 },
  { header: 'ACCOUNT REMARKS', key: 'accountRemarks', width: 34 }
];

const statusChoices = [
  'ACTIVE (LOCALE)',
  'ACTIVE (ZOOM)',
  'ACTIVE (OTHER LOCALE)',
  'ON & OFF',
  'INACTIVE',
  'SUSPENDED (ACTIVE)',
  'SUSPENDED (ON & OFF)'
];
const socioEconomicChoices = ['STUDENT', 'OUT OF SCHOOL YOUTH', 'EMPLOYED', 'PWD', 'VIDP', 'ULILANG LUBOS'];
const parentChoices = ['MOTHER ONLY', 'FATHER ONLY', 'BOTH MOTHER & FATHER', 'UNBAPTIZED PARENT/S'];
const officerRoles = [
  'President', 'Vice President (Internal)', 'Vice President (External)', 'Admin Records',
  'Admin Membership', 'Admin Communication', 'Finance Treasurer', 'Finance Auditor',
  'Project Coordinator', 'Operations - Events', 'Operations - Media Tech.',
  'Operations - Socmed', 'Operations - Editor'
];

function text(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function fullName(member) {
  return [member.firstName, member.middleName, member.lastName].map(text).filter(Boolean).join(' ');
}

function sortableMembers(members) {
  return members.slice().sort((left, right) =>
    text(left.lastName).localeCompare(text(right.lastName), 'en', { sensitivity: 'base' }) ||
    text(left.firstName).localeCompare(text(right.firstName), 'en', { sensitivity: 'base' }) ||
    text(left.middleName).localeCompare(text(right.middleName), 'en', { sensitivity: 'base' })
  );
}

function dateValue(value) {
  const match = text(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date;
}

function yearsSince(value) {
  const date = dateValue(value);
  if (!date) return '';
  const today = new Date();
  const todayYear = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Manila', year: 'numeric' }).format(today));
  const todayMonth = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Manila', month: 'numeric' }).format(today));
  const todayDay = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Manila', day: 'numeric' }).format(today));
  let age = todayYear - date.getUTCFullYear();
  if (todayMonth < date.getUTCMonth() + 1 ||
    todayMonth === date.getUTCMonth() + 1 && todayDay < date.getUTCDate()) age -= 1;
  return age >= 0 ? age : '';
}

function formatPhoneNumber(value) {
  const original = text(value);
  let digits = original.replace(/\D/g, '');
  if (digits.startsWith('63') && digits.length === 12) digits = `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith('9')) digits = `0${digits}`;
  if (/^09\d{9}$/.test(digits)) return `${digits.slice(0, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
  return original;
}

function toSortedCounts(members, field, choices) {
  const counts = new Map(choices.map(choice => [choice, 0]));
  for (const member of members) {
    const value = text(member[field]).toUpperCase();
    if (!value) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return Array.from(counts.entries());
}

function countByStatus(members, status) {
  return members.filter(member => text(member.membershipStatus).toUpperCase() === status).length;
}

function hasCommittee(member) {
  const value = text(member.committees);
  return Boolean(value) && !/^none$/i.test(value);
}

function addSummaryTable(sheet, { title, titleRange, headerRow, headers, rows }) {
  sheet.mergeCells(titleRange);
  const titleCell = sheet.getCell(titleRange.split(':')[0]);
  titleCell.value = title;
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF174F87' } };
  titleCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  const firstColumn = sheet.getCell(`${headers[0].column}${headerRow}`).col;
  headers.forEach(({ column, label }) => {
    const cell = sheet.getCell(`${column}${headerRow}`);
    cell.value = label;
    cell.font = { name: 'Arial', size: 9, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E7F5' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBorder();
  });
  rows.forEach((values, offset) => {
    const rowNumber = headerRow + offset + 1;
    values.forEach((value, index) => {
      const cell = sheet.getCell(rowNumber, firstColumn + index);
      cell.value = value;
      cell.font = { name: 'Arial', size: 9 };
      cell.alignment = { vertical: 'middle', horizontal: index === 0 ? 'left' : 'center', wrapText: true };
      cell.border = thinBorder();
    });
  });
}

function thinBorder() {
  return {
    top: { style: 'thin', color: { argb: 'FF808080' } },
    left: { style: 'thin', color: { argb: 'FF808080' } },
    bottom: { style: 'thin', color: { argb: 'FF808080' } },
    right: { style: 'thin', color: { argb: 'FF808080' } }
  };
}

function buildWorkbook(members) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Ascoville Youth';
  workbook.subject = 'Complete member Masterlist';
  workbook.title = 'Ascoville Youth Masterlist';
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties = { calcMode: 'auto', fullCalcOnLoad: true, forceFullCalc: true };

  const sheet = workbook.addWorksheet('MASTERLIST', {
    views: [{ state: 'frozen', ySplit: 16, showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });
  sheet.columns = columnDefinitions.map(({ key, width }) => ({ key, width }));
  for (let column = 23; column <= 26; column += 1) sheet.getColumn(column).width = column === 23 ? 3 : column === 26 ? 38 : 25;

  sheet.mergeCells('A1:V1');
  sheet.getCell('A1').value = 'SUMMARY | ASCO VILLE, CALOOCAN CITY';
  sheet.mergeCells('X1:Z1');
  sheet.getCell('X1').value = 'SUMMARY OF OFFICERS | ASCO VILLE, CALOOCAN CITY';
  for (const address of ['A1', 'X1']) {
    const cell = sheet.getCell(address);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF174F87' } };
    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  sheet.getRow(1).height = 23;

  const statuses = [...new Set([...statusChoices, ...members.map(member => text(member.membershipStatus).toUpperCase()).filter(Boolean)])];
  addSummaryTable(sheet, {
    title: 'CHURCH STATUS',
    titleRange: 'A2:D2',
    headerRow: 3,
    headers: [{ column: 'A', label: 'CHURCH STATUS' }, { column: 'B', label: 'TOTAL NUMBER' },
      { column: 'C', label: 'WITH COMMITTEE' }, { column: 'D', label: 'NON-COMMITTEE' }],
    rows: [
      ...statuses.map(status => {
        const statusMembers = members.filter(member => text(member.membershipStatus).toUpperCase() === status);
        const committeeCount = statusMembers.filter(hasCommittee).length;
        return [status, statusMembers.length, committeeCount, statusMembers.length - committeeCount];
      }),
      ['TOTAL', members.length, members.filter(hasCommittee).length, members.filter(member => !hasCommittee(member)).length]
    ]
  });
  addSummaryTable(sheet, {
    title: 'SOCIO-ECONOMIC STATUS',
    titleRange: 'K2:L2',
    headerRow: 3,
    headers: [{ column: 'K', label: 'SOCIO-ECONOMIC STATUS' }, { column: 'L', label: 'TOTAL NUMBER' }],
    rows: [...toSortedCounts(members, 'socioEconomicStatus', socioEconomicChoices), ['TOTAL', members.length]]
  });
  addSummaryTable(sheet, {
    title: "YOUTH WITH BAPTIZED PARENT/S",
    titleRange: 'N2:O2',
    headerRow: 3,
    headers: [{ column: 'N', label: 'PARENTS’ DEMOGRAPHICS' }, { column: 'O', label: 'TOTAL NUMBER' }],
    rows: [...toSortedCounts(members, 'parentBaptismStatus', parentChoices), ['TOTAL', members.length]]
  });

  addSummaryTable(sheet, {
    title: 'OFFICERS LINE UP',
    titleRange: 'X2:Z2',
    headerRow: 3,
    headers: [{ column: 'X', label: 'OFFICER ROLE' }, { column: 'Y', label: 'TOTAL' }, { column: 'Z', label: 'NAME' }],
    rows: officerRoles.map(role => {
      const assigned = members.filter(member => text(member.committees).toLowerCase().includes(role.toLowerCase()));
      return [role.toUpperCase(), assigned.length, assigned.map(member => fullName(member) || text(member.name)).filter(Boolean).join(', ')];
    })
  });

  sheet.mergeCells('A14:V14');
  sheet.getCell('A14').value = 'MASTERLIST | ASCO VILLE, CALOOCAN CITY';
  sheet.getCell('A14').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF174F87' } };
  sheet.getCell('A14').font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getCell('A14').alignment = { horizontal: 'left', vertical: 'middle' };
  sheet.getRow(14).height = 25;

  const prompts = [
    '', '', 'ALPHABETICAL: LAST, FIRST, MIDDLE', 'ALPHABETICAL: LAST, FIRST, MIDDLE', 'IF N/A, LEAVE BLANK',
    'AUTO-GENERATED FULL NAME', 'FORMAT: 09XX-XXX-XXXX', '', 'FORMAT: MM.DD.YYYY', 'AUTO-COMPUTED',
    'PLEASE SPECIFY', 'IF PWD OR VIDP, SPECIFY CONDITION', 'PLEASE SPECIFY', 'LIST EACH COMMITTEE',
    'PLEASE SPECIFY', 'FORMAT: MM.DD.YYYY', 'AUTO-COMPUTED', 'PLEASE SPECIFY', 'PARENTS’ DEMOGRAPHICS',
    'PLEASE SPECIFY', 'PLEASE SPECIFY', 'PLEASE SPECIFY'
  ];
  prompts.forEach((prompt, index) => {
    const cell = sheet.getCell(15, index + 1);
    cell.value = prompt;
    cell.font = { name: 'Arial', size: 8, bold: true, italic: true, color: { argb: 'FFB00020' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  sheet.getRow(15).height = 36;

  columnDefinitions.forEach(({ header }, index) => {
    const cell = sheet.getCell(16, index + 1);
    cell.value = header;
    cell.font = { name: 'Arial', size: 9, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E7F5' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBorder();
  });
  sheet.getRow(16).height = 40;

  const sorted = sortableMembers(members);
  const firstDataRow = 17;
  sorted.forEach((member, index) => {
    const rowNumber = firstDataRow + index;
    const name = fullName(member);
    const baptismalDate = dateValue(member.baptismalDate);
    const birthday = dateValue(member.birthday);
    const yearsCell = sheet.getCell(rowNumber, 10);
    const ageCell = sheet.getCell(rowNumber, 17);
    const values = [
      index + 1,
      text(member.membershipStatus).toUpperCase(),
      text(member.lastName),
      text(member.firstName),
      text(member.middleName),
      name || text(member.name),
      formatPhoneNumber(member.contactNumber),
      text(member.gender),
      baptismalDate,
      baptismalDate ? { formula: `IF(I${rowNumber}="","",DATEDIF(I${rowNumber},TODAY(),"Y"))`, result: yearsSince(member.baptismalDate) } : '',
      text(member.socioEconomicStatus),
      text(member.condition),
      text(member.committees),
      text(member.multipleCommittee),
      text(member.formerKnc),
      birthday,
      birthday ? { formula: `IF(P${rowNumber}="","",DATEDIF(P${rowNumber},TODAY(),"Y"))`, result: yearsSince(member.birthday) } : '',
      text(member.address),
      text(member.parentBaptismStatus),
      text(member.fbOnlineCommunity),
      text(member.mcgiTv),
      text(member.accountRemarks)
    ];
    values.forEach((value, columnIndex) => {
      const cell = sheet.getCell(rowNumber, columnIndex + 1);
      cell.value = value;
      cell.font = { name: 'Arial', size: 9 };
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = thinBorder();
      if (rowNumber % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F6F9' } };
    });
    for (const column of [9, 16]) sheet.getCell(rowNumber, column).numFmt = 'mm.dd.yyyy';
    for (const column of [10, 17]) sheet.getCell(rowNumber, column).alignment = { horizontal: 'center', vertical: 'top' };
    sheet.getRow(rowNumber).height = 30;
    yearsCell.numFmt = '0';
    ageCell.numFmt = '0';
  });

  const lastRow = Math.max(firstDataRow, firstDataRow + sorted.length - 1);
  sheet.autoFilter = { from: 'A16', to: `V${lastRow}` };
  sheet.pageSetup.printArea = `A1:Z${lastRow}`;
  sheet.pageSetup.margins = { left: 0.2, right: 0.2, top: 0.3, bottom: 0.3, header: 0.1, footer: 0.1 };
  sheet.headerFooter.oddFooter = '&CPage &P of &N';
  sheet.getColumn(7).numFmt = '@';
  return workbook;
}

export async function downloadMasterlistWorkbook(members) {
  if (!Array.isArray(members) || !members.length) throw new Error('No member records are available to download.');
  const workbook = buildWorkbook(members);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  link.href = url;
  link.download = `Ascoville-Masterlist-${date}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { recordCount: members.length };
}
