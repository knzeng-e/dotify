# Exercise a room through an isolated relay

Run two Chromium contexts and the existing synthetic room catalog against the
real local signaling process. Both browsers must select a relay. The guest
must join without a wallet, receive RTP audio samples, enable output and
make zero requests to the test key service. The helper must actually forward
packets. The two cases use normal peer state and an ICE-only WebView simulation.

From the repository root, use a maintained local Go toolchain supporting
Go 1.24 or newer and the installed Web test dependencies. Leave the local
signaling and Vite ports 8789 and 5274 free.

```sh
cd research/room-scaling/turn-loopback
go mod download
go mod verify
go test -mod=readonly ./...
go vet -mod=readonly ./...
cd ../../../web
DOTIFY_E2E_LOOPBACK_TURN=true ./node_modules/.bin/playwright test e2e/room-join.spec.ts \
  --project chromium --workers=1 --grep 'relay-only guest' --trace off
```

The first commands verify the dependencies and warm the Go build cache.
The opt-in test builds a temporary executable with module downloads disabled.
Ordinary tests and application builds need no Go. Leave tracing, screenshots
and video off in the relay run. To check a direct path separately, omit the
environment variable and run the same suite with `--grep 'listener joins via link'`.

The [Pion TURN](https://pkg.go.dev/github.com/pion/turn/v5) fixture binds only
to ephemeral IPv4 loopback UDP ports, accepts one random user for the process
and permits traffic only between its own live allocations. The limit is eight
allocations per run. It refuses TCP and requested ports. The browser harness
gets one-run credentials via a private process pipe, restricts the two pages
to the local app and signaling service and removes the executable on exit.
Startup, process lifetime and shutdown are bounded. The helper exits on
stdin closure and has an independent 90-second lifetime. Never run this as
a service or publish its stdout.

The test injects relay-only configuration at the browser peer constructor.
The app’s test catalog still reports no provisioned TURN grant. Check the
[selected connection path](../../../docs/explanation/listening-rooms.md#quality-telemetry)
separately. A local pass leaves the deployed grant flow, independent networks,
mobile background recovery, human audibility, host capacity and Product
device acceptance open. Do not copy raw stats, connection strings or room
codes into a pilot report.
