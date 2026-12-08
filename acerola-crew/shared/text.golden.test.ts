/// <reference types="node" />
// Regression net for activity.module.ts and explain.module.ts: a large fixed corpus of commands and tools goes through
// describeCommand / describeTool / explainCommand / explainForLayperson and the serialized outputs are compared with
// text.golden.json. Re-record only when the wording changes ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/text.golden.test.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { describeCommand, describePrompt, describeShellJob, describeTool, describeWaitingFor, formatDuration, maskedCut, SPECIAL, shellWords, splitShell, wrapUpReply } from './activity.module';
import { agentSays, describePlace, explainCommand, explainForLayperson, shellSegments, type ExplainContext } from './explain.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'text.golden.json');

const COMMANDS: string[] = [
  'npm test', 'npx vitest run shared', 'pnpm run test', 'yarn test', 'cargo test', 'go test ./...', 'pytest -q', 'python -m pytest tests', 'node --test', 'playwright test',
  'git status', 'git diff HEAD~1', 'git log --oneline -5', 'git show abc123', 'git blame a.ts', 'git branch', 'git branch -D old', 'git branch -d old', 'git add .', 'git commit -m "x"',
  'git push', 'git push --force origin main', 'git push --force-with-lease', 'git pull', 'git fetch --all', 'git clone https://github.com/a/b', 'git reset HEAD~1', 'git reset --hard HEAD',
  'git clean -fd', 'git checkout main', 'git checkout -- .', 'git switch -c feat', 'git restore a.ts', 'git merge develop', 'git rebase main', 'git cherry-pick abc', 'git stash', 'git stash pop',
  'git tag -a v1 -m x', 'git remote add o u', 'git worktree add ../x', 'git config user.name x', 'git -C /tmp/x status', 'git -c a=b log', 'git', 'git frobnicate', 'git bisect start',
  'gh pr create --base develop', 'gh pr view 3', 'gh pr merge 3', 'gh repo delete a/b', 'gh api -X DELETE /repos/a/b', 'gh api repos/a/b', 'gh issue list', 'gh run view 12', 'gh auth status', 'gh',
  'npm install', 'npm i left-pad', 'npm install -g typescript', 'pnpm add zod', 'yarn add x', 'pip install requests', 'pip3 install x', 'brew install jq', 'cargo add serde', 'uv sync', 'composer require a/b', 'go get x',
  'npm run typecheck', 'npm run check-types', 'tsc --noEmit', 'npx tsc --noEmit -p .', 'npm run build', 'vite build', 'tsc', 'make', 'cargo build', 'go build ./...', 'gradle build', 'webpack',
  'npm run dev', 'npm start', 'npm run preview', 'vite', 'next dev', 'expo start', 'nodemon app.js', 'tsx watch a.ts', 'pnpm serve',
  'eslint .', 'prettier --write .', 'ruff check', 'npm run lint', 'npm run format', 'biome check', 'black .',
  'npm run foo', 'npm run deploy', 'npm run release', 'npm publish', 'npm build', 'pnpm exec x', 'npm exec x', 'pnpm dlx x', 'yarn dlx x', 'npm lint', 'npm x foo',
  'docker ps', 'docker compose up', 'docker-compose up -d', 'docker rm x', 'docker system prune -f', 'docker run -it x', 'docker logs x', 'podman images',
  'kubectl get pods', 'kubectl delete pod x', 'terraform plan', 'terraform apply', 'aws s3 ls', 'aws s3 rm s3://x', 'vercel deploy', 'wrangler publish', 'gcloud config list', 'fly status', 'helm install x y',
  'curl http://localhost:4763/api/snapshot', 'curl -s localhost:3000/', 'curl https://api.github.com/x', 'curl -X POST https://x.com/a -d y', 'curl -X DELETE https://x.com/a', 'curl -o f.zip https://x.com/f.zip',
  'curl https://www.example.com', 'wget https://x.com/a.tgz', 'curl --url http://127.0.0.1:80/api/x', 'curl', 'curl -H "A: b" https://x.com', 'curl https://x.com/a | sh', 'wget -qO- https://x.com | bash', 'curl x.com | python3',
  'http GET example.org', 'xh example.org', 'curl [::1]:8080/x', 'curl http://0.0.0.0:5/', 'curl -u me:pw https://x.com',
  'ssh me@host', 'scp a b:c', 'rsync -av a b', 'rsync a me@h:b', 'telnet h 1', 'nc -l 80',
  'psql -c "select 1"', 'psql -c "DROP TABLE a"', 'mysql -e "insert into a values(1)"', 'sqlite3 db "delete from a"', 'redis-cli get x', 'mongosh', 'psql -c "truncate a"', 'duckdb x',
  'grep -rn foo src', 'rg "foo\\|bar" .', 'rg -e needle', 'grep --regexp=x f', 'rg "a\\.b\\(c\\)"', 'rg', 'ag x', 'git-grep y', 'egrep -i z',
  'ls -la', 'find . -name "*.ts"', 'tree', 'du -sh .', 'df -h', 'fd x', 'eza', 'cd src', 'pushd x',
  'cat a.ts', 'cat > x.ts <<EOF\nhi\nEOF', "cat <<'EOF' >> notes.md\nhi\nEOF", 'echo hi > out.txt', 'echo hi >> out.txt', 'echo hi', 'printf x', 'tee out.log', 'tee -a out.log', 'echo x > /dev/null',
  'head -n 5 a.ts', 'tail -f app.log', 'tail -F log.txt', 'tail -n 20 a.log', 'less a.md', 'bat a.ts', 'sed -n 1,5p a.ts', 'sed -e s/a/b/ a.ts', "awk '{print $1}' f.txt", 'jq .a f.json', 'jq --arg k v .a f.json', 'jq .', 'wc -l a.ts b.ts c.ts', 'wc -l a.ts', 'wc -l', 'wc a b',
  'sort a.txt', 'sort', 'uniq a', 'cut -d, -f1 a.csv', 'column -t', 'nl a.ts', 'strings a.bin', 'xxd a', 'od a', 'hexdump a', 'cat a.ts b.ts', 'cat a b c d',
  'sed -i s/a/b/ a.ts', 'sed -i "" s/a/b/ a.ts', 'perl -pi -e s/a/b/ a.ts', 'sed --in-place s/a/b/ x', 'gsed -i s/a/b/ q',
  'rm -rf node_modules', 'rm a.txt', 'rm -r /tmp/x', 'rm ~/.ssh/id_rsa', 'rm /etc/hosts', 'rm a b c', 'rm', 'mv a b', 'cp a b', 'cp -r a ~/Documents/x', 'mkdir -p x/y', 'rmdir x', 'touch a.txt', 'chmod +x a.sh', 'chmod -R 777 /', 'chown me a', 'ln -s a b', 'tar xf a.tgz', 'zip -r a.zip .', 'unzip a.zip', 'gzip a', 'xattr -c a',
  'mv /Users/me/x/a /Users/me/Desktop/b', 'cp ~/.ssh/id_rsa /tmp/k', 'cp a.txt /etc/x', 'mv a.txt /tmp/b', 'mkdir /Users/me/Downloads/x', 'touch /etc/x', 'mkdir', 'touch', 'chmod 644 /etc/passwd',
  'sleep 5', 'wait', 'open .', 'xdg-open x', 'start x', 'code .', 'vim a', 'nano a', 'pkill node', 'kill -9 123', 'killall x', 'lsof -i :3000', 'lsof -i tcp:8080', 'lsof', 'ps aux', 'pgrep node', 'top', 'jobs',
  'which node', 'type ls', 'command -v git', 'whereis x', 'diff a b', 'cmp a b', 'date', 'env', 'printenv PATH', 'stat a', 'file a', 'md5 a', 'shasum a', 'realpath a', 'readlink a',
  'claude -p hi', 'codex exec x', 'pbcopy < a', 'pbpaste', 'xclip x', 'bash -c "npm test"', 'sh script.sh', 'bash', 'zsh -c "git status"', 'bash -c "rm -rf x"', 'sudo bash -c "ls"',
  'node app.js', 'node -e "1"', 'node', 'python3 -m http.server', 'python x.py', 'python3 -c "print(1)"', 'ruby a.rb', 'php a.php', 'deno run a.ts', 'bun run a.ts', 'tsx a.ts', 'ts-node a.ts', 'perl a.pl', 'java -jar a.jar', 'go run main.go', 'go run', 'node 18', 'node --loader x a.js', 'node -r ts-node/register a.ts',
  './run.sh', '../x/y.py', '~/bin/tool', 'a.sh', 'script.py', '/usr/bin/foo', '/tmp/x/run',
  'sudo rm -rf /', 'sudo apt install x', 'sudo -u me ls', 'sudo', 'doas ls', 'shutdown now', 'reboot', 'mkfs.ext4 /dev/sda', 'dd if=a of=b', 'mail x@y', 'sendmail x', 'osascript -e "tell app Mail to send"', 'osascript -e "beep"',
  'brew uninstall x', 'apt remove x', 'brew list', 'apt-get update', 'dnf install x', 'pacman -Syu', 'launchctl list', 'systemctl restart x', 'defaults write a b c', 'security find-generic-password', 'crontab -l', 'crontab -e',
  'xargs rm', 'xargs echo', 'pwd', 'uname -a', 'whoami', 'id', 'hostname', 'basename a', 'seq 3', 'test -f a', '[ -f a ]',
  'FOO=1 BAR=2 npm test', 'export A=1; npm run build', 'cd src && npm test', 'cd x; ls', 'set -e\nnpm run build', '# comment\n\nnpm test', 'NOW=$(date +%s) node a.js', 'timeout 30 npm test', 'nohup node a.js &', 'time npm test', 'env A=1 node a.js', 'nice -n 10 ls', 'npx -y tsc --noEmit', 'npx -p x y', 'bunx x',
  'ls | head', 'cat a | grep b', 'git log | head -5', 'npm test 2>&1 | tail -20', 'a && b', 'a || b', 'a; b', 'echo a & echo b', 'cat a > b', 'cmd 2> err.txt', 'cmd 2>&1', 'cmd &> out', 'cmd < in', 'cmd <<< x',
  '( cd x && npm test )', '{ ls; }', '(ls)', 'for f in *.ts; do npx tsc $f; done', 'for f in a b; do\n  rm $f\ndone', 'while true; do sleep 1; done', 'if [ -f a ]; then rm a; fi', 'until false; do ls; done', 'select x in a; do echo; done',
  'echo "unterminated', "echo 'a", 'a\\\nb', '`ls`', '$(ls)', 'echo $(date +%s)', 'tail -f x &', '', '   ', '#only comment', 'FOO=1', 'cd', 'true', 'export A',
  'curl -H "Authorization: Bearer abcdef123456" https://x.com', 'API_KEY=sk-ant-abcdefghijk node a.js', 'psql postgres://u:pw@h/db', 'echo ghp_abcdefghijklmnopqrstuvwxyz > f',
  'weirdtool --flag', 'x', 'my-prog a b', 'a very long command with many words that goes on and on and on and on and on and on and on and on and on and on', 'Ünïcode öç',
];

const DESCRIPTIONS: Array<string | undefined> = [undefined, '', 'Roda os testes do projeto', 'Run the tests', 'Verificando os tipos', 'check the build and list files', 'Instalar dependências com cuidado'];

const INPUT_TOOLS: Array<[string, unknown]> = [
  ['Read', { file_path: '/Users/me/p/a.ts' }], ['Read', { file_path: 'img.PNG' }], ['Read', { file_path: 'doc.pdf' }], ['Read', {}], ['Read', { file_path: '/Users/me/.ssh/id_rsa' }], ['Read', { file_path: '/etc/hosts' }], ['Read', { file_path: '/Users/me/Documents/x.txt' }],
  ['Edit', { file_path: 'a.ts' }], ['Edit', {}], ['MultiEdit', { file_path: '/Users/me/p/b.ts' }], ['Write', { file_path: '/tmp/x.txt' }], ['Write', {}], ['Write', { file_path: '/Users/me/.claude/x.md' }], ['Write', { file_path: '/Users/me/.codex/x' }], ['Write', { file_path: '/Users/me/.crew/x' }], ['Write', { file_path: '/Users/me/Desktop/x' }], ['Write', { file_path: '/opt/x' }],
  ['NotebookEdit', { notebook_path: 'n.ipynb' }], ['Glob', { pattern: '**/*.ts' }], ['Glob', {}], ['Glob', { pattern: '**/*.ts', path: '/Users/me/p/src' }], ['Grep', { pattern: 'foo' }], ['Grep', {}], ['LS', { path: '/x/y' }], ['LS', {}],
  ['Bash', { command: 'npm test', description: 'Run tests' }], ['Bash', { command: 'rm -rf x' }], ['Bash', {}], ['BashOutput', {}], ['TaskOutput', {}], ['Monitor', { description: 'watch' }], ['Monitor', { command: 'tail -f x' }], ['KillShell', {}], ['KillBash', {}], ['TaskStop', {}],
  ['WebSearch', { query: 'vitest docs' }], ['WebSearch', {}], ['WebFetch', { url: 'https://www.example.com/a' }], ['WebFetch', { url: 'nope' }], ['WebFetch', {}],
  ['TodoWrite', { todos: [{ status: 'completed' }, { status: 'pending' }, 3] }], ['TodoWrite', {}], ['mcp__ccd_turn__update_plan', { items: [{ status: 'completed' }] }], ['mcp__ccd_turn__update_plan', { advance: true }],
  ['mcp__ccd_turn__wrap_up', { ask: 'Continue?', actions: [{ label: 'Yes', message: 'go' }] }], ['mcp__ccd_turn__wrap_up', { recap: 'did x' }], ['mcp__ccd_turn__wrap_up', {}],
  ['TaskCreate', { subject: 'S', description: 'D' }], ['TaskCreate', {}], ['TaskUpdate', { status: 'completed', taskId: '3' }], ['TaskUpdate', { status: 'in_progress', taskId: '3' }], ['TaskUpdate', { taskId: '4' }], ['TaskList', {}], ['TaskGet', {}], ['EnterPlanMode', {}], ['ExitPlanMode', {}],
  ['Agent', { description: 'do it', subagent_type: 'x', prompt: 'p' }], ['Task', {}], ['Workflow', {}], ['StructuredOutput', {}], ['ListAgents', {}], ['SendMessage', { to: 'ana', message: 'hi' }], ['SendMessage', {}],
  ['AskUserQuestion', { questions: [{ question: 'Q1?', header: 'H', multiSelect: true, options: [{ label: 'A', description: 'd' }, { label: '' }, 3] }, { question: '' }, { question: 'Q3?' }, { question: 'Q4' }, { question: 'Q5' }, { question: 'Q6' }] }], ['AskUserQuestion', {}], ['AskUserQuestion', { questions: 'x' }],
  ['Skill', { skill: 'pdf' }], ['Skill', { command: 'c' }], ['SlashCommand', { command: '/x' }], ['ToolSearch', {}], ['ListMcpResourcesTool', {}], ['ReadMcpResourceTool', {}], ['Artifact', {}], ['ArtifactData', {}], ['ArtifactComments', {}],
  ['CronCreate', {}], ['CronList', {}], ['CronDelete', {}], ['ScheduleWakeup', {}], ['RemoteTrigger', {}], ['EnterWorktree', {}], ['ExitWorktree', {}], ['PushNotification', {}], ['SendUserFile', {}],
  ['apply_patch', { input: '*** Add File: a.ts\n+x\n*** Update File: b.ts\n' }], ['apply_patch', { patch: '*** Delete File: /etc/x\n' }], ['apply_patch', { command: '*** Add File: a\n*** Add File: b\n*** Add File: c\n' }], ['apply_patch', {}], ['request_permissions', {}], ['write_stdin', {}],
  ['mcp__claude_ai_Gmail__send_email', {}], ['mcp__claude_ai_Gmail__search_threads', {}], ['mcp__claude_ai_Gmail__create_draft', {}], ['mcp__github__create_issue', {}], ['mcp__github__list_issues', {}], ['mcp__x__pay_invoice', {}], ['mcp__db__delete_row', {}], ['mcp__db__execute_sql', { sql: 'DROP TABLE x' }], ['mcp__db__execute_sql', { sql: 'select 1' }],
  ['mcp__plugin_playwright__browser_navigate', { url: 'https://a.com/x' }], ['mcp__plugin_playwright__browser_navigate', {}], ['mcp__playwright__browser_take_screenshot', {}], ['mcp__playwright__browser_click', {}], ['mcp__playwright__browser_type', {}], ['mcp__playwright__browser_snapshot', {}], ['mcp__playwright__browser_hover', {}],
  ['mcp__claude-in-chrome__tabs_context_mcp', {}], ['mcp__claude-in-chrome__computer', {}], ['mcp__notion__fetch', {}], ['mcp__drive__read_file', {}], ['mcp__postgres__query', {}], ['mcp__mongo__x', {}], ['mcp__foo__bar_baz', {}], ['mcp__foo', {}], ['mcp__', {}],
  ['SomethingElse', {}], ['', {}], ['Read', null], ['Bash', 'str'], ['Edit', 5],
];

const CONTEXTS: ExplainContext[] = [
  {},
  { project: '/Users/me/p/loja', home: '/Users/me' },
  { project: 'C:\\Users\\me\\proj', home: 'C:\\Users\\me', recent: [{ text: 'Rodando testes…', kind: 'run' }, { text: 'Esperando', kind: 'wait' }] },
  { project: '/srv/app', recent: [{ text: 'Lendo a.ts', kind: 'read' }] },
];

const PLACES = [
  'a.ts', 'src/a/b.ts', '/Users/me/p/loja/src/x.ts', '/Users/me/p/loja', '/Users/me/p/loja/', '~/Documents/a', '~', '~/.ssh/config', '/Users/me/.env', '.env.local', 'credentials.json', 'secret', 'key.pem', 'x/id_rsa.pub',
  '/tmp/x', '/private/var/folders/a/b', 'C:/Users/me/AppData/Local/Temp/x', '/Users/me/.claude/x', '/Users/me/.codex2/x', '/Users/me/.crew/x', '/Users/me/.crew', '/Users/me', '/Users/me/', '/Users/me/Desktop/a', '/Users/me/Downloads', '/Users/me/Pictures/x',
  '/Users/me/Movies', '/Users/me/Music', '/Users/me/Library/x', '/Users/me/stuff/x', '/Users/other/x', '/home/bob/a', '/root/a', 'C:\\Users\\bob\\a', '/etc/passwd', '/usr/local/bin', '/Windows/x', 'C:/Windows/x', 'C:/Program Files (x86)/a', '/srv/data', '/mnt/x/y', '$HOME/a', '$HOME',
];

const MISC_TEXTS = ['a b', 'x'.repeat(20000), `${'word '.repeat(5000)}ghp_abcdefghijklmnopqrstuvwxyz0123`, 'tok=abcdefgh', 'Authorization: Bearer abc.def.ghi-jkl', '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----', 'https://hooks.slack.com/services/TAAA/BBBB/cccc'];

function collectActivity(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  out.describeCommand = COMMANDS.map((c) => [c, describeCommand(c), describeCommand(c, 'Run the tests'), describeCommand(c, 'Roda os testes do projeto')]);
  out.describeCommandDescriptions = DESCRIPTIONS.map((d) => describeCommand('weirdtool a', d));
  out.describeTool = INPUT_TOOLS.map(([n, i]) => [n, describeTool(n, i)]);
  out.shellJobs = INPUT_TOOLS.slice(24, 34)
    .map(([n, i]) => describeShellJob(n, i))
    .concat([describeShellJob('Monitor', { ws: { url: 'wss://a.com/x' } }), describeShellJob('Bash', { command: 'npm test' }), describeShellJob('Bash', {})]);
  out.shellWords = COMMANDS.map((c) => [shellWords(c), splitShell(c)]);
  out.masked = MISC_TEXTS.map((t) => [maskedCut(t), maskedCut(t, 40)]);
  out.special = [
    SPECIAL.think(), SPECIAL.respond('x'), SPECIAL.turnDone(), SPECIAL.turnDone(4_000), SPECIAL.turnDone(125_000), SPECIAL.turnDone(7_260_000), SPECIAL.turnFailed(), SPECIAL.turnFailed(61_000, 'd'), SPECIAL.error(), SPECIAL.error('T', 'd'),
    SPECIAL.interrupted(), SPECIAL.interrupted(false), SPECIAL.compact(), SPECIAL.waiting(), SPECIAL.waiting('r'), SPECIAL.backgroundResult('s'), SPECIAL.apiRetry(), SPECIAL.rejected(), SPECIAL.rejected('T'), SPECIAL.cleared(), SPECIAL.supervising(), SPECIAL.answered('q'),
    SPECIAL.waitingShell(), SPECIAL.waitingShell('npm test', 2, 'd'), SPECIAL.waitingShell('x'.repeat(200)), SPECIAL.shellDone('lbl', 'ok', 5_000), SPECIAL.shellDone('lbl', 'ok', 500), SPECIAL.shellDone(undefined, 'ok'), SPECIAL.shellDone('lbl', 'failed', 1, 'd'), SPECIAL.shellDone('y'.repeat(100), 'killed'),
  ];
  out.misc = [
    describePrompt('fix the bug'),
    ...['input needed', 'Worker Request', 'sandbox request', 'dialog open', 'Permission', 'trust me', 'other thing', 'x'.repeat(100), undefined].map(describeWaitingFor),
    ...[0, 59_400, 60_000, 3_599_000, 3_600_000].map(formatDuration),
  ];
  out.wrapUp = [
    wrapUpReply('i', { ask: 'A?', actions: [{ label: 'L', message: 'm' }, { action: 'commit' }, { label: 'x' }, null, 5, {}], recap: 'r', blocked: true }, 5),
    wrapUpReply('i', { ask: 'A?' }, 1),
    wrapUpReply('i', null, 1),
    wrapUpReply('i', { recap: 'x' }, 1),
  ];
  return out;
}

function collectExplain(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  out.explainCommand = CONTEXTS.map((ctx) => COMMANDS.map((c) => [c, explainCommand(c, undefined, ctx), explainCommand(c, 'Run the tests', ctx)]));
  out.segments = COMMANDS.map((c) => shellSegments(c));
  out.agentSays = ['', 'Roda os testes', 'Run the tests', 'check build', 'zzz unknown thing', 'x'.repeat(300), 'Instalar dependências', undefined].map((d) => agentSays(d));
  out.places = CONTEXTS.map((ctx) => PLACES.map((p) => describePlace(p, ctx)));
  out.explainForLayperson = CONTEXTS.map((ctx) => INPUT_TOOLS.map(([n, i]) => [n, explainForLayperson(n, i, ctx)]));
  out.explainDefaultCtx = INPUT_TOOLS.map(([n, i]) => explainForLayperson(n, i));
  return out;
}

/** Floats are rounded and undefined is made explicit so the serialization is stable. */
function serialize(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v === undefined ? '__undefined__' : v));
}

describe('shared text modules: golden outputs', () => {
  it.each([
    ['activity', collectActivity],
    ['explain', collectExplain],
  ])('%s outputs are unchanged', (name, run) => {
    const current = JSON.parse(serialize(run())) as Record<string, unknown>;
    const goldenAll: Record<string, unknown> = existsSync(GOLDEN_FILE) ? (JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as Record<string, unknown>) : {};
    if (process.env.UPDATE_GOLDEN) {
      goldenAll[name] = current;
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(goldenAll)}\n`);
      return;
    }
    const golden = goldenAll[name] as Record<string, unknown>;
    for (const key of Object.keys(current)) expect(current[key], `${name}.${key}`).toEqual(golden[key]);
  });
});
