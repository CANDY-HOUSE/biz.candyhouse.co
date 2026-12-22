import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';

const require = createRequire(import.meta.url);
const scripts = createRequire(require.resolve('react-scripts/package.json'));
const { transformSync } = scripts('@babel/core');
const root = fileURLToPath(new URL('../', import.meta.url));
const aliases = Object.entries(require('../jsconfig.json').compilerOptions.paths);
const compiled = new Map();

function moduleId(name, parent) {
  const alias = aliases.find(([prefix]) => name.startsWith(prefix.slice(0, -1)));
  if (alias) name = alias[1][0].slice(2, -1) + name.slice(alias[0].length - 1);
  if (name.startsWith('.')) name = path.join(path.dirname(parent), name);
  return name.startsWith('src/') ? name.replace(/\.js$/, '') : name;
}

// 使用專案的 Babel 和路徑別名，重用編譯結果，但每次載入都隔離 App 能力與模組狀態。
export function loadAssistant(filename, mocks = {}) {
  const modules = new Map([
    ['src/context/GlobalContextProvider', {}],
    ['src/services/appBridge', { isAppShell: false }],
    ['src/services/appSession', { appHostSupports: () => false }],
    ['src/services/deviceService', { isAppHome: false }],
    ['src/services/appOperations', {}],
    ['src/utils/biz3utils', {}],
    ['src/utils/csvutils', {}],
    ['src/utils/dateTime', {}],
    ['src/i18n', { languages: [] }],
    ['src/components/Sheet', {}],
    ['src/components/settingsSubPage', {}],
    ['src/hooks/useFailureToast', {}],
    ['@mui/material', {}],
    ['react-i18next', {}],
  ]);
  modules.delete(moduleId(filename, ''));
  for (const [name, value] of Object.entries(mocks)) modules.set(moduleId(name, ''), value);
  function load(id) {
    if (modules.has(id)) return modules.get(id);
    if (!id.startsWith('src/')) return require(id);
    if (!compiled.has(id)) {
      const typescript = id.endsWith('.ts');
      const filename = path.join(root, typescript ? id : id + '.js');
      const { code } = transformSync(readFileSync(filename, 'utf8'), {
        filename,
        babelrc: false,
        configFile: false,
        plugins: [
          ...(typescript ? [scripts.resolve('@babel/plugin-transform-typescript')] : []),
          scripts.resolve('@babel/plugin-transform-modules-commonjs'),
          [scripts.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
        ],
      });
      compiled.set(id, compileFunction(code, ['require', 'exports'], { filename }));
    }
    const exports = {};
    modules.set(id, exports);
    compiled.get(id)((name) => load(moduleId(name, id)), exports);
    return exports;
  }
  return load(moduleId(filename, ''));
}
