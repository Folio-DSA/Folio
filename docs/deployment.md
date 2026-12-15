# Deploy Folio to folio.study-pad.dev

Deploy the React frontend to **AWS Amplify Hosting** and run Django, the Python search engine and persistent storage on **one EC2 instance**. Delegate just the Folio subdomain from Name.com to **Route 53**. No registrar transfer is needed.

| Address | Destination | TLS |
|---|---|---|
| https://folio.study-pad.dev | Amplify Hosting, branch `main` | Amplify managed certificate |
| https://folio.study-pad.dev/staff | React staff workspace | Same as above |
| https://api.folio.study-pad.dev/api/search | Nginx on EC2 → Gunicorn → Django `/search` | Let's Encrypt |
| https://api.folio.study-pad.dev/admin/ | Django administration | Let's Encrypt |

Use the same AWS account for Route 53 and Amplify. You need GitHub access to `hashamtanveer-41/Search_Engine`, Name.com access, AWS permissions to manage the resources above and a local checkout with Git and SSH. The commands assume a fresh Ubuntu Server 24.04 LTS x86-64 host. Use one AWS region for EC2 and Amplify. Route 53 is global.

**Before you start:** the default steps build the committed 60,000-paper dataset and create a new staff database. To transfer staff accounts or private changes, read [Moving existing data](#moving-existing-data) before step 3. This single-instance setup has downtime during backend maintenance. Budget for EC2, EBS, the public IPv4 address, snapshots, Route 53, Amplify builds, hosting and traffic.

## 1. Launch EC2

1. In AWS, choose a region near your users. In **EC2 → Instances → Launch instances**, select the official Canonical Ubuntu image. Start with `t3.medium` (2 vCPU, 4 GiB) and 30 GiB encrypted gp3 storage. This is an initial sizing estimate. Monitor RAM during indexing and before adding semantic vectors.
2. Create or choose an SSH key pair. Save the PEM file securely. Use a public subnet with an internet gateway route. Require IMDSv2 and leave outbound HTTPS available for package installs and arXiv requests.
3. Set the [security group inbound rules](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/security-group-rules-reference.html) as follows.

| TCP port | Source | Purpose |
|---|---|---|
| 22 | Your public IP, e.g. `203.0.113.10/32` | SSH |
| 80 | `0.0.0.0/0` | Certificate validation and redirect |
| 443 | `0.0.0.0/0` | Website and API |

Keep 8000 and 5173 closed. In **EC2 → Elastic IPs**, allocate an address and associate it with the instance. Use that address throughout. [AWS charges for public IPv4 addresses](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html) as well as compute and storage. Set a budget alert and review the volume's delete-on-termination setting before storing real data.

## 2. Delegate folio.study-pad.dev to Route 53

1. Run `dig +short NS study-pad.dev`. The parent currently uses Name.com. If the nameservers change, use the authoritative provider for the delegation.
2. In **Route 53 → Hosted zones → Create hosted zone**, create a **public** zone named `folio.study-pad.dev`. Copy all four values from the NS record AWS creates. Leave the zone's NS and SOA records intact.
3. In **Name.com → My Domains → study-pad.dev → Manage DNS Records**, add four NS records using **folio** as the Host each time. For each Answer, enter a different AWS nameserver. Use TTL 300 if available. Copy any existing records under folio into the child zone before delegating. Resolve conflicting folio records first. Leave the domain-wide nameservers, root website and email records alone.
4. In the new Route 53 zone create a simple **A** record named **api**, alias off, value equal to the Elastic IP, TTL 300. Leave the zone apex for Amplify. This configuration uses IPv4 only.

| Provider | Host | Type | Answer |
|---|---|---|---|
| Name.com | folio | NS × 4 | One assigned Route 53 nameserver per row |
| Route 53 | api | A | EC2 Elastic IP |
| Route 53 | Zone apex | Alias | Amplify distribution, created in step 7 |

Check delegation from your computer. Wait for the first command to list the four assigned servers and the second to return the Elastic IP. An unexpected AAAA answer can interfere with certificate validation.

```bash
dig +short NS folio.study-pad.dev @1.1.1.1
dig +short A api.folio.study-pad.dev @1.1.1.1
dig +short AAAA api.folio.study-pad.dev @1.1.1.1
```

See [AWS subdomain delegation](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/creating-migrating.html) and [Name.com NS records](https://www.name.com/support/articles/115005091047-adding-an-ns-record).

## 3. Copy setup files to a fresh EC2 instance

Run these commands from the repository root on your computer. Use the latest `main` checkout after merging the deployment files into `main`. Replace the example IP and key path.

```bash
IP=203.0.113.10
KEY="$HOME/Downloads/folio.pem"
chmod 400 "$KEY"
scp -r -i "$KEY" http_server_setup.sh deploy "ubuntu@$IP:~/"
ssh -i "$KEY" "ubuntu@$IP"
```

Copy both [http_server_setup.sh](../http_server_setup.sh) and the deploy directory because setup sources [lib.sh](../deploy/lib.sh). Run as `ubuntu` and let the script use sudo where needed.

## 4. Start setup on EC2

In the SSH session, run the installer once.

```bash
bash ~/http_server_setup.sh
```

Press Enter at each prompt to accept the defaults, then confirm installation.

| Prompt | Default |
|---|---|
| Repository link | `https://github.com/hashamtanveer-41/Search_Engine.git` |
| Project name | `Search_Engine` |
| Branch | `main` |

Use `main` for both EC2 and Amplify. Enter a private repository token only at Git’s password prompt. Use a plain repository URL without embedded credentials.

The project name determines the directory under `~/projects/`, the service name and the socket name. Substitute your name in the examples below. The domain, private settings, static directory and Nginx site are shared by this one Folio installation. Use a fresh instance without another Folio install.

## 5. Check Django and Gunicorn

Setup creates `~/projects/Search_Engine/env/`, installs dependencies, builds and verifies the full keyword and semantic index, applies committed migrations and collects admin assets. The semantic build downloads the official GloVe archive (about 800 MB, removed after extracting `glove.6B.100d.txt`) once into `data/datasets/raw/`. Accept the superuser prompt for the first administrator. Setup generates the secret and absolute data paths in `/etc/folio/.env.production` once. Keep that file private.

Gunicorn runs as `ubuntu:www-data` with one worker and one thread because the engine caches writable state. This shares the SSH user's identity. The service restricts writes to project data and masks the usual SSH and AWS credential directories. Nginx connects through a systemd socket and serves admin assets from `/var/www/folio-admin/`.

```bash
cd ~/projects/Search_Engine
sudo systemctl status gunicorn-Search_Engine.socket gunicorn-Search_Engine.service nginx
sudo curl -fsS --unix-socket /run/gunicorn-Search_Engine.sock 'http://api.folio.study-pad.dev/search?q=graph'
```

If you skipped the administrator prompt, run these commands in Bash on EC2.

```bash
cd ~/projects/Search_Engine
source deploy/lib.sh
manage createsuperuser
```

## 6. Confirm HTTPS

Accept the HTTPS prompt once the API record resolves to the instance. If you defer it, the HTTP site serves certificate challenges and returns 404 for normal traffic. Finish from the cloned project on EC2.

```bash
cd ~/projects/Search_Engine
./http_server_setup.sh --https-only
```

Setup tests certificate renewal and installs a hook that checks and reloads Nginx after renewal. Before connecting Amplify, test the public API from your computer.

```bash
curl -fsS 'https://api.folio.study-pad.dev/api/search?q=graph' | python3 -c 'import json,sys; print(json.load(sys.stdin)["total"])'
```

Expect a positive result count. If you get a 502, repeat the socket check in step 5.

## 7. Deploy React with Amplify Hosting

The frontend and API use different origins. The API client enables [credentialed requests](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Allow-Credentials) directly. Nginx allows the exact frontend origin and Django trusts it for CSRF. Keep CSRF protection enabled.

| File | Purpose |
|---|---|
| [frontend/.env.example](../frontend/.env.example) | Optional local Vite overrides. Copy to the ignored `frontend/.env.local`. |
| [frontend/.env.production](../frontend/.env.production) | Public API URL compiled into production builds. |
| [backend/.env.example](../backend/.env.example) | Local Django process settings. Copy to `backend/.env.local` and follow its export instructions. |
| [backend/.env.production](../backend/.env.production) | Django production defaults with a placeholder key. Setup generates the private `/etc/folio/.env.production` on EC2. |

1. In **Amplify → Create new app → GitHub**, authorize the repository and select the `main` branch. Confirm it contains the flattened `frontend/package.json` and `frontend/src/` layout.
2. Select the monorepo option and enter `frontend` as the app root. In the app settings verify `AMPLIFY_MONOREPO_APP_ROOT=frontend`. Leave `VITE_API_BASE_URL` unset in Amplify to use the committed production default. A console variable overrides it. Never put Django secrets or AWS credentials in Vite environment variables.
3. Select a build image with Node 22.12+ and paste [deploy/amplify.yml](../deploy/amplify.yml) into the console's build specification editor. Amplify does not automatically read this nested file. Its [monorepo settings](https://docs.aws.amazon.com/amplify/hosting/userguide/monorepo-configuration.html) run the commands inside `frontend/`.
4. Deploy. In **Hosting → Rewrites and redirects**, open the JSON editor and add the rule from [deploy/rewrites.json](../deploy/rewrites.json) before any catch-all rules. For a fresh app you can use the entire array. This [SPA rewrite](https://docs.aws.amazon.com/amplify/hosting/userguide/redirect-rewrite-examples.html) serves React routes while preserving asset requests.
5. In **Hosting → Custom domains**, add `folio.study-pad.dev` from Route 53, map its **root** to the `main` branch and disable the optional www mapping. Choose the Amplify-managed certificate. Leave `api` assigned to EC2. Allow Amplify to create the alias and certificate-validation records. Keep the validation records for renewal. Wait until the [custom domain](https://docs.aws.amazon.com/amplify/hosting/userguide/custom-domains.html) is available.

Use the custom domain for end-to-end checks. The generated amplifyapp.com preview is outside the CORS allowlist. Redeploy after changing build variables. If you used the older build spec, replace it once in the Amplify console to remove the source substitution.

## 8. Verify the deployment

Run locally.

```bash
curl -fsSI https://folio.study-pad.dev/
curl -fsSI https://folio.study-pad.dev/staff
curl -fsSI https://api.folio.study-pad.dev/static/admin/css/base.css
curl -fsS 'https://api.folio.study-pad.dev/api/search?q=graph' | python3 -c 'import json,sys; print(json.load(sys.stdin)["total"])'
curl -i -X OPTIONS https://api.folio.study-pad.dev/api/auth/login \
  -H 'Origin: https://folio.study-pad.dev' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type,x-csrftoken'
```

Expect three 200 responses, a positive count and a 204 with the exact frontend origin and `Access-Control-Allow-Credentials: true`. Search on [Folio](https://folio.study-pad.dev), then refresh the results page. In [Django admin](https://api.folio.study-pad.dev/admin/), create a user in the **Staff** group. Ordinary editors do not need Django's Staff status or Superuser status. Open [the workspace](https://folio.study-pad.dev/staff) in a private window. Sign in, reload, star and unstar a paper, then sign out. These steps exercise both cookies and CSRF.

| Symptom | First check |
|---|---|
| 502 | `sudo journalctl -u gunicorn-Search_Engine -n 80 --no-pager` and the socket curl in step 5 |
| Login fails or disappears after refresh | Verify the compiled API URL, HTTPS origin, CORS headers and Django environment. Restart Folio after environment changes. |
| API returns HTML | Confirm VITE_API_BASE_URL and redeploy. Preserve the trailing slash on [proxy_pass](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass) for /api/ so Django receives /search. |
| Refresh gives 404 | Check the Amplify 200 rewrite and branch mapping. |
| Missing admin CSS | Repeat collectstatic and copy .tmp/static/ into /var/www/folio-admin/. |
| Search fails | Check project data ownership and inspect `sudo tail /var/log/nginx/error.log`. |

## Moving existing data

For a transfer, complete setup on the new server before sending traffic to it. Stop writes on both machines by stopping the socket and service together. Back up both installations. Transfer the matching `data/indexes/full/` and `data/runtime/` directories over SSH, including SQLite sidecars. Replace the fresh directories as a pair and keep them owned by ubuntu. This replaces the new staff database with the source accounts.

```bash
cd ~/projects/Search_Engine
make verify VENV=env
source deploy/lib.sh
manage migrate --noinput
sudo systemctl start gunicorn-Search_Engine.socket gunicorn-Search_Engine.service
```

## Backups and updates

Keep encrypted off-instance backups of the project data and `/etc/folio/.env.production`. Never clean ignored files in the live checkout. They include the index, staff database, workspace and virtual environment.

### Repeat deployments

Merge reviewed changes into `main`. Amplify builds the frontend separately. For backend changes, SSH in as ubuntu and run [update_me.sh](../update_me.sh) from the existing checkout. Confirm the EC2 checkout is on `main` and check available disk space before starting. If it uses another branch, resolve any local edits, then run `git fetch origin` and `git switch main` before updating.

```bash
cd ~/projects/Search_Engine
git status -sb
df -h /var/backups
du -sh data/runtime data/indexes/full
./update_me.sh --dry-run
./update_me.sh
```

The dry run checks script syntax only. The update pulls the checked-out branch with fast-forward only. It stops the socket and service, copies the runtime directory, full index and settings to a private timestamped directory under `/var/backups/folio/`, updates the existing environment, migrates, publishes static assets, builds any missing semantic vectors, starts Gunicorn and tests search. Allow downtime and enough disk space for each backup. Apply changes to infrastructure templates and index formats separately.

### Recovery

If the backup fails, Gunicorn stays stopped. Resolve the backup error and rerun `./update_me.sh` before serving requests.

Record the previous Git revision and backup path printed during the update. If a step fails, inspect the output and `sudo journalctl -u gunicorn-Search_Engine -n 80`. Fix the cause before restarting. For a rollback, stop both units with `sudo systemctl stop gunicorn-Search_Engine.socket gunicorn-Search_Engine.service`. Preserve any newer data first. Restore compatible code and dependencies, the matching `full` directory under `data/indexes/`, `runtime` under `data/` and the private settings under `/etc/folio/`. Verify the index, run `publish_static` after sourcing `deploy/lib.sh`, start both units and repeat step 8. There is no automatic code rollback.
