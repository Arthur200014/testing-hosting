# Held-stroke rotation regression

Run `bash platform/tests/preview-rotation-browser/run.sh` from the checkout.
It uses .NET 10, the API's existing NuGet dependencies, and board-prototype's
installed Playwright, Chromium and fractional-indexing. For an existing browser
binary set `TAS_TEST_CHROMIUM_BINARY`. Nothing is deployed or persisted.

Four Chromium contexts connect to a loopback-only ASP.NET Core SignalR peer.
A synthetic member draws a continuous 16-move stroke; the writer and two of
the three observers renew through the normal scene-client clock. The fourth
participant remains connected as a control. Delays in the test peer model
delayed joins and ordered publications, not actual per-call measurements
from a load run. The same observer and five-second timeout as SCALE-06 apply,
with an independent count of distinct SVG geometries before that deadline.
Checks also cover pending publish completions, a fresh initial read on each
binding, a second rotation and stroke, and one matching durable replay per
gesture in all four contexts.

The scene client, transport, crypto, preview renderer and C# preview store are
real. The editor event adapter, identities, controlled server timing and
in-memory journal are synthetic. This does not test the production identity
provider, PostgreSQL, Excalidraw rendering or 1000-user capacity. The .NET peer
uses the existing integration-test assembly identity, not a public API change.
