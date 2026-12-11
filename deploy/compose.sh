#!/usr/bin/env bash
# Docker Compose da produção: sempre docker-compose.yml + deploy/compose.prod.yml, nunca o override de desenvolvimento.
#
#   deploy/compose.sh ps
#   deploy/compose.sh --profile app logs -f api
#   deploy/compose.sh --profile app run --rm api node dist/cli/create-owner.js --org "…" --name "…" --email …
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
compose "$@"
