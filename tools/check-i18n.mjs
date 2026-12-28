// node tools/check-i18n.mjs — every language has the same keys, every literal t('key') in src exists,
// and every key is used somewhere in src.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 白名单按「/」写，Windows 取到的是「\」：统一成「/」再比
const relativePath = (file) => path.relative(root, file).split(path.sep).join('/');
const i18nDir = path.join(root, 'src/i18n');
const languages = ['ja', 'en', 'zh-CN', 'zh-TW'];

const flatten = (obj, prefix = '', out = {}) => {
  Object.entries(obj).forEach(([key, value]) => {
    const name = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') flatten(value, name, out);
    else out[name] = value;
  });
  return out;
};

const errors = [];

// A language is the namespace files under <lang>/, each holding only the namespace it is named after.
const load = (lang) => {
  const dir = path.join(i18nDir, lang);
  const tree = {};
  fs.readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .forEach((file) => {
      const namespace = path.basename(file, '.json');
      const content = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const keys = Object.keys(content);
      if (keys.length !== 1 || keys[0] !== namespace) errors.push(`${lang}/${file}: must contain only "${namespace}"`);
      Object.assign(tree, content);
    });
  return flatten(tree);
};

const bundles = Object.fromEntries(languages.map((lang) => [lang, load(lang)]));
const base = bundles.ja;
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const variables = (value) => {
  const names = Array.from(value.matchAll(/\{\{-?([^{}]+)\}\}/g), ([, field]) => field.split(',')[0].trim());
  return [...new Set(names)].sort().join(', ');
};

languages.slice(1).forEach((lang) => {
  Object.keys(base)
    .filter((key) => !(key in bundles[lang]))
    .forEach((key) => errors.push(`${lang}: missing ${key}`));
  Object.keys(bundles[lang])
    .filter((key) => !(key in base))
    .forEach((key) => errors.push(`${lang}: extra ${key}`));
});
languages.forEach((lang) => {
  for (const [key, value] of Object.entries(bundles[lang])) {
    if (!hasText(value)) {
      errors.push(`${lang}: empty ${key}`);
      continue;
    }
    if (lang === 'ja' || !hasText(base[key])) continue;
    const expected = variables(base[key]);
    const actual = variables(value);
    if (actual !== expected) errors.push(`${lang}: ${key} variables [${actual}] differ from ja [${expected}]`);
  }
});

const files = [];
(function walk(dir) {
  fs.readdirSync(dir).forEach((file) => {
    const full = path.join(dir, file);
    if (fs.statSync(full).isDirectory()) {
      if (file !== 'i18n') walk(full);
    } else if (/\.(js|jsx|ts|tsx)$/.test(file)) files.push(full);
  });
})(path.join(root, 'src'));
files.forEach((file) => {
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\bt\(\s*['"]([\w.-]+)['"]/g)) {
    const key = match[1];
    if (!(key in base) && !Object.keys(base).some((k) => k.startsWith(`${key}.`)) && !(`${key}_one` in base)) {
      errors.push(`${relativePath(file)}: unknown key ${key}`);
    }
  }
});

// Every key is used: written out whole in quotes, or matching a template that starts with a written-out part
// (`prefix.${x}`, `prefix.${x}.suffix`), one placeholder standing for one segment. A key that only happens to sit
// inside a longer one does not count. A plural key (_zero / _one / _other) also counts through its bare name.
const source = files.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const written = new Set([...source.matchAll(/['"`]([\w-]+(?:\.[\w-]+)+)['"`]/g)].map((match) => match[1]));
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shapes = [...new Set([...source.matchAll(/`([\w.-]*(?:\$\{[^`}]*\}[\w.-]*)+)`/g)].map((match) => match[1]))]
  .map((template) => template.split(/\$\{[^}]*\}/))
  .filter((parts) => /\w\./.test(parts[0]))
  .map((parts) => new RegExp(`^${parts.map(escape).join('[\\w-]+')}$`));
const used = (name) => written.has(name) || shapes.some((shape) => shape.test(name));
Object.keys(base)
  .filter((key) => !used(key) && !used(key.replace(/_(zero|one|other)$/, '')))
  .forEach((key) => errors.push(`unused key ${key}`));

// Hard-coded Chinese / Japanese outside comments and logs must go through i18n, except stored data values.
const dataValues = [
  ...Object.values(
    JSON.parse(
      fs
        .readFileSync(path.join(root, 'src/routes/manifest.js'), 'utf8')
        .match(/export const pageNames = (\{[\s\S]*?\});/)[1]
        .replace(/(\w+):/g, '"$1":')
        .replace(/'/g, '"')
        .replace(/,\s*}/, '}')
    )
  ),
  'オーナー',
  'マネージャー',
  'ゲスト',
  '権限なし',
  'ロール管理',
  '常時利用',
  '一時利用',
];
// Whole files whose CJK is data or logs: carrier CSV formats, permission IDs, language names, internal tool
// texts, viewer debug logs.
const dataFiles = [
  'src/components/cs/CsUtils.js',
  'src/routes/manifest.js',
  'src/utils/accessLabels.js',
  'src/i18n.js',
  'src/constants/wordConfig.js',
  'src/components/AppInternalTest.js',
  'src/components/vision/protocols/kvsViewer.js',
];
const allowedSnippets = [
  ['src/utils/csvutils.js', "'csv.header."],
  ['src/components/biz/device/DataTableColumns.js', "name: '削除'"],
  ['src/api/useManageEmployee.js', "message === '"],
];
const cjk = /[\u3040-\u30ff\u4e00-\u9fff]/;
files.forEach((file) => {
  const relative = relativePath(file);
  if (dataFiles.includes(relative)) return;
  let inBlock = false;
  fs.readFileSync(file, 'utf8')
    .split('\n')
    .forEach((raw, index) => {
      let line = raw;
      if (inBlock) {
        if (!line.includes('*/')) return;
        inBlock = false;
        line = line.slice(line.indexOf('*/') + 2);
      }
      line = line.replace(/\/\*.*?\*\//g, '');
      if (line.includes('/*')) {
        inBlock = true;
        line = line.slice(0, line.indexOf('/*'));
      }
      line = line.replace(/(^|[^:'"`])\/\/.*$/, '$1');
      if (!cjk.test(line) || /console\.|logScope|logReason|throw new Error/.test(line)) return;
      if (allowedSnippets.some(([f, snippet]) => f === relative && line.includes(snippet))) return;
      const rest = dataValues
        .reduce((text, value) => text.split(`'${value}'`).join('').split(`"${value}"`).join(''), line)
        .replace(/\bt\(\s*'[\w.-]+',\s*'[^']*'\s*\)/g, '');
      if (cjk.test(rest)) errors.push(`${relative}:${index + 1}: hard-coded text: ${raw.trim().slice(0, 80)}`);
    });
});

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`${errors.length} problem(s)`);
  process.exit(1);
}
console.log(`i18n ok: ${Object.keys(base).length} keys x ${languages.length} languages`);
