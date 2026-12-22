const dialogImports = ['Dialog', 'Modal'];
const choiceImports = ['Radio', 'RadioGroup', 'ToggleButton', 'ToggleButtonGroup'];
const muiImports = [
  {
    name: '@mui/material',
    importNames: [...dialogImports, ...choiceImports],
    message: '弹窗用 components/Sheet.js，几项里选一项用 components/Segmented.js。',
  },
  ...dialogImports.map((name) => ({
    name: `@mui/material/${name}`,
    message: '弹窗用 components/Sheet.js。',
  })),
  ...choiceImports.map((name) => ({
    name: `@mui/material/${name}`,
    message: '几项里选一项用 components/Segmented.js。',
  })),
];
const tableImport = { name: 'mui-datatables', message: '表格用 components/biz/device/DataTable.js。' };
const pickerImport = { name: 'react-datepicker', message: '日期时间用 components/biz/device/CmDataPicker.js。' };

const pathValue = ':matches(Literal[value=/^\\u002F/], TemplateLiteral[quasis.0.value.raw=/^\\u002F/])';
const routeTo = "JSXOpeningElement[name.name=/^(Link|NavLink|Navigate)$/] > JSXAttribute[name.name='to']";
const routeTargets = [
  "CallExpression[callee.name='navigate'] > .arguments:first-child",
  `${routeTo} > .value`,
  `${routeTo} > JSXExpressionContainer > .expression`,
];
const uiSyntax = [
  'WithStatement',
  {
    selector:
      "JSXOpeningElement[name.name='Alert'] > JSXAttribute[name.name='severity']:matches([value.value='error'], [value.expression.value='error'])",
    message: '不放红色横幅，失败提示用 hooks/useFailureToast.js。',
  },
  {
    selector: routeTargets
      .flatMap((target) => [
        `${target}${pathValue}`,
        `${target} > Property:matches([key.name='pathname'], [key.value='pathname']) > .value${pathValue}`,
        `${target}[type='ConditionalExpression'] > :matches(.consequent, .alternate)${pathValue}`,
      ])
      .join(', '),
    message: '页面路径用 src/routes/manifest.js 的 PATHS。',
  },
];
const fixedColor = {
  selector: 'Literal[value=/^(grey\\.\\w+|common\\.black)$/]',
  message: 'grey.* 和 common.black 不随外观切换，用 text.* / background.* 或 appHomeStyle.js 的 ios。',
};
const nativeAccess = {
  selector: [
    'MemberExpression:matches([property.name=/^__sesame/], [property.value=/^__sesame/])',
    "MemberExpression:matches([object.property.name='webkit'], [object.property.value='webkit'], [object.name='webkit']):matches([property.name='messageHandlers'], [property.value='messageHandlers'])",
    'Literal[value=/Sesame(Android|iOS)\\u002F/]',
    'Literal[regex.pattern=/Sesame(Android|iOS)/]',
    "BinaryExpression[operator=/^[!=]==?$/] > Identifier[name='appPlatform']",
    "SwitchStatement > Identifier.discriminant[name='appPlatform']",
  ].join(', '),
  message: '原生通信和平台判断集中在 src/services/appBridge.js，APP 模式用 isAppHome。',
};

module.exports = {
  noInlineConfig: true,
  extends: ['react-app', 'plugin:prettier/recommended'],
  plugins: ['prettier'],
  ignorePatterns: ['**/~partytown/**', 'public/**'],
  rules: {
    // 'no-useless-escape': 'warn', // ✖ 1 problem (0 errors, 1 warning) , 正则表达式中的
    // 'react/prop-types': 'warn',  //  ✖ 393 problems (0 errors, 393 warnings)
    // 'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }], // ✖ 143 problems (0 errors, 143 warnings)

    //* 代码质量相关
    'no-debugger': 'warn',
    'no-alert': 'warn',
    'consistent-return': 'off',
    // 'eqeqeq': ['error', 'always'],
    'no-empty': 'warn',
    'no-cond-assign': 'warn',
    'no-async-promise-executor': 'warn',
    'no-useless-escape': 'off',
    'no-prototype-builtins': 'off',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    'no-warning-comments': ['error', { terms: ['eslint-disable'] }],
    'import/no-extraneous-dependencies': 'error',
    'no-console': 'off',
    'no-empty-pattern': 'warn',

    //* 代码风格相关
    // 'quotes': ['error', 'single'], // 使用单引号
    // semi: ['error', 'always'], // 强制使用分号
    // indent: ['error', 2], // 两个空格缩进
    'prettier/prettier': 'off',

    //* React 相关
    'react/prop-types': 'off',
    'react/jsx-filename-extension': [1, { extensions: ['.js', '.jsx'] }],
    'react/jsx-props-no-spreading': 'off',
    'react/jsx-no-target-blank': 'off',
    'react/jsx-key': 'warn',
    'react/no-children-prop': 'warn',

    //* React Hooks 相关
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'off',

    //* 可维护性和最佳实践
    'no-magic-numbers': ['off', { ignore: [0, 1, -1] }],
    'max-lines': ['warn', { max: 1200, skipBlankLines: true, skipComments: true }],

    //* 界面约定（AGENTS.md 的「约定」）
    'no-restricted-imports': ['error', ...muiImports, tableImport, pickerImport],
    'no-restricted-syntax': ['error', ...uiSyntax, fixedColor, nativeAccess],
  },
  // 约定之前的写法和确有需要的例外；新文件按约定写，不加进来。
  overrides: [
    {
      files: ['**/*.{ts,tsx}'],
      rules: {
        'no-unused-vars': 'off',
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      },
    },
    { files: ['tools/*.mjs', 'qa/**/*.mjs'], env: { node: true, es2022: true } },
    {
      files: ['src/components/biz/device/DataTable.js'],
      rules: { 'no-restricted-imports': ['error', ...muiImports, pickerImport] },
    },
    {
      files: ['src/components/biz/device/CmDataPicker.js'],
      rules: { 'no-restricted-imports': ['error', ...muiImports, tableImport] },
    },
    {
      files: [
        'src/components/AppCredentials.js',
        'src/components/Sheet.js',
        'src/components/ai-assistant/Bubble.js',
        'src/pages/biz/devices/hub3-pro-diag.js',
      ],
      rules: { 'no-restricted-imports': ['error', tableImport, pickerImport] },
    },
    {
      files: ['src/components/ai-assistant/Bubble.js'],
      rules: { 'no-restricted-syntax': ['error', ...uiSyntax, nativeAccess] },
    },
    {
      files: ['src/services/appBridge.js'],
      rules: { 'no-restricted-syntax': ['error', ...uiSyntax, fixedColor] },
    },
  ],
};
