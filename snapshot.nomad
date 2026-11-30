# Snapshot Puppeteer Nomad Job Specification
# -------------------------------------------
#
# - Runs a Node.js web server that renders pages with Puppeteer for SEO/snapshots
# - Uses node:20-slim with Chromium installed at runtime
# - Fetches app code via git artifact
# - Exposes HTTP service and registers in Consul with Caddy ingress tags
#
# Deploy with:
#   GIT_COMMIT=$(git ls-remote https://github.com/Litteraturbanken/littb-snapshot.git HEAD | cut -f1)
#   nomad job run -var="git_commit=$GIT_COMMIT" snapshot.nomad
#

variable "git_commit" {
  type        = string
  description = "Git commit SHA to deploy (forces redeployment when changed)"
  default     = "HEAD"
}

job "snapshot" {
  datacenters = ["local"]
  type        = "service"

  group "snapshot" {
    count = 2  # Scale horizontally for parallel request handling

    # Run only on amd64 nodes
    # Host networking - dynamic ports avoid conflicts between instances
    constraint {
      attribute = "${attr.cpu.arch}"
      value     = "amd64"
    }

    # Spread allocations across different hosts
    constraint {
      operator = "distinct_hosts"
      value    = "true"
    }

    # Prefer other nodes, but allow lb-nlp-c when needed
    affinity {
      attribute = "${node.unique.name}"
      value     = "lb-nlp-c"
      weight    = -100
    }

    # Chromium install takes ~50s, so need longer deadline
    update {
      progress_deadline = "10m"
      healthy_deadline  = "5m"
    }

    network {
      mode = "host"

      port "http" {
        # Dynamic host port; Caddy discovers via Consul service registry
      }
    }

    task "snapshot" {
      driver = "docker"

      config {
        image        = "node:20-slim"
        ports        = ["http"]
        work_dir     = "/local"
        command      = "/bin/bash"
        args         = [
          "-c",
          "cd littb-snapshot-* && apt-get update && apt-get install -y chromium --no-install-recommends && npm install --omit=dev && sed -i 's/pagePool = new PagePool(browser, 5)/pagePool = null/' src/index.js && sed -i '/await pagePool.init()/d' src/index.js && DISABLE_PAGE_POOL=true npm start"
        ]
      }

      # Fetch the app from GitHub tarball (avoids git permission issues)
      # Set GIT_COMMIT env var before running: nomad job run -var="git_commit=$(git ls-remote ...)"
      # GitHub tarballs extract to littb-snapshot-{commit}/ directory
      artifact {
        source      = "https://github.com/Litteraturbanken/littb-snapshot/archive/${var.git_commit}.tar.gz"
        destination = "local"
      }

      env {
        NODE_ENV                  = "production"
        HOST                      = "0.0.0.0"
        PORT                      = "${NOMAD_PORT_http}"
        SERVER_ROOT               = "https://litteraturbanken.se"
        PUPPETEER_EXECUTABLE_PATH = "/usr/bin/chromium"
        PUPPETEER_SKIP_CHROMIUM_DOWNLOAD = "true"
      }

      resources {
        cpu    = 1500  # MHz - Increased for Puppeteer CPU-bound operations
        memory = 4096  # MB - Increased for Chrome headroom and page pooling
      }

      service {
        name     = "snapshot"
        port     = "http"
        tags     = [
          "snapshot",
          "puppeteer",
          "caddy-host=snapshot.pub.lb.se",
          "caddy-ingress=public",
          # Only the lb-infra webservers may call snapshot.pub.lb.se; direct
          # requests get 403 (lb-infra docs/runbooks/ingress-edge-only.md).
          "caddy-edge-only=on"
        ]
        provider = "consul"

        check {
          type     = "http"
          path     = "/healthz"
          port     = "http"
          interval = "10s"
          timeout  = "3s"

          check_restart {
            limit           = 3
            grace           = "90s"
            ignore_warnings = false
          }
        }
      }
    }
  }
}
