module.exports = {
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
    'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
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
    'no-restricted-imports': [
      'error',
      {
        paths: [
          {
            name: '@mui/material',
            importNames: ['Dialog', 'Modal', 'Radio', 'RadioGroup', 'ToggleButton', 'ToggleButtonGroup'],
            message: '弹窗用 components/Sheet.js，几项里选一项用 components/Segmented.js。',
          },
          { name: '@mui/material/Dialog', message: '弹窗用 components/Sheet.js。' },
          { name: '@mui/material/Modal', message: '弹窗用 components/Sheet.js。' },
          { name: '@mui/material/Radio', message: '几项里选一项用 components/Segmented.js。' },
          { name: '@mui/material/RadioGroup', message: '几项里选一项用 components/Segmented.js。' },
          { name: '@mui/material/ToggleButton', message: '几项里选一项用 components/Segmented.js。' },
          { name: '@mui/material/ToggleButtonGroup', message: '几项里选一项用 components/Segmented.js。' },
        ],
      },
    ],
    'no-restricted-syntax': [
      'error',
      'WithStatement',
      {
        selector: "JSXOpeningElement[name.name='Alert'] > JSXAttribute[name.name='severity'][value.value='error']",
        message: '不放红色横幅，失败提示用 hooks/useFailureToast.js。',
      },
      {
        selector: 'Literal[value=/^(grey\\.\\w+|common\\.black)$/]',
        message: 'grey.* 和 common.black 不随外观切换，用 text.* / background.* 或 appHomeStyle.js 的 ios。',
      },
      {
        selector: "CallExpression[callee.name='navigate'] > Literal.arguments:first-child[value=/^\\u002F[a-zA-Z]/]",
        message: '页面路径用 src/routes/manifest.js 的 PATHS。',
      },
      {
        selector:
          "CallExpression[callee.name='navigate'] > TemplateLiteral.arguments:first-child > TemplateElement:first-child[value.raw=/^\\u002F[a-zA-Z]/]",
        message: '页面路径用 src/routes/manifest.js 的 PATHS。',
      },
    ],
  },
  // 约定之前的写法和确有需要的例外；新文件按约定写，不加进来。
  overrides: [
    {
      files: [
        'src/components/AppCredentials.js',
        'src/components/Sheet.js',
        'src/components/ai-assistant/Bubble.js',
        'src/components/biz/device/CfpDialogBindMember.js',
        'src/pages/biz/devices/hub3-pro-diag.js',
      ],
      rules: { 'no-restricted-imports': 'off' },
    },
    {
      files: ['src/components/MobileBindDevice.js', 'src/components/ai-assistant/Bubble.js'],
      rules: { 'no-restricted-syntax': 'off' },
    },
  ],
};
