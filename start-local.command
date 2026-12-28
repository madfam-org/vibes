#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PYTHONPATH="$PWD/vendor/spec/src" PYTHONDONTWRITEBYTECODE=1
if [ -z "${PYTHON:-}" ]; then
  if [ -x .venv/bin/python ]; then PYTHON=.venv/bin/python
  elif [ -x ../hyperobjects-spec/.venv/bin/python ]; then PYTHON=../hyperobjects-spec/.venv/bin/python
  else PYTHON=python3
  fi
fi
exec "$PYTHON" server.py --commons "${COMMONS_DIR:-projects}" \
  --twin "${TWIN_DIR:-vendor/twins/fretted-neck-assembly/classical-650}" --port "${PORT:-8080}"
