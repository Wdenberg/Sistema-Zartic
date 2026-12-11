#!/usr/bin/env bash
# Lembrete mensal do teste de restauração (RNF-09). Chamado pelo cron no dia 1.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"
latest="$(find "${BACKUP_DIR:-/var/backups/zartic360}" -mindepth 1 -maxdepth 1 -type d -name '20*Z' 2>/dev/null | sort | tail -1 || true)"
notify info "teste de restauração mensal pendente: deploy/restore-test.sh ${latest:-<pasta do backup>} e registre no DEVELOPER.md §7.7"
