/** @fileoverview Tích hợp Gemini: chỉ tạo đề xuất để giáo viên duyệt. */

function buildGradingPrompt_(assignment, submission, extractedText) {
  const maxScore = toNumber_(assignment.data.DiemToiDa, 10);
  const payload = {
    vaiTro: 'Bạn là trợ lý chấm bài cho giáo viên. Bạn không phải người quyết định điểm chính thức.',
    quyTac: [
      'Chỉ sử dụng thông tin được cung cấp; không suy đoán hoặc bịa chi tiết.',
      'Đánh giá bám sát tiêu chí, đưa nhận xét mang tính xây dựng và phù hợp với học sinh.',
      'Không đưa dữ liệu nhận dạng cá nhân không cần thiết vào nhận xét.',
      'Nếu thiếu minh chứng hoặc không đọc được bài làm, đặt trangThai phù hợp và canGiaoVienKiemTra=true.',
      'Chỉ trả về một JSON hợp lệ, không markdown, không có văn bản ngoài JSON.',
    ],
    dinhDangBatBuoc: {
      trangThai: 'CO_THE_CHAM | THIEU_DU_LIEU | KHONG_DOC_DUOC_TEP | CAN_KIEM_TRA_LINK',
      diemDeXuat: `Số từ 0 đến ${maxScore}, hoặc null nếu không thể chấm`,
      mucDoTinCay: 'CAO | TRUNG_BINH | THAP',
      diemManh: ['Chuỗi ngắn'],
      diemYeu: ['Chuỗi ngắn'],
      goiYCaiThien: ['Chuỗi ngắn'],
      nhanXetTong: 'Chuỗi ngắn, cụ thể và tôn trọng',
      canGiaoVienKiemTra: true,
      lyDoCanKiemTra: 'Chuỗi hoặc rỗng',
    },
    deBai: {
      ten: assignment.data.TenBai,
      moTa: assignment.data.MoTa,
      tieuChiDanhGia: assignment.data.TieuChiDanhGia,
      mucTieuHocTap: assignment.data.MucTieuHocTap,
      diemToiDa: maxScore,
    },
    baiNop: {
      hinhThuc: submission.data.LoaiNop,
      link: submission.data.LinkFile,
      noiDungCoTheDoc: extractedText,
    },
  };
  return JSON.stringify(payload);
}

function callGemini_(prompt) {
  const config = assertGeminiConfigured_();
  const endpoint = config.geminiEndpoint.replace('{model}', encodeURIComponent(config.geminiModel));
  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
    },
  };
  let lastError;
  for (let attempt = 0; attempt <= APP.AI_RETRY_LIMIT; attempt += 1) {
    try {
      const response = UrlFetchApp.fetch(endpoint, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-goog-api-key': config.geminiApiKey },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });
      const code = response.getResponseCode();
      const body = response.getContentText();
      if (code >= 200 && code < 300) {
        const parsed = JSON.parse(body);
        const text = parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content &&
          parsed.candidates[0].content.parts && parsed.candidates[0].content.parts[0] &&
          parsed.candidates[0].content.parts[0].text;
        if (!text) throw new Error('Gemini không trả về nội dung chấm.');
        return safeJsonParse_(text);
      }
      lastError = new Error(`Gemini HTTP ${code}: ${body.slice(0, 500)}`);
      if (![429, 500, 502, 503, 504].includes(code)) break;
    } catch (error) {
      lastError = error;
    }
    Utilities.sleep(1000 * (attempt + 1));
  }
  throw lastError || new Error('Không thể gọi Gemini.');
}

function validateAiResult_(aiResult, maxScore) {
  const result = aiResult && typeof aiResult === 'object' ? aiResult : {};
  const validStatuses = Object.values(STATUS).filter((value) => value.startsWith('CO_') || value.startsWith('THIEU_') || value.startsWith('KHONG_') || value.startsWith('CAN_'));
  const status = validStatuses.includes(normalizeText_(result.trangThai)) ? result.trangThai : STATUS.AI_MISSING_DATA;
  const score = result.diemDeXuat === null || result.diemDeXuat === undefined || result.diemDeXuat === ''
    ? '' : Math.min(maxScore, Math.max(0, toNumber_(result.diemDeXuat, 0)));
  const listToText = (value) => Array.isArray(value) ? value.filter(Boolean).join('\n• ') : normalizeText_(value);
  return {
    trangThai: status,
    diemDeXuat: score,
    mucDoTinCay: ['CAO', 'TRUNG_BINH', 'THAP'].includes(normalizeKey_(result.mucDoTinCay)) ? normalizeKey_(result.mucDoTinCay) : 'THAP',
    diemManh: listToText(result.diemManh),
    diemYeu: listToText(result.diemYeu),
    goiYCaiThien: listToText(result.goiYCaiThien),
    nhanXetTong: normalizeText_(result.nhanXetTong),
    canGiaoVienKiemTra: result.canGiaoVienKiemTra !== false,
    lyDoCanKiemTra: normalizeText_(result.lyDoCanKiemTra),
  };
}

function extractSubmissionText_(submission) {
  const directText = normalizeText_(submission.data.NoiDungNop);
  if (directText) return directText.slice(0, 24000);
  const url = normalizeText_(submission.data.LinkFile);
  if (!url) return '';
  const fileId = extractGoogleDriveFileId_(url);
  if (!fileId) return `[Chỉ có liên kết: ${url}]. Giáo viên cần kiểm tra link hoặc nội dung trực tiếp.`;
  try {
    const file = DriveApp.getFileById(fileId);
    const mimeType = file.getMimeType();
    if (mimeType === MimeType.PLAIN_TEXT || mimeType === 'application/javascript' || mimeType === 'text/x-python') {
      return file.getBlob().getDataAsString('UTF-8').slice(0, 24000);
    }
    return `[Tệp ${file.getName()} (${mimeType}) không được đọc tự động trong MVP. Giáo viên cần xem trực tiếp.]`;
  } catch (error) {
    return `[Không đọc được tệp Drive: ${error.message}]`;
  }
}

function extractGoogleDriveFileId_(url) {
  const text = normalizeText_(url);
  if (!/^https?:\/\/(?:drive|docs)\.google\.com\//i.test(text)) {
    return '';
  }
  const pathMatch = text.match(/\/(?:file\/d|document\/d|spreadsheets\/d|presentation\/d|d|folders)\/([-\w]{20,})/);
  if (pathMatch) return pathMatch[1];
  const queryMatch = text.match(/[?&]id=([-\w]{20,})/);
  return queryMatch ? queryMatch[1] : '';
}