# SPDX-License-Identifier: AGPL-3.0-only
FROM python:3.12-slim-bookworm@sha256:34386ef0cb081344d7ec1c103ba398e6e9f64e9ab3a1509accc92a4e24a07258 AS base

# Only the build reads upstream sources. Keep the verified pack independent
# of the application revision so a UI edit reuses this layer.
FROM base AS capture
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY projects/ projects/
COPY capture.py excerpts.sha256 ./
RUN python -B capture.py /excerpts --fetch

FROM base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/vendor/spec/src
WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY vendor/spec/src/ vendor/spec/src/
COPY vendor/spec/LICENSE vendor/spec/LICENSE
COPY vendor/twins/ vendor/twins/
COPY projects/ projects/
COPY web/ web/
COPY notices/ notices/
COPY LICENSE NOTICE server.py stage.py excerpts.py excerpts.sha256 ./
COPY --from=capture /excerpts/ /excerpts/
ENV VIBES_EXCERPTS=/excerpts
RUN mkdir release && chown 65532:65532 release
ARG VIBES_REVISION
ENV VIBES_REVISION=${VIBES_REVISION}
USER 65532:65532
RUN python stage.py --prepare-release release
EXPOSE 8080
CMD ["gunicorn", "--bind=0.0.0.0:8080", "--workers=2", "--preload", "server:create_app('projects','vendor/twins/fretted-neck-assembly/classical-650',prepared='release')"]
