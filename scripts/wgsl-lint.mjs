import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SHADERS_DIR = path.join(ROOT, 'packages', 'core', 'src', 'shaders');
const TYPES_RS = path.join(ROOT, 'packages', 'core', 'src', 'types.rs');
const PROTOCOL_TS = path.join(ROOT, 'packages', 'sdk', 'src', 'protocol.ts');

const WGSL_RESERVED_KEYWORDS = [
  'target',
  'ref',
  'self',
  'using',
  'virtual',
  'class',
  'try',
  'match',
  'yield',
  'static',
  'super',
  'type',
  'null',
  'void',
  'inline',
  'extern',
  'enum',
  'crate',
  'impl',
  'mod',
  'pub',
  'trait',
  'unsafe',
  'async',
  'await',
  'import',
  'export',
  'new',
  'delete',
  'this',
  'typeof',
  'sizeof',
  'union',
  'typedef',
  'namespace',
  'nullptr',
  'goto',
  'catch',
  'throw',
  'finally',
  'final',
  'abstract',
  'protected',
  'private',
  'public',
  'interface',
  'implements',
  'extends',
  'package',
  'friend',
  'operator',
  'template',
  'typename',
  'volatile',
  'register',
  'mutable',
  'explicit',
  'shared',
  'debugger',
];

const KW_GROUP = WGSL_RESERVED_KEYWORDS.join('|');
const DECL_RE = new RegExp(
  `\\b(?:let|var(?:\\s*<[^>]+>)?|const|fn)\\s+(${KW_GROUP})\\b`,
  'g'
);
const PARAM_OR_FIELD_RE = new RegExp(
  `(?:^|[({,;])\\s*(${KW_GROUP})\\s*:`,
  'g'
);

/**
 * Strip `//` and `/* ... * /` comments while preserving `\n` so line numbers stay exact.
 */
function stripCommentsPreserveLines(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function lintWgslFile(filePath, errors) {
  const rel = path.relative(ROOT, filePath);
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = stripCommentsPreserveLines(raw);
  const lines = stripped.split(/\r?\n/);

  const braceStack = [];
  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const line = lines[idx];

    DECL_RE.lastIndex = 0;
    let m;
    while ((m = DECL_RE.exec(line)) !== null) {
      errors.push(`${rel}:${lineNo}: WGSL reserved keyword '${m[1]}' used as identifier`);
    }

    PARAM_OR_FIELD_RE.lastIndex = 0;
    while ((m = PARAM_OR_FIELD_RE.exec(line)) !== null) {
      errors.push(`${rel}:${lineNo}: WGSL reserved keyword '${m[1]}' used as parameter/field`);
    }

    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === '{') {
        braceStack.push(lineNo);
      } else if (ch === '}') {
        if (braceStack.length === 0) {
          errors.push(`${rel}:${lineNo}: unmatched closing brace '}'`);
        } else {
          braceStack.pop();
        }
      }
    }
  }

  if (braceStack.length > 0) {
    const firstUnclosed = braceStack[0];
    errors.push(`${rel}:${firstUnclosed}: unclosed brace '{' (${braceStack.length} unclosed)`);
  }

  // Check @group(0) @binding(0) and @binding(1) consistency.
  const bindingRe = /@group\s*\(\s*(\d+)\s*\)\s*@binding\s*\(\s*(\d+)\s*\)\s*var\s*(?:<[^>]+>)?\s*([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*)/g;
  let hasG0B0 = false;
  let bMatch;
  while ((bMatch = bindingRe.exec(stripped)) !== null) {
    const group = Number(bMatch[1]);
    const binding = Number(bMatch[2]);
    const varName = bMatch[3];
    const typeName = bMatch[4];
    const lineNo = stripped.slice(0, bMatch.index).split(/\r?\n/).length;

    if (group === 0 && binding === 0) {
      hasG0B0 = true;
      if (varName !== 'camera' || typeName !== 'CameraUniform') {
        errors.push(
          `${rel}:${lineNo}: @group(0) @binding(0) must be 'camera: CameraUniform', found '${varName}: ${typeName}'`
        );
      }
    } else if (group === 0 && binding === 1) {
      if (varName !== 'fx' || typeName !== 'FxUniform') {
        errors.push(
          `${rel}:${lineNo}: @group(0) @binding(1) must be 'fx: FxUniform', found '${varName}: ${typeName}'`
        );
      }
    }
  }

  if (!hasG0B0) {
    errors.push(`${rel}:1: missing '@group(0) @binding(0) var<uniform> camera: CameraUniform'`);
  }
}

function parseRustConstants(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const lines = src.split(/\r?\n/);
  const map = new Map();
  const re = /^\s*pub\s+const\s+((?:NODE_KIND|OP)_[A-Z0-9_]+)\s*:\s*u32\s*=\s*(0x[0-9a-fA-F]+|\d+)\s*;/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (m) {
      map.set(m[1], { value: Number(m[2]), line: i + 1 });
    }
  }
  return map;
}

function parseTsConstants(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const lines = src.split(/\r?\n/);
  const map = new Map();
  const re = /^\s*export\s+const\s+((?:NODE_KIND|OP)_[A-Z0-9_]+)\s*=\s*(0x[0-9a-fA-F]+|\d+)(?:\s+as\s+const)?\s*;/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (m) {
      map.set(m[1], { value: Number(m[2]), line: i + 1 });
    }
  }
  return map;
}

function checkContractParity(errors) {
  if (!fs.existsSync(TYPES_RS)) {
    errors.push(`${path.relative(ROOT, TYPES_RS)}:1: missing file`);
    return { rustCount: 0, tsCount: 0 };
  }
  if (!fs.existsSync(PROTOCOL_TS)) {
    errors.push(`${path.relative(ROOT, PROTOCOL_TS)}:1: missing file`);
    return { rustCount: 0, tsCount: 0 };
  }

  const rustConsts = parseRustConstants(TYPES_RS);
  const tsConsts = parseTsConstants(PROTOCOL_TS);
  const relRs = path.relative(ROOT, TYPES_RS);
  const relTs = path.relative(ROOT, PROTOCOL_TS);

  for (const [name, info] of rustConsts) {
    if (!tsConsts.has(name)) {
      errors.push(`${relRs}:${info.line}: constant ${name} (${info.value}) missing in ${relTs}`);
    } else {
      const tsInfo = tsConsts.get(name);
      if (tsInfo.value !== info.value) {
        errors.push(
          `${relTs}:${tsInfo.line}: constant ${name}=${tsInfo.value} mismatches ${relRs}:${info.line} (${info.value})`
        );
      }
    }
  }

  for (const [name, info] of tsConsts) {
    if (!rustConsts.has(name)) {
      errors.push(`${relTs}:${info.line}: constant ${name} (${info.value}) missing in ${relRs}`);
    }
  }

  return { rustCount: rustConsts.size, tsCount: tsConsts.size };
}

function main() {
  const errors = [];

  if (!fs.existsSync(SHADERS_DIR)) {
    console.error(`Shaders directory not found: ${SHADERS_DIR}`);
    process.exit(1);
  }

  const wgslFiles = fs
    .readdirSync(SHADERS_DIR)
    .filter((f) => f.endsWith('.wgsl'))
    .sort()
    .map((f) => path.join(SHADERS_DIR, f));

  for (const file of wgslFiles) {
    lintWgslFile(file, errors);
  }

  const { rustCount, tsCount } = checkContractParity(errors);

  if (errors.length > 0) {
    console.error(`[wgsl-lint] FAILED with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `[wgsl-lint] OK: ${wgslFiles.length} WGSL shader(s) clean; ${rustCount} Rust <-> ${tsCount} TS contract constants in parity.`
  );
}

main();
