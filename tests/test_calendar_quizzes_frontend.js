'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

// Calendar visit status: Rejected/Missed/Pending Approval never collapse to Planned.
const cal = read('js/calendar.js');
const m = cal.match(/function getCalendarVisitStatus\(status\) \{[\s\S]*?\n\}/);
assert.ok(m, 'getCalendarVisitStatus in calendar.js');
const status = new Function(`${m[0]}\nreturn getCalendarVisitStatus;`)();
assert.deepStrictEqual(status('rejected'), { key: 'rejected', label: 'Rejected' });
assert.deepStrictEqual(status('missed'), { key: 'missed', label: 'Missed' });
assert.deepStrictEqual(status('pending_approval'), { key: 'pending-approval', label: 'Pending Approval' });
assert.deepStrictEqual(status('pending'), { key: 'pending-approval', label: 'Pending Approval' });
assert.deepStrictEqual(status('completed'), { key: 'completed', label: 'Completed' });
assert.deepStrictEqual(status('planned'), { key: 'planned', label: 'Planned' });
assert.ok(cal.includes('`${visitStatus.label}: ${evt.title}`'), 'grid shows real status label');
assert.ok(cal.includes('"pharma:store:changed"') && cal.includes('"visits"'), 'cold-open visits redraw listener');
assert.ok(cal.includes('calendarNoLineMessage') && cal.includes('not assigned to a Product Line'), 'rep without line message');
assert.ok(read('calendar.html').includes('id="calendarNoLineMessage"'), 'no-line banner element');
const calCss = read('css/calendar.css');
for (const cls of ['dot-rejected', 'dot-missed', 'dot-pending-approval', 'badge-rejected', 'badge-missed', 'calendar-no-line']) {
  assert.ok(calCss.includes(cls), `calendar css ${cls}`);
}
assert.ok(calCss.includes('[data-theme="dark"] .event-indicator.dot.rejected'), 'dark rejected indicator');
assert.ok(calCss.includes('[data-theme="dark"] .calendar-no-line'), 'dark no-line banner');

// HR loads visits like Admin (no role block in store refresh).
assert.ok(!read('js/store.js').includes('role-no-access'), 'HR visits refresh not blocked');

// Quizzes: no letter grades anywhere in the UI.
const quiz = read('js/quizzes.js');
const quizHtml = read('quizzes.html');
const quizCss = read('css/quizzes.css');
assert.ok(!quiz.includes('getGradeBadge') && !quizHtml.includes('col-quiz-grade') && !quizCss.includes('grade-badge'), 'letter grades removed');
assert.ok(quiz.includes('perc.toFixed(1)}%'), 'percent shown instead');

// Line selector + Edit UI.
assert.ok(quizHtml.includes('id="new-quiz-line"') && quizHtml.includes('Global (All Lines)'), 'quiz line selector');
assert.ok(quizHtml.includes('id="edit-quiz-btn"'), 'edit quiz button');
assert.ok(quiz.includes('function populateQuizLineSelect'), 'line selector populated');
assert.ok(quiz.includes('_editingQuizId') && quiz.includes("'Edit Quiz'"), 'edit reuses create modal');

// Scope: PM own-line quizzes only for manage/scores; comparison subtree/own-line; HR none.
assert.ok(quiz.includes('function canManageQuiz'), 'canManageQuiz gate');
assert.ok(quiz.includes('quizzes.filter((q) => canManageQuiz(currentUser, q))'), 'PM enter-scores list own lines only');
assert.ok(quiz.includes("userRole === 'hr'"), 'HR comparison empty');
assert.ok(quiz.includes('getAllSubordinates(currentUser.id)'), 'manager comparison subtree filter');
assert.ok(quiz.includes('isInactiveQuizUser'), 'inactive reps hidden');
assert.ok(quiz.includes('transferred rep keeps seeing'), 'rep own scores by id after transfer');

// Clearing a saved score confirms in-page (native confirm can be auto-cancelled
// by the browser, silently restoring the score) and restores on cancel.
assert.ok(quiz.includes('data-original-value') && quiz.includes('Clear the saved score'), 'clear-score confirm');
assert.ok(quiz.includes('input.value = original'), 'cancel restores cleared field');
assert.ok(quiz.includes('window.pharmaConfirm') && quiz.includes("'Keep Score'")
  && quiz.includes("'Clear Score'"), 'clear-score uses shared in-page confirm');
assert.ok(quiz.includes('function confirmClearScores') && quiz.includes('await confirmClearScores'), 'clear uses in-page confirm');
assert.ok(!quiz.includes("confirm(`Clear the saved score"), 'clear does not use native confirm');
assert.ok(!quizHtml.includes('clearScoreModal'), 'bespoke quiz modal markup removed');
assert.ok(quiz.includes("title: 'Delete quiz?'") && quiz.includes("confirmText: 'Delete Quiz'")
  && quiz.includes("cancelText: 'Keep Quiz'"), 'delete quiz uses in-page confirm');
assert.ok(!quiz.includes('confirm(`Delete quiz'), 'delete quiz does not use native confirm');

assert.ok(quizCss.includes('[data-theme="dark"] #edit-quiz-btn'), 'dark edit button');
console.log('PASS calendar quizzes frontend');
