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
  /**
   * Read-only scopes only (rule 4). Empty when the provider has none: what the
   * app may read is then set in its registration at the provider, and a
   * manifest declares `scopes: []`.
   */
  scopes: readonly string[];
  /**
   * Whose OAuth client signs in. Absent: Cadence's own. `"user"`: each user
   * registers an app at the provider and enters its client id on the phone;
   * only with flow `direct`. The engine keeps it in the Keychain and sends it
   * only to the provider: an extension never sees it, and a manifest never
   * holds it but declares where it is kept (a data item with `client_id`).
   */
  clientId?: "user";
  /**
   * The provider asks for a client secret even in the direct flow, and the
   * user enters their own app's. Kept, sent and declared like `clientId`, with
   * which it always goes (`client_secret`). Absent: there is no secret, or the
   * broker holds Cadence's. A secret of Cadence's never reaches the phone.
   */
  clientSecret?: "user";
  /** `"none"`: the provider has no PKCE, and a manifest says so (`pkce: "none"`). Absent: `"S256"`. */
  pkce?: "none";
  /** Every host, prefix and method an extension for this provider may declare (rule 2). */
  hosts: readonly FetchHostGrant[];
}
export type OAuthProviderRegistry = Readonly<Record<string, OAuthProviderEntry>>;

export const OAUTH_PROVIDERS: OAuthProviderRegistry = deepFreeze({
  /**
   * Direct flow with the user's own Strava app. Strava has no PKCE and asks for
   * the client secret on exchange, refresh and revoke, so the user enters both.
   */
  strava: {
    flow: "direct",
    clientId: "user",
    clientSecret: "user",
    pkce: "none",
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
  /**
   * Broker flow: the token exchange needs the client secret. A GitHub App has
   * no OAuth scopes: its read-only permissions are set in its registration and
   * the user picks the repositories. One endpoint, and queries only: a
   * mutation is refused before the engine sends it. No REST path.
   */
  github: {
    flow: "broker",
    scopes: [],
    hosts: [{ host: "api.github.com", pathPrefix: "/graphql", methods: ["POST"], graphql: "query-only" }],
  },
  /**
   * Direct flow: PKCE from the device with the client id of the user's own
   * Spotify app, and no client secret. One path: the tracks the user played
   * last. No playback, library, playlist or profile path.
   */
  spotify: {
    flow: "direct",
    clientId: "user",
    scopes: ["user-read-recently-played"],
    hosts: [{ host: "api.spotify.com", pathPrefix: "/v1/me/player/recently-played", methods: ["GET"] }],
  },
} satisfies Record<string, OAuthProviderEntry>);
