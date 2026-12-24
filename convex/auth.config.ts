import type { AuthConfig } from "convex/server";

const issuer = process.env.CONVEX_JWT_ISSUER ?? "https://skolora-portal.vercel.app";
const jwksUrl =
  process.env.CONVEX_JWKS_URL ?? `${issuer.replace(/\/+$/, "")}/.well-known/jwks.json`;

export default {
  providers: [
    {
      type: "customJwt",
      applicationID: "skolora-convex",
      issuer,
      jwks: jwksUrl,
      algorithm: "RS256",
    },
  ],
} satisfies AuthConfig;
