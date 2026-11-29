resource "cloudflare_d1_database" "feedback" {
  account_id            = var.account_id
  name                  = "judo-roundrobin-feedback"
  primary_location_hint = "apac"

  read_replication = {
    mode = "disabled"
  }

  lifecycle {
    prevent_destroy = true
  }
}
