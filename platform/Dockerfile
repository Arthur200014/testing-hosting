FROM ghcr.io/arthur200014/tas-dotnet-upstream-20261214@sha256:65009e1f81962737df8ef267112e201488fd8910541bfef9d3498a51988a03b4 AS api-restore
WORKDIR /source
COPY Directory.Build.props ./
COPY src/Platform.Api/Platform.Api.csproj src/Platform.Api/
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then \
      cp /run/secrets/build_ca /usr/local/share/ca-certificates/local-build-proxy.crt && update-ca-certificates; \
    fi && \
    dotnet restore src/Platform.Api/Platform.Api.csproj
COPY test-fixtures/sa08-call-store.sql test-fixtures/sa08-stage-board-schema.sql test-fixtures/

FROM api-restore AS restore
COPY src/Platform.StudentImport/Platform.StudentImport.csproj src/Platform.StudentImport/
COPY src/Platform.HomeworkImport/Platform.HomeworkImport.csproj src/Platform.HomeworkImport/
COPY src/Platform.HistoryImport/Platform.HistoryImport.csproj src/Platform.HistoryImport/
COPY tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj tests/Platform.Api.IntegrationTests/
COPY tests/Platform.StudentImport.IntegrationTests/Platform.StudentImport.IntegrationTests.csproj tests/Platform.StudentImport.IntegrationTests/
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then \
      cp /run/secrets/build_ca /usr/local/share/ca-certificates/local-build-proxy.crt && update-ca-certificates; \
    fi && \
    dotnet restore tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj && \
    dotnet restore tests/Platform.StudentImport.IntegrationTests/Platform.StudentImport.IntegrationTests.csproj

FROM api-restore AS build
COPY src/Platform.Api/ src/Platform.Api/
RUN dotnet publish src/Platform.Api/Platform.Api.csproj --no-restore -c Release -o /app/publish /p:UseAppHost=false

# Ship the existing material worker as an explicit operator entrypoint, not a second web app.
FROM api-restore AS material-worker-build
COPY src/Platform.MaterialCopy/Platform.MaterialCopy.csproj src/Platform.MaterialCopy/
COPY src/Platform.BackgroundWorker/Platform.BackgroundWorker.csproj src/Platform.BackgroundWorker/
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then \
      cp /run/secrets/build_ca /usr/local/share/ca-certificates/local-build-proxy.crt && update-ca-certificates; \
    fi && \
    dotnet restore src/Platform.BackgroundWorker/Platform.BackgroundWorker.csproj
COPY src/Platform.Api/ src/Platform.Api/
COPY src/Platform.MaterialCopy/ src/Platform.MaterialCopy/
COPY src/Platform.BackgroundWorker/ src/Platform.BackgroundWorker/
RUN dotnet publish src/Platform.BackgroundWorker/Platform.BackgroundWorker.csproj --no-restore -c Release -o /app/material-worker /p:UseAppHost=false

FROM restore AS importer-build
COPY src/ src/
RUN dotnet publish src/Platform.StudentImport/Platform.StudentImport.csproj --no-restore -c Release -o /app/student-importer /p:UseAppHost=false && \
    dotnet publish src/Platform.HomeworkImport/Platform.HomeworkImport.csproj --no-restore -c Release -o /app/homework-importer /p:UseAppHost=false && \
    dotnet publish src/Platform.HistoryImport/Platform.HistoryImport.csproj --no-restore -c Release -o /app/history-importer /p:UseAppHost=false

FROM restore AS test-build
COPY src/ src/
COPY tests/ tests/
# Embed the reviewed CI-only math fixture in the test assembly, not app runtime.
COPY test-fixtures/studio-error-detective-oge.json test-fixtures/
RUN dotnet build tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj --no-restore -c Release && \
    dotnet build tests/Platform.StudentImport.IntegrationTests/Platform.StudentImport.IntegrationTests.csproj --no-restore -c Release && \
    tar -C tests/Platform.Api.IntegrationTests/bin/Release/net10.0 -czf /tmp/api-integration-tests.tgz . && \
    tar -C tests/Platform.StudentImport.IntegrationTests/bin/Release/net10.0 -czf /tmp/import-integration-tests.tgz . && \
    rm -rf src/Platform.Api/bin src/Platform.Api/obj \
      src/Platform.StudentImport/bin src/Platform.StudentImport/obj \
      src/Platform.HistoryImport/bin src/Platform.HistoryImport/obj \
      tests/Platform.Api.IntegrationTests/bin tests/Platform.Api.IntegrationTests/obj \
      tests/Platform.StudentImport.IntegrationTests/bin tests/Platform.StudentImport.IntegrationTests/obj

FROM ghcr.io/arthur200014/tas-dotnet-upstream-20261214@sha256:65009e1f81962737df8ef267112e201488fd8910541bfef9d3498a51988a03b4 AS test-runner
WORKDIR /tests
COPY --from=test-build /tmp/api-integration-tests.tgz /tmp/api-integration-tests.tgz
COPY --from=test-build /tmp/import-integration-tests.tgz /tmp/import-integration-tests.tgz
RUN mkdir /tests/api /tests/import && \
    tar -xzf /tmp/api-integration-tests.tgz -C /tests/api && \
    tar -xzf /tmp/import-integration-tests.tgz -C /tests/import && \
    rm /tmp/api-integration-tests.tgz /tmp/import-integration-tests.tgz
CMD ["dotnet", "vstest", "/tests/api/Platform.Api.IntegrationTests.dll", "/tests/import/Platform.StudentImport.IntegrationTests.dll", "--logger:console;verbosity=normal"]

FROM ghcr.io/arthur200014/tas-dotnet-upstream-20261214@sha256:95e74bfb57113003cdf4ead226c647d877545ce504dcb9f2043f6fa03b131cbe AS importer-runtime
RUN apt-get update && \
    apt-get install --no-install-recommends -y libgssapi-krb5-2 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/student-importer ./
USER $APP_UID
ENTRYPOINT ["dotnet", "Platform.StudentImport.dll"]

FROM ghcr.io/arthur200014/tas-dotnet-upstream-20261214@sha256:95e74bfb57113003cdf4ead226c647d877545ce504dcb9f2043f6fa03b131cbe AS homework-importer-runtime
RUN apt-get update && \
    apt-get install --no-install-recommends -y libgssapi-krb5-2 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/homework-importer ./
USER $APP_UID
ENTRYPOINT ["dotnet", "Platform.HomeworkImport.dll"]

FROM node:24-bookworm-slim AS board-editor-build
WORKDIR /cabinet
COPY lesson-board-ui.mjs ./
# Reuse the approved local TAS appearance assets for platform-owned board chrome only.
COPY frontend/src/appearance/preferences.ts frontend/src/appearance/tokens.css frontend/src/appearance/
COPY frontend/src/assets/fonts/ frontend/src/assets/fonts/
WORKDIR /cabinet/board-prototype
COPY board-prototype/package*.json ./
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi && \
    npm ci --no-audit --no-fund
COPY board-prototype/ ./
RUN npm run editor:build -- --mode hosted

# Exact SA-06 cabinet lock file; lifecycle hooks disabled. PDF.js ships only as verified lazy assets.
FROM node:24-bookworm-slim AS sa06-cabinet-build
WORKDIR /cabinet/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi && \
    npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/tsconfig.json frontend/vite.config.mjs frontend/react-cabinets-build.mjs ./
COPY frontend/src/ src/
COPY contracts/teacher-read.generated.ts /cabinet/contracts/
# Explicit existing cabinet source and native engine closure; no generic
# static tree or source mapping in the published React artifact.
COPY board-catalog-ui.mjs browser-session.mjs homework-deadline.mjs interactive-lesson-broker.mjs interactive-library.mjs interactive-session-client.mjs /cabinet/
COPY lesson-board-ui.mjs lesson-recordings.mjs lesson-video-call.mjs lesson-video-call.css lesson-video-livekit-2-18-6.mjs lesson-video-livekit-license.mjs /cabinet/
COPY material-file.mjs pupil-feedback.mjs pupil-history.mjs student-cabinet-view.mjs student-card.mjs tas-collection.mjs /cabinet/
COPY teacher-calendar.mjs teacher-data.mjs teacher-finance.mjs teacher-home.mjs teacher-homework.mjs teacher-library.mjs teacher-mutation.mjs teacher-report.mjs teacher-students.mjs teacher-class-stats.mjs /cabinet/
RUN npm run typecheck && npm run build && node react-cabinets-build.mjs
# OPTIONAL public OCR assets, isolated from the core cabinet. A failed asset
# acquisition/verification does not block the working platform; no marker/route.
COPY frontend/ocr-assets/ ocr-assets/
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi && \
    if ! node ocr-assets/build.mjs; then mkdir -p ocr-assets-dist && printf "TAS_PRINTED_OCR_DISABLED: optional asset pack unavailable\n"; fi

# Identity is calculated from the exact Docker build context.
FROM ghcr.io/arthur200014/tas-dotnet-upstream-20261214@sha256:65009e1f81962737df8ef267112e201488fd8910541bfef9d3498a51988a03b4 AS release-identity
WORKDIR /identity
COPY Dockerfile .dockerignore Directory.Build.props ./
COPY test-fixtures/sa08-call-store.sql test-fixtures/sa08-stage-board-schema.sql test-fixtures/
COPY src/ src/
COPY board-prototype/ board-prototype/
COPY frontend/package.json frontend/package-lock.json frontend/tsconfig.json frontend/vite.config.mjs frontend/react-cabinets-build.mjs frontend/
COPY frontend/src/ frontend/src/
COPY frontend/ocr-assets/ frontend/ocr-assets/
COPY contracts/teacher-read.generated.ts contracts/
COPY teacher.html student.html *.mjs *.css ./
COPY scripts/runtime-entrypoint.sh scripts/release-source-id.sh scripts/
ARG TAS_BUILD_COMMIT=""
RUN bash scripts/release-source-id.sh > /tmp/source-id && \
    if [ -n "$TAS_BUILD_COMMIT" ]; then \
      printf '%s' "$TAS_BUILD_COMMIT" | grep -Eq '^[0-9a-f]{40}$' && [ "${#TAS_BUILD_COMMIT}" -eq 40 ]; \
    fi && \
    printf '{"schema":1,"commit":"%s","sourceId":"%s"}\n' "$TAS_BUILD_COMMIT" "$(cat /tmp/source-id)" > /tmp/tas-release.json

FROM ghcr.io/arthur200014/tas-dotnet-upstream-20261214@sha256:95e74bfb57113003cdf4ead226c647d877545ce504dcb9f2043f6fa03b131cbe AS runtime
RUN apt-get update && \
    apt-get install --no-install-recommends -y libgssapi-krb5-2 libstdc++6 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID --from=build /app/publish ./
COPY --from=release-identity --chmod=444 /tmp/tas-release.json /app/tas-release.json
COPY --chown=$APP_UID:$APP_UID teacher.html student.html *.mjs *.css /app/board-cabinet/
COPY --chown=$APP_UID:$APP_UID --from=board-editor-build /cabinet/board-prototype/editor/dist/ /app/board-cabinet/board-prototype/editor/dist/
COPY --chown=$APP_UID:$APP_UID --from=sa06-cabinet-build /cabinet/frontend/dist/sa06-agenda-bundle.mjs /app/board-cabinet/sa06-agenda-bundle.mjs
COPY --from=sa06-cabinet-build --chown=0:0 /cabinet/frontend/react-cabinets-dist/ /app/board-cabinet/react/
COPY --from=sa06-cabinet-build --chown=0:0 /cabinet/frontend/ocr-assets-dist/ /app/board-cabinet/ocr/
# Opt-in admin console importers; never execute when the web app starts.
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/student-importer /app/importers/students/
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/homework-importer /app/importers/homework/
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/history-importer /app/importers/history/
# Explicitly configured worker only; the normal API entrypoint does not launch it.
COPY --chown=$APP_UID:$APP_UID --from=material-worker-build /app/material-worker /app/workers/material/
COPY --chown=$APP_UID:$APP_UID scripts/runtime-entrypoint.sh /app/runtime-entrypoint.sh
RUN chmod 755 /app/runtime-entrypoint.sh
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["/app/runtime-entrypoint.sh"]
