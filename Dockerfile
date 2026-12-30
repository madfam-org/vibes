# SPDX-License-Identifier: AGPL-3.0-only
ARG VIBES_COMPARISONS=capture
FROM python:3.12-slim-bookworm@sha256:34386ef0cb081344d7ec1c103ba398e6e9f64e9ab3a1509accc92a4e24a07258 AS base

FROM base AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/vendor/spec/src
WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY vendor/spec/src/ vendor/spec/src/
COPY vendor/spec/LICENSE vendor/spec/LICENSE
COPY vendor/twins/ vendor/twins/
COPY projects/LICENSE projects/NOTICE.md projects/
COPY projects/docs/licences/ projects/docs/licences/
COPY projects/docs/instruments/ projects/docs/instruments/
COPY web/ web/
COPY notices/ notices/
COPY docs/fidelity.csv docs/
COPY check_fidelity.py ./
COPY LICENSE NOTICE server.py library.py instruments.py offline.py portable.py stage.py excerpts.py excerpts.sha256 ./

FROM runtime AS prepare
COPY projects/ projects/
RUN mkdir release && chown 65532:65532 release
USER 65532:65532
ARG VIBES_REVISION
ENV VIBES_REVISION=${VIBES_REVISION}
RUN python -c 'import os, re, sys; sys.exit(not re.fullmatch("[0-9a-f]{40}", os.environ["VIBES_REVISION"]))' \
    && python stage.py --prepare-release release

# Build --target graph for a self-contained release with no recordings.
FROM runtime AS graph
COPY --from=prepare /app/release/ release/
ARG VIBES_REVISION
ENV VIBES_REVISION=${VIBES_REVISION}
USER 65532:65532
EXPOSE 8080
# Give the worker a heartbeat while a request thread streams a large catalogue.
# The image has a read-only root and no use for a local Gunicorn control socket.
CMD ["gunicorn", "--bind=0.0.0.0:8080", "--workers=2", "--worker-class=gthread", "--threads=3", "--preload", "--no-control-socket", "server:create_app('projects','vendor/twins/fretted-neck-assembly/classical-650',prepared='release')"]

# Comparison data is optional. Public builds can recreate it from reviewed CC0
# inputs or use only the data directory of a previously verified image.
FROM base AS sources
WORKDIR /build
COPY projects/ projects/
COPY capture.py excerpts.sha256 ./

FROM sources AS capture
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
RUN python -B capture.py /excerpts --fetch

FROM ${VIBES_COMPARISONS} AS comparisons
FROM sources AS checked
RUN --network=none --mount=type=bind,from=comparisons,source=/excerpts,target=/previous,ro \
    python -B capture.py /excerpts --reuse /previous

FROM graph AS public
COPY --from=checked /excerpts/ /excerpts/
ENV VIBES_EXCERPTS=/excerpts
RUN --network=none python stage.py --verify-excerpts release
