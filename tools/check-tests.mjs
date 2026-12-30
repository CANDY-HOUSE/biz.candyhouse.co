// node tools/check-tests.mjs — tests live in qa/<area>/<name>.test.mjs, where yarn verify and qa/run.mjs find them;
// tools/ holds only the check-*.mjs scripts run on every commit.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && existsSync(file));
const isTest = (file) =>
  /(^|\/)test-[^/]+$|\.(test|spec)\.\w+$/.test(file) || /from ['"]node:test['"]/.test(readFileSync(file, 'utf8'));
const misplaced = files.filter((file) =>
  file.startsWith('tools/')
    ? !/^tools\/check-[^/]+\.mjs$/.test(file)
    : isTest(file) && !/^qa\/[^/]+\/[^/]+\.test\.mjs$/.test(file)
);
if (misplaced.length) {
  console.error('测试放在 qa/<业务>/<名称>.test.mjs，共用的辅助放 qa/support/，tools/ 只放 check-*.mjs。请移动：');
  misplaced.forEach((file) => console.error('  ' + file));
  process.exit(1);
}
console.log(`tests ok: ${files.filter((file) => file.endsWith('.test.mjs')).length} files in qa`);
