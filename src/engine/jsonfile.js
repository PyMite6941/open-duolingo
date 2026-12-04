'use strict';
const fs = require('fs');
const path = require('path');

// Atomic write: a crash mid-write never leaves a half-written database file.
function writeJson(file, data, indent = 2) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, indent));
  fs.renameSync(tmp, file);
}

module.exports = { writeJson };
