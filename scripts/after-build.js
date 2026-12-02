// The wako plugin builder empties the entry point after building: put it back and copy the add-on resources.
// Usage: node scripts/after-build.js [project folder name] [output folder]
const fs = require('fs');

const project = process.argv[2] || 'plugin';
const out = process.argv[3] || 'dist';

fs.writeFileSync(
  `projects/${project}/src/main.ts`,
  "// Overwritten by the wako plugin builder at build time.\nexport * from './plugin/plugin.module';\n",
);
fs.copyFileSync(`projects/${project}/src/manifest.json`, `${out}/manifest.json`);
fs.cpSync(`projects/${project}/src/i18n`, `${out}/i18n`, { recursive: true });
