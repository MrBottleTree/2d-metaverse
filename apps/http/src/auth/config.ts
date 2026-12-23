export interface AuthConfig {
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
}

export const DEFAULT_AUTH_CONFIG: AuthConfig = {
  jwtSecret: "dev-jwt-secret-change-in-production",
  accessTokenTtlSeconds: 15 * 60, // 15 minutes
  refreshTokenTtlSeconds: 7 * 24 * 60 * 60, // 7 days
};

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadAuthConfig(
  env: Record<string, string | undefined> = process.env,
): AuthConfig {
  const jwtSecret = env.JWT_SECRET?.trim() || DEFAULT_AUTH_CONFIG.jwtSecret;
  return {
    jwtSecret,
    accessTokenTtlSeconds: parsePositiveInt(
      env.JWT_ACCESS_TOKEN_TTL_SECONDS,
      DEFAULT_AUTH_CONFIG.accessTokenTtlSeconds,
    ),
    refreshTokenTtlSeconds: parsePositiveInt(
      env.REFRESH_TOKEN_TTL_SECONDS,
      DEFAULT_AUTH_CONFIG.refreshTokenTtlSeconds,
    ),
  };
}

export function resolveAuthConfig(
  overrides?: Partial<AuthConfig>,
): AuthConfig {
  return {
    jwtSecret: overrides?.jwtSecret?.trim() || DEFAULT_AUTH_CONFIG.jwtSecret,
    accessTokenTtlSeconds:
      overrides?.accessTokenTtlSeconds && overrides.accessTokenTtlSeconds > 0
        ? overrides.accessTokenTtlSeconds
        : DEFAULT_AUTH_CONFIG.accessTokenTtlSeconds,
    refreshTokenTtlSeconds:
      overrides?.refreshTokenTtlSeconds && overrides.refreshTokenTtlSeconds > 0
        ? overrides.refreshTokenTtlSeconds
        : DEFAULT_AUTH_CONFIG.refreshTokenTtlSeconds,
  };
}
