# Deploying StockPilot to AWS

This guide takes you from an empty AWS account to StockPilot running at `https://<your-name>.duckdns.org`. Everything runs on one small server in Mumbai (`ap-south-1`).

**Cost:** roughly US$20 to 25 a month if the server runs all the time (server about $16, disk about $3, public IP address about $4), plus Claude API usage. AWS prices change, so check the [pricing calculator](https://calculator.aws). Tear everything down (step 11) when you no longer need the demo.

**You need:** this repository on your GitHub account, an Anthropic API key, and a terminal with `ssh`, `scp` and `openssl` (Git Bash on Windows has all three).

Replace everything in `<angle brackets>` with your own values. Each step shows the console clicks. [Appendix A](#appendix-a-the-same-steps-with-the-aws-cli) has the same steps as AWS CLI commands.

## Which kind of AWS account you have

AWS accounts opened since mid-2025 can use **the new AWS experience**: you sign in with Google or GitHub, the account sits inside a _project_, and settings live at [settings.aws.com](https://settings.aws.com). New accounts also choose a plan:

- **Free plan:** US$100 in credits (up to $100 more for small tasks), never charged to your card, and the account closes after 6 months or when the credits run out, unless you upgrade. Everything in this guide works on it: `t3.small` counts as Free plan eligible.
- **Paid plan:** the credits are used first, then normal billing.

`aws freetier get-account-plan-state` shows your plan, the credit left and the end date. At about $23 a month, $100 lasts roughly four months.

A project can create resources in **one Region only**, set from your contact address. Check it in **AWS Settings → View all projects → Overview → Additional info → Region**. This guide assumes Mumbai.

## 1. Secure the AWS account

1. Sign in as the root user and add MFA: your name at the top right → **Security credentials → Assign MFA device**.
2. **Classic accounts only:** go to **IAM → Users → Create user**, name it `admin`, allow console access, attach `AdministratorAccess`, add MFA, and use it instead of the root user. In the new AWS experience, people are added as **team members** in AWS Settings instead, and console passwords for IAM users are blocked.
3. **Paid accounts:** go to **Billing and Cost Management → Budgets → Create budget**, choose the **Monthly cost budget** template, and enter **$5** and your email address. A server that runs all month passes $5, so expect this email: it is your reminder that something is running. On the Free plan nothing can be charged, so check the credit instead.
4. Pick **Asia Pacific (Mumbai) ap-south-1** at the top right and use it for every step below.

## 2. Store the model in S3

1. Go to **S3 → Create bucket**. Choose a globally unique name, for example `stockpilot-model-<random letters>`.
2. Leave **Block all public access** switched on and create the bucket.
3. Open the bucket, choose **Upload**, and upload `services/forecast/artifacts/model.joblib`.

The key must be exactly `model.joblib`. With the AWS CLI:

```bash
aws s3 cp services/forecast/artifacts/model.joblib s3://<your-bucket>/model.joblib --profile <your-aws-profile>
```

`services/forecast/scripts/upload_model.py --bucket <your-bucket> --profile <profile>` does the same after each training run. It uses boto3; older boto3 versions cannot read a profile made with `aws login`, so if it fails with a credentials error, use the `aws s3 cp` line.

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
      "Resource": "arn:aws:s3:::<your-bucket>/model.joblib"
    }
  ]
}
```

The policy names the one file. If you set `S3_MODEL_KEY` to another name later, change it here too.

## 4. Start the server

Go to **EC2 → Instances → Launch instances**.

| Setting                                        | Value                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Name                                           | `stockpilot`                                                                                  |
| Image                                          | Ubuntu Server 24.04 LTS, 64-bit (x86)                                                         |
| Instance type                                  | `t3.small`                                                                                    |
| Key pair                                       | Create a new one, type ED25519, format `.pem`. Keep the file out of the repository.           |
| Security group                                 | Create a new one: SSH (22) from **My IP**, HTTP (80) from anywhere, HTTPS (443) from anywhere |
| Storage                                        | 30 GB, `gp3`, encrypted                                                                       |
| Advanced details → IAM instance profile        | `stockpilot-ec2`                                                                              |
| Advanced details → Credit specification        | **Standard**                                                                                  |
| Advanced details → Metadata version            | V2 only (token required)                                                                      |
| Advanced details → Metadata response hop limit | `2`                                                                                           |

- **Hop limit 2:** with 1, programs inside Docker containers cannot use the role, and the forecast service fails to download the model.
- **Standard credits:** `t3` servers start in _unlimited_ mode, which bills extra when the CPU stays busy for long. Standard mode slows the server down instead of charging.

Save the key under your home folder, for example `~/.ssh/stockpilot.pem`, and make it readable only by you:

```bash
chmod 400 ~/.ssh/stockpilot.pem                                          # Linux, macOS
icacls $HOME\.ssh\stockpilot.pem /inheritance:r /grant:r "${env:USERNAME}:(R)"   # Windows PowerShell
```

## 5. Give it a fixed address

1. Go to **EC2 → Elastic IPs → Allocate Elastic IP address**.
2. Select the new address and choose **Actions → Associate**. Pick the `stockpilot` instance.

Check that you can log in:

```bash
ssh -i ~/.ssh/stockpilot.pem ubuntu@<elastic-ip>
```

**If it times out,** your own address has probably changed. Many home and mobile providers (Jio, for example) share and rotate public addresses every few minutes or hours, so the **My IP** rule goes stale. Check `curl -4 https://checkip.amazonaws.com` and update the SSH rule (see [Appendix A](#keep-the-ssh-rule-up-to-date) for a one-line command). Step 9 has a longer-term choice.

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

1. Sign in at [duckdns.org](https://www.duckdns.org) and add a subdomain (lower-case letters, digits and hyphens).
2. Enter your Elastic IP as its **current ip** and choose **update ip**.
3. Check it: `nslookup <your-name>.duckdns.org 1.1.1.1` should show the Elastic IP.

Caddy needs this to get the HTTPS certificate, so do not continue before it works.

- **"add domain" does nothing:** the page runs an invisible reCAPTCHA. An ad blocker or privacy extension can block it silently. Try a private window, another browser or your phone.
- **Your DuckDNS token is a password.** Anyone with it can point your domains elsewhere. Do not share screenshots of the DuckDNS page; if you did, generate a new token there.
- **Your computer still says the name does not exist:** its DNS server looked the name up before you created it and remembers the "not found" for a while. Asking `1.1.1.1` directly (as above) shows the real answer. The browser catches up within about half an hour, or sooner after `ipconfig /flushdns` (Windows).

## 8. First deployment

### Build the images

Push `main` to GitHub. The **CI** workflow runs first, and then **Deploy** builds four images and pushes them to the GitHub Container Registry. Its last job says that nothing was deployed, because no server is configured yet. That is expected.

### Copy the files

On your computer, in the repository:

```bash
ssh -i ~/.ssh/stockpilot.pem ubuntu@<elastic-ip> 'mkdir -p ~/stockpilot/data/raw'
scp -i ~/.ssh/stockpilot.pem docker-compose.prod.yml Caddyfile scripts/set-password.sh ubuntu@<elastic-ip>:stockpilot/
scp -i ~/.ssh/stockpilot.pem data/raw/train.csv ubuntu@<elastic-ip>:stockpilot/data/raw/
```

`train.csv` fills the database on the first start. The licence does not allow publishing it, so it is in neither the images nor the repository. To run without it, skip the last command and set `SEED_MODE=fixture` below. The shop then uses made-up sales.

### Let the server download the images (only if they are private)

Check first: on GitHub, open your profile's **Packages** tab. If the four `stockpilot-*` packages are **Public**, skip this part. Otherwise:

1. Go to **Settings → Developer settings → Personal access tokens → Tokens (classic)** and generate a token with only the `read:packages` scope.
2. On the server, run the command below and paste the token as the password:

```bash
docker login ghcr.io -u <your-github-name>
```

### Write the server's `.env`

On the server, this writes everything except your API key and the dashboard password. The two random values are made on the server and never shown:

```bash
cd ~/stockpilot
umask 077
cat > .env <<EOF
DOMAIN=<your-name>.duckdns.org
GHCR_OWNER=<your-github-name in lower case>
BASIC_AUTH_USER=demo
POSTGRES_PASSWORD=$(openssl rand -hex 32)
MCP_TOKEN=$(openssl rand -hex 32)
S3_BUCKET=<your-bucket>

# Optional
LANGFUSE_PUBLIC_KEY=
LANGFUSE_SECRET_KEY=
LANGFUSE_HOST=
# SEED_MODE=fixture
EOF
```

Then, **on your computer** in the repository, copy the API key from your local `.env` without printing it:

```bash
grep '^ANTHROPIC_API_KEY=' .env | tr -d '\r' | ssh -i ~/.ssh/stockpilot.pem ubuntu@<elastic-ip> 'cat >> ~/stockpilot/.env'
```

Postgres keeps the first password it was started with, so do not change `POSTGRES_PASSWORD` after the first start. If the server should send traces to a different LangFuse project than your computer, put that project's keys here.

### Choose the dashboard password

Run this in a terminal of your own (not one whose input is logged), and type the password twice:

```bash
ssh -t -i ~/.ssh/stockpilot.pem ubuntu@<elastic-ip> 'sh ~/stockpilot/set-password.sh'
```

Only a hash of the password goes into `.env`. Run the same command again to change it, then apply it with `docker compose -f docker-compose.prod.yml up -d --wait`.

Anyone with the dashboard password can start agent runs, which cost money. Set a monthly spend limit in the Claude Console before you share the demo login.

### Start it

```bash
cd ~/stockpilot
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait
```

`up` waits until all seven containers report healthy; the first start, including the Kaggle seed, takes about a minute. Open `https://<your-name>.duckdns.org` and sign in. The certificate can take a minute on the first visit.

To test from a computer whose DNS has not caught up yet, give curl the address directly:

```bash
curl -s -o /dev/null -w '%{http_code}\n' --resolve <your-name>.duckdns.org:443:<elastic-ip> https://<your-name>.duckdns.org/
```

`401` is the right answer: the server is up and asks for the password.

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
cat stockpilot_deploy.pub | ssh -i ~/.ssh/stockpilot.pem ubuntu@<elastic-ip> 'cat >> ~/.ssh/authorized_keys'
```

Paste the contents of `stockpilot_deploy` into `EC2_SSH_KEY`, then delete both files from your computer.

**One decision is yours.** Port 22 is open to your own IP address only, but GitHub's machines connect from addresses that change all the time. Choose one:

- **Open port 22 only during a deploy (recommended).** Each deploy signs in to AWS, adds its own address to the security group, deploys, and removes the address again, even when the deploy fails. Port 22 stays closed to everyone else, and GitHub holds no AWS keys. Set it up as below.
- **Open port 22 to anywhere.** Change the SSH rule in the security group to `0.0.0.0/0`. Simplest, and a changing home address no longer matters. Ubuntu on EC2 accepts only keys and no passwords, but the port is visible to the whole internet.
- **Keep it manual.** Do not add the three secrets. After each push, run the two `docker compose` commands from step 8 yourself.

### Open port 22 only during a deploy

GitHub proves to AWS which repository and branch a run comes from (OpenID Connect), and AWS hands it a role for that run alone. The role can do two things: add and remove rules on this one security group.

1. **IAM → Identity providers → Add provider:** type **OpenID Connect**, URL `https://token.actions.githubusercontent.com`, audience `sts.amazonaws.com`.
2. **IAM → Roles → Create role → Web identity:** pick that provider and audience, and fill in your GitHub name, the repository `stock-pilot` and the branch `main`. Skip the permissions page, name the role `stockpilot-github-deploy`, and create it.
3. Open the role, choose **Add permissions → Create inline policy → JSON**, and paste this with your account number and security group id. Save it as `open-ssh-during-deploy`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ec2:AuthorizeSecurityGroupIngress", "ec2:RevokeSecurityGroupIngress"],
      "Resource": "arn:aws:ec2:ap-south-1:<account-number>:security-group/<security-group-id>"
    }
  ]
}
```

4. In the repository's **Settings → Secrets and variables → Actions → Variables**, add:

| Variable                | Value                                        |
| ----------------------- | -------------------------------------------- |
| `AWS_DEPLOY_ROLE_ARN`   | The role's ARN, shown at the top of its page |
| `AWS_REGION`            | `ap-south-1`                                 |
| `EC2_SECURITY_GROUP_ID` | The security group id, `sg-...`              |

The Deploy workflow uses these when `AWS_DEPLOY_ROLE_ARN` is set and connects without them otherwise. To check it, open the last **Deploy** run: the steps **Let this runner through the firewall** and **Close the firewall again** should both be green, and the security group should show only your own SSH rule afterwards.

**If "Sign in to AWS" fails with `Not authorized to perform sts:AssumeRoleWithWebIdentity`,** the role expects a different name for your repository. Newer repositories use _immutable_ names that include ID numbers. See what yours uses:

```bash
gh api repos/<your-github-name>/stock-pilot/actions/oidc/customization/sub
```

If it shows `"use_immutable_subject":true`, open the role's **Trust relationships → Edit trust policy** and change the `sub` value to the `sub_claim_prefix` shown there, followed by `:ref:refs/heads/main`, for example `repo:<name>@<id>/stock-pilot@<id>:ref:refs/heads/main`.

## 10. Look after it

Run these in `~/stockpilot`. A short name saves typing:

```bash
alias dc='docker compose -f docker-compose.prod.yml'
```

| Task                          | Command                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| See what is running           | `dc ps`                                                                             |
| Read the logs                 | `dc logs --tail 100 agent` (or `web`, `mcp-server`, `forecast`, `caddy`)            |
| Restart one service           | `dc restart agent`                                                                  |
| Apply a changed `.env`        | `dc up -d --wait`                                                                   |
| Change the dashboard password | `sh set-password.sh`, then `dc up -d --wait`                                        |
| Memory use                    | `docker stats --no-stream`                                                          |
| Back up the database          | `dc exec -T postgres pg_dump -U stockpilot stockpilot > backup.sql`                 |
| Go back to an older version   | `IMAGE_TAG=<commit sha> dc up -d --wait`                                            |
| Start the demo from scratch   | `dc down`, then `docker volume rm stockpilot_postgres_data`, then `dc up -d --wait` |
| Credit left (Free plan)       | `aws freetier get-account-plan-state` on your computer                              |

The last but one deletes all orders and agent runs.

### If something does not work

| Symptom                                                         | Likely cause                                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `ssh` times out                                                 | Your public address changed. Update the SSH rule (step 5).                                       |
| `Load key ...: invalid format`                                  | The key file has Windows line endings. Convert it: `sed -i 's/\r$//' <key>.pem`                  |
| `UNPROTECTED PRIVATE KEY FILE`                                  | Others can read the key. Use `chmod 400` or the `icacls` line from step 4.                       |
| `Could not resolve host` on your computer only                  | Your DNS remembers "not found" (step 7). Use your phone, wait, or `ipconfig /flushdns`.          |
| `set ... in .env`                                               | That variable is missing from the server's `.env`                                                |
| `denied` while pulling                                          | The images are private and `docker login ghcr.io` is missing, or the token lacks `read:packages` |
| `migrate` fails with `train.csv not found`                      | The file is not in `~/stockpilot/data/raw/`, or set `SEED_MODE=fixture`                          |
| `forecast` is unhealthy and logs `Unable to locate credentials` | The role is not attached, or the metadata hop limit is 1                                         |
| `forecast` logs `403` or `404`                                  | `S3_BUCKET` is wrong, or the file in it is not called `model.joblib`                             |
| The browser warns about the certificate                         | The DuckDNS address or ports 80 and 443. See `dc logs caddy`.                                    |
| Agent runs fail with a credit or billing error                  | The Anthropic account has no credit. Everything else keeps working.                              |

The hop limit of a running instance can be changed under **Actions → Instance settings → Modify instance metadata options**.

## 11. Tear everything down

1. **EC2 → Instances:** select `stockpilot` and choose **Terminate**. This deletes the database too.
2. **EC2 → Elastic IPs:** choose **Release**. An address that is not in use still costs money.
3. **EC2 → Volumes:** check that no volume is left.
4. **EC2 → Key pairs and Security groups:** delete `stockpilot` (free, but tidy).
5. **S3:** empty the bucket and delete it.
6. **IAM → Roles:** delete `stockpilot-ec2` and `stockpilot-github-deploy`. **IAM → Identity providers:** delete `token.actions.githubusercontent.com` if nothing else uses it.
7. **GitHub:** delete the `EC2_*` secrets, the three variables from step 9 and any `read:packages` token.
8. **DuckDNS:** delete the subdomain.

Check **Billing** (or the Free plan credit) a day later to see that the costs have stopped.

## Appendix A: the same steps with the AWS CLI

These do steps 2 to 5 from your computer. Sign in once with `aws login --profile <profile>` (no access keys needed), and set the variables first:

```bash
export AWS_PROFILE=<profile> AWS_REGION=ap-south-1
BUCKET=stockpilot-model-$(openssl rand -hex 4)
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
MY_IP=$(curl -4 -s https://checkip.amazonaws.com)
```

**Git Bash on Windows** rewrites anything that looks like a path, so `/dev/sda1` becomes `C:/Program Files/Git/dev/sda1`. Run `export MSYS_NO_PATHCONV=1` first.

**Step 2, the bucket.** New buckets block public access by default:

```bash
aws s3api create-bucket --bucket $BUCKET --create-bucket-configuration LocationConstraint=$AWS_REGION
aws s3 cp services/forecast/artifacts/model.joblib s3://$BUCKET/model.joblib
```

**Step 3, the role.** The trust policy lets only EC2 in your own account use it:

```bash
aws iam create-role --role-name stockpilot-ec2 --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole","Condition":{"StringEquals":{"aws:SourceAccount":"'$ACCOUNT'"}}}]}'
aws iam put-role-policy --role-name stockpilot-ec2 --policy-name read-model --policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:GetObject","Resource":"arn:aws:s3:::'$BUCKET'/model.joblib"}]}'
aws iam create-instance-profile --instance-profile-name stockpilot-ec2
aws iam add-role-to-instance-profile --instance-profile-name stockpilot-ec2 --role-name stockpilot-ec2
```

**Step 4, key, firewall and server.** On Windows, the CLI writes the key with `\r\n` line endings, which `ssh` rejects; `tr -d '\r'` removes them:

```bash
aws ec2 create-key-pair --key-name stockpilot --key-type ed25519 --query KeyMaterial --output text | tr -d '\r' > ~/.ssh/stockpilot.pem
chmod 400 ~/.ssh/stockpilot.pem   # on Windows use the icacls line from step 4

SG=$(aws ec2 create-security-group --group-name stockpilot --description "StockPilot web and SSH" --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $SG --ip-permissions \
  "IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=$MY_IP/32}]" \
  'IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0}],Ipv6Ranges=[{CidrIpv6=::/0}]' \
  'IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{CidrIp=0.0.0.0/0}],Ipv6Ranges=[{CidrIpv6=::/0}]'

AMI=$(aws ec2 describe-images --owners 099720109477 \
  --filters 'Name=name,Values=ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*' \
  --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)

ID=$(aws ec2 run-instances --image-id $AMI --instance-type t3.small --key-name stockpilot \
  --security-group-ids $SG --iam-instance-profile Name=stockpilot-ec2 \
  --credit-specification CpuCredits=standard \
  --metadata-options HttpTokens=required,HttpPutResponseHopLimit=2,HttpEndpoint=enabled \
  --block-device-mappings 'DeviceName=/dev/sda1,Ebs={VolumeSize=30,VolumeType=gp3,Encrypted=true}' \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=stockpilot}]' \
  --query 'Instances[0].InstanceId' --output text)
aws ec2 wait instance-running --instance-ids $ID
```

**Step 5, the fixed address:**

```bash
ALLOC=$(aws ec2 allocate-address --domain vpc --query AllocationId --output text)
aws ec2 associate-address --instance-id $ID --allocation-id $ALLOC
aws ec2 describe-addresses --allocation-ids $ALLOC --query 'Addresses[0].PublicIp' --output text
```

### Keep the SSH rule up to date

When `ssh` times out because your address changed, point the rule at your current address:

```bash
RULE=$(aws ec2 describe-security-group-rules --filters Name=group-id,Values=$SG \
  --query 'SecurityGroupRules[?FromPort==`22`].SecurityGroupRuleId' --output text)
aws ec2 modify-security-group-rules --group-id $SG --security-group-rules \
  "SecurityGroupRuleId=$RULE,SecurityGroupRule={IpProtocol=tcp,FromPort=22,ToPort=22,CidrIpv4=$(curl -4 -s https://checkip.amazonaws.com)/32}"
```
