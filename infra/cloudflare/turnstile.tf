resource "cloudflare_turnstile_widget" "feedback" {
  account_id = var.account_id
  name       = "judo-roundrobin-feedback"
  mode       = "managed"
  domains    = [local.site_host]
}
