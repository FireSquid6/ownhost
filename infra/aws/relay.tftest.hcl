mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }

  mock_resource "aws_eip" {
    defaults = { public_ip = "192.0.2.10" }
  }
}

variables {
  ami_id          = "ami-0123456789abcdef0"
  artifact_bucket = "example-ownhost-artifacts"
  budget_email    = "billing@example.invalid"
}

run "relay_contract" {
  command = plan

  assert {
    condition = (
      toset(keys(aws_vpc_security_group_ingress_rule.relay)) == toset(["minecraft", "tunnel"]) &&
      toset([for rule in aws_vpc_security_group_ingress_rule.relay : rule.from_port]) == toset([25565, 2222]) &&
      alltrue([for rule in aws_vpc_security_group_ingress_rule.relay :
        rule.from_port == rule.to_port && rule.cidr_ipv4 == "0.0.0.0/0" && rule.ip_protocol == "tcp"
      ]) &&
      !aws_instance.relay.associate_public_ip_address &&
      aws_instance.relay.metadata_options[0].http_tokens == "required"
    )
    error_message = "The relay must expose only Minecraft and the managed tunnel over its Elastic IP, with IMDSv2."
  }

  assert {
    condition = (
      toset(keys(aws_route53_record.relay)) == toset(["relay.ownhost.dev", "*.free.ownhost.dev", "*.ownhost.dev"]) &&
      alltrue([for record in aws_route53_record.relay : record.type == "A"])
    )
    error_message = "Only the three relay A records belong in this stack."
  }

  assert {
    condition     = aws_ebs_volume.state.encrypted && aws_ebs_volume.state.availability_zone == aws_subnet.relay.availability_zone
    error_message = "The separately managed state volume must be encrypted and colocated with the instance."
  }

  assert {
    condition = (
      aws_budgets_budget.account.limit_amount == "20" &&
      aws_budgets_budget.account.limit_unit == "USD" &&
      aws_budgets_budget.account.time_unit == "MONTHLY" &&
      length(aws_budgets_budget.account.notification) == 4
    )
    error_message = "The $20 monthly budget must have the three actual and one forecast alerts."
  }
}
