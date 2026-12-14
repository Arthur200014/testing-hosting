#!/bin/sh
set -eu

# The normal web process applies only pending EF schema migrations before serving requests.
# Explicit admin commands keep their existing behavior; none run during normal startup.
if [ "$#" -eq 0 ]; then
    case "${TAS_DB_STARTUP_MODE:-legacy}" in
        legacy)
            dotnet /app/Platform.Api.dll --migrate
            exec dotnet /app/Platform.Api.dll
            ;;
        migration-first)
            exec dotnet /app/Platform.Api.dll --serve-migrated
            ;;
        *)
            echo "Invalid TAS database startup mode." >&2
            exit 2
            ;;
    esac
fi

exec dotnet /app/Platform.Api.dll "$@"
