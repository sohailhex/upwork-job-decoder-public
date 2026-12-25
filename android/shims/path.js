'use strict';
const join = (...parts) => parts.filter(Boolean).join('/').replace(/\/+/g, '/');
module.exports = { join, dirname: (p) => p.slice(0, Math.max(0, p.lastIndexOf('/'))) };
