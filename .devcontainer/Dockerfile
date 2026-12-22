FROM mcr.microsoft.com/devcontainers/javascript-node:22-bookworm

# Fail fast if a stale cached base image provides Node < 22.18
RUN node -e "const [maj, min] = process.versions.node.split('.').map(Number); if (maj < 22 || (maj === 22 && min < 18)) { console.error('Expected Node >= 22.18, got ' + process.versions.node); process.exit(1); }"

USER node

# Install standalone native pnpm binary matching package.json#packageManager
# (avoids Corepack's Node.js wrapper and Turbo exec failures on pnpm's sh placeholder)
ENV PNPM_HOME="/home/node/.local/share/pnpm"
ENV PATH="${PNPM_HOME}/bin:${PATH}"
ARG PNPM_VERSION=12.21.0
RUN curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION="${PNPM_VERSION}" PNPM_NO_MODIFY_PATH=1 sh - \
  && pnpm --version
