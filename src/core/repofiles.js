'use strict';
// Labels for files in a GitHub project, so a beginner knows what to read first.

const SKIP_DIR = /(^|\/)(node_modules|vendor|dist|build|out|target|\.git|\.github|\.idea|\.vscode|__pycache__|venv|\.venv|coverage|\.next|\.cache|bin|obj)(\/|$)/;
const BINARY = /\.(png|jpe?g|gif|svg|ico|webp|bmp|pdf|zip|gz|tar|7z|rar|exe|dll|so|dylib|woff2?|ttf|otf|eot|mp[34]|mov|avi|wav|ogg|psd|ai|sketch|lock|map|min\.js|min\.css)$/i;

function labelFile(path) {
  const p = path.toLowerCase();
  const base = p.split('/').pop();
  if (SKIP_DIR.test(p) || BINARY.test(p)) return { label: 'Skip', rank: 99 };
  if (/^readme(\.|$)/.test(base)) return { label: 'Start here', rank: 0 };
  if (/^(contributing|changelog|license|code_of_conduct|security|authors)/.test(base)) return { label: 'Docs', rank: 60 };
  if (/^docs?\//.test(p) || /\.(md|rst|txt)$/.test(base)) return { label: 'Docs', rank: 50 };
  if (/(^|\/)(tests?|__tests__|spec|e2e)(\/|$)/.test(p) || /\.(test|spec)\.[a-z]+$/.test(base) || /^test_/.test(base)) return { label: 'Tests', rank: 70 };
  if (/^(package\.json|requirements\.txt|pyproject\.toml|composer\.json|gemfile|go\.mod|cargo\.toml|pom\.xml|build\.gradle|dockerfile|docker-compose\.ya?ml|makefile|setup\.py|\.env\.example)$/.test(base)) return { label: 'Setup', rank: 10 };
  if (/\.(json|ya?ml|toml|ini|cfg|conf|config\.[jt]s)$/.test(base) || /^\./.test(base)) return { label: 'Config', rank: 40 };
  if (/^(index|main|app|server|__init__|program|manage|functions|style)\.[a-z]+$/.test(base) || /(^|\/)(src|lib|app|includes?|templates?)\//.test(p)) return { label: 'Main code', rank: 20 };
  if (/\.(js|jsx|ts|tsx|py|php|java|cs|go|rs|rb|kt|swift|c|cpp|h|hpp|vue|svelte|html|css|scss|sql|sh|ps1|json5)$/.test(base)) return { label: 'Main code', rank: 25 };
  return { label: 'Other', rank: 80 };
}

function labelTree(paths) {
  return paths.map((path) => ({ path, ...labelFile(path) })).sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path));
}

module.exports = { labelFile, labelTree };
