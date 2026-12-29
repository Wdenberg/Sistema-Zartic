#!/bin/sh
# Retenção dos backups: apaga os mais velhos que <dias>, mas nunca os <mínimo> completos mais recentes. Assim, uma
# sequência de falhas não deixa o servidor sem backup, e a limpeza pode rodar também quando o backup falha.
# POSIX sh: o backup.sh roda este mesmo arquivo no destino externo, por SSH.
#
#   prune-backups.sh <pasta> <dias> <mínimo>
set -eu
cd "$1"
days="$2"
keep="$3"

# Só pastas com nome de backup (carimbo UTC); nada mais é tocado.
find . -maxdepth 1 -type d -name '20[0-9][0-9][01][0-9][0-3][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z' | sort -r | tail -n "+$((keep + 1))" |
  while IFS= read -r dir; do
    if [ -n "$(find "$dir" -maxdepth 0 -mmin "+$((days * 24 * 60))")" ]; then
      echo "retenção: $dir apagado"
      rm -rf "$dir"
    fi
  done
# Restos de execuções interrompidas.
find . -maxdepth 1 -type d -name '.parcial-*' -mmin +1440 -exec rm -rf {} +
