/* eslint-disable no-console */
// Kiểm tra cục bộ không cần Apps Script runtime hoặc npm package bên ngoài.
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const requiredFiles = [
  'appsscript.json', 'Constants.gs', 'Config.gs', 'Setup.gs', 'Menu.gs',
  'SubmissionService.gs', 'GeminiService.gs', 'GradingService.gs',
  'NotificationService.gs', 'ReportDashboardService.gs', 'README.md',
];
const requiredEntrypoints = [
  'initializeSystem', 'handleFormSubmit', 'synchronizeSubmissions',
  'gradeSelectedSubmissionWithAi', 'gradePendingSubmissionsWithAi',
  'approveSelectedGrade', 'sendDeadlineReminders', 'sendDeadlineRemindersFromMenu',
  'refreshDashboard', 'refreshDashboardFromMenu', 'createGradeReportForClass',
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function read(name) {
  return fs.readFileSync(path.join(root, name), 'utf8');
}

for (const file of requiredFiles) {
  assert(fs.existsSync(path.join(root, file)), `Missing required file: ${file}`);
}

const manifest = JSON.parse(read('appsscript.json'));
assert(manifest.runtimeVersion === 'V8', 'Apps Script must use V8 runtime.');
assert(Array.isArray(manifest.oauthScopes), 'Manifest must define OAuth scopes.');
assert(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.external_request'),
  'UrlFetch scope is required for Gemini API.');

const sourceFiles = fs.readdirSync(root).filter((file) => file.endsWith('.gs'));
const mergedSource = sourceFiles.map(read).join('\n');
for (const entrypoint of requiredEntrypoints) {
  assert(new RegExp(`function\\s+${entrypoint}\\s*\\(`).test(mergedSource),
    `Missing required entrypoint: ${entrypoint}`);
}

assert(!/GEMINI_API_KEY\s*=\s*['"][^'"]+/.test(mergedSource),
  'A Gemini API key must never be hard-coded in source.');
assert(mergedSource.includes('PropertiesService.getScriptProperties()'),
  'Gemini API key must be read from Script Properties.');
assert(mergedSource.includes('responseMimeType'),
  'Gemini response must request structured JSON.');
assert(mergedSource.includes('DiemAIDeXuat') && mergedSource.includes('DiemChinhThuc'),
  'AI suggested score and official score must remain separate.');
const webAppSource = read('WebApp.gs');
const templateMatch = webAppSource.match(/createTemplateFromFile\(['"]([^'"]+)['"]\)/);
assert(templateMatch, 'Web App must load an HTML template.');
assert(fs.existsSync(path.join(root, `${templateMatch[1]}.html`)),
  `Web App template is missing: ${templateMatch[1]}.html`);
assert(!webAppSource.includes('XFrameOptionsMode.ALLOWALL'),
  'Web App must not disable X-Frame-Options without an explicit embedding requirement.');

for (const file of sourceFiles) {
  const source = read(file);
  const tempFile = path.join(root, `.static-check-${process.pid}-${path.basename(file, '.gs')}.js`);
  fs.writeFileSync(tempFile, source, 'utf8');
  try {
    const result = childProcess.spawnSync(process.execPath, ['--check', tempFile], { encoding: 'utf8' });
    assert(result.status === 0, `Syntax error in ${file}: ${result.stderr || result.stdout}`);
  } finally {
    fs.unlinkSync(tempFile);
  }
}

// Chạy unit test cho các hàm thuần logic trong VM sandbox.
const sandbox = { console };
vm.createContext(sandbox);
for (const file of ['Constants.gs', 'Utils.gs', 'StudentAssignmentService.gs', 'GeminiService.gs', 'NotificationService.gs']) {
  vm.runInContext(read(file), sandbox, { filename: file });
}

assert(sandbox.extractGoogleDriveFileId_('https://github.com/user/very-long-repository-name-1234567890') === '',
  'GitHub URL must not be parsed as Google Drive file ID.');
assert(sandbox.extractGoogleDriveFileId_('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=sharing') === '1AbCdEfGhIjKlMnOpQrStUvWxYz12345',
  'Should extract Drive file ID from /file/d/... URL.');
assert(sandbox.extractGoogleDriveFileId_('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz12345') === '1AbCdEfGhIjKlMnOpQrStUvWxYz12345',
  'Should extract Drive file ID from ?id=... URL.');

const vnDateMs = sandbox.parseDateMs_('31/12/2026 23:59');
assert(vnDateMs !== null && new Date(vnDateMs).getFullYear() === 2026 && new Date(vnDateMs).getMonth() === 11 && new Date(vnDateMs).getDate() === 31,
  'Should parse dd/MM/yyyy HH:mm Vietnamese date string.');
assert(sandbox.parseDateMs_('31/02/2026') === null, 'Invalid calendar date should return null.');

const aiValidated = sandbox.validateAiResult_({ diemDeXuat: 15, trangThai: 'CO_THE_CHAM', diemManh: ['A', 'B'] }, 10);
assert(aiValidated.diemDeXuat === 10, 'AI proposed score must be clamped to maxScore.');
assert(aiValidated.trangThai === 'CO_THE_CHAM', 'Valid AI status should be preserved.');

const parsedJson = sandbox.safeJsonParse_('```json\n{"trangThai":"CO_THE_CHAM","diemDeXuat":8.5}\n```');
assert(parsedJson.diemDeXuat === 8.5, 'safeJsonParse_ should strip fenced JSON markdown.');

assert(sandbox.isAssignmentApplicableToClass_({ data: { LopApDung: '10A1, 10A2' } }, '10a2') === true,
  'Class matching should be case-insensitive.');
assert(sandbox.isAssignmentApplicableToClass_({ data: { LopApDung: '10A1' } }, '11A1') === false,
  'Unassigned class should return false.');

const groupAssignment = { data: { MaBai: 'BT_NHOM', LoaiBai: 'Nhom' } };
const groupMember = { data: { MaHS: 'HS002', MaNhom: 'NHOM_01' } };
const validGroupSubmission = [{ data: { MaBai: 'BT_NHOM', MaHS: 'HS001', MaNhom: 'NHOM_01', TrangThaiNop: 'CHO_CHAM' } }];
assert(sandbox.hasStudentSubmittedAssignment_(groupMember, groupAssignment, validGroupSubmission) === true,
  'A valid group submission must count as submitted for every group member.');
const invalidGroupSubmission = [{ data: { MaBai: 'BT_NHOM', MaHS: 'HS001', MaNhom: 'NHOM_01', TrangThaiNop: 'THIEU_HOAC_SAI_DU_LIEU' } }];
assert(sandbox.hasStudentSubmittedAssignment_(groupMember, groupAssignment, invalidGroupSubmission) === false,
  'An invalid group submission must not count as submitted.');

console.log(`PASS: ${sourceFiles.length} Apps Script files passed static checks and unit tests.`);