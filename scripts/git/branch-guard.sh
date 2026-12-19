#!/usr/bin/env sh
#
# THE PROJECT BRANCH GUARD.
#
# Runs in the git hooks (pre-commit, pre-merge-commit, pre-push), so it applies to everyone:
# terminal, Claude and Tower. Everything enters by pull request, and every commit is made in a
# worktree. It refuses:
#
#   main, develop → commit, merge and push. They only receive pull requests (merged on GitHub).
#   main checkout → commit. Work happens in a worktree, never in the repository's own folder.
#   tags          → push of a tag that is lightweight or whose message is not
#                   `Versão X.Y.Z: <o que muda>` (the tag may carry a prefix: server/v1.6.1).
#
# The only push to main/develop allowed is the one that creates the branch on a new remote.
#
# The admin unlocks their own machine ONCE, and only it:
#
#   git config project.admin true
#
# The setting lives in that clone's `.git/config` and is not versioned, so it never leaks to
# anyone else's machine.
#
# The printed messages are for people who do NOT code: what happened and what to do, no jargon.
# They stay in Portuguese because people read them. Ported from acerola-sync.

action="$1"

if [ "$(git config --get project.admin 2>/dev/null)" = "true" ]; then
  exit 0
fi

zero=0000000000000000000000000000000000000000
branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null)

refuse() {
  printf '\n' >&2
  printf '  ✋ %s\n' "$1" >&2
  printf '\n' >&2
  printf '  %s\n' "$2" >&2
  printf '\n' >&2
  printf '  Nada foi perdido: suas alterações continuam aqui.\n' >&2
  printf '\n' >&2
  exit 1
}

is_protected() {
  case "$1" in main | master | develop) return 0 ;; esac
  return 1
}

# True in the repository's own folder; false in a worktree and in a submodule.
in_main_checkout() {
  [ -n "$(git rev-parse --show-superproject-working-tree 2>/dev/null)" ] && return 1
  [ "$(git rev-parse --path-format=absolute --git-dir 2>/dev/null)" = \
    "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" ]
}

case "$action" in
  commit)
    if is_protected "$branch"; then
      refuse \
        "A branch \"$branch\" é protegida. Ninguém salva alterações direto nela: tudo entra por pull request." \
        'Peça ao Claude: "começa uma feature de <o que você está fazendo>". Ele cria a worktree e a branch certas e leva as alterações junto.'
    fi

    if in_main_checkout; then
      refuse \
        'Aqui é a pasta principal do projeto. Alterações são salvas numa worktree, nunca nela.' \
        'Peça ao Claude: "começa uma feature de <o que você está fazendo>". Ele cria a worktree e leva as alterações junto.'
    fi
    ;;

  merge)
    if is_protected "$branch"; then
      refuse \
        "Juntar alterações na \"$branch\" só acontece pelo pull request, no GitHub." \
        'Peça ao Claude: "terminei, abre o PR para a develop".'
    fi
    ;;

  push)
    # git sends one line per pushed ref: <local> <sha> <remote> <sha>.
    while read -r _local_ref local_sha remote_ref remote_sha; do
      [ -z "$remote_ref" ] && continue
      [ "$local_sha" = "$zero" ] && continue # deleting a ref

      case "$remote_ref" in
        refs/heads/main | refs/heads/master | refs/heads/develop)
          [ "$remote_sha" = "$zero" ] && continue # creating the branch on a new remote
          refuse \
            "Enviar direto para a \"${remote_ref#refs/heads/}\" não pode: tudo entra por pull request." \
            'Envie a sua branch de feature e peça ao Claude: "abre o PR para a develop".'
          ;;
        refs/tags/*)
          tag=${remote_ref#refs/tags/}
          if [ "$(git cat-file -t "$local_sha" 2>/dev/null)" != "tag" ]; then
            refuse \
              "A tag \"$tag\" é leve, sem mensagem." \
              "Crie com mensagem: git tag -a $tag -m \"Versão X.Y.Z: o que muda, numa frase\"."
          fi
          # Only the last segment is the version: server/v1.6.1, p2p/prod/v1.1.0 and v0.5.3 all work.
          ver=$(printf '%s' "${tag##*/}" | sed -n 's/^v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\(-[0-9A-Za-z.]*\)\{0,1\}\)$/\1/p')
          msg=$(git cat-file tag "$local_sha" | sed '1,/^$/d' | sed -n '1p')
          if [ -z "$ver" ] || ! printf '%s' "$msg" | grep -Eq "^Versão $ver: [^ ].*\$"; then
            refuse \
              "A tag \"$tag\" está fora do padrão. Mensagem recebida: \"$msg\"." \
              "A mensagem é exatamente: Versão ${ver:-X.Y.Z}: <o que muda, numa frase>."
          fi
          ;;
      esac
    done
    ;;
esac

exit 0
