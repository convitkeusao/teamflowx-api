# TeamflowX performance baseline

Set `PERFORMANCE_SAMPLE_RATE=1` for a short staging run to collect every HTTP
trace and realtime flush sample. The default is `0`. Use a lower fraction for
sustained traffic.

- Correlate the browser request with the app log using `X-Request-Id`.
  `Server-Timing` reports the phases completed before the handler result.
  The `http_performance` log measures from app middleware to response finish
  or early close. Use the browser waterfall for the full network duration.
- For `POST /boards/:boardId/tasks`, capture no-assignee, self-assignee and
  other-assignee samples. Repeat at the same concurrency against one column
  and against different columns. `transaction_begin` includes acquisition
  and transaction setup. `task_order_lock` includes the lock statement
  round-trip. `transaction_finalize` includes commit or rollback.
- Compare `/health/live` and `/health/ready` through the same ingress. From
  Railway, verify the effective DB hostname and region for API and worker,
  without exporting credentials. Check connection counts and lock waits in
  PostgreSQL before tuning the pool or changing indexes.
- Confirm HTTP 101 on the browser's WebSocket URL, capture join acknowledgement,
  reconnects and event-to-render time, and compare with the prior deployment.
  The `realtime_flush_performance` log reports
  queue age, room lookup, database phase duration and batch size.

## Cookie authentication through the frontend host

Build the frontend with `VITE_API_URL=/api`. Verify the compiled client's
request URL in the browser. Route HTTPS `/api/*` to Railway with the prefix
intact and route WebSocket upgrades from `/api/socket.io/` to Railway's
`/socket.io/`. Preserve the browser's Origin, Cookie and upstream Set-Cookie
headers. Include the exact HTTPS frontend origin in `FRONTEND_URL`.

On this route, production session cookies are host-only, HttpOnly, Secure and
SameSite=Lax. The access cookie uses Path=/api and covers the socket handshake.
The refresh cookie uses Path=/api/auth. A browser that calls the Railway host
directly from a vercel.app page makes a cross-site request. Session cookies
on direct production auth routes use SameSite=None and Secure, and browsers
can still block or partition them. A cookie issued through the frontend host
is scoped to that host. [Cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)

With third-party cookies blocked in staging, sign in, refresh the session,
join an authorized board, reconnect and log out. Verify that the session
requests and the 101 upgrade use the frontend host, then check the board
join acknowledgement. A successful health check only verifies HTTP routing.
Record status codes and cookie attributes without recording values.

## Measurement conditions

Run a single API replica while room routing uses the in-process Socket.IO
adapter. With more than one replica, an HTTP write and a board's sockets may
land on different instances. Revalidate cross-replica delivery before
increasing the replica count.

Record sample size, concurrency, p50/p95/p99, error rates, board size and
running commit for each comparison. `databaseQueries` counts Prisma adapter
query/execute calls in the sampled request and `db_sql` reports their summed
elapsed time, including the adapter's wait for a connection. Transaction
control and database-internal statements can be investigated using PostgreSQL
statistics. `event_loop_performance` emits process-level delay percentiles
every 30 seconds while sampling is enabled.
