const js = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const globals = require('globals');

module.exports = defineConfig(
	{
		ignores: []
	},
	js.configs.recommended,
	{
		files: ['src/**/*.js'],
		languageOptions: {
			ecmaVersion: 'latest',
			sourceType: 'module',
			globals: { ...globals.browser, ...globals.webextensions }
		},
		rules: {
			'no-empty': ['error', { allowEmptyCatch: true }],
			'no-useless-catch': 'off',
			'no-unused-vars': ['error', { args: 'none' }]
		}
	},
	{
		files: ['eslint.config.js'],
		languageOptions: {
			sourceType: 'commonjs',
			globals: globals.node
		}
	}
);
