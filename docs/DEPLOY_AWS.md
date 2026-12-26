# Deploying StockPilot to AWS

This guide takes you from an empty AWS account to StockPilot running at `https://<your-name>.duckdns.org`. Everything runs on one small server in Mumbai (`ap-south-1`).

**Cost:** roughly US$20 to 25 a month if the server runs all the time (server, disk and public IP address), plus Claude API usage. AWS prices change, so check the [pricing calculator](https://calculator.aws). Tear everything down (step 11) when you no longer need the demo.

**You need:** this repository on your GitHub account, an Anthropic API key, and a terminal with `ssh`, `scp` and `openssl` (Git Bash on Windows has all three).

Replace everything in `<angle brackets>` with your own values.

## 1. Secure the AWS account

1. Sign in as the root user. Open **IAM → Dashboard** and follow **Add MFA for root user**.
2. Go to **IAM → Users → Create user**. Name it `admin`, allow console access, and attach the policy `AdministratorAccess`.
3. Sign out, sign in as `admin`, and turn on MFA for this user too. Do not use the root user again.
4. Go to **Billing and Cost Management → Budgets → Create budget**. Choose the **Monthly cost budget** template, enter **$5** and your email address. A server that runs all month passes $5, so expect this email. It is your reminder that something is running.
5. Pick the region **Asia Pacific (Mumbai) ap-south-1** at the top right. Use it for all the steps below.

## 2. Store the model in S3

1. Go to **S3 → Create bucket**. Choose a globally unique name, for example `stockpilot-model-<your-name>`.
2. Leave **Block all public access** switched on and create the bucket.
3. Open the bucket, choose **Upload**, and upload `services/forecast/artifacts/model.joblib`.

The key must be exactly `model.joblib`. If you have the AWS CLI set up with your own profile, this does the same and is handy after each training run:

```bash
cd services/forecast
uv run python scripts/upload_model.py --bucket <your-bucket> --profile <your-aws-profile>
```

## 3. Allow the server to read the model

The server gets a role instead of access keys, so there is no AWS secret to leak.

1. Go to **IAM → Roles → Create role**. Choose **AWS service**, then the use case **EC2**.
2. Skip the permissions page, name the role `stockpilot-ec2` and create it.
3. Open the role and choose **Add permissions → Create inline policy → JSON**. Paste this with your bucket name, and save it as `read-model`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::<your-bucket>/*"
    }
  ]
}
```

## 4. Start the server

Go to **EC2 → Instances → Launch instances**.

| Setting                                        | Value                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Name                                           | `stockpilot`                                                                                  |
| Image                                          | Ubuntu Server 24.04 LTS, 64-bit (x86)                                                         |
| Instance type                                  | `t3.small`                                                                                    |
| Key pair                                       | Create a new one, type ED25519, format `.pem`. Keep the file out of the repository.           |
| Security group                                 | Create a new one: SSH (22) from **My IP**, HTTP (80) from anywhere, HTTPS (443) from anywhere |
| Storage                                        | 30 GB, `gp3`                                                                                  |
| Advanced details → IAM instance profile        | `stockpilot-ec2`                                                                              |
| Advanced details → Metadata response hop limit | `2`                                                                                           |

The hop limit matters. With a limit of 1, programs inside Docker containers cannot use the role, and the forecast service fails to download the model.

## 5. Give it a fixed address

1. Go to **EC2 → Elastic IPs → Allocate Elastic IP address**.
2. Select the new address and choose **Actions → Associate**. Pick the `stockpilot` instance.

Check that you can log in:

```bash
chmod 400 <key>.pem
ssh -i <key>.pem ubuntu@<elastic-ip>
```

## 6. Install Docker and add swap

Run this on the server:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

# 2 GB of swap: a safety net for a server with 2 GB of memory
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Log out and in again, so that `docker` works without `sudo`. `docker run --rm hello-world` should succeed.

## 7. Get a domain name

1. Sign in at [duckdns.org](https://www.duckdns.org) and add a subdomain.
2. Enter your Elastic IP as its **current ip** and choose **update ip**.
3. Check it from your computer: `nslookup <your-name>.duckdns.org` should show the Elastic IP.

Caddy needs this to get the HTTPS certificate, so do not continue before it works.

## 8. First deployment

### Build the images

Push `main` to GitHub. The **CI** workflow runs first, and then **Deploy** builds four images and pushes them to the GitHub Container Registry. Its last job says that nothing was deployed, because no server is configured yet. That is expected.

### Copy the files

On your computer, in the repository:

```bash
ssh -i <key>.pem ubuntu@<elastic-ip> 'mkdir -p ~/stockpilot/data/raw'
scp -i <key>.pem docker-compose.prod.yml Caddyfile ubuntu@<elastic-ip>:stockpilot/
scp -i <key>.pem data/raw/train.csv ubuntu@<elastic-ip>:stockpilot/data/raw/
```

`train.csv` fills the database on the first start. The licence does not allow publishing it, so it is in neither the images nor the repository. To run without it, skip the last command and set `SEED_MODE=fixture` below. The shop then uses made-up sales.

### Let the server download the images

1. On GitHub, go to **Settings → Developer settings → Personal access tokens → Tokens (classic)** and generate a token with only the `read:packages` scope.
2. On the server, run the command below and paste the token as the password:

```bash
docker login ghcr.io -u <your-github-name>
```

### Choose the dashboard password

This prints a hash of your password. Only the hash is stored on the server.

```bash
docker run --rm -it caddy:2 caddy hash-password
```

### Write the server's `.env`

Create `~/stockpilot/.env` on the server:

```bash
DOMAIN=<your-name>.duckdns.org
GHCR_OWNER=<your-github-name in lower case>

# The dashboard login. Keep the single quotes: the hash contains $ signs.
BASIC_AUTH_USER=demo
BASIC_AUTH_HASH='<the hash from above>'

# Two different random values, each from: openssl rand -hex 32
POSTGRES_PASSWORD=<random value>
MCP_TOKEN=<another random value>

ANTHROPIC_API_KEY=<your key>
S3_BUCKET=<your-bucket>

# Optional
LANGFUSE_PUBLIC_KEY=
LANGFUSE_SECRET_KEY=
LANGFUSE_HOST=https://cloud.langfuse.com
# SEED_MODE=fixture
```

Protect it with `chmod 600 ~/stockpilot/.env`. Use only letters and digits in `POSTGRES_PASSWORD`, because it becomes part of a URL. Choose it now: Postgres keeps the first password it was started with.

Anyone with the dashboard password can start agent runs, which cost money. Set a monthly spend limit in the Claude Console before you share the demo login.

### Start it

```bash
cd ~/stockpilot
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait
```

Open `https://<your-name>.duckdns.org` and sign in. The certificate can take a minute on the first visit.

### Upload the agent's instructions to LangFuse (optional)

Skip this if the server has no LangFuse keys. The agent reads its instructions from LangFuse, so they can change without a new deployment. Without a copy there, it uses the one built into the image. If the server uses other LangFuse keys than your computer, upload them once with the server's keys. Run this on your computer, in the repository:

```bash
LANGFUSE_PUBLIC_KEY=<server's public key> LANGFUSE_SECRET_KEY=<server's secret key> \
LANGFUSE_HOST=<server's LangFuse address> npm run prompts:push
```

Values given on the command line win over those in your local `.env`.

## 9. Deploy automatically from GitHub

Go to the repository's **Settings → Secrets and variables → Actions** and add three secrets:

| Secret        | Value                                                    |
| ------------- | -------------------------------------------------------- |
| `EC2_HOST`    | The Elastic IP                                           |
| `EC2_USER`    | `ubuntu`                                                 |
| `EC2_SSH_KEY` | The private half of a key made only for this (see below) |

Make a separate key, so that you can remove GitHub's access without losing your own:

```bash
ssh-keygen -t ed25519 -N "" -f stockpilot_deploy
cat stockpilot_deploy.pub | ssh -i <key>.pem ubuntu@<elastic-ip> 'cat >> ~/.ssh/authorized_keys'
```

Paste the contents of `stockpilot_deploy` into `EC2_SSH_KEY`, then delete both files from your computer.

**One decision is yours.** Port 22 is open to your own IP address only, but GitHub's machines connect from addresses that change all the time. Choose one:

- **Keep port 22 closed (safer).** Do not add the three secrets. After each push, run the two `docker compose` commands from step 8 yourself.
- **Open port 22 to anywhere.** Change the SSH rule in the security group to `0.0.0.0/0`. Every push to `main` then deploys itself. Ubuntu on EC2 accepts only keys and no passwords, but the port is visible to the whole internet.

## 10. Look after it

Run these in `~/stockpilot`. A short name saves typing:

```bash
alias dc='docker compose -f docker-compose.prod.yml'
```

| Task                        | Command                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------- |
| See what is running         | `dc ps`                                                                             |
| Read the logs               | `dc logs --tail 100 agent` (or `web`, `mcp-server`, `forecast`, `caddy`)            |
| Restart one service         | `dc restart agent`                                                                  |
| Apply a changed `.env`      | `dc up -d --wait`                                                                   |
| Memory use                  | `docker stats --no-stream`                                                          |
| Back up the database        | `dc exec -T postgres pg_dump -U stockpilot stockpilot > backup.sql`                 |
| Go back to an older version | `IMAGE_TAG=<commit sha> dc up -d --wait`                                            |
| Start the demo from scratch | `dc down`, then `docker volume rm stockpilot_postgres_data`, then `dc up -d --wait` |

The last one deletes all orders and agent runs.

### If something does not work

| Symptom                                                         | Likely cause                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `set ... in .env`                                               | That variable is missing from the server's `.env`                            |
| `denied` while pulling                                          | `docker login ghcr.io` is missing, or the token has no `read:packages` scope |
| `migrate` fails with `train.csv not found`                      | The file is not in `~/stockpilot/data/raw/`, or set `SEED_MODE=fixture`      |
| `forecast` is unhealthy and logs `Unable to locate credentials` | The role is not attached, or the metadata hop limit is 1                     |
| `forecast` logs `403` or `404`                                  | `S3_BUCKET` is wrong, or the file in it is not called `model.joblib`         |
| The browser warns about the certificate                         | The DuckDNS address or ports 80 and 443. See `dc logs caddy`.                |

The hop limit of a running instance can be changed under **Actions → Instance settings → Modify instance metadata options**.

## 11. Tear everything down

1. **EC2 → Instances:** select `stockpilot` and choose **Terminate**. This deletes the database too.
2. **EC2 → Elastic IPs:** choose **Release**. An address that is not in use still costs money.
3. **EC2 → Volumes:** check that no volume is left.
4. **S3:** empty the bucket and delete it.
5. **IAM → Roles:** delete `stockpilot-ec2`.
6. **GitHub:** delete the `EC2_*` secrets and the `read:packages` token.
7. **DuckDNS:** delete the subdomain.

Check **Billing** a day later to see that the costs have stopped.
