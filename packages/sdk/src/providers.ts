/**
 * The public part of the engine's OAuth provider registry (SDK 1.2.0, PRD
 * §11.1, §11.4): per provider, its flow, the read-only scopes Cadence
 * registered, and the API hosts with their path prefixes and methods. The
 * engine's own registry (closed code) adds the authorize, token and revoke
 * URLs, the redirect URI and the public client id key, and must agree with
 * this one for every provider it names.
 *
 * An extension can only name a provider listed here. Adding one is Cadence's
 * job (an OAuth app registered at the provider, a broker entry, an engine
 * entry), never a contributor's: see CONTRIBUTING.md.
 */
import { deepFreeze } from "./json.js";
import type { FetchHostGrant, OAuthFlow } from "./types.js";

export interface OAuthProviderEntry {
  flow: OAuthFlow;
  /** Read-only scopes only (rule 4). */
  scopes: readonly string[];
  /** Every host, prefix and method an extension for this provider may declare (rule 2). */
  hosts: readonly FetchHostGrant[];
}
export type OAuthProviderRegistry = Readonly<Record<string, OAuthProviderEntry>>;

export const OAUTH_PROVIDERS: OAuthProviderRegistry = deepFreeze({
  /** Broker flow: the token exchange needs the client secret (cadence-app-database `extension-oauth`). */
  strava: {
    flow: "broker",
    scopes: ["activity:read"],
    hosts: [{ host: "www.strava.com", pathPrefix: "/api/v3/", methods: ["GET"] }],
  },
  /**
   * Broker flow until a dev OAuth app proves a secretless PKCE exchange and
   * refresh (owner decision 9; cadence-app-database `extension-oauth`, PR #30).
   * One GraphQL endpoint, POST only, and queries only: a mutation or a
   * subscription is refused before the engine sends it (PRD §11.6).
   */
  linear: {
    flow: "broker",
    scopes: ["read"],
    hosts: [{ host: "api.linear.app", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }],
  },
} satisfies Record<string, OAuthProviderEntry>);
