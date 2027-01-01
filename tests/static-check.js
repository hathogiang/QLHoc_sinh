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
  'NotificationService.gs', 'ReportDashboardService.gs', 'WebApp.gs', 'index.html', 'README.md',
];
const requiredEntrypoints = [
  'initializeSystem', 'handleFormSubmit', 'synchronizeSubmissions',
  'gradeSelectedSubmissionWithAi', 'gradePendingSubmissionsWithAi',
  'approveSelectedGrade', 'sendDeadlineReminders', 'sendDeadlineRemindersFromMenu',
  'refreshDashboard', 'refreshDashboardFromMenu', 'createGradeReportForClass',
  'apiGetInitialData', 'apiCreateAssignment', 'apiUpdateAssignment',
  'apiCreateStudent', 'apiManualGradeSubmission', 'apiUpdateConfig',
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function read(name) {
  return fs.readFileSync(path.join(root, name), 'utf8');
}

function checkJsSyntax(label, source) {
  const safeName = label.replace(/[^a-zA-Z0-9_-]/g, '_');
  const tempFile = path.join(root, `.static-check-${process.pid}-${safeName}.js`);
  fs.writeFileSync(tempFile, source, 'utf8');
  try {
    const result = childProcess.spawnSync(process.execPath, ['--check', tempFile], { encoding: 'utf8' });
    assert(result.status === 0, `Syntax error in ${label}: ${result.stderr || result.stdout}`);
  } finally {
    fs.unlinkSync(tempFile);
  }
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
assert(mergedSource.includes('responseMimeType') && mergedSource.includes('responseJsonSchema'),
  'Gemini response must request structured JSON with schema.');
const geminiNoComments = read('GeminiService.gs').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
assert(!/\b(temperature|top_p|topP|top_k|topK)\s*:/.test(geminiNoComments),
  'GeminiService.gs must not send deprecated sampling parameters (temperature/top_p/top_k).');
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
  checkJsSyntax(file, read(file));
}

// Kiểm tra cú pháp JavaScript nội tuyến trong index.html.
const htmlSource = read('index.html');
const inlineScripts = [...htmlSource.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
assert(inlineScripts.length > 0, 'index.html should contain inline script.');
inlineScripts.forEach((match, idx) => checkJsSyntax(`index_html_script_${idx}`, match[1]));

// Chạy unit test cho các hàm thuần logic trong VM sandbox.
const sandbox = { console };
vm.createContext(sandbox);
for (const file of ['Constants.gs', 'Utils.gs', 'StudentAssignmentService.gs', 'GeminiService.gs', 'NotificationService.gs']) {
  vm.runInContext(read(file), sandbox, { filename: file });
}

// Utils tests
assert(sandbox.toNumber_('', 10) === 10, 'toNumber_ should return fallback for empty string.');
assert(sandbox.toNumber_('0', 10) === 0, 'toNumber_ should parse "0" as 0.');
assert(sandbox.parseScore_('8,5') === 8.5, 'parseScore_ should accept Vietnamese decimal comma.');
assert(sandbox.parseScore_('') === null && sandbox.parseScore_(true) === null && sandbox.parseScore_('abc') === null,
  'parseScore_ should reject empty, boolean, and non-numeric values.');
assert(sandbox.isSafeHttpUrl_('https://example.com/a') === true, 'isSafeHttpUrl_ should allow https.');
assert(sandbox.isSafeHttpUrl_('javascript:alert(1)') === false, 'isSafeHttpUrl_ must reject javascript: URLs.');
assert(sandbox.splitLinks_('https://a.com/1, https://b.com/2 https://a.com/1').length === 2,
  'splitLinks_ should extract unique HTTP(S) URLs.');

// Drive & GitHub URL helpers
assert(sandbox.extractGoogleDriveFileId_('https://github.com/user/very-long-repository-name-1234567890') === '',
  'GitHub URL must not be parsed as Google Drive file ID.');
assert(sandbox.extractGoogleDriveFileId_('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz12345') === '',
  'Drive folder URL must not be treated as a single file ID.');
assert(sandbox.extractGoogleDriveFileId_('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=sharing') === '1AbCdEfGhIjKlMnOpQrStUvWxYz12345',
  'Should extract Drive file ID from /file/d/... URL.');
assert(sandbox.extractGoogleDriveFileId_('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz12345') === '1AbCdEfGhIjKlMnOpQrStUvWxYz12345',
  'Should extract Drive file ID from ?id=... URL.');
assert(sandbox.toGithubRawUrl_('https://github.com/user/repo/blob/main/src/app.py?plain=1') === 'https://raw.githubusercontent.com/user/repo/main/src/app.py',
  'Should convert GitHub blob URL to raw URL.');
assert(sandbox.toGithubRawUrl_('https://github.com/user/repo') === '',
  'GitHub repository root URL should not convert to raw file URL.');
assert(sandbox.isTextLikeFile_('application/octet-stream', 'solution.py') === true,
  'Should recognize code files by extension.');
assert(sandbox.isTextLikeFile_('application/pdf', 'bai.pdf') === false,
  'PDF should not be read as plain text.');

// Date parsing
const vnDateMs = sandbox.parseDateMs_('31/12/2026 23:59');
assert(vnDateMs !== null && new Date(vnDateMs).getFullYear() === 2026 && new Date(vnDateMs).getMonth() === 11 && new Date(vnDateMs).getDate() === 31,
  'Should parse dd/MM/yyyy HH:mm Vietnamese date string.');
assert(sandbox.parseDateMs_('31/02/2026') === null, 'Invalid calendar date should return null.');

// Gemini payload, response parsing & validation
const payload = sandbox.buildGeminiPayload_({
  systemInstruction: 'sys',
  parts: [{ text: 'hello' }],
  responseSchema: { type: 'object' },
}, true);
assert(payload.systemInstruction.parts[0].text === 'sys', 'Payload should set systemInstruction.');
assert(payload.generationConfig.responseJsonSchema.type === 'object', 'Payload should set responseJsonSchema.');
assert(payload.generationConfig.temperature === undefined, 'Payload must not include deprecated temperature.');

const parsedResp = sandbox.parseGeminiResponse_({
  candidates: [{
    finishReason: 'STOP',
    content: {
      parts: [
        { thought: true, text: 'internal reasoning' },
        { text: '```json\n{"trangThai":"CO_THE_CHAM","diemDeXuat":9}\n```' },
      ],
    },
  }],
});
assert(parsedResp.data.diemDeXuat === 9, 'parseGeminiResponse_ should ignore thought parts and parse JSON.');

let blockedErr = null;
try {
  sandbox.parseGeminiResponse_({ promptFeedback: { blockReason: 'SAFETY' } });
} catch (err) {
  blockedErr = err;
}
assert(blockedErr && blockedErr.retryable === false, 'Blocked promptFeedback should throw non-retryable error.');

const aiClamped = sandbox.validateAiResult_({
  diemDeXuat: 15, trangThai: 'CO_THE_CHAM', mucDoTinCay: 'CAO', canGiaoVienKiemTra: false, diemManh: ['A', 'B'],
}, 10);
assert(aiClamped.diemDeXuat === 10, 'AI proposed score must be clamped to maxScore.');
assert(aiClamped.canGiaoVienKiemTra === true, 'Out-of-range AI score must force teacher review.');
assert(aiClamped.trangThai === 'CO_THE_CHAM', 'Valid AI status should be preserved.');

const aiRubricMismatch = sandbox.validateAiResult_({
  trangThai: 'CO_THE_CHAM',
  diemDeXuat: 9,
  mucDoTinCay: 'CAO',
  canGiaoVienKiemTra: false,
  chiTietTieuChi: [{ tieuChi: 'C1', diem: 4, diemToiDa: 5, nhanXet: 'OK' }],
}, 10);
assert(aiRubricMismatch.canGiaoVienKiemTra === true && aiRubricMismatch.lyDoCanKiemTra.includes('lệch'),
  'Rubric total mismatch must force teacher review.');

const aiClean = sandbox.validateAiResult_({
  trangThai: 'CO_THE_CHAM',
  diemDeXuat: 8.5,
  mucDoTinCay: 'CAO',
  canGiaoVienKiemTra: false,
  chiTietTieuChi: [
    { tieuChi: 'Thuật toán', diem: 5, diemToiDa: 5, nhanXet: 'Đúng' },
    { tieuChi: 'Trình bày', diem: 3.5, diemToiDa: 5, nhanXet: 'Khá' },
  ],
}, 10);
assert(aiClean.canGiaoVienKiemTra === false && aiClean.chiTietTieuChiText.includes('Thuật toán: 5/5'),
  'Clean high-confidence rubric-matched AI result should not require forced review.');

const aiCheating = sandbox.validateAiResult_({
  trangThai: 'CO_THE_CHAM', diemDeXuat: 10, mucDoTinCay: 'CAO', canGiaoVienKiemTra: false, nghiNgoGianLan: true,
}, 10);
assert(aiCheating.canGiaoVienKiemTra === true, 'Prompt injection / cheating flag must force teacher review.');

const parsedJson = sandbox.safeJsonParse_('```json\n{"trangThai":"CO_THE_CHAM","diemDeXuat":8.5}\n```');
assert(parsedJson.diemDeXuat === 8.5, 'safeJsonParse_ should strip fenced JSON markdown.');

// Student & Notification tests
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

const emailBody = sandbox.buildGradeEmailBody_('Nguyễn Văn A', 'Bài 1', { DiemChinhThuc: 9, NhanXetGiaoVien: 'Tốt' }, 10, 'THPT ABC');
assert(emailBody.includes('9/10') && emailBody.includes('Tốt'), 'Grade notification email body should include score and comment.');

console.log(`PASS: ${sourceFiles.length} Apps Script files + index.html passed static checks and unit tests.`);
