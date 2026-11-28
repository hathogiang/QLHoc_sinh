/** @fileoverview Tra cứu học sinh, nhóm và bài tập. */

function findStudent_(studentId) {
  return findRecordBy_(SHEET.STUDENTS, 'MaHS', studentId);
}

function findAssignment_(assignmentId) {
  return findRecordBy_(SHEET.ASSIGNMENTS, 'MaBai', assignmentId);
}

function isAssignmentApplicableToClass_(assignment, className) {
  const appliesTo = normalizeText_(assignment.data.LopApDung);
  if (!appliesTo || normalizeKey_(appliesTo) === 'TATCA') return true;
  return appliesTo.split(/[;,]/).map(normalizeKey_).includes(normalizeKey_(className));
}

function isAssignmentOpen_(assignment) {
  return normalizeKey_(assignment.data.TrangThai) === normalizeKey_(STATUS.ASSIGNMENT_PUBLISHED);
}

function getStudentsForAssignment_(assignment) {
  return getRecords_(SHEET.STUDENTS).filter((student) => {
    const active = !student.data.TrangThai || normalizeKey_(student.data.TrangThai) === 'DANGHOC';
    return active && isAssignmentApplicableToClass_(assignment, student.data.Lop);
  });
}

function getGroupMembers_(groupId, className) {
  return getRecords_(SHEET.STUDENTS).filter((student) =>
    normalizeKey_(student.data.MaNhom) === normalizeKey_(groupId) &&
    normalizeKey_(student.data.Lop) === normalizeKey_(className));
}