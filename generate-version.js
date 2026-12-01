const fs = require('fs');
const { execSync } = require('child_process');

// Build machines run in UTC; the date shown in the build info is always Asia/Tokyo.
function formatDateYYYYMMDD(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(date);
}

function tryExec(cmd) {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch (e) {
    return '';
  }
}

const gitHashFull = tryExec('git rev-parse HEAD');
const gitHash = gitHashFull ? gitHashFull.substring(0, 8) : 'unknown';

const versionInfo = {
  gitHash,
  buildTime: formatDateYYYYMMDD(),
  version: '1.0.0',
};

fs.writeFileSync('public/version.json', JSON.stringify(versionInfo, null, 2), 'utf8');
