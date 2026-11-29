output "d1_feedback_database_name" {
  description = "D1 database name. Matches database_name of the DB binding in wrangler.toml"
  value       = cloudflare_d1_database.feedback.name
}

output "d1_feedback_database_id" {
  description = "D1 database ID. Set as database_id of the DB binding in wrangler.toml"
  value       = cloudflare_d1_database.feedback.uuid
}

output "turnstile_feedback_sitekey" {
  description = "Turnstile site key. Set as TURNSTILE_SITE_KEY in wrangler.toml [vars]"
  value       = cloudflare_turnstile_widget.feedback.sitekey
}

output "turnstile_feedback_secret" {
  description = "Turnstile secret key. Store with npm run secret:turnstile"
  value       = cloudflare_turnstile_widget.feedback.secret
  sensitive   = true
}
