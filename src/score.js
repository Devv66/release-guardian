'use strict';

// Deterministic release-readiness scoring.
// Every deduction is a receipt: rule id, points, plain-language reason,
// and an evidence link when the data source provides one.
// No model, no randomness: same signals in, same score out.

const DAY_MS = 24 * 60 * 60 * 1000;

function daysSince(iso, now) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((now - t) / DAY_MS);
}

function receipt(id, label, points, severity, detail, evidenceUrl) {
  return { id, label, points, severity, detail, evidenceUrl: evidenceUrl || null };
}

function scoreSignals(signals, now = Date.now()) {
  const repo = signals.repo || {};
  const ci = signals.ci || {};
  const issues = signals.issues || {};
  const pulls = signals.pulls || {};
  const commits = signals.commits || {};
  const releases = signals.releases || {};

  const deductions = [];
  const strengths = [];
  let hardBlock = null;

  // Repository state
  if (repo.archived) {
    deductions.push(receipt('repo-archived', 'Repository is archived', -40, 'critical',
      'An archived repository cannot accept fixes. Do not ship from it.', repo.url));
    hardBlock = 'Repository is archived';
  }

  // Continuous integration
  if (ci.status === 'failure') {
    deductions.push(receipt('ci-failing', 'Latest CI run failed', -25, 'critical',
      'The most recent completed workflow run concluded with failure.', ci.url));
    hardBlock = hardBlock || 'Latest CI run failed';
  } else if (ci.status === 'pending') {
    deductions.push(receipt('ci-pending', 'CI still running', -8, 'warning',
      'The latest workflow run has not finished. Wait for a green result.', ci.url));
  } else if (ci.status === 'none') {
    deductions.push(receipt('ci-missing', 'No CI runs found', -15, 'warning',
      'No workflow runs were returned for this repository. Nothing verifies the build automatically.', ci.url));
  } else if (ci.status === 'unknown' || !ci.status) {
    deductions.push(receipt('ci-unknown', 'CI status unknown', -10, 'warning',
      'CI status could not be read, so the build is treated as unverified.', ci.url));
  } else if (ci.status === 'success') {
    strengths.push({ id: 'ci-green', label: 'Latest CI run passed', evidenceUrl: ci.url || null });
  }

  // Open issues. A null count means the source could not be read;
  // that is scored as unknown, never as a healthy zero.
  const openIssues = issues.open === null || issues.open === undefined ? null : Number(issues.open);
  if (openIssues === null) {
    deductions.push(receipt('issues-unknown', 'Open issue count unknown', -6, 'warning',
      'The issue list could not be read, so release blockers cannot be ruled out.', issues.url));
  } else
  if (openIssues > 50) {
    deductions.push(receipt('issues-backlog', 'Large open issue backlog', -15, 'warning',
      openIssues + ' issues are open. A backlog this size usually hides release blockers.', issues.url));
  } else if (openIssues > 20) {
    deductions.push(receipt('issues-backlog', 'Open issue backlog growing', -10, 'warning',
      openIssues + ' issues are open. Triage before tagging a release.', issues.url));
  } else if (openIssues > 5) {
    deductions.push(receipt('issues-backlog', 'Several open issues', -5, 'info',
      openIssues + ' issues are open. Confirm none of them block this release.', issues.url));
  } else {
    strengths.push({ id: 'issues-low', label: 'Open issue count is low (' + openIssues + ')', evidenceUrl: issues.url || null });
  }

  const staleIssues = Number(issues.stale30 || 0);
  if (staleIssues > 10) {
    deductions.push(receipt('issues-stale', 'Many stale issues', -8, 'warning',
      staleIssues + ' open issues have had no update in 30 days.', issues.url));
  } else if (staleIssues > 3) {
    deductions.push(receipt('issues-stale', 'Some stale issues', -4, 'info',
      staleIssues + ' open issues have had no update in 30 days.', issues.url));
  }

  const bugIssues = Number(issues.bugLabeled || 0);
  if (bugIssues > 5) {
    deductions.push(receipt('issues-bugs', 'Open bug reports piling up', -8, 'warning',
      bugIssues + ' open issues carry a bug label.', issues.url));
  } else if (bugIssues > 0) {
    deductions.push(receipt('issues-bugs', 'Open bug reports present', -3, 'info',
      bugIssues + ' open issue(s) carry a bug label. Confirm they are not release blockers.', issues.url));
  }

  // Pull requests
  const openPulls = pulls.open === null || pulls.open === undefined ? null : Number(pulls.open);
  if (openPulls === null) {
    deductions.push(receipt('pulls-unknown', 'Open pull request count unknown', -5, 'warning',
      'The pull request list could not be read.', pulls.url));
  } else
  if (openPulls > 20) {
    deductions.push(receipt('pulls-backlog', 'Large open pull request queue', -10, 'warning',
      openPulls + ' pull requests are open. Review throughput is behind the work arriving.', pulls.url));
  } else if (openPulls > 10) {
    deductions.push(receipt('pulls-backlog', 'Pull request queue growing', -6, 'warning',
      openPulls + ' pull requests are open.', pulls.url));
  } else if (openPulls > 3) {
    deductions.push(receipt('pulls-backlog', 'Several open pull requests', -3, 'info',
      openPulls + ' pull requests are open. Decide which ones belong in this release.', pulls.url));
  }

  const stalePulls = Number(pulls.stale14 || 0);
  if (stalePulls > 5) {
    deductions.push(receipt('pulls-stale', 'Many stale pull requests', -8, 'warning',
      stalePulls + ' open pull requests have had no update in 14 days.', pulls.url));
  } else if (stalePulls > 0) {
    deductions.push(receipt('pulls-stale', 'Stale pull requests present', -3, 'info',
      stalePulls + ' open pull request(s) have had no update in 14 days.', pulls.url));
  }

  // Commit activity
  const lastCommitDays = daysSince(commits.latestAt || repo.pushedAt, now);
  if (lastCommitDays === null) {
    deductions.push(receipt('commits-unknown', 'No commit activity readable', -10, 'warning',
      'The latest commit date could not be read.', commits.url));
  } else if (lastCommitDays > 90) {
    deductions.push(receipt('commits-dormant', 'Repository dormant', -20, 'critical',
      'No commits in ' + lastCommitDays + ' days. Dependencies and tooling have likely drifted.', commits.url));
  } else if (lastCommitDays > 30) {
    deductions.push(receipt('commits-quiet', 'No recent commits', -12, 'warning',
      'Last commit was ' + lastCommitDays + ' days ago.', commits.url));
  } else if (lastCommitDays > 14) {
    deductions.push(receipt('commits-quiet', 'Commit activity slowing', -6, 'info',
      'Last commit was ' + lastCommitDays + ' days ago.', commits.url));
  } else {
    strengths.push({ id: 'commits-active', label: 'Active development (last commit ' + lastCommitDays + 'd ago)', evidenceUrl: commits.url || null });
  }

  // README
  if (repo.readme && repo.readme.present === null) {
    deductions.push(receipt('readme-unknown', 'README presence unknown', -6, 'info',
      'The README could not be read, so documentation is treated as unverified.', repo.url));
  } else if (!repo.readme || !repo.readme.present) {
    deductions.push(receipt('readme-missing', 'No README found', -15, 'warning',
      'Users and contributors land on this repository with no explanation of what it does.', repo.url));
  } else if (Number(repo.readme.size || 0) > 0 && Number(repo.readme.size) < 500) {
    deductions.push(receipt('readme-thin', 'README is very thin', -5, 'info',
      'The README is under 500 bytes. Install and usage steps are probably missing.', repo.readme.url));
  } else {
    strengths.push({ id: 'readme-present', label: 'README present', evidenceUrl: repo.readme.url || null });
  }

  // License
  if (!repo.license || !repo.license.spdx) {
    deductions.push(receipt('license-missing', 'No license detected', -10, 'warning',
      'Without a license, other people have no clear right to use or redistribute this code.', repo.url));
  } else {
    strengths.push({ id: 'license-present', label: 'Licensed (' + repo.license.spdx + ')', evidenceUrl: repo.license.url || null });
  }

  // Tests signal
  if (repo.hasTests === false) {
    deductions.push(receipt('tests-missing', 'No test files detected', -12, 'warning',
      'No test or spec files were found in the repository tree.', repo.url));
  } else if (repo.hasTests === null || repo.hasTests === undefined) {
    deductions.push(receipt('tests-unknown', 'Test presence unknown', -6, 'info',
      'The repository tree could not be inspected for test files.', repo.url));
  } else {
    strengths.push({ id: 'tests-present', label: 'Test files present in tree', evidenceUrl: repo.testsEvidenceUrl || repo.url || null });
  }

  // Release history
  if (releases.unknown) {
    deductions.push(receipt('release-unknown', 'Release history unknown', -4, 'info',
      'The release list could not be read.', releases.url));
  } else if (!releases.latestTag) {
    deductions.push(receipt('release-none', 'No published release yet', -4, 'info',
      'This would be the first tagged release. Double-check versioning and changelog habits now.', releases.url));
  } else {
    strengths.push({ id: 'release-exists', label: 'Latest release ' + releases.latestTag, evidenceUrl: releases.url || null });
  }

  const totalDeducted = deductions.reduce((sum, d) => sum + d.points, 0);
  const score = Math.max(0, Math.min(100, 100 + totalDeducted));

  let verdict;
  if (hardBlock || score < 65) verdict = 'DO NOT SHIP';
  else if (score < 85) verdict = 'CAUTION';
  else verdict = 'SHIP';

  return {
    score,
    verdict,
    hardBlock,
    deductions: deductions.sort((a, b) => a.points - b.points),
    strengths,
    rulesVersion: '2.0.0'
  };
}

module.exports = { scoreSignals, daysSince };
