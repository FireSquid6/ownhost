terraform {
  required_version = ">= 1.10, < 2.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "us-east-2"

  default_tags {
    tags = { Project = "ownhost-relay" }
  }
}

variable "ami_id" {
  description = "Pinned Amazon Linux 2023 x86_64 standard AMI in us-east-2."
  type        = string

  validation {
    condition     = can(regex("^ami-[0-9a-f]{17}$", var.ami_id))
    error_message = "Set a us-east-2 AMI ID, not an SSM parameter name."
  }
}

variable "artifact_bucket" {
  description = "Existing private versioned S3 bucket in us-east-2 for approved release artifacts."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$", var.artifact_bucket))
    error_message = "Set a bucket name, not an ARN or URL."
  }
}

variable "budget_email" {
  description = "Email address for account spending alerts."
  type        = string
}

locals {
  token_parameter = "/ownhost/relay/token"
}

resource "aws_vpc" "relay" {
  cidr_block           = "10.77.0.0/24"
  enable_dns_hostnames = true
  enable_dns_support   = true
  tags                 = { Name = "ownhost-relay" }
}

resource "aws_internet_gateway" "relay" {
  vpc_id = aws_vpc.relay.id
}

resource "aws_subnet" "relay" {
  vpc_id            = aws_vpc.relay.id
  cidr_block        = "10.77.0.0/28"
  availability_zone = "us-east-2a"
}

resource "aws_route_table" "relay" {
  vpc_id = aws_vpc.relay.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.relay.id
  }
}

resource "aws_route_table_association" "relay" {
  subnet_id      = aws_subnet.relay.id
  route_table_id = aws_route_table.relay.id
}

resource "aws_security_group" "relay" {
  name        = "ownhost-relay"
  description = "Managed relay listeners; OS access through Session Manager"
  vpc_id      = aws_vpc.relay.id
}

resource "aws_vpc_security_group_ingress_rule" "relay" {
  for_each = { minecraft = 25565, tunnel = 2222 }

  security_group_id = aws_security_group.relay.id
  description       = each.key
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = each.value
  to_port           = each.value
}

resource "aws_vpc_security_group_egress_rule" "https" {
  security_group_id = aws_security_group.relay.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

data "aws_caller_identity" "current" {}

resource "aws_iam_role" "relay" {
  name = "ownhost-relay"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "relay" {
  name = "ownhost-relay"
  role = aws_iam_role.relay.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "SessionManager"
      Effect = "Allow"
      Action = [
        "ssm:UpdateInstanceInformation",
        "ssmmessages:CreateControlChannel",
        "ssmmessages:CreateDataChannel",
        "ssmmessages:OpenControlChannel",
        "ssmmessages:OpenDataChannel",
      ]
      Resource = "*"
      }, {
      Sid      = "RelayToken"
      Effect   = "Allow"
      Action   = "ssm:GetParameter"
      Resource = "arn:aws:ssm:us-east-2:${data.aws_caller_identity.current.account_id}:parameter${local.token_parameter}"
      }, {
      Sid      = "ReleaseArtifacts"
      Effect   = "Allow"
      Action   = "s3:GetObjectVersion"
      Resource = "arn:aws:s3:::${var.artifact_bucket}/ownhost-relay/*"
    }]
  })
}

resource "aws_iam_instance_profile" "relay" {
  name = "ownhost-relay"
  role = aws_iam_role.relay.name
}

resource "aws_instance" "relay" {
  ami                         = var.ami_id
  instance_type               = "t3.micro"
  subnet_id                   = aws_subnet.relay.id
  vpc_security_group_ids      = [aws_security_group.relay.id]
  associate_public_ip_address = false
  iam_instance_profile        = aws_iam_instance_profile.relay.name

  credit_specification {
    cpu_credits = "standard"
  }

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 12
    encrypted   = true
  }

  user_data_replace_on_change = true
  user_data = "#cloud-config\n${yamlencode({
    write_files = [
      {
        path        = "/etc/systemd/system/ownhost-relay.service"
        content     = file("${path.module}/ownhost-relay.service")
        permissions = "0644"
      },
      {
        path        = "/usr/local/libexec/ownhost-relay"
        content     = file("${path.module}/start-relay.sh")
        permissions = "0755"
      },
      {
        path        = "/etc/ownhost-relay.conf"
        permissions = "0644"
        content     = "OWNHOST_RELAY_TOKEN_PARAMETER=${local.token_parameter}\n"
      },
    ]
    runcmd = [
      ["useradd", "--system", "--user-group", "--no-create-home", "--shell", "/sbin/nologin", "ownhost-relay"],
      ["systemctl", "disable", "--now", "sshd.service"],
      ["systemctl", "daemon-reload"],
    ]
  })}"
  tags = { Name = "ownhost-relay" }
}

resource "aws_ebs_volume" "state" {
  availability_zone = aws_subnet.relay.availability_zone
  encrypted         = true
  type              = "gp3"
  size              = 4
  tags              = { Name = "ownhost-relay-state" }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_volume_attachment" "state" {
  device_name = "/dev/sdf"
  volume_id   = aws_ebs_volume.state.id
  instance_id = aws_instance.relay.id
}

resource "aws_eip" "relay" {
  domain     = "vpc"
  instance   = aws_instance.relay.id
  depends_on = [aws_route_table_association.relay]
}

data "aws_route53_zone" "ownhost" {
  name         = "ownhost.dev."
  private_zone = false
}

resource "aws_route53_record" "relay" {
  for_each = toset(["relay.ownhost.dev", "*.free.ownhost.dev", "*.ownhost.dev"])

  zone_id = data.aws_route53_zone.ownhost.zone_id
  name    = each.key
  type    = "A"
  ttl     = 300
  records = [aws_eip.relay.public_ip]
}

resource "aws_budgets_budget" "account" {
  name         = "ownhost-relay-account-20-usd"
  budget_type  = "COST"
  time_unit    = "MONTHLY"
  limit_amount = "20"
  limit_unit   = "USD"

  dynamic "notification" {
    for_each = [50, 80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      notification_type          = "ACTUAL"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      subscriber_email_addresses = [var.budget_email]
    }
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    notification_type          = "FORECASTED"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    subscriber_email_addresses = [var.budget_email]
  }
}

output "instance_id" {
  value = aws_instance.relay.id
}

output "state_volume_id" {
  value = aws_ebs_volume.state.id
}

output "relay_ipv4" {
  value = aws_eip.relay.public_ip
}

output "relay_token_parameter" {
  value = local.token_parameter
}
