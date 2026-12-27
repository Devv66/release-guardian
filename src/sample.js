'use strict';

// Sample data is fictional and always labeled as sample in every output.
// It exists so the dashboard and scoring can be reviewed offline,
// before any live connector is attached.

function isoDaysAgo(days, now) {
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}

const SAMPLE_VARIANTS = ['healthy', 'caution', 'risky'];

function sampleSignals(variant, now = Date.now(), fullName) {
  if (!SAMPLE_VARIANTS.includes(variant)) {
    throw new Error('variant must be one of: ' + SAMPLE_VARIANTS.join(', '));
  }
  const base = {
    repo: {
      fullName: fullName || 'sample/release-guardian-demo',
      url: 'https://github.com/sample/release-guardian-demo',
      description: 'Fictional sample repository used for offline review.',
      defaultBranch: 'main',
      pushedAt: isoDaysAgo(2, now),
      stars: 128,
      forks: 14,
      archived: false,
      license: { spdx: 'MIT', url: 'https://github.com/sample/release-guardian-demo/blob/main/LICENSE' },
      readme: { present: true, size: 4200, url: 'https://github.com/sample/release-guardian-demo#readme' },
      hasTests: true,
      testsEvidenceUrl: 'https://github.com/sample/release-guardian-demo/tree/main/test'
    },
    ci: { status: 'success', url: 'https://github.com/sample/release-guardian-demo/actions', latestRunName: 'CI' },
    issues: { open: 4, stale30: 1, bugLabeled: 1, url: 'https://github.com/sample/release-guardian-demo/issues' },
    pulls: { open: 2, stale14: 0, url: 'https://github.com/sample/release-guardian-demo/pulls' },
    commits: { last7d: 9, last30d: 31, latestAt: isoDaysAgo(2, now), url: 'https://github.com/sample/release-guardian-demo/commits' },
    releases: { latestTag: 'v1.4.0', latestAt: isoDaysAgo(18, now), url: 'https://github.com/sample/release-guardian-demo/releases' }
  };

  if (variant === 'caution') {
    base.ci = { status: 'pending', url: base.ci.url, latestRunName: 'CI' };
    base.issues = { open: 24, stale30: 6, bugLabeled: 4, url: base.issues.url };
    base.pulls = { open: 12, stale14: 3, url: base.pulls.url };
    base.commits.latestAt = isoDaysAgo(9, now);
    base.repo.pushedAt = isoDaysAgo(9, now);
  }

  if (variant === 'risky') {
    base.ci = { status: 'failure', url: base.ci.url, latestRunName: 'CI' };
    base.issues = { open: 63, stale30: 21, bugLabeled: 9, url: base.issues.url };
    base.pulls = { open: 27, stale14: 11, url: base.pulls.url };
    base.commits = { last7d: 0, last30d: 0, latestAt: isoDaysAgo(112, now), url: base.commits.url };
    base.repo.pushedAt = isoDaysAgo(112, now);
    base.repo.readme = { present: false, size: 0, url: null };
    base.repo.license = null;
    base.repo.hasTests = false;
    base.releases = { latestTag: null, latestAt: null, url: base.releases.url };
  }

  if (fullName && fullName !== 'sample/release-guardian-demo') {
    const swap = (value) => typeof value === 'string'
      ? value.split('sample/release-guardian-demo').join(fullName) : value;
    const walk = (node) => {
      for (const key of Object.keys(node)) {
        if (node[key] && typeof node[key] === 'object') walk(node[key]);
        else node[key] = swap(node[key]);
      }
    };
    walk(base);
  }
  return base;
}

module.exports = { sampleSignals, SAMPLE_VARIANTS };
