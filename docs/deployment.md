# Deployment Guide (`k3s` + Flux GitOps)

This project uses **pull-based Continuous Deployment (GitOps)** so GitHub Actions **never** connects to or SSHes into your server:

```text
Push to main
  │
  ▼  [GitHub Actions — cloud]
  1. Run pnpm typecheck, build, and test
  2. Build multi-stage Docker image -> push to GHCR (sha-<short-sha>)
  3. Commit updated k8s/ manifests + image tag to `gitops-staging` branch
  │
  ▼  [Your Ubuntu Laptop — outbound HTTPS pull only]
  4. Flux watches `gitops-staging` (every 1m) and reconciles `k8s/overlays/staging`
  5. Kubernetes runs `node dist/migrate.js` (initContainer), rolls out `http`
     with zero downtime, and only switches traffic once `GET /health` passes
```

Production deploys work identically via the **`gitops-prod`** branch, updated only when you click **Actions → Promote to Production → Run workflow** in GitHub.

---

## Part 1: Tune Your Spare Ubuntu Server Laptop

Run these once over SSH on your Ubuntu Server laptop to reclaim RAM, stay awake with the lid closed, and protect the battery when plugged in 24/7.

### 1. Stay awake with lid closed & blank the display
```bash
sudo sed -i \
  -e 's/^#\?HandleLidSwitch=.*/HandleLidSwitch=ignore/' \
  -e 's/^#\?HandleLidSwitchExternalPower=.*/HandleLidSwitchExternalPower=ignore/' \
  -e 's/^#\?HandleLidSwitchDocked=.*/HandleLidSwitchDocked=ignore/' \
  /etc/systemd/logind.conf
sudo systemctl restart systemd-logind
```

Blank the built-in console screen after 60 seconds:
```bash
sudo sed -i 's/GRUB_CMDLINE_LINUX_DEFAULT="\([^"]*\)"/GRUB_CMDLINE_LINUX_DEFAULT="\1 consoleblank=60"/' /etc/default/grub
sudo update-grub
```

### 2. Disable unused services (frees RAM and background wakeups)
```bash
for svc in bluetooth cups ModemManager multipathd udisks2; do
  sudo systemctl disable --now "$svc" 2>/dev/null || true
done
```

### 3. Enable compressed RAM swap (`zram`) and cap battery charging
```bash
sudo apt-get update
sudo apt-get install -y zram-tools tlp
```

Enable `zram` (50% of RAM compressed in memory, reduces SSD wear):
```bash
echo -e "ALGO=zstd\nPERCENT=50" | sudo tee /etc/default/zramswap
sudo systemctl restart zramswap
```

Optional battery charge cap (prevents battery swelling when plugged in 24/7; supported on ThinkPad, ASUS, Dell, and many modern laptops):
```bash
echo -e "START_CHARGE_THRESH_BAT0=60\nSTOP_CHARGE_THRESH_BAT0=80" | sudo tee /etc/tlp.d/99-battery-limit.conf
sudo systemctl enable --now tlp
```

*(Tip: Plug the laptop into your router via Ethernet whenever possible to eliminate Wi-Fi jitter for real-time gameplay.)*

---

## Part 2: Install `k3s` (Lightweight Kubernetes)

Install `k3s` without Traefik and ServiceLB to save ~150–200 MB of RAM while exposing services via NodePort (omit `--disable=traefik` if you want Kubernetes Ingress immediately):

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="--disable=traefik --disable=servicelb --write-kubeconfig-mode=644" sh -
```

Configure `kubectl` for your non-root user:
```bash
mkdir -p ~/.kube
sudo cp /etc/rancher/k3s/k3s.yaml ~/.kube/config
sudo chown "$(id -u):$(id -g)" ~/.kube/config
export KUBECONFIG=~/.kube/config
echo 'export KUBECONFIG=~/.kube/config' >> ~/.bashrc
```

Verify the node is `Ready`:
```bash
kubectl get nodes
```

---

## Part 3: Install Minimal Flux (Pull-Based GitOps)

Install the `flux` CLI:
```bash
curl -s https://fluxcd.io/install.sh | sudo bash
```

Install **only** the two core controllers (`source-controller` and `kustomize-controller`, ~100 MB RAM total). Because this repository is public, Flux pulls over read-only HTTPS with **zero** GitHub tokens or SSH keys:

```bash
flux install --components=source-controller,kustomize-controller
```

Verify Flux is healthy:
```bash
flux check
```

---

## Part 4: Create Cluster Database Secrets & Connect Flux

Database passwords are never committed to Git. Create the `db-credentials` Secret once per namespace directly on your cluster:

### Staging secret
```bash
kubectl create namespace metaverse-staging --dry-run=client -o yaml | kubectl apply -f -

STAGING_PW="$(openssl rand -hex 24)"
kubectl -n metaverse-staging create secret generic db-credentials \
  --from-literal=POSTGRES_USER=metaverse \
  --from-literal=POSTGRES_PASSWORD="${STAGING_PW}" \
  --from-literal=POSTGRES_DB=metaverse_staging \
  --from-literal=DATABASE_URL="postgresql://metaverse:${STAGING_PW}@postgres:5432/metaverse_staging"
```

### Production secret
```bash
kubectl create namespace metaverse-prod --dry-run=client -o yaml | kubectl apply -f -

PROD_PW="$(openssl rand -hex 24)"
kubectl -n metaverse-prod create secret generic db-credentials \
  --from-literal=POSTGRES_USER=metaverse \
  --from-literal=POSTGRES_PASSWORD="${PROD_PW}" \
  --from-literal=POSTGRES_DB=metaverse_prod \
  --from-literal=DATABASE_URL="postgresql://metaverse:${PROD_PW}@postgres:5432/metaverse_prod"
```

### Apply the Flux GitOps manifests
```bash
kubectl apply -k https://github.com/MrBottleTree/2d-metaverse//k8s/flux?ref=main
```

### One-time GHCR visibility check
After your first merge to `main` completes the **CD (Staging)** workflow:
1. Open **GitHub → Packages → `2d-metaverse-http` → Package settings**.
2. If the package was created as Private by default, change its visibility to **Public** so `k3s` can pull images without registry credentials.

---

## Part 5: Day-2 Operations

### Check deployment status
```bash
flux get sources git -A
flux get kustomizations -A
kubectl get pods,svc -n metaverse-staging
kubectl get pods,svc -n metaverse-prod
```

Force an immediate sync instead of waiting up to 60 seconds:
```bash
flux reconcile source git metaverse-staging
flux reconcile kustomization metaverse-staging
```

### Test the running deployments on your LAN
* **Staging:** `curl http://<laptop-lan-ip>:30001/health` → `{"status":"ok"}`
* **Production:** `curl http://<laptop-lan-ip>:30000/health` → `{"status":"ok"}`

Inspect migration or HTTP logs:
```bash
kubectl logs -n metaverse-staging deploy/http -c migrate
kubectl logs -n metaverse-staging deploy/http -c http -f
```

### Promote Staging → Production (or Roll Back)
1. In GitHub, open **Actions → Promote to Production → Run workflow**.
2. Leave `image_tag` blank to promote the exact image tag currently running in `staging`, **or** enter an earlier `sha-<short-sha>` tag to roll back.
3. Flux automatically pulls the updated `gitops-prod` branch and performs a zero-downtime rollout on your laptop.

### Expanding to AWS Later
When you later rent an AWS EC2 VM, you have two clean options using these exact same manifests:
1. **Separate prod cluster on AWS:** Install `k3s` + Flux on the AWS VM and apply only `k8s/flux/prod.yaml` there while keeping `k8s/flux/staging.yaml` on your laptop.
2. **Multi-node cluster:** Connect your laptop and AWS VM over Tailscale and join the second node as a `k3s` agent.
