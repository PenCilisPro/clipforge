# Deploying Clipforge on Oracle Cloud (OCI)

One VM runs everything with Docker Compose:

| Container | Role | Public? |
|---|---|---|
| `caddy` | HTTPS (Let's Encrypt) + reverse proxy | 80/443 |
| `api` | Express API + ephemeral Redis (`ROLE=api`) | no |
| `worker` | BullMQ worker (`ROLE=worker`) | no |
| `frontend` | Next.js, only with `--profile frontend` | no (via Caddy) |

Firestore, Firebase Auth, Cloudflare R2/Stream and the render providers are
unchanged. Redis holds no durable data: the worker re-enqueues stranded clips
on boot.

## 1. Provision (OCI console or `oci` CLI)

- Shape: `VM.Standard.A1.Flex`, 2 OCPU / 12 GB to start (Always Free allows up
  to 4 / 24 in total). Image: Canonical Ubuntu 22.04 or 24.04 **aarch64**.
- If you get "Out of host capacity", try the other availability domains in
  your home region, then retry later. Don't fall back to the free x86 micro
  shape (1 GB RAM); it is weaker than the old Northflank box.
- Reserve the public IP so it survives a stop/start.
- VCN security list ingress: TCP 22 from **your IP only**, TCP 80 and 443
  (and UDP 443) from anywhere. Never 6379 or 4000.
- Idle reclamation: Always Free instances under ~20% CPU for 7 days can be
  reclaimed. Upgrading the tenancy to Pay-As-You-Go avoids it; set a budget
  alert if you do.

## 2. Bootstrap the VM

```bash
scp deploy/oracle/bootstrap-vm.sh ubuntu@<ip>:
ssh ubuntu@<ip> bash bootstrap-vm.sh
```

The repo is private, so the VM needs read access: add a GitHub deploy key
(read-only) for the VM, then set `REPO_URL=git@github.com:PenCilisPro/clipforge.git`.

## 3. Configure and start

```bash
cd ~/clipforge/deploy/oracle
cp .env.example .env && chmod 600 .env   # fill from Northflank's env vars
docker compose up -d --build
docker compose logs -f api worker
```

Point DNS (`API_DOMAIN`, and `APP_DOMAIN` if used) at the reserved IP
**before** starting, or Caddy can't get certificates. If the DNS is on
Cloudflare, use "DNS only" (grey cloud) until the certificate is issued.

## 4. Update the URLs third parties call

When `BACKEND_URL` changes:

- OAuth redirect URIs: `https://<API_DOMAIN>/api/social/{youtube,meta,tiktok}/callback`
  in Google Cloud, Meta and TikTok developer consoles.
- `RENDER_WEBHOOK_URL=https://<API_DOMAIN>/webhooks/render`, and redeploy the
  Modal app (`deploy_modal.py`) so it picks the new URL up.
- Firebase Auth → Authorized domains: add the frontend domain.
- Frontend `NEXT_PUBLIC_API_URL` (Vercel env or this compose file) → rebuild.

## 5. Deploying updates

```bash
cd ~/clipforge && git pull && cd deploy/oracle && docker compose up -d --build
```

## Smoke test

`curl https://<API_DOMAIN>/api/health`, sign in, create a project from a
short video, and render one clip end to end.
