# SPDX-License-Identifier: AGPL-3.0-only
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
COPY web/ web/
COPY notices/ notices/
COPY LICENSE NOTICE server.py library.py offline.py stage.py excerpts.py excerpts.sha256 ./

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
CMD ["gunicorn", "--bind=0.0.0.0:8080", "--workers=2", "--preload", "server:create_app('projects','vendor/twins/fretted-neck-assembly/classical-650',prepared='release')"]

# Only the optional comparison build reads upstream CC0 sources.
FROM base AS capture
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY projects/ projects/
COPY capture.py excerpts.sha256 ./
RUN python -B capture.py /excerpts --fetch

FROM graph AS public
COPY --from=capture /excerpts/ /excerpts/
ENV VIBES_EXCERPTS=/excerpts
RUN python stage.py --verify-excerpts release
