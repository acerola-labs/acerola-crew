// "Testing the local API" / "Calling api.github.com": the words for a curl, wget or httpie command.
import { tr } from './i18n.module';
import { withoutRedirects } from './shell-command.util';
import { maskedCut } from './text-mask.util';

/** Flags of curl and wget that take a value as the next word. */
const CURL_VALUED = new Set([
  '-H',
  '-d',
  '-X',
  '-o',
  '-u',
  '-A',
  '-e',
  '-b',
  '-c',
  '-F',
  '-T',
  '-w',
  '-m',
  '-x',
  '-K',
  '-r',
  '-E',
  '-U',
  '-Y',
  '-y',
  '-z',
  '-P',
  '-Q',
  '--header',
  '--data',
  '--data-raw',
  '--data-binary',
  '--data-urlencode',
  '--json',
  '--request',
  '--output',
  '--user',
  '--user-agent',
  '--referer',
  '--cookie',
  '--cookie-jar',
  '--form',
  '--upload-file',
  '--write-out',
  '--max-time',
  '--connect-timeout',
  '--proxy',
  '--retry',
  '--retry-delay',
  '--cacert',
  '--cert',
  '--key',
  '--resolve',
  '--interface',
  '--limit-rate',
  '--range',
  '--config',
  // wget
  '-O',
  '-P',
  '-t',
  '-T',
  '--output-document',
  '--directory-prefix',
  '--tries',
  '--timeout',
  '--password',
  '--http-user',
  '--http-password',
]);

/** A word that looks like a host, with an optional scheme, port and path. */
const HOST_LIKE = /^(?:https?:\/\/)?(?:localhost|\[[0-9a-f:]+\]|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?#]\S*)?$/i;

/** Longest local path shown in the text. */
const MAX_LOCAL_PATH = 22;

/** The address the command talks to: `--url X` or the first word that looks like a host. */
function findTarget(args: string[]): string | undefined {
  const words = withoutRedirects(args);
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word === '--url') return words[i + 1];
    if (word.startsWith('-')) {
      if (CURL_VALUED.has(word)) i++;
    } else if (HOST_LIKE.test(word)) return word;
  }
  return undefined;
}

/** The parsed address, with `http://` assumed when the scheme is missing; undefined when it does not parse. */
function parseTarget(target: string): URL | undefined {
  try {
    return new URL(/^https?:\/\//i.test(target) ? target : `http://${target}`);
  } catch {
    return undefined;
  }
}

/** Whether a host name is this computer. */
function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '0.0.0.0' || host === '::1' || /^127\./.test(host);
}

/** "Testing the local API (:4763/api/snapshot)" or "Chamando api.github.com", from the arguments of a curl-like command. */
export function describeHttp(args: string[]): string {
  const target = findTarget(args);
  const url = target ? parseTarget(target) : undefined;
  if (!url) return tr('Fazendo uma requisição HTTP');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isLocalHost(host)) {
    const path = `${url.port ? `:${url.port}` : ''}${url.pathname}`;
    return `${url.pathname.startsWith('/api') ? tr('Testando a API local') : tr('Testando o servidor local')} (${maskedCut(path, MAX_LOCAL_PATH)})`;
  }
  return tr('Chamando {0}', [host.replace(/^www\./, '')]);
}
