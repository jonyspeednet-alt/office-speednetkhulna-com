# OpenCode Web Access (server)

Server-e OpenCode v2 install kora ache (user `officemgt`, v2.0.27).
Service: `127.0.0.1:49374` (localhost only) + OpenTunnel `--remote` diye anywhere access.
Traffic E2E encrypted, password-protected. Port public open kora hoy NA.

## Permanent link (bookmark kore rakhun, expiry nai)

`https://49dc9b5a83adc40a.dqu757krou5l.opentunnel.xyz/`

Restart-eo address bodlay na (verify kora). Browser-e khulle sign-in screen asbe —
server password diye login korun. Login cookie 30 din thake.

## Password (server-e, ekbar)

Paowa:
```bash
export PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH
opencode service get password
```

Nijer password set (phone-e type korte subidha):
```bash
export PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH
opencode service set password "ekhane-strong-password-din"
opencode service restart
```
(Password change korle ager login-gulo logout hoye jay.)

## One-time pair link (password type korte na chaile)

Server-e SSH kore:

```bash
export PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH
cd /home/officemgt/office_app
opencode pair --remote
```

Non-interactive (script) hole:

```bash
opencode pair --remote --yes
```

## Laptop theke terminal diye connect

```bash
opencode --server http://<opentunnel-url>
# password chaile: OPENCODE_PASSWORD env-e server password din
```

Server password dekhte (server-e):

```bash
opencode service get password
```

## Service management (server-e)

```bash
export PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH
opencode service status
opencode service start
opencode service stop
opencode service restart
```

Reboot persistence: crontab `@reboot ... opencode service start` set kora ache.
Log: `/home/officemgt/office_app/logs/opencode-service.log`

## Security note

- OpenCode-er full shell access ache production server-e (DB, secrets, PM2). Link/password kauke diben na.
- Password change korle sob browser logout hoye jay: `opencode service set password "notun-strong-secret"` + `opencode service start`
- Localhost-only binding rakha hoyeche — `0.0.0.0` korben na.
- `opencode pair` (without --remote) + `ssh -L 49374:127.0.0.1:49374` holo aro safe option (tunnel diye).
