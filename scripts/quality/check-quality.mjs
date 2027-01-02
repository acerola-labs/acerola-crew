#!/usr/bin/env node
// Acerola code-quality guard for TypeScript: rejects code that is hard to read, change or test. Same shape as the design guard
// (scripts/design/check-design.mjs): folders, limits and exemptions live in acerola.config.json at the repository root, and the
// same script runs as a Claude Code hook, as a lefthook pre-commit step and in CI.
//
//   node scripts/quality/check-quality.mjs              → scans the quality.scan folders
//   node scripts/quality/check-quality.mjs a.ts b.ts    → only these files (lefthook passes the staged ones)
//   node scripts/quality/check-quality.mjs --hook       → Claude Code PostToolUse hook: reads the tool JSON from stdin,
//                                                         checks only the edited file and exits 2 on violation
//   node scripts/quality/check-quality.mjs --summary    → SessionStart hook: prints the rules
//
// Source of truth: .claude/skills/acerola-quality/SKILL.md.
// The scan list is a ratchet: a folder enters quality.scan once it follows the rules, and from then on it cannot slip back. Old
// code outside the list is converted gradually (see "Desvios do padrão" in CLAUDE.md).
// A line containing `quality-allow: <reason>` (in a comment) is skipped; for a function-level rule the comment goes on the line of
// the function or the line above it. Use rarely, with a reason.
// The code of this script is English; the messages it prints to the terminal stay in Portuguese: people read them.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CONFIG_PATH = join(ROOT, 'acerola.config.json');
const config = existsSync(CONFIG_PATH) ? JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) : {};
const quality = config.quality ?? {};

const SCAN = (quality.scan ?? []).map((path) => join(ROOT, path));
const EXTENSIONS = quality.extensions ?? ['.ts'];
const EXEMPT = (quality.exempt ?? ['\\.test\\.ts$', '\\.d\\.ts$']).map((pattern) => new RegExp(pattern));
const LIMITS = { fileLines: 300, functionLines: 40, parameters: 4, complexity: 10, nesting: 3, ...quality.limits };
// File kinds, as in the other Acerola projects (`<name>.<kind>.ts`): the suffix says what the file is.
const SUFFIXES = quality.suffixes ?? ['component', 'module', 'util', 'data', 'type', 'config', 'service'];
// Entry points whose name is fixed by something outside the code (a plugin hook path written into installed settings, the server
// bundle entry): exempt from the suffix rule only.
const SUFFIX_EXEMPT = (quality.suffixExempt ?? []).map((pattern) => new RegExp(pattern));
const FILE_NAME = new RegExp('^[a-z0-9]+(-[a-z0-9]+)*\.(' + SUFFIXES.join('|') + ')\.ts$');
// Modules that share a name prefix in the same folder (`source-hooks`, `source-scan`, `source-tree`) are a folder that was never created.
const PREFIX_MIN_MODULES = quality.prefixMinModules ?? 3;
// Prefixes that are a sequence, not a context (`part-1`, `part-2`...): a folder would not say anything.
const PREFIX_EXEMPT = new Set(quality.prefixExempt ?? ['part']);
const SHORT_NAMES_ALLOWED = new Set(quality.shortNames ?? ['i', 'j', 'k', 'x', 'y', 'w', 'h', 'dx', 'dy', 'cx', 'cy', 'id']);

// The parser lives in the app's node_modules (the repository root has no package.json of its own). It is loaded on first use, so
// --summary also works before `npm ci`.
const appRequire = createRequire(join(ROOT, quality.app ?? 'acerola-crew', 'package.json'));
const loadParser = () => appRequire('@babel/parser');

/** Rule ids and what the terminal says about them. */
export const RULES = {
  'no-switch': 'switch não: troque por uma tabela (Record) de função por caso, ou por polimorfismo',
  'no-index-file': 'arquivo index.ts não: dê ao módulo um nome que diga o que ele é',
  'prefix-folder': (arg) => `${arg.count} módulos com o prefixo "${arg.token}-" na mesma pasta: crie a pasta ${arg.token}/ e tire o prefixo do nome (organize por contexto)`,
  'file-suffix': () => `nome sem sufixo de tipo: <nome>.<tipo>.ts, com tipo ${SUFFIXES.join(' | ')}`,
  'file-too-long': (n) => `arquivo com ${n} linhas (máximo ${LIMITS.fileLines}): divida por responsabilidade`,
  'function-too-long': (n) => `função com ${n} linhas (máximo ${LIMITS.functionLines}): extraia partes com nome`,
  'too-many-parameters': (n) => `${n} parâmetros (máximo ${LIMITS.parameters}): agrupe num objeto com nome`,
  'too-complex': (n) => `complexidade ${n} (máximo ${LIMITS.complexity}): troque ifs por tabela ou extraia funções`,
  'too-nested': (n) => `aninhamento de ${n} níveis (máximo ${LIMITS.nesting}): use retorno antecipado ou extraia funções`,
  'missing-doc': 'item exportado sem comentário /** */: documente o que é e para que serve',
  'no-any': 'any não: use o tipo certo ou unknown',
  'no-ts-suppress': '@ts-ignore e @ts-nocheck não: corrija o tipo',
  'short-name': (name) => `nome "${name}" curto demais: use um nome que diga o que é (coordenadas e contadores curtos estão liberados)`,
  'english-comments': 'comentário em português: o que o usuário não vê é em inglês',
};

const message = (rule, arg) => (typeof RULES[rule] === 'function' ? RULES[rule](arg) : RULES[rule]);

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ObjectMethod',
  'ClassMethod',
  'ClassPrivateMethod',
]);

/** Constructs that add a path through a function (cyclomatic complexity). */
const BRANCHING = new Set(['IfStatement', 'ConditionalExpression', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement', 'CatchClause']);
const LOGICAL_OPERATORS = new Set(['&&', '||', '??']);

/** Control structures that nest: how deep they sit is what makes code hard to follow. */
const NESTING = new Set(['IfStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement', 'SwitchStatement', 'TryStatement']);

const PORTUGUESE_LETTERS = /[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]/;
const TS_SUPPRESS = /@ts-(?:ignore|nocheck)\b/;

/** Direct child nodes of a Babel node. */
function childrenOf(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') continue;
    const value = node[key];
    const candidates = Array.isArray(value) ? value : [value];
    for (const candidate of candidates) if (candidate && typeof candidate.type === 'string') out.push(candidate);
  }
  return out;
}

/** How to find the names a binding pattern declares, by the kind of pattern. */
const NAMES_OF_PATTERN = {
  Identifier: (pattern) => [pattern],
  AssignmentPattern: (pattern) => declaredNames(pattern.left),
  RestElement: (pattern) => declaredNames(pattern.argument),
  ArrayPattern: (pattern) => pattern.elements.flatMap(declaredNames),
  ObjectPattern: (pattern) => pattern.properties.flatMap((property) => declaredNames(property.type === 'RestElement' ? property : property.value)),
  TSParameterProperty: (pattern) => declaredNames(pattern.parameter),
};

/** Names declared by a binding pattern (`a`, `{ a, b }`, `[a, b]`, `a = 1`, `...rest`). */
function declaredNames(pattern) {
  return pattern ? (NAMES_OF_PATTERN[pattern.type]?.(pattern) ?? []) : [];
}

/** The name a function goes by, for the messages. */
function functionName(node, parent) {
  if (node.id?.name) return node.id.name;
  if (node.key?.name) return node.key.name;
  if (parent?.type === 'VariableDeclarator' && parent.id?.name) return parent.id.name;
  if (parent?.type === 'ObjectProperty' && parent.key?.name) return parent.key.name;
  return '(anônima)';
}

/** Cyclomatic complexity of one function (nested functions are counted on their own). */
function complexityOf(fn) {
  let total = 1;
  const visit = (node) => {
    if (BRANCHING.has(node.type)) total++;
    else if (node.type === 'SwitchCase' && node.test) total++;
    else if (node.type === 'LogicalExpression' && LOGICAL_OPERATORS.has(node.operator)) total++;
    else if (node.type === 'AssignmentExpression' && LOGICAL_OPERATORS.has(node.operator.slice(0, -1))) total++;
    for (const child of childrenOf(node)) if (!FUNCTION_TYPES.has(child.type)) visit(child);
  };
  for (const child of childrenOf(fn)) visit(child);
  return total;
}

/** The deepest nesting of control structures inside one function. */
function nestingOf(fn) {
  let deepest = 0;
  const visit = (node, depth, isElseIf) => {
    const nests = NESTING.has(node.type) && !isElseIf;
    const here = nests ? depth + 1 : depth;
    deepest = Math.max(deepest, here);
    for (const child of childrenOf(node)) {
      if (FUNCTION_TYPES.has(child.type)) continue;
      visit(child, here, node.type === 'IfStatement' && child === node.alternate && child.type === 'IfStatement');
    }
  };
  for (const child of childrenOf(fn)) if (!FUNCTION_TYPES.has(child.type)) visit(child, 0, false);
  return deepest;
}

/** Whether a node has a JSDoc block comment (`/** ... *\/`) right before it. */
function hasDoc(node) {
  return (node.leadingComments ?? []).some((c) => c.type === 'CommentBlock' && c.value.startsWith('*'));
}

/** Declarations that must be documented when exported. */
const DOCUMENTED_DECLARATIONS = new Set(['FunctionDeclaration', 'ClassDeclaration', 'TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSEnumDeclaration', 'VariableDeclaration']);

/** Problems in a source text: `[{ line, rule, message, excerpt }]`. `file` is only used for the file-name rules. */
export function checkSource(source, file = 'source.ts') {
  const problems = [];
  const lines = source.split('\n');
  const allowed = new Set();
  lines.forEach((text, index) => {
    if (text.includes('quality-allow')) {
      allowed.add(index + 1);
      allowed.add(index + 2); // the comment may sit on the line above the code it excuses
    }
  });
  const report = (line, rule, arg, excerpt = '') => {
    if (allowed.has(line)) return;
    problems.push({ line, rule, message: message(rule, arg), excerpt });
  };

  if (basename(file) === 'index.ts') report(1, 'no-index-file');
  else if (!FILE_NAME.test(basename(file)) && !SUFFIX_EXEMPT.some((pattern) => pattern.test(file.split(sep).join('/')))) report(1, 'file-suffix', undefined, basename(file));
  if (lines.length > LIMITS.fileLines) report(1, 'file-too-long', lines.length);

  const { parse } = loadParser(); // outside the try: a missing parser is not a syntax error in the file
  let ast;
  try {
    ast = parse(source, { sourceType: 'module', plugins: ['typescript'], errorRecovery: true, attachComment: true });
  } catch (error) {
    problems.push({ line: error.loc?.line ?? 1, rule: 'syntax', message: `não consegui ler o arquivo: ${error.message}`, excerpt: '' });
    return problems;
  }

  for (const comment of ast.comments ?? []) {
    const line = comment.loc.start.line;
    if (TS_SUPPRESS.test(comment.value)) report(line, 'no-ts-suppress', undefined, comment.value.trim().slice(0, 40));
    if (PORTUGUESE_LETTERS.test(comment.value)) report(line, 'english-comments', undefined, comment.value.trim().slice(0, 50));
  }

  const checkNode = (node, parent) => {
    const line = node.loc?.start.line ?? 1;
    if (node.type === 'SwitchStatement') report(line, 'no-switch');
    if (node.type === 'TSAnyKeyword') report(line, 'no-any', undefined, 'any');
    if (FUNCTION_TYPES.has(node.type)) checkFunction(node, parent);
    if (node.type === 'VariableDeclarator') for (const id of declaredNames(node.id)) checkName(id);
    if (node.type === 'CatchClause') for (const id of declaredNames(node.param)) checkName(id);
    if ((node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration') && node.declaration) checkDoc(node);
    for (const child of childrenOf(node)) checkNode(child, node);
  };

  const checkName = (identifier) => {
    const name = identifier.name;
    if (name.length < 3 && !SHORT_NAMES_ALLOWED.has(name) && !name.startsWith('_')) report(identifier.loc.start.line, 'short-name', name, name);
  };

  const checkFunction = (node, parent) => {
    const line = node.loc.start.line;
    const name = functionName(node, parent);
    for (const param of node.params ?? []) for (const id of declaredNames(param)) checkName(id);
    if (node.id) checkName(node.id);
    const size = node.loc.end.line - node.loc.start.line + 1;
    if (size > LIMITS.functionLines) report(line, 'function-too-long', size, name);
    const parameters = (node.params ?? []).filter((p) => !(p.type === 'Identifier' && p.name === 'this')).length;
    if (parameters > LIMITS.parameters) report(line, 'too-many-parameters', parameters, name);
    const complexity = complexityOf(node);
    if (complexity > LIMITS.complexity) report(line, 'too-complex', complexity, name);
    const nesting = nestingOf(node);
    if (nesting > LIMITS.nesting) report(line, 'too-nested', nesting, name);
  };

  const checkDoc = (exportNode) => {
    const declaration = exportNode.declaration;
    if (!DOCUMENTED_DECLARATIONS.has(declaration.type) || hasDoc(exportNode) || hasDoc(declaration)) return;
    const name = declaration.id?.name ?? declaration.declarations?.[0]?.id?.name ?? 'default';
    report(exportNode.loc.start.line, 'missing-doc', undefined, name);
  };

  checkNode(ast.program, null);
  return problems.sort((a, b) => a.line - b.line);
}

export function isExempt(path) {
  const normalized = path.split(sep).join('/');
  return EXEMPT.some((pattern) => pattern.test(normalized));
}

const inScan = (path) => SCAN.some((dir) => resolve(path) === dir || resolve(path).startsWith(dir + sep));

function walk(path) {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => (name === 'node_modules' || name.startsWith('.') ? [] : walk(join(path, name))));
}

const siblingCache = new Map();

/** The modules (file stems, tests excluded) of a folder, grouped by the first word of their name. */
function modulesByPrefix(folder) {
  if (!siblingCache.has(folder)) {
    const groups = new Map();
    for (const name of readdirSync(folder)) {
      if (!name.endsWith('.ts') || name.endsWith('.d.ts') || name.endsWith('.test.ts')) continue;
      const stem = name.split('.')[0];
      const token = stem.split('-')[0];
      if (PREFIX_EXEMPT.has(token)) continue;
      if (!groups.has(token)) groups.set(token, new Set());
      groups.get(token).add(stem);
    }
    siblingCache.set(folder, groups);
  }
  return siblingCache.get(folder);
}

/** The prefix problem of one file, if it belongs to a prefix group of PREFIX_MIN_MODULES or more modules (a one-element list or none). */
function prefixProblems(path) {
  const stem = basename(path).split('.')[0];
  const token = stem.split('-')[0];
  const folderName = basename(dirname(path));
  const group = modulesByPrefix(dirname(path)).get(token);
  const redundant = token === folderName && stem !== token;
  const crowded = group && group.size >= PREFIX_MIN_MODULES && stem.startsWith(token + '-');
  if (!crowded && !redundant) return [];
  const count = group ? group.size : 1;
  return [{ line: 1, rule: 'prefix-folder', message: message('prefix-folder', { token, count }), excerpt: basename(path) }];
}

export function checkFiles(paths) {
  const report = [];
  for (const path of paths) {
    if (isExempt(path) || !EXTENSIONS.some((ext) => path.endsWith(ext))) continue;
    for (const problem of [...checkSource(readFileSync(path, 'utf8'), path), ...prefixProblems(path)]) report.push({ file: relative(ROOT, path), ...problem });
  }
  return report;
}

function format(report) {
  return report.map((p) => `${p.file}:${p.line}  [${p.rule}] ${p.message}${p.excerpt ? `  →  ${p.excerpt}` : ''}`).join('\n');
}

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

const SUMMARY = `Qualidade de código Acerola (skill acerola-quality) — regras que o hook confere nas pastas de quality.scan:
- Sem switch (tabela de função por caso) e sem arquivo index.ts. Arquivos com o mesmo prefixo (3 ou mais módulos) ficam numa pasta com o nome do prefixo. Arquivo <nome>.<tipo>.ts, com tipo ${SUFFIXES.join(' | ')}.
- Arquivo até ${LIMITS.fileLines} linhas; função até ${LIMITS.functionLines} linhas, ${LIMITS.parameters} parâmetros, complexidade ${LIMITS.complexity} e aninhamento ${LIMITS.nesting}.
- Tudo que é exportado tem comentário /** */. Nomes que dizem o que são (nada de "dc", "ub", "sr").
- Sem any e sem @ts-ignore. Comentários em inglês.
Exceção só com "quality-allow: <motivo>" na linha.`;

async function main() {
  const args = process.argv.slice(2);

  if (args[0] === '--summary') {
    console.log(SUMMARY);
    return;
  }

  if (args[0] === '--hook') {
    let filePath;
    try {
      filePath = JSON.parse(await readStdin())?.tool_input?.file_path;
    } catch {
      filePath = undefined;
    }
    if (!filePath || !inScan(filePath)) return;
    const report = checkFiles([resolve(filePath)]);
    if (report.length) {
      console.error(`O arquivo fugiu da qualidade de código Acerola (skill acerola-quality):\n${format(report)}`);
      process.exit(2);
    }
    return;
  }

  // Explicit files (lefthook passes the staged ones) are filtered by quality.scan too.
  const files = args.length ? args.map((arg) => resolve(ROOT, arg)).filter(inScan) : SCAN.flatMap(walk);
  const report = checkFiles(files);
  if (report.length) {
    console.error(format(report));
    console.error(`\n${report.length} problema(s) de qualidade.`);
    process.exit(1);
  }
  console.log('Qualidade ok.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
