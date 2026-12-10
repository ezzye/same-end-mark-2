#!/bin/zsh
# Run on the Mac with desktop access to Chrome and Safari.
emulate -L zsh
unsetopt XTRACE
set -eu
if (( $# != 1 )); then
  print -u2 'Usage: /bin/zsh checks/web-source-london.zsh /new/path/to/london-proof.json'
  exit 2
fi
if [[ -e "$1" ]]; then
  print -u2 'Choose an unused path for the result.'
  exit 2
fi
IFS= read -rs 'zone_password?sameend-test-london storage-zone write password (hidden): ' </dev/tty
print -u2
[[ -n "$zone_password" ]] || exit 2
print -rn -- "$zone_password" | node "${0:A:h}/web-source-london.mjs" "$1"
