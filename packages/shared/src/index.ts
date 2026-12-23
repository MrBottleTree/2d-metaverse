import { z } from "zod";

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ErrorResponseSchema = z.object({
  error: z.string(),
});

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const PublicUserSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z.email(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type PublicUser = z.infer<typeof PublicUserSchema>;

export const UserIdParamSchema = z.object({
  id: z.uuid(),
});

export type UserIdParam = z.infer<typeof UserIdParamSchema>;

export const SignupRequestSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(32, "Username must be at most 32 characters")
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      "Username may only contain letters, numbers, underscores, and hyphens",
    ),
  email: z.email().trim().toLowerCase(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const SigninRequestSchema = z
  .object({
    email: z.email().trim().toLowerCase().optional(),
    username: z.string().trim().min(1).optional(),
    password: z.string().min(1, "Password is required"),
  })
  .refine((data) => Boolean(data.email || data.username), {
    message: "Either email or username is required",
    path: ["email"],
  });

export type SigninRequest = z.infer<typeof SigninRequestSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const AuthTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const AuthResponseSchema = AuthTokensSchema.extend({
  user: PublicUserSchema,
});

export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const RefreshResponseSchema = AuthTokensSchema;

export type RefreshResponse = z.infer<typeof RefreshResponseSchema>;

export const JwtPayloadSchema = z.object({
  sub: z.uuid(),
  username: z.string().min(1),
  email: z.email(),
  iat: z.number().int(),
  exp: z.number().int(),
});

export type JwtPayload = z.infer<typeof JwtPayloadSchema>;
