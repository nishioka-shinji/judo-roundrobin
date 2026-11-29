variable "account_id" {
  description = "Cloudflare account ID that owns the muso-lab.dev zone"
  type        = string
}

variable "cloudflare_api_token" {
  description = "Cloudflare API token. When null, the CLOUDFLARE_API_TOKEN environment variable is used"
  type        = string
  sensitive   = true
  default     = null
}
