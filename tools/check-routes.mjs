// node tools/check-routes.mjs — every registered path has a page, and every permanent outside path still resolves.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { matchPath } from 'react-router-dom';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.resolve(root, file), 'utf8');
const { PATHS, ROUTES, MENU, PERMANENT_PATHS } = await import(
  'data:text/javascript,' + encodeURIComponent(read('src/routes/manifest.js'))
);

const errors = [];
const resolveExpr = (expr) => expr.split('.').reduce((obj, key) => obj?.[key], PATHS);

const paths = ROUTES.map((route) => route.path);
paths.filter((p, i) => paths.indexOf(p) !== i).forEach((p) => errors.push(`duplicate route ${p}`));

const componentKeys = [...read('src/routes/routes.js').matchAll(/\[P\.([\w.]+)\]:/g)].map((m) => resolveExpr(m[1]));
paths.filter((p) => !componentKeys.includes(p)).forEach((p) => errors.push(`route without component ${p}`));
componentKeys.filter((p) => !paths.includes(p)).forEach((p) => errors.push(`component without route ${p}`));

const resolves = (pathname) =>
  pathname === PATHS.login || paths.some((p) => matchPath({ path: p, end: true }, pathname));

PERMANENT_PATHS.forEach((url) => {
  if (!resolves(url.split('?')[0])) errors.push(`permanent path no longer resolves: ${url}`);
});
MENU.flatMap((entry) => (entry.items ? entry.items : [entry])).forEach(({ router }) => {
  if (!paths.includes(router)) errors.push(`menu entry ${router} is not a route`);
});

// A settings sub-page opens in the PC panel without a route check, so its own route must not ask for more.
ROUTES.filter((route) => route.settingsSubPage && route.access !== 'always').forEach((route) =>
  errors.push(`settings sub-page ${route.path} must have access 'always'`)
);
const parse = (file) => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest);
const host = parse(path.join(root, 'src/components/SettingsSubPageHost.js'));
const components = new Map();
const hostPages = new Map();
for (const statement of host.statements) {
  if (ts.isImportDeclaration(statement) && statement.importClause?.name) {
    components.set(statement.importClause.name.text, statement.moduleSpecifier.text);
  }
  if (!ts.isVariableStatement(statement)) continue;
  for (const { name, initializer } of statement.declarationList.declarations) {
    const load = initializer?.arguments?.[0]?.body;
    if (load?.expression?.kind === ts.SyntaxKind.ImportKeyword) components.set(name.text, load.arguments[0].text);
    if (name.text !== 'pages') continue;
    for (const entry of initializer.properties) {
      const key = entry.name?.expression?.getText(host).match(/^PATHS\.([\w.]+)$/)?.[1];
      if (!key) {
        errors.push(`expected a PATHS key in SettingsSubPageHost: ${entry.getText(host)}`);
        continue;
      }
      hostPages.set(resolveExpr(key), entry.initializer.text);
    }
  }
}
const subPages = ROUTES.filter((route) => route.settingsSubPage).map((route) => route.path);
subPages.filter((p) => !hostPages.has(p)).forEach((p) => errors.push(`settings sub-page without panel page ${p}`));

const options = { baseUrl: root, paths: JSON.parse(read('jsconfig.json')).compilerOptions.paths, allowJs: true };
const hooks = {
  useNavigate: 'useSettingsNavigate',
  useLocation: 'useSettingsLocationState',
  useSearchParams: 'useSettingsSearchParams',
  usePageBack: 'useSettingsBack',
};
for (const [route, component] of hostPages) {
  if (!subPages.includes(route)) errors.push(`panel page not flagged settingsSubPage ${route}`);
  const source = components.get(component);
  const file = source && ts.resolveModuleName(source, host.fileName, options, ts.sys).resolvedModule?.resolvedFileName;
  if (!file) {
    errors.push(`cannot resolve settings sub-page ${component} for ${route}`);
    continue;
  }
  for (const { moduleSpecifier, importClause } of parse(file).statements.filter(ts.isImportDeclaration)) {
    if (!/^react-router(-dom)?$|\/usePageBack(\.js)?$/.test(moduleSpecifier.text)) continue;
    for (const binding of importClause?.namedBindings?.elements || []) {
      const hook = (binding.propertyName || binding.name).text;
      if (hooks[hook]) errors.push(`${path.relative(root, file)}: replace ${hook} with ${hooks[hook]}`);
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`routes ok: ${paths.length} routes, ${PERMANENT_PATHS.length} permanent paths`);
