#!/bin/bash
# Caller provides a fresh writable job directory, verified platform source,
# verified extracted dotnet-sdk 10.0.405, and the 109 reviewed package files.
set -euo pipefail
umask 077
export PATH="$PWD/sdk:/usr/bin:/bin"
export DOTNET_ROOT="$PWD/sdk" HOME="$PWD/home" DOTNET_CLI_HOME="$PWD/home"
export DOTNET_PROCESSOR_COUNT=2 DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE=true
export DOTNET_GENERATE_ASPNET_CERTIFICATE=false NUGET_CERT_REVOCATION_MODE=offline
export NUGET_PACKAGES="$PWD/packages" NUGET_HTTP_CACHE_PATH="$PWD/nuget-http"
export DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
root=$PWD
dotnet nuget verify --all "$root"/feed/*.nupkg > "$root/verify.log"
[[ "$(grep -c '^Signature type: Repository' "$root/verify.log")" == 109 ]]
[[ "$(dotnet --version)" == 10.0.405 ]]
[[ "$(bash "$1"/scripts/release-source-id.sh)" == f1e64b8a89871263f10f5ea6d28a8a8c1220fc30fb6e02ff0602150d70b895ac ]]
mkdir core
cp -R "$1"/src "$1"/tests "$1"/Directory.Build.props core/

printf '%s\n' '<configuration><packageSources><clear/></packageSources></configuration>' > NuGet.Config
cd core
for action in src/Platform.Api tests/Platform.Api.IntegrationTests tests/Platform.StudentImport.IntegrationTests; do
  dotnet restore "$action/$(basename "$action").csproj" --source "$root/feed" --use-lock-file --configfile "$root/NuGet.Config" --no-http-cache --disable-parallel --disable-build-servers -m:1
done
sha256sum -c "$2/locks.sha256"
mkdir "$root/published" 
for name in Api StudentImport HomeworkImport HistoryImport; do
  dotnet publish src/Platform."$name"/Platform."$name".csproj --no-restore -c Release -o "$root/published/$name" /p:UseAppHost=false --disable-build-servers -m:1
  test -s "$root/published/$name"/Platform."$name".dll
done

