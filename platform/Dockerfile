FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-restore
WORKDIR /source
COPY Directory.Build.props ./
COPY src/Platform.Api/Platform.Api.csproj src/Platform.Api/
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then \
      cp /run/secrets/build_ca /usr/local/share/ca-certificates/local-build-proxy.crt && update-ca-certificates; \
    fi && \
    dotnet restore src/Platform.Api/Platform.Api.csproj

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

FROM restore AS importer-build
COPY src/ src/
RUN dotnet publish src/Platform.StudentImport/Platform.StudentImport.csproj --no-restore -c Release -o /app/student-importer /p:UseAppHost=false && \
    dotnet publish src/Platform.HomeworkImport/Platform.HomeworkImport.csproj --no-restore -c Release -o /app/homework-importer /p:UseAppHost=false && \
    dotnet publish src/Platform.HistoryImport/Platform.HistoryImport.csproj --no-restore -c Release -o /app/history-importer /p:UseAppHost=false

FROM restore AS test-build
COPY src/ src/
COPY tests/ tests/
RUN dotnet build tests/Platform.Api.IntegrationTests/Platform.Api.IntegrationTests.csproj --no-restore -c Release && \
    dotnet build tests/Platform.StudentImport.IntegrationTests/Platform.StudentImport.IntegrationTests.csproj --no-restore -c Release && \
    tar -C tests/Platform.Api.IntegrationTests/bin/Release/net10.0 -czf /tmp/api-integration-tests.tgz . && \
    tar -C tests/Platform.StudentImport.IntegrationTests/bin/Release/net10.0 -czf /tmp/import-integration-tests.tgz . && \
    rm -rf src/Platform.Api/bin src/Platform.Api/obj \
      src/Platform.StudentImport/bin src/Platform.StudentImport/obj \
      src/Platform.HistoryImport/bin src/Platform.HistoryImport/obj \
      tests/Platform.Api.IntegrationTests/bin tests/Platform.Api.IntegrationTests/obj \
      tests/Platform.StudentImport.IntegrationTests/bin tests/Platform.StudentImport.IntegrationTests/obj

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS test-runner
WORKDIR /tests
COPY --from=test-build /tmp/api-integration-tests.tgz /tmp/api-integration-tests.tgz
COPY --from=test-build /tmp/import-integration-tests.tgz /tmp/import-integration-tests.tgz
RUN mkdir /tests/api /tests/import && \
    tar -xzf /tmp/api-integration-tests.tgz -C /tests/api && \
    tar -xzf /tmp/import-integration-tests.tgz -C /tests/import && \
    rm /tmp/api-integration-tests.tgz /tmp/import-integration-tests.tgz
CMD ["dotnet", "vstest", "/tests/api/Platform.Api.IntegrationTests.dll", "/tests/import/Platform.StudentImport.IntegrationTests.dll", "--logger:console;verbosity=normal"]

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS importer-runtime
RUN apt-get update && \
    apt-get install --no-install-recommends -y libgssapi-krb5-2 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/student-importer ./
USER $APP_UID
ENTRYPOINT ["dotnet", "Platform.StudentImport.dll"]

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS homework-importer-runtime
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
WORKDIR /cabinet/board-prototype
COPY board-prototype/package*.json ./
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi && \
    npm ci --no-audit --no-fund
COPY board-prototype/ ./
RUN npm run editor:build -- --mode hosted

# Compute a source identity in the same Docker context as the compiled code.
# Native hosting may not provide a commit build argument; never invent one.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS release-identity
WORKDIR /identity
COPY Dockerfile .dockerignore Directory.Build.props ./
COPY src/ src/
COPY board-prototype/ board-prototype/
COPY teacher.html student.html *.mjs *.css ./
COPY scripts/runtime-entrypoint.sh scripts/release-source-id.sh scripts/
ARG TAS_BUILD_COMMIT=""
RUN bash scripts/release-source-id.sh > /tmp/source-id && \
    if [ -n "$TAS_BUILD_COMMIT" ]; then \
      printf '%s' "$TAS_BUILD_COMMIT" | grep -Eq '^[0-9a-f]{40}RUN apt-get update && \
    apt-get install --no-install-recommends -y libgssapi-krb5-2 libstdc++6 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID --from=build /app/publish ./
COPY --from=release-identity --chmod=444 /tmp/tas-release.json /app/tas-release.json
COPY --chown=$APP_UID:$APP_UID teacher.html student.html *.mjs *.css /app/board-cabinet/
COPY --chown=$APP_UID:$APP_UID --from=board-editor-build /cabinet/board-prototype/editor/dist/ /app/board-cabinet/board-prototype/editor/dist/
# Opt-in admin console importers; never execute when the web app starts.
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/student-importer /app/importers/students/
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/homework-importer /app/importers/homework/
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/history-importer /app/importers/history/
COPY --chown=$APP_UID:$APP_UID scripts/runtime-entrypoint.sh /app/runtime-entrypoint.sh
RUN chmod 755 /app/runtime-entrypoint.sh
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["/app/runtime-entrypoint.sh"]
 && [ "${#TAS_BUILD_COMMIT}" -eq 40 ]; \
    fi && \
    printf '{"schema":1,"commit":"%s","sourceId":"%s"}\n' "$TAS_BUILD_COMMIT" "$(cat /tmp/source-id)" > /tmp/tas-release.json

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
RUN apt-get update && \
    apt-get install --no-install-recommends -y libgssapi-krb5-2 libstdc++6 && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=$APP_UID:$APP_UID --from=build /app/publish ./
COPY --chown=$APP_UID:$APP_UID teacher.html student.html *.mjs *.css /app/board-cabinet/
COPY --chown=$APP_UID:$APP_UID --from=board-editor-build /cabinet/board-prototype/editor/dist/ /app/board-cabinet/board-prototype/editor/dist/
# Opt-in admin console importers; never execute when the web app starts.
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/student-importer /app/importers/students/
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/homework-importer /app/importers/homework/
COPY --chown=$APP_UID:$APP_UID --from=importer-build /app/history-importer /app/importers/history/
COPY --chown=$APP_UID:$APP_UID scripts/runtime-entrypoint.sh /app/runtime-entrypoint.sh
RUN chmod 755 /app/runtime-entrypoint.sh
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["/app/runtime-entrypoint.sh"]
