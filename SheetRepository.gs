/** @fileoverview Lớp truy cập Sheet theo tên cột, tránh phụ thuộc số thứ tự cột. */

function getHeaderMap_(sheet) {
  const lastColumn = sheet.getLastColumn();
  if (!lastColumn) throw new Error(`Sheet ${sheet.getName()} chưa có header.`);
  return sheet.getRange(1, 1, 1, lastColumn).getValues()[0].reduce((map, header, index) => {
    map[normalizeText_(header)] = index;
    return map;
  }, {});
}

function getRecords_(sheetName) {
  const sheet = getSheet_(sheetName);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const headers = getHeaderMap_(sheet);
  const values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  return values.map((row, index) => ({
    rowNumber: index + 2,
    sheet,
    values: row,
    data: Object.keys(headers).reduce((record, header) => {
      record[header] = row[headers[header]];
      return record;
    }, {}),
  }));
}

function appendRecord_(sheetName, record) {
  const sheet = getSheet_(sheetName);
  const headerMap = getHeaderMap_(sheet);
  const row = new Array(sheet.getLastColumn()).fill('');
  Object.keys(record).forEach((key) => {
    if (headerMap[key] !== undefined) row[headerMap[key]] = record[key];
  });
  sheet.appendRow(row);
  return sheet.getLastRow();
}

function updateRecord_(record, updates) {
  const headerMap = getHeaderMap_(record.sheet);
  Object.keys(updates).forEach((key) => {
    if (headerMap[key] !== undefined) record.values[headerMap[key]] = updates[key];
  });
  record.sheet.getRange(record.rowNumber, 1, 1, record.values.length).setValues([record.values]);
  Object.assign(record.data, updates);
}

function findRecordBy_(sheetName, field, value) {
  const expected = normalizeKey_(value);
  return getRecords_(sheetName).find((record) => normalizeKey_(record.data[field]) === expected) || null;
}

function getSelectionRecord_(expectedSheetName) {
  const spreadsheet = getSpreadsheet_();
  const sheet = spreadsheet.getActiveSheet();
  if (sheet.getName() !== expectedSheetName) {
    throw new Error(`Hãy chọn một dòng dữ liệu trong sheet “${expectedSheetName}”.`);
  }
  const row = sheet.getActiveRange().getRow();
  if (row < 2) throw new Error('Hãy chọn một dòng dữ liệu, không chọn hàng tiêu đề.');
  const record = getRecords_(expectedSheetName).find((item) => item.rowNumber === row);
  if (!record) throw new Error(`Dòng ${row} trong sheet “${expectedSheetName}” chưa có dữ liệu.`);
  return record;
}