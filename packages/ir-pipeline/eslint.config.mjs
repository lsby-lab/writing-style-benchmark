import * as eslintConfig from '@lsby/eslint-config'

let 作用域 = ['src/**/*.ts', 'tests/**/*.ts', 'test-support/**/*.ts']

export default [
  { ignores: [...eslintConfig.常用忽略域, 'dist/**'] },
  { ...eslintConfig.ts安全性, files: 作用域 },
  { ...eslintConfig.jsDoc安全性, files: 作用域 },
  { ...eslintConfig.风格美化, files: 作用域 },
]
