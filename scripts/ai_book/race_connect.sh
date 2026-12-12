#!/usr/bin/env bash
set -euo pipefail

RACE_SSH="${1:?Usage: bash scripts/ai_book/race_connect.sh '<race-ssh-command>' [tunnel-port]}"
TUNNEL_PORT="${2:-11434}"
BOOK_MODEL="${RACE_MODEL:-qwen2.5:14b}"
GU_MODEL="${RACE_GU_MODEL:-aya-expanse:8b}"

SSH_ARGS=()
if [[ "$RACE_SSH" == ssh[[:space:]]* ]]; then
  read -r -a SSH_ARGS <<< "${RACE_SSH#ssh }"
else
  SSH_ARGS=("$RACE_SSH")
fi
if ((${#SSH_ARGS[@]} == 0)); then
  echo "✗ Empty SSH command" >&2
  exit 1
fi
for i in "${!SSH_ARGS[@]}"; do
  case "${SSH_ARGS[$i]}" in
    '~/'*) SSH_ARGS[$i]="$HOME/${SSH_ARGS[$i]#\~/}" ;;
    '~') SSH_ARGS[$i]="$HOME" ;;
  esac
done

if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$TUNNEL_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "✗ Local port $TUNNEL_PORT is already in use (local Ollama?)." >&2
  echo "  Pass a free port, e.g.: bash scripts/ai_book/race_connect.sh '$RACE_SSH' 11435" >&2
  echo "  Then set GPU Connection host to http://127.0.0.1:<that-port> in /admin/ai.html." >&2
  exit 1
fi

echo "Preparing Ollama on Race pod: ${RACE_SSH}"
ssh -o StrictHostKeyChecking=accept-new "${SSH_ARGS[@]}" bash -s <<EOF
set -e
if ! command -v ollama >/dev/null 2>&1; then
  curl -fsSL https://ollama.com/install.sh | sh
fi
if ! pgrep -x ollama >/dev/null 2>&1; then
  nohup env OLLAMA_HOST=0.0.0.0:11434 ollama serve > /tmp/ollama.log 2>&1 &
fi
for i in \$(seq 1 30); do
  if curl -fsS http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:11434/api/tags >/dev/null
ollama pull ${BOOK_MODEL}
ollama pull ${GU_MODEL}
EOF

echo
echo "Ollama is ready on the pod."
echo "In /admin/ai.html set GPU Connection host to http://127.0.0.1:${TUNNEL_PORT}, book model to ${BOOK_MODEL}, paper model to ${BOOK_MODEL}, then click Test connection."
echo "Keeping SSH tunnel open. Press Ctrl+C to stop it."
exec ssh -N -L "${TUNNEL_PORT}:127.0.0.1:11434" "${SSH_ARGS[@]}"
