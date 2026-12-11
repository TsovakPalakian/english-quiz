import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('viewAccount allows Lessons, Groups, and Exam in navigation and refreshes groups/exams on switch', () => {
  const core = readFileSync(resolve('client/00-core.js'), 'utf8');
  const accountChrome = readFileSync(resolve('client/20-account.js'), 'utf8');
  const accountSwitch = readFileSync(resolve('client/26-account.js'), 'utf8');
  const dashboard = readFileSync(resolve('client/57a-dashboard.js'), 'utf8');

  // 1. paintGuestAccess allows student nav + groups when viewing a USER account
  assert.match(
    core,
    /const viewingStudent=!!\([^;]*viewAccount&&viewAccount\.role==='USER'\)/,
    'paintGuestAccess must compute viewingStudent for ADMIN/DEVELOPER viewing a USER'
  );
  assert.match(
    core,
    /viewingStudent&&\(role==='student'\|\|isGroupsJump\)/,
    'paintGuestAccess must keep student items and Groups visible during viewingStudent'
  );

  // 2. paintDeveloperChrome shows student nav + Groups, keeps Archive hidden
  assert.match(
    accountChrome,
    /const viewingStudent = !!\(authUser && \["ADMIN", "DEVELOPER"\]\.includes\(authUser\.role\) && viewAccount && viewAccount\.role === "USER"\);/,
    'paintDeveloperChrome must compute viewingStudent'
  );
  assert.match(
    accountChrome,
    /el\.hidden = role === "student" \? !\(student \|\| viewingStudent\) : role === "staff" \? !\(staff \|\| \(viewingStudent && isGroupsJump\)\) : false;/,
    'paintDeveloperChrome must keep Home, Lessons, Exam, and Groups visible while hiding other staff items'
  );

  // 3. openStudentPages and exitStudentPages reset and re-pull groups and exams
  const groupPullMatches = accountSwitch.match(/groupPull\(true\)/g) || [];
  const examPullMatches = accountSwitch.match(/examPull\(\)/g) || [];
  assert.equal(groupPullMatches.length, 2, 'openStudentPages and exitStudentPages must both call groupPull(true)');
  assert.equal(examPullMatches.length, 2, 'openStudentPages and exitStudentPages must both call examPull()');

  // 4. paintHomeDashboard routes studentView continue/open-group buttons to days
  assert.match(
    dashboard,
    /const studentView=student\|\|!!\([^;]*viewAccount\?\.role==='USER'\);/,
    'paintHomeDashboard must compute studentView'
  );
  assert.match(
    dashboard,
    /data-home-group-open[\s\S]*studentView\?'days':'groups'/,
    'paintHomeDashboard must route Open group to days during studentView'
  );
});
