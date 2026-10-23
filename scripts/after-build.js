// The wako plugin builder empties the entry point after building: put it back and copy the add-on resources.
const fs = require('fs');

fs.writeFileSync(
  'projects/plugin/src/main.ts',
  "// Overwritten by the wako plugin builder at build time.\nexport * from './plugin/plugin.module';\n",
);
fs.copyFileSync('projects/plugin/src/manifest.json', 'dist/manifest.json');
fs.cpSync('projects/plugin/src/i18n', 'dist/i18n', { recursive: true });
